// T-0033 (MOD-WLD-14 WaterSystem/WaterMaterial phần nạp; PSC-WLD-09; FR-WLD-18, 19). Đọc water/water.json + depth.r8
// của zone (bước water): lưới độ sâu (m) dùng lại HeightGrid để tra theo toạ độ, texture R8 cho shader, vật liệu nước
// theo tier gán cho lưới glb nằm dưới "…/water/". Nước sâu > deepM chặn người chơi (PlayerController, chưa bơi).
using System;
using UnityEngine;

namespace GameStudio
{
    public sealed class WaterZone
    {
        public HeightGrid Depth;   // giá trị = độ sâu (m), 0 ngoài nước
        public float DeepM = 1.2f;
        public int Bodies;

        /// <summary>water.json (water-zone/1) + depth.r8 (u8, 0,1 m/bậc, hàng theo z).</summary>
        public static WaterZone Parse(string json, byte[] r8)
        {
            var o = MiniJson.Obj(MiniJson.Parse(json)) ?? throw new FormatException("water.json không phải object");
            var g = MiniJson.Obj(o.TryGetValue("grid", out var gv) ? gv : null) ?? throw new FormatException("water.json thiếu grid");
            int w = (int)MiniJson.Num(g, "width"), h = (int)MiniJson.Num(g, "height");
            float cell = (float)MiniJson.Num(g, "cellM");
            var origin = MiniJson.Arr(g.TryGetValue("originLocal", out var ov) ? ov : null);
            if (origin == null || origin.Count != 2) throw new FormatException("water.json thiếu grid.originLocal");
            if (r8 == null || r8.Length != w * h) throw new FormatException($"depth.r8 dài {r8?.Length ?? 0}, cần {w * h}");
            var d = new float[w * h];
            for (int i = 0; i < d.Length; i++) d[i] = r8[i] * 0.1f;
            var bodies = MiniJson.Arr(o.TryGetValue("bodies", out var bv) ? bv : null);
            double deep = o.TryGetValue("deepM", out var dv) && dv is double dd ? dd : 1.2;
            return new WaterZone
            {
                Depth = new HeightGrid(w, h, cell, (float)(double)origin[0], (float)(double)origin[1], d),
                DeepM = (float)deep,
                Bodies = bodies?.Count ?? 0,
            };
        }

        /// <summary>Texture R8 tuyến tính cùng lưới (hàng 0 = z nhỏ nhất, như splat T-0029).</summary>
        public static Texture2D DepthTexture(byte[] r8, int w, int h)
        {
            var t = new Texture2D(w, h, TextureFormat.R8, false, true) { wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
            t.LoadRawTextureData(r8);
            t.Apply(false, true);
            return t;
        }

        /// <summary>Bản sao vật liệu nước cho zone: texture độ sâu, hình chữ nhật lưới, mức tier (Thấp 0, còn lại 1).</summary>
        public Material MakeMaterial(Material template, byte[] r8, Tier tier)
        {
            var m = new Material(template) { name = "Water" };
            m.SetTexture("_DepthTex", DepthTexture(r8, Depth.Width, Depth.Height));
            m.SetVector("_DepthRect", new Vector4(Depth.X0, Depth.Z0, Depth.X1 - Depth.X0, Depth.Z1 - Depth.Z0));
            m.SetFloat("_Quality", tier == Tier.Thap ? 0f : 1f);
            return m;
        }
    }
}
