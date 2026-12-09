// T-0053 (MOD-WLD-15 Impostor; PSC-WLD-11; NFR-RTM-01; điều kiện G-E5). Impostor gộp sẵn: mỗi (lớp, loài, góc phần tư) một
// lưới tĩnh dựng một lần lúc nạp zone, mỗi cây 4 đỉnh cùng vị trí gốc; shader Impostor (nhánh TEXCOORD1.x > 0) tự quay quad
// về camera, chọn cột atlas và thu quad về một điểm khi cây gần hơn khoảng impostor (khi đó VegetationSystem vẽ LOD0/LOD1).
// Lý do: RenderMeshInstanced trên GLES/WebGL bị chia lô theo bộ đệm hằng (A56 ~128 instance mỗi lệnh vẽ) nên 3–5 nghìn
// impostor thành vài chục draw call; gộp sẵn còn ≤ 4 lệnh vẽ mỗi loài, không đổi theo thiết bị.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace GameStudio
{
    public static class ImpostorBatch
    {
        public sealed class Item
        {
            public Material Material;
            public Mesh Mesh;
            public int Trees;
        }

        /// <summary>Dựng lưới gộp; far = khoảng impostor hiệu lực của lớp (min(lớp, trần tier)).</summary>
        public static List<Item> Build(IReadOnlyList<VegLayer> layers, IReadOnlyDictionary<string, TreeModel> trees, Tier tier)
        {
            var items = new List<Item>();
            foreach (var l in layers)
            {
                if (l.Count == 0) continue;
                float far = Mathf.Min(l.ImpostorDistance, VegetationSystem.ImpostorMaxM(tier));
                float minX = float.MaxValue, maxX = float.MinValue, minZ = float.MaxValue, maxZ = float.MinValue;
                for (int i = 0; i < l.Count; i++)
                {
                    var p = l.Pos[i];
                    minX = Mathf.Min(minX, p.x); maxX = Mathf.Max(maxX, p.x);
                    minZ = Mathf.Min(minZ, p.z); maxZ = Mathf.Max(maxZ, p.z);
                }
                float cx = (minX + maxX) * 0.5f, cz = (minZ + maxZ) * 0.5f;
                for (int s = 0; s < l.Species.Length; s++)
                {
                    if (!trees.TryGetValue(l.Species[s], out var model) || model.Impostor == null) continue;
                    for (int q = 0; q < 4; q++)
                    {
                        var it = BuildOne(l, s, model, far, q, cx, cz);
                        if (it != null) items.Add(it);
                    }
                }
            }
            return items;
        }

        static Item BuildOne(VegLayer l, int species, TreeModel model, float far, int q, float cx, float cz)
        {
            var pos = new List<Vector3>();
            var uv = new List<Vector2>();
            var data = new List<Vector4>();
            var idx = new List<int>();
            var b = new Bounds();
            bool any = false;
            float maxSize = 0f;
            for (int i = 0; i < l.Count; i++)
            {
                if (l.SpeciesIdx[i] != species) continue;
                var p = l.Pos[i];
                if ((p.x >= cx ? 1 : 0) + (p.z >= cz ? 2 : 0) != q) continue;
                float size = l.Scale[i] * model.SpanM;
                float yaw = l.Yaw[i];
                var d = new Vector4(size, Mathf.Sin(yaw), Mathf.Cos(yaw), far);
                int v0 = pos.Count;
                for (int k = 0; k < 4; k++)
                {
                    pos.Add(p);
                    uv.Add(new Vector2(k & 1, k >> 1));
                    data.Add(d);
                }
                idx.Add(v0); idx.Add(v0 + 2); idx.Add(v0 + 1);
                idx.Add(v0 + 1); idx.Add(v0 + 2); idx.Add(v0 + 3);
                if (!any) { b = new Bounds(p, Vector3.zero); any = true; } else b.Encapsulate(p);
                maxSize = Mathf.Max(maxSize, size);
            }
            if (!any) return null;
            var mesh = new Mesh { name = $"impostor-batch:{model.Id}:{q}" };
            if (pos.Count > 65535) mesh.indexFormat = IndexFormat.UInt32;
            mesh.SetVertices(pos);
            mesh.SetUVs(0, uv);
            mesh.SetUVs(1, data);
            mesh.SetTriangles(idx, 0, false);
            b.Expand(new Vector3(maxSize * 2f, maxSize * 2f, maxSize * 2f));
            b.center += new Vector3(0, maxSize * 0.5f, 0);
            mesh.bounds = b;
            mesh.UploadMeshData(true);
            return new Item { Material = model.Impostor, Mesh = mesh, Trees = pos.Count / 4 };
        }

        public static void Draw(List<Item> items)
        {
            foreach (var it in items)
            {
                RenderStats.Note(it.Material);
                var rp = new RenderParams(it.Material)
                {
                    shadowCastingMode = ShadowCastingMode.Off,
                    receiveShadows = false,
                    worldBounds = it.Mesh.bounds,
                };
                Graphics.RenderMesh(rp, it.Mesh, 0, Matrix4x4.identity);
            }
        }
    }
}
