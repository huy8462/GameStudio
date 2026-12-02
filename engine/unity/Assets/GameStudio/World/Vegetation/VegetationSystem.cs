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

        /// <summary>T-0061 (điều kiện G-E6: A56 675k tam giác, 24 cây LOD0 ~16k tam giác/cây): khoảng LOD0 theo tier.</summary>
        public static float Lod0For(Tier tier) => tier switch { Tier.Thap => 6f, Tier.Vua => 8f, Tier.Cao => Lod0M, _ => 16f };

        /// <summary>FR-WLD-23 impostorDistance theo tier (trần trên giá trị của lớp). A56 lần 2 (30/11/2026): Vừa với 30 m
        /// còn 767k tam giác vì LOD1 loài tán rộng 4,5k tam giác; 20 m giảm vành LOD1 ~3 lần.</summary>
        public static float ImpostorMaxM(Tier tier) => tier switch
        {
            Tier.Thap => 16f,
            Tier.Vua => 20f,
            Tier.Cao => 30f,
            _ => 40f,
        };
        const int Batch = 1023;

        public override string Id => "vegetation";
        public override int Order => GameStudio.Order.Render - 1;

        sealed class Bucket { public Matrix4x4[] M = new Matrix4x4[64]; public int N; }

        EngineContext ctx;
        readonly List<VegLayer> layers = new List<VegLayer>();
        /// <summary>T-0061: lớp cây đã nạp (công cụ đo/QA đọc).</summary>
        public static IReadOnlyList<VegLayer> Layers => instance != null ? instance.layers : null;
        static VegetationSystem instance;
        // [loài][mức 0..2]
        readonly Dictionary<string, Bucket[]> buckets = new Dictionary<string, Bucket[]>();
        Mesh quad;
        float nextClassify;
        readonly Plane[] planes = new Plane[6];
        public int VisibleChunks, TotalChunks;
        float nextPerf;
        Vector3 lastCam = new Vector3(float.MaxValue, 0, 0);
        Quaternion lastRot = Quaternion.identity;
        public int DrawnLod0, DrawnLod1, DrawnImpostor;
        // T-0053: impostor gộp sẵn theo (lớp, loài, góc phần tư), dựng một lần khi cây đã nạp.
        List<ImpostorBatch.Item> impBatches;
        int impVisible;

        // T-0036: va chạm thân cây gần (pool CapsuleCollider đặt lại khi phân loại, chỉ cây LOD0 < Lod0M).
        public const int ColliderPool = 48;
        readonly CapsuleCollider[] trunks = new CapsuleCollider[ColliderPool];
        int trunkN;

        public override void Init(EngineContext c)
        {
            ctx = c;
            instance = this;
            quad = Quad();
            var root = new GameObject("tree-colliders");
            for (int i = 0; i < ColliderPool; i++)
            {
                var go = new GameObject("trunk");
                go.transform.SetParent(root.transform, false);
                var cc = go.AddComponent<CapsuleCollider>();
                cc.direction = 1; // trục Y
                go.SetActive(false);
                trunks[i] = cc;
            }
            // T-0036 (FR-WLD-24): gió toàn cục cho shader TreeWind; tier Thấp tắt.
            Shader.SetGlobalFloat("_GsWind", ctx.Tier == Tier.Thap ? 0f : ctx.Wind);
            Shader.SetGlobalVector("_GsWindDir", new Vector4(1f, 0.35f, 0, 0));
        }

        void PlaceTrunk(Vector3 p, float scale)
        {
            if (trunkN >= ColliderPool) return;
            var cc = trunks[trunkN++];
            cc.radius = 0.3f * scale;
            cc.height = 3f * scale;
            cc.center = new Vector3(0, cc.height * 0.5f, 0);
            cc.transform.position = p;
            if (!cc.gameObject.activeSelf) cc.gameObject.SetActive(true);
        }

        /// <summary>Quad đơn vị gốc ở chân: x −0,5..0,5, y 0..1, uv 0..1.</summary>
        public static Mesh Quad()
        {
            var m = new Mesh { name = "impostor-quad" };
            m.SetVertices(new List<Vector3> { new Vector3(-0.5f, 0, 0), new Vector3(0.5f, 0, 0), new Vector3(-0.5f, 1, 0), new Vector3(0.5f, 1, 0) });
            m.SetUVs(0, new List<Vector2> { new Vector2(0, 0), new Vector2(1, 0), new Vector2(0, 1), new Vector2(1, 1) });
            m.SetUVs(1, new List<Vector4> { Vector4.zero, Vector4.zero, Vector4.zero, Vector4.zero }); // T-0053: nhánh instancing của shader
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
            trunkN = 0;
            impVisible = 0;
            for (int li = 0; li < layers.Count; li++)
            {
                var l = layers[li];
                float far = Mathf.Min(l.ImpostorDistance, ImpostorMaxM(ctx.Tier));
                float lod0 = Lod0For(ctx.Tier), far2 = far * far, near2 = lod0 * lod0;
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
                    if (lod == 0) PlaceTrunk(p, l.Scale[i]);
                    if (lod == 2 && model.Impostor == null) continue;
                    if (lod == 2 && impBatches != null) { impVisible++; continue; }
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
            if (impBatches == null) { impBatches = ImpostorBatch.Build(layers, ctx.Trees, ctx.Tier); nextClassify = 0f; }
            var camPos = ctx.Camera.transform.position;
            var camRot = ctx.Camera.transform.rotation;
            // Phân loại lại theo nhịp, khi camera nhảy xa hoặc quay mạnh; khi ?view= (thời gian dừng, T-0038) thì mọi
            // thay đổi tư thế, để ảnh chụp luôn phân loại đúng tư thế cuối.
            float moveSq = ctx.CameraOverride ? 1e-6f : 4f;
            float turnDeg = ctx.CameraOverride ? 0.01f : 10f;
            bool classified = false;
            if (t >= nextClassify || (camPos - lastCam).sqrMagnitude > moveSq || Quaternion.Angle(camRot, lastRot) > turnDeg)
            {
                classified = true;
                lastCam = camPos;
                lastRot = camRot;
                Classify(ctx.Camera);
                for (int k = trunkN; k < ColliderPool; k++) if (trunks[k].gameObject.activeSelf) trunks[k].gameObject.SetActive(false);
                nextClassify = t + ClassifyS;
            }
            DrawnLod0 = DrawnLod1 = DrawnImpostor = 0;
            foreach (var kv in buckets)
            {
                if (!ctx.Trees.TryGetValue(kv.Key, out var model)) continue;
                Draw(model.Lod0, kv.Value[0], ShadowCastingMode.On); DrawnLod0 += kv.Value[0].N;
                Draw(model.Lod1, kv.Value[1], ShadowCastingMode.Off); DrawnLod1 += kv.Value[1].N;
                if (model.Impostor != null) { DrawQuad(model.Impostor, kv.Value[2]); DrawnImpostor += kv.Value[2].N; }
            }
            ImpostorBatch.Draw(impBatches);
            DrawnImpostor += impVisible;
            if (ctx.Perf != null && (t >= nextPerf || classified && ctx.CameraOverride))
            {
                // Số đo cho ?perf=1, ghi 2 s một lần (chuỗi nhỏ, không mỗi khung).
                ctx.Perf.Extra["vegetationView"] = $"{{\"lod0\":{DrawnLod0},\"lod1\":{DrawnLod1},\"impostor\":{DrawnImpostor},\"chunks\":{VisibleChunks},\"chunksTotal\":{TotalChunks},\"lod0Sum\":" + Lod0Sum().ToString("F3", System.Globalization.CultureInfo.InvariantCulture) + "}";
                nextPerf = t + 2f;
            }
        }

        /// <summary>T-0040 chẩn đoán: tổng toạ độ cây LOD0 (khác giữa hai lần chụp = phân loại khác).</summary>
        double Lod0Sum()
        {
            double s = 0;
            foreach (var kv in buckets)
                for (int i = 0; i < kv.Value[0].N; i++) { var m = kv.Value[0].M[i]; s += m.m03 * 1.3 + m.m23 * 0.7 + m.m00; }
            return s;
        }

        static void Draw(TreeLod lod, Bucket b, ShadowCastingMode shadows)
        {
            if (b.N == 0) return;
            for (int k = 0; k < lod.Meshes.Count; k++)
            {
                RenderStats.Note(lod.Materials[k]);
                var rp = new RenderParams(lod.Materials[k]) { shadowCastingMode = shadows, receiveShadows = true };
                for (int s = 0; s < b.N; s += Batch) Graphics.RenderMeshInstanced(rp, lod.Meshes[k], 0, b.M, Mathf.Min(Batch, b.N - s), s);
            }
        }

        void DrawQuad(Material m, Bucket b)
        {
            if (b.N == 0) return;
            RenderStats.Note(m);
            var rp = new RenderParams(m) { shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
            for (int s = 0; s < b.N; s += Batch) Graphics.RenderMeshInstanced(rp, quad, 0, b.M, Mathf.Min(Batch, b.N - s), s);
        }
    }
}
