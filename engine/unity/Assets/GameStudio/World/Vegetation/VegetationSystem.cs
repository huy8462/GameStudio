// T-0035 (MOD-WLD-15 VegetationSystem; PSC-WLD-11 runtime; FR-WLD-22, 23; NFR-WLD-05, AC-02-04). Vẽ cây bằng
// Graphics.RenderMeshInstanced theo (loài, mức): LOD0 < Lod0M, LOD1 < impostorDistance của lớp, xa hơn là impostor
// (quad quay về camera). Phân loại lại mỗi ClassifyS giây theo vị trí camera; mảng ma trận dùng lại (không cấp phát
// trong Tick, FR-RTM-23). Chưa có: cross-fade dither ở ranh giới, cull theo frustum, gió (T-0036), cỏ GPU.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace GameStudio
{
    public sealed class VegetationSystem : SystemBase
    {
        public const float Lod0M = 12f, ClassifyS = 0.1f;
        const int Batch = 1023;

        public override string Id => "vegetation";
        public override int Order => GameStudio.Order.Render - 1;

        sealed class Bucket { public Matrix4x4[] M = new Matrix4x4[64]; public int N; }

        EngineContext ctx;
        readonly List<VegLayer> layers = new List<VegLayer>();
        // [loài][mức 0..2]
        readonly Dictionary<string, Bucket[]> buckets = new Dictionary<string, Bucket[]>();
        Mesh quad;
        float nextClassify;
        readonly Plane[] planes = new Plane[6];
        public int VisibleChunks, TotalChunks;
        float nextPerf;
        public int DrawnLod0, DrawnLod1, DrawnImpostor;

        public override void Init(EngineContext c) { ctx = c; quad = Quad(); }

        /// <summary>Quad đơn vị gốc ở chân: x −0,5..0,5, y 0..1, uv 0..1.</summary>
        public static Mesh Quad()
        {
            var m = new Mesh { name = "impostor-quad" };
            m.SetVertices(new List<Vector3> { new Vector3(-0.5f, 0, 0), new Vector3(0.5f, 0, 0), new Vector3(-0.5f, 1, 0), new Vector3(0.5f, 1, 0) });
            m.SetUVs(0, new List<Vector2> { new Vector2(0, 0), new Vector2(1, 0), new Vector2(0, 1), new Vector2(1, 1) });
            m.SetTriangles(new[] { 0, 2, 1, 1, 2, 3 }, 0);
            m.bounds = new Bounds(new Vector3(0, 0.5f, 0), new Vector3(1, 1, 1));
            return m;
        }

        public override void OnZoneLoaded(LoadedZone z)
        {
            var path = $"zones/{z.Id}/vegetation/vegetation.json";
            var json = ctx.Zones?.Text(path);
            if (json == null) return;
            var doc = MiniJson.Obj(MiniJson.Parse(json));
            var arr = MiniJson.Arr(doc != null && doc.TryGetValue("layers", out var lv) ? lv : null);
            if (arr == null) return;
            int n = 0;
            foreach (var it in arr)
            {
                var e = MiniJson.Obj(it);
                if (e == null) continue;
                var bin = ctx.Zones.Binary($"zones/{z.Id}/vegetation/{MiniJson.Str(e, "file")}");
                if (bin == null) { ctx.Log.Warn($"zone {z.Id}: thiếu instance lớp {MiniJson.Str(e, "id")}"); continue; }
                var l = VegetationData.ReadLayer(e, bin);
                layers.Add(l);
                n += l.Count;
            }
            ctx.Perf?.Extra.Add("vegetation", $"{{\"zone\":\"{z.Id}\",\"instances\":{n},\"layers\":{layers.Count}}}");
            nextClassify = 0;
        }

        Bucket[] BucketsOf(string species)
        {
            if (!buckets.TryGetValue(species, out var b)) buckets[species] = b = new[] { new Bucket(), new Bucket(), new Bucket() };
            return b;
        }

        static void Push(Bucket b, in Matrix4x4 m)
        {
            if (b.N == b.M.Length) System.Array.Resize(ref b.M, b.M.Length * 2); // chỉ khi tăng số cây hiện, không mỗi khung
            b.M[b.N++] = m;
        }

        /// <summary>Phân loại theo khoảng cách; chỉ chunk có hộp bao trong khung nhìn (T-0035 sau đo A56: 767k tam giác, 199 draw call).</summary>
        void Classify(Camera camera)
        {
            foreach (var kv in buckets) for (int i = 0; i < 3; i++) kv.Value[i].N = 0;
            var trees = ctx.Trees;
            var cam = camera.transform.position;
            GeometryUtility.CalculateFrustumPlanes(camera, planes);
            VisibleChunks = TotalChunks = 0;
            for (int li = 0; li < layers.Count; li++)
            {
                var l = layers[li];
                float far2 = l.ImpostorDistance * l.ImpostorDistance, near2 = Lod0M * Lod0M;
                for (int c = 0; c < l.ChunkStart.Length; c++)
                {
                TotalChunks++;
                if (!GeometryUtility.TestPlanesAABB(planes, l.ChunkBounds[c])) continue;
                VisibleChunks++;
                int end = Mathf.Min(l.ChunkStart[c] + l.ChunkLen[c], l.Count);
                for (int i = l.ChunkStart[c]; i < end; i++)
                {
                    int s = l.SpeciesIdx[i];
                    if (s >= l.Species.Length || !trees.TryGetValue(l.Species[s], out var model)) continue;
                    var p = l.Pos[i];
                    float dx = p.x - cam.x, dz = p.z - cam.z, d2 = dx * dx + dz * dz;
                    int lod = d2 < near2 ? 0 : d2 < far2 ? 1 : 2;
                    if (lod == 2 && model.Impostor == null) continue;
                    var rot = Quaternion.Euler(0, l.Yaw[i] * Mathf.Rad2Deg, 0);
                    float sc = l.Scale[i] * (lod == 2 ? model.SpanM : 1f);
                    Push(BucketsOf(model.Id)[lod], Matrix4x4.TRS(p, rot, new Vector3(sc, sc, sc)));
                }
                }
            }
        }

        public override void Tick(float dt, float t)
        {
            if (layers.Count == 0 || ctx.Trees == null || ctx.Camera == null) return;
            if (t >= nextClassify) { Classify(ctx.Camera); nextClassify = t + ClassifyS; }
            DrawnLod0 = DrawnLod1 = DrawnImpostor = 0;
            foreach (var kv in buckets)
            {
                if (!ctx.Trees.TryGetValue(kv.Key, out var model)) continue;
                Draw(model.Lod0, kv.Value[0], ShadowCastingMode.On); DrawnLod0 += kv.Value[0].N;
                Draw(model.Lod1, kv.Value[1], ShadowCastingMode.Off); DrawnLod1 += kv.Value[1].N;
                if (model.Impostor != null) { DrawQuad(model.Impostor, kv.Value[2]); DrawnImpostor += kv.Value[2].N; }
            }
            if (ctx.Perf != null && t >= nextPerf)
            {
                // Số đo cho ?perf=1, ghi 2 s một lần (chuỗi nhỏ, không mỗi khung).
                ctx.Perf.Extra["vegetationView"] = $"{{\"lod0\":{DrawnLod0},\"lod1\":{DrawnLod1},\"impostor\":{DrawnImpostor},\"chunks\":{VisibleChunks},\"chunksTotal\":{TotalChunks}}}";
                nextPerf = t + 2f;
            }
        }

        static void Draw(TreeLod lod, Bucket b, ShadowCastingMode shadows)
        {
            if (b.N == 0) return;
            for (int k = 0; k < lod.Meshes.Count; k++)
            {
                var rp = new RenderParams(lod.Materials[k]) { shadowCastingMode = shadows, receiveShadows = true };
                for (int s = 0; s < b.N; s += Batch) Graphics.RenderMeshInstanced(rp, lod.Meshes[k], 0, b.M, Mathf.Min(Batch, b.N - s), s);
            }
        }

        void DrawQuad(Material m, Bucket b)
        {
            if (b.N == 0) return;
            var rp = new RenderParams(m) { shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
            for (int s = 0; s < b.N; s += Batch) Graphics.RenderMeshInstanced(rp, quad, 0, b.M, Mathf.Min(Batch, b.N - s), s);
        }
    }
}
