// T-0036 (MOD-WLD-15 GrassField; PSC-WLD-10 cỏ runtime; FR-WLD-23 bán kính theo tier Thấp 20, Vừa 35, Cao 60 m).
// Cỏ sinh lúc chạy quanh camera theo ô 4 m: mỗi ô seed = DeriveSeed(seed, 'grass', cx, cz) nên đứng yên khi camera quay lại;
// số cụm = densityPerM2 · 16 (lớp vegetation đầu tiên có `grass`), bỏ chỗ nước và dốc > 35°. Ô chỉ tính lại khi camera
// đổi ô (mảng ma trận dùng lại). Vẽ RenderMeshInstanced lưới cụm 3 lá chéo.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace GameStudio
{
    public sealed class GrassSystem : SystemBase
    {
        public const float CellM = 4f, MaxSlopeDeg = 35f;
        const int Batch = 1023;

        public override string Id => "grass";
        public override int Order => GameStudio.Order.Render - 2;

        EngineContext ctx;
        Mesh blades;
        Material mat;
        float density, height = 0.5f, radius;
        uint seed;
        Matrix4x4[] m = new Matrix4x4[1024];
        int n;
        int lastCx = int.MinValue, lastCz = int.MinValue;

        public static float RadiusFor(Tier t) => t == Tier.Thap ? 20f : t == Tier.Vua ? 35f : 60f;

        public override void Init(EngineContext c)
        {
            ctx = c;
            radius = RadiusFor(c.Tier);
            blades = Blades();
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

        void Rebuild(Vector3 cam)
        {
            n = 0;
            if (ctx.Terrain == null) return;
            int perCell = Mathf.Clamp(Mathf.RoundToInt(density * CellM * CellM), 0, 64);
            int cr = Mathf.CeilToInt(radius / CellM);
            int ccx = Mathf.FloorToInt(cam.x / CellM), ccz = Mathf.FloorToInt(cam.z / CellM);
            float r2 = (radius + CellM) * (radius + CellM);
            for (int dz = -cr; dz <= cr; dz++)
                for (int dx = -cr; dx <= cr; dx++)
                {
                    int cx = ccx + dx, cz = ccz + dz;
                    float x0 = cx * CellM, z0 = cz * CellM;
                    float ex = x0 + CellM * 0.5f - cam.x, ez = z0 + CellM * 0.5f - cam.z;
                    if (ex * ex + ez * ez > r2) continue;
                    var rng = new Pcg32(Pcg32.DeriveSeed(seed, "grass", cx, cz));
                    for (int k = 0; k < perCell; k++)
                    {
                        float x = x0 + (float)rng.Float() * CellM, z = z0 + (float)rng.Float() * CellM;
                        float yaw = (float)rng.Float() * 360f, s = height * (0.7f + 0.6f * (float)rng.Float());
                        float y = ctx.Terrain.HeightAt(x, z);
                        if (float.IsNaN(y)) continue;
                        if (Vector3.Angle(ctx.Terrain.NormalAt(x, z), Vector3.up) > MaxSlopeDeg) continue;
                        if (ctx.Water != null) { float d = ctx.Water.HeightAt(x, z); if (!float.IsNaN(d) && d > 0.05f) continue; }
                        if (n == m.Length) System.Array.Resize(ref m, m.Length * 2);
                        m[n++] = Matrix4x4.TRS(new Vector3(x, y, z), Quaternion.Euler(0, yaw, 0), new Vector3(s, s, s));
                    }
                }
        }

        public override void Tick(float dt, float t)
        {
            if (density <= 0 || mat == null || ctx.Camera == null) return;
            var cam = ctx.Camera.transform.position;
            int cx = Mathf.FloorToInt(cam.x / CellM), cz = Mathf.FloorToInt(cam.z / CellM);
            // Dựng theo tâm ô (không theo vị trí camera chính xác): cùng ô → cùng tập cỏ (ảnh ?view= lặp lại được, T-0038).
            if (cx != lastCx || cz != lastCz)
            {
                Rebuild(new Vector3((cx + 0.5f) * CellM, cam.y, (cz + 0.5f) * CellM));
                lastCx = cx; lastCz = cz;
            }
            if (n == 0) return;
            var rp = new RenderParams(mat) { shadowCastingMode = ShadowCastingMode.Off, receiveShadows = false };
            for (int s = 0; s < n; s += Batch) Graphics.RenderMeshInstanced(rp, blades, 0, m, Mathf.Min(Batch, n - s), s);
        }
    }
}
