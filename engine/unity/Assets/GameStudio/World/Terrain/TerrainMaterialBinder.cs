// T-0029 (MOD-WLD-13 TerrainMaterial; DTO-WLD-03 layers.json; PSC-WLD-08; T-0026 tên texture trong gói).
// Từ layers.json của zone và texture lõi đã nạp, dựng bản sao vật liệu GameStudio/TerrainSplat cho zone:
// splat-0 (trọng số 4 lớp), baseColor + ORM của từng lớp, độ lặp (m), hình chữ nhật splat = bounds zone.
// Gán cho mọi MeshRenderer của zone. Thiếu splat hoặc vật liệu → trả false để ZoneStreamer dùng cách cũ.
using System;
using System.Collections.Generic;
using UnityEngine;

namespace GameStudio
{
    public static class TerrainMaterialBinder
    {
        public const int MaxLayers = 4;
        static readonly string[] LayerProp = { "_Layer0", "_Layer1", "_Layer2", "_Layer3" };
        static readonly string[] OrmProp = { "_Orm0", "_Orm1", "_Orm2", "_Orm3" };

        public struct Layer { public string Id, Material; public float Tiling; }

        /// <summary>Đọc lớp từ layers.json: id, material ("materials/dat-co"), tiling (m, mặc định 4).</summary>
        public static List<Layer> ParseLayers(string json)
        {
            var r = new List<Layer>();
            var doc = MiniJson.Obj(MiniJson.Parse(json));
            var arr = MiniJson.Arr(doc != null && doc.TryGetValue("layers", out var v) ? v : null);
            if (arr == null) return r;
            foreach (var it in arr)
            {
                var o = MiniJson.Obj(it);
                if (o == null) continue;
                double t = o.TryGetValue("tiling", out var tv) && tv is double d && d > 0 ? d : 4.0;
                r.Add(new Layer { Id = MiniJson.Str(o, "id"), Material = MiniJson.Str(o, "material"), Tiling = (float)t });
            }
            return r;
        }

        /// <summary>Id vật liệu từ thư mục "materials/dat-co" → "dat-co".</summary>
        public static string MaterialId(string dir) => string.IsNullOrEmpty(dir) ? null : dir.Substring(dir.LastIndexOf('/') + 1);

        /// <summary>Tìm texture đã nạp có đường dẫn kết thúc bằng suffix (vd "/core/dat-co-basecolor.ktx2").</summary>
        public static Texture2D Find(Dictionary<string, Texture2D> textures, string suffix)
        {
            foreach (var kv in textures) if (kv.Key.EndsWith(suffix, StringComparison.Ordinal)) return kv.Value;
            return null;
        }

        public static bool Apply(Material template, string zoneId, Bounds zoneBounds, List<Layer> layers,
            Dictionary<string, Texture2D> textures, Transform zoneRoot, ILog log)
        {
            if (template == null || layers.Count == 0) return false;
            var splat = Find(textures, $"/core/{zoneId}-splat-0.ktx2");
            if (splat == null) return false;
            splat.wrapMode = TextureWrapMode.Clamp;
            var m = new Material(template) { name = "TerrainSplat:" + zoneId };
            m.SetTexture("_Splat0", splat);
            var tiling = new Vector4(4, 4, 4, 4);
            int n = Mathf.Min(MaxLayers, layers.Count);
            for (int i = 0; i < n; i++)
            {
                var id = MaterialId(layers[i].Material);
                var bc = id != null ? Find(textures, $"/core/{id}-basecolor.ktx2") : null;
                var orm = id != null ? Find(textures, $"/core/{id}-orm.ktx2") : null;
                if (bc == null) log?.Warn($"zone {zoneId}: lớp {layers[i].Id} thiếu baseColor, để trắng");
                if (bc != null) { bc.wrapMode = TextureWrapMode.Repeat; m.SetTexture(LayerProp[i], bc); }
                if (orm != null) { orm.wrapMode = TextureWrapMode.Repeat; m.SetTexture(OrmProp[i], orm); }
                tiling[i] = layers[i].Tiling;
            }
            m.SetVector("_Tiling", tiling);
            var min = zoneBounds.min;
            m.SetVector("_SplatRect", new Vector4(min.x, min.z, zoneBounds.size.x, zoneBounds.size.z));
            foreach (var r in zoneRoot.GetComponentsInChildren<MeshRenderer>()) r.sharedMaterial = m;
            log?.Info($"zone {zoneId}: vật liệu splat {n} lớp");
            return true;
        }
    }
}
