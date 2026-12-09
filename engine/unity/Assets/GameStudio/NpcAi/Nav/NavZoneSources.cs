// T-0061 (MOD-CHR-10, PSC-CHR-07; điều kiện G-E6: bot kẹt). Nguồn NavMesh của zone: mọi collider vật lý trong bao zone (địa hình
// LOD1 và collider đồ bố trí, nạp bất đồng bộ nên NavSystem chờ PendingLoads = 0), bỏ collider người chơi và thân cây động; thêm
// hộp NotWalkable trên vùng nước sâu hơn WaterDeepM (người chơi không lội qua được) để đường tìm được không băng qua sông/ao.
// Hộp nước gộp theo dải ô 4 m dọc trục x (ít nguồn).
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.AI;

namespace GameStudio
{
    public static class NavZoneSources
    {
        public const float WaterCellM = 4f;
        const int NotWalkable = 1;

        public static List<NavMeshBuildSource> Collect(LoadedZone z, EngineContext ctx)
        {
            var b = z.Bounds;
            var box = new Bounds(new Vector3(b.center.x, 0, b.center.z), new Vector3(b.size.x, 4000f, b.size.z));
            var all = new List<NavMeshBuildSource>();
            NavMeshBuilder.CollectSources(box, ~0, NavMeshCollectGeometry.PhysicsColliders, 0, new List<NavMeshBuildMarkup>(), all);
            var keep = new List<NavMeshBuildSource>(all.Count);
            foreach (var s in all)
            {
                var c = s.component;
                if (c != null && ctx.Player != null && c.transform.IsChildOf(ctx.Player)) continue;
                if (c != null && c.transform.parent != null && c.transform.parent.name == "tree-colliders") continue; // thân cây gần, dời liên tục
                keep.Add(s);
            }
            AddWater(keep, b, ctx);
            return keep;
        }

        /// <summary>T-0065: nguồn NavMesh của một BoxCollider/CapsuleCollider (như CollectSources PhysicsColliders), không cần
        /// truy vấn vật lý nên dùng được ngay khung collider vừa bật.</summary>
        public static bool FromCollider(Collider c, out NavMeshBuildSource s)
        {
            s = default;
            var m = c.transform.localToWorldMatrix;
            if (c is BoxCollider bc)
            {
                s = new NavMeshBuildSource { shape = NavMeshBuildSourceShape.Box, transform = m * Matrix4x4.Translate(bc.center), size = bc.size, component = c };
                return true;
            }
            if (c is CapsuleCollider cc)
            {
                // Capsule của NavMeshBuildSource dọc trục y; collider trục x/z xoay về y.
                var rot = cc.direction == 0 ? Quaternion.Euler(0, 0, 90f) : cc.direction == 2 ? Quaternion.Euler(90f, 0, 0) : Quaternion.identity;
                s = new NavMeshBuildSource
                {
                    shape = NavMeshBuildSourceShape.Capsule,
                    transform = m * Matrix4x4.TRS(cc.center, rot, Vector3.one),
                    size = new Vector3(cc.radius * 2f, cc.height, cc.radius * 2f),
                    component = c,
                };
                return true;
            }
            return false;
        }

        /// <summary>Hộp NotWalkable trên ô nước sâu (gộp dải theo x).</summary>
        public static int AddWater(List<NavMeshBuildSource> into, Bounds zone, EngineContext ctx)
        {
            if (ctx.Water == null || ctx.Terrain == null) return 0;
            int added = 0;
            for (float z = zone.min.z + WaterCellM * 0.5f; z < zone.max.z; z += WaterCellM)
            {
                float runStart = float.NaN, runTop = 0f;
                for (float x = zone.min.x + WaterCellM * 0.5f; x <= zone.max.x; x += WaterCellM)
                {
                    float top = 0f;
                    bool deep = x < zone.max.x && Deep(ctx, x, z, out top);
                    if (deep)
                    {
                        if (float.IsNaN(runStart)) { runStart = x - WaterCellM * 0.5f; runTop = top; }
                        else runTop = Mathf.Max(runTop, top);
                        continue;
                    }
                    if (float.IsNaN(runStart)) continue;
                    float x1 = x - WaterCellM * 0.5f;
                    into.Add(new NavMeshBuildSource
                    {
                        shape = NavMeshBuildSourceShape.ModifierBox,
                        transform = Matrix4x4.Translate(new Vector3((runStart + x1) * 0.5f, runTop - 2f, z)),
                        size = new Vector3(x1 - runStart, 6f, WaterCellM),
                        area = NotWalkable,
                    });
                    added++;
                    runStart = float.NaN;
                }
            }
            return added;
        }

        static bool Deep(EngineContext ctx, float x, float z, out float top)
        {
            top = 0f;
            var w = ctx.Water.Find(x, z);
            var g = ctx.Terrain.Find(x, z);
            if (w == null || g == null) return false;
            top = w.HeightAt(x, z);
            return top - g.HeightAt(x, z) > ctx.WaterDeepM;
        }
    }
}
