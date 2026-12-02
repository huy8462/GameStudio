// T-0036 (MOD-WLD-15 GrassField; PSC-WLD-10 cỏ runtime; FR-WLD-23 bán kính theo tier Thấp 20, Vừa 35, Cao 60 m).
// Cỏ sinh lúc chạy quanh camera theo ô 4 m: mỗi ô seed = DeriveSeed(seed, 'grass', cx, cz) nên đứng yên khi camera quay lại;
// số cụm = densityPerM2 · 16 (lớp vegetation đầu tiên có `grass`), bỏ chỗ nước và dốc > 35°.
// T-0053 (NFR-RTM-01, điều kiện G-E5): bỏ RenderMeshInstanced (GLES/WebGL chia lô ~128 cụm mỗi lệnh vẽ → hàng chục draw call
// trên A56); cỏ gộp thành lưới tĩnh theo mảnh 16 m (4 × 4 ô), dựng khi mảnh vào bán kính (tối đa BuildPerFrame mảnh mỗi
// khung, ?view= dựng hết ngay), giữ trong bộ nhớ đệm, bỏ khi ra xa; mỗi mảnh một lệnh vẽ, Unity cull theo hộp bao.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace GameStudio
{
    public sealed class GrassSystem : SystemBase
    {
        public const float CellM = 4f, MaxSlopeDeg = 35f;
        public const int TileCells = 4, BuildPerFrame = 2;
        const float TileM = CellM * TileCells;

        public override string Id => "grass";
        public override int Order => GameStudio.Order.Render - 2;

        EngineContext ctx;
        Mesh blades;
        Vector3[] bladeV;
        int[] bladeT;
        Material mat;
        float density, height = 0.5f, radius;
        uint seed;
        readonly Dictionary<long, Mesh> tiles = new Dictionary<long, Mesh>();
        readonly List<long> wanted = new List<long>();
        readonly List<long> drop = new List<long>();
        int lastTx = int.MinValue, lastTz = int.MinValue;
        public int Tiles => tiles.Count;

        public static float RadiusFor(Tier t) => t == Tier.Thap ? 20f : t == Tier.Vua ? 35f : 60f;

        public override void Init(EngineContext c)
        {
            ctx = c;
            radius = RadiusFor(c.Tier);
            blades = Blades();
            bladeV = blades.vertices;
            bladeT = blades.triangles;
            if (c.GrassMaterial != null)
            {
                mat = new Material(c.GrassMaterial);
                mat.SetFloat("_FadeEnd", radius);
                mat.SetFloat("_FadeStart", radius * 0.7f);
            }
        }

        /// <summary>Cụm 3 lá (tam giác) xoay 60°, cao 1, chân ở y = 0.</summary>
        public static Mesh Blades()
        {
            var v = new List<Vector3>();
            var tri = new List<int>();
            for (int k = 0; k < 3; k++)
            {
                float a = k * Mathf.PI / 3f;
                var r = new Vector3(Mathf.Cos(a), 0, Mathf.Sin(a)) * 0.12f;
                int b = v.Count;
                v.Add(-r); v.Add(r); v.Add(new Vector3(r.z * 0.3f, 1f, -r.x * 0.3f));
                tri.Add(b); tri.Add(b + 2); tri.Add(b + 1);
            }
            var mesh = new Mesh { name = "grass-blades" };
            mesh.SetVertices(v);
            mesh.SetTriangles(tri, 0);
            mesh.bounds = new Bounds(new Vector3(0, 0.5f, 0), new Vector3(1, 1, 1));
            return mesh;
        }

        public override void OnZoneLoaded(LoadedZone z)
        {
            var json = ctx.Zones?.Text($"zones/{z.Id}/vegetation/vegetation.json");
            if (json == null) return;
            var doc = MiniJson.Obj(MiniJson.Parse(json));
            var layers = MiniJson.Arr(doc != null && doc.TryGetValue("layers", out var lv) ? lv : null);
            if (layers == null) return;
            foreach (var it in layers)
            {
                var g = MiniJson.Obj(MiniJson.Obj(it) is Dictionary<string, object> e && e.TryGetValue("grass", out var gv) ? gv : null);
                if (g == null) continue;
                density = (float)MiniJson.Num(g, "densityPerM2");
                double hm = MiniJson.Num(g, "heightM");
                if (hm > 0) height = (float)hm;
                seed = Pcg32.DeriveSeed(ctx.Manifest.GameId, "grass");
                break;
            }
        }

        static long Key(int tx, int tz) => ((long)tx << 32) ^ (uint)tz;

        /// <summary>Lưới một mảnh: mỗi cụm 9 đỉnh; POSITION = độ lệch so với gốc (đã quay, co giãn), TEXCOORD0 = (gốc, h).</summary>
        Mesh BuildTile(int tx, int tz)
        {
            int perCell = Mathf.Clamp(Mathf.RoundToInt(density * CellM * CellM), 0, 64);
            var pos = new List<Vector3>();
            var data = new List<Vector4>();
            var idx = new List<int>();
            var b = new Bounds();
            bool any = false;
            for (int j = 0; j < TileCells; j++)
                for (int i = 0; i < TileCells; i++)
                {
                    int cx = tx * TileCells + i, cz = tz * TileCells + j;
                    float x0 = cx * CellM, z0 = cz * CellM;
                    var rng = new Pcg32(Pcg32.DeriveSeed(seed, "grass", cx, cz));
                    for (int k = 0; k < perCell; k++)
                    {
                        float x = x0 + (float)rng.Float() * CellM, z = z0 + (float)rng.Float() * CellM;
                        float yaw = (float)rng.Float() * 360f, s = height * (0.7f + 0.6f * (float)rng.Float());
                        float y = ctx.Terrain.HeightAt(x, z);
                        if (float.IsNaN(y)) continue;
                        if (Vector3.Angle(ctx.Terrain.NormalAt(x, z), Vector3.up) > MaxSlopeDeg) continue;
                        if (ctx.Water != null) { float d = ctx.Water.HeightAt(x, z); if (!float.IsNaN(d) && d > 0.05f) continue; }
                        var root = new Vector3(x, y, z);
                        var rot = Quaternion.Euler(0, yaw, 0);
                        int v0 = pos.Count;
                        foreach (var bv in bladeV)
                        {
                            pos.Add(rot * (bv * s));
                            data.Add(new Vector4(x, y, z, bv.y));
                        }
                        foreach (var t in bladeT) idx.Add(v0 + t);
                        if (!any) { b = new Bounds(root, Vector3.zero); any = true; } else b.Encapsulate(root);
                    }
                }
            if (!any) return null;
            var mesh = new Mesh { name = $"grass-tile:{tx}:{tz}" };
            if (pos.Count > 65535) mesh.indexFormat = IndexFormat.UInt32;
            mesh.SetVertices(pos);
            mesh.SetUVs(0, data);
            mesh.SetTriangles(idx, 0, false);
            b.Expand(new Vector3(1f, height * 2.6f, 1f));
            b.center += new Vector3(0, height * 0.65f, 0);
            mesh.bounds = b; // hộp bao theo vị trí thế giới (đỉnh lệch nhỏ so với gốc), vẽ với ma trận đơn vị
            mesh.UploadMeshData(true);
            return mesh;
        }

        void Refresh(Vector3 cam, int tx, int tz)
        {
            wanted.Clear();
            int tr = Mathf.CeilToInt(radius / TileM) + 1;
            float r2 = (radius + TileM) * (radius + TileM);
            for (int dz = -tr; dz <= tr; dz++)
                for (int dx = -tr; dx <= tr; dx++)
                {
                    float ex = (tx + dx + 0.5f) * TileM - cam.x, ez = (tz + dz + 0.5f) * TileM - cam.z;
                    if (ex * ex + ez * ez <= r2) wanted.Add(Key(tx + dx, tz + dz));
                }
            // Bỏ mảnh đã ra khỏi vùng (giới hạn bộ nhớ).
            drop.Clear();
            foreach (var kv in tiles) if (!wanted.Contains(kv.Key)) drop.Add(kv.Key);
            foreach (var k in drop) { if (tiles[k] != null) Object.Destroy(tiles[k]); tiles.Remove(k); }
        }

        public override void Tick(float dt, float t)
        {
            if (density <= 0 || mat == null || ctx.Camera == null || ctx.Terrain == null) return;
            var cam = ctx.Camera.transform.position;
            int tx = Mathf.FloorToInt(cam.x / TileM), tz = Mathf.FloorToInt(cam.z / TileM);
            if (tx != lastTx || tz != lastTz) { Refresh(cam, tx, tz); lastTx = tx; lastTz = tz; }
            int budget = ctx.CameraOverride ? int.MaxValue : BuildPerFrame;
            foreach (var k in wanted)
            {
                if (budget <= 0) break;
                if (tiles.ContainsKey(k)) continue;
                tiles[k] = BuildTile((int)(k >> 32), (int)(uint)k);
                budget--;
            }
            foreach (var kv in tiles)
            {
                if (kv.Value == null) continue;
                RenderStats.Note(mat);
                var rp = new RenderParams(mat) { shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false, worldBounds = kv.Value.bounds };
                Graphics.RenderMesh(rp, kv.Value, 0, Matrix4x4.identity);
            }
        }
    }
}
