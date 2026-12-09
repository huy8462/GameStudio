// T-0044, T-0045 (MOD-AST-10, MOD-WLD-11): vật liệu cho asset glb (turntable, bố trí): bản sao mẫu TreeBark/TreeLeaf (shader
// TreeWind, đã làm ấm, gió tắt khi _TreeHeight lớn) với màu, texture, độ nhám từ glTF; alphaMode MASK → mẫu cắt alpha.
using GLTFast;
using GLTFast.Logging;
using GLTFast.Materials;
using UnityEngine;

namespace GameStudio
{
    public sealed class PropMaterials : IMaterialGenerator
    {
        readonly Material opaque, cutout;
        public PropMaterials(Material opaque, Material cutout) { this.opaque = opaque; this.cutout = cutout; }
        public Material GetDefaultMaterial(bool pointsSupport = false) => opaque;
        public Material GenerateMaterial(GLTFast.Schema.MaterialBase m, IGltfReadable gltf, bool pointsSupport = false)
        {
            bool mask = m.GetAlphaMode() == GLTFast.Schema.MaterialBase.AlphaMode.Mask;
            var mat = new Material(mask ? cutout : opaque) { name = m.name };
            mat.SetFloat("_TreeHeight", 1000f); // dùng shader TreeWind (đã làm ấm), gió 0
            var pbr = m.PbrMetallicRoughness;
            if (pbr != null)
            {
                mat.SetColor("_BaseColor", pbr.BaseColor);
                mat.SetFloat("_Smoothness", 1f - Mathf.Clamp01(pbr.roughnessFactor));
                var ti = pbr.BaseColorTexture;
                if (ti != null && ti.index >= 0)
                {
                    var tex = gltf.GetTexture(ti.index);
                    // T-0061: ảnh bảng màu nhỏ (2ⁿ × 4) lấy mẫu Point, không trộn ô màu ở mip thấp (chum lúc cam lúc hồng).
                    if (tex != null && tex.height <= 8) tex = Palette(tex);
                    mat.SetTexture("_BaseMap", tex);
                }
            }
            return mat;
        }
        public void SetLogger(ICodeLogger logger) { }

        static readonly System.Collections.Generic.Dictionary<Texture2D, Texture2D> palettes = new System.Collections.Generic.Dictionary<Texture2D, Texture2D>();

        /// <summary>T-0061: bảng màu chỉ dùng mip 0. Ảnh glTF nạp trên Web có chuỗi mip chưa ghi dữ liệu (rác, đổi mỗi lần chạy:
        /// chum loang hồng/xanh) và WebGL bỏ qua mipMapBias, nên chép mip 0 sang texture không mip, lấy mẫu Point.</summary>
        static Texture2D Palette(Texture2D tex)
        {
            if (palettes.TryGetValue(tex, out var done)) return done;
            var dst = tex;
            if (tex.mipmapCount > 1)
            {
                try
                {
                    if (tex.isReadable)
                    {
                        dst = new Texture2D(tex.width, tex.height, TextureFormat.RGBA32, false, false);
                        dst.SetPixels32(tex.GetPixels32(0));
                        dst.Apply(false, true);
                    }
                    else if (SystemInfo.copyTextureSupport != UnityEngine.Rendering.CopyTextureSupport.None)
                    {
                        dst = new Texture2D(tex.width, tex.height, tex.graphicsFormat, UnityEngine.Experimental.Rendering.TextureCreationFlags.None);
                        Graphics.CopyTexture(tex, 0, 0, dst, 0, 0);
                    }
                }
                catch (System.Exception) { dst = tex; }
            }
            dst.filterMode = FilterMode.Point;
            dst.wrapMode = TextureWrapMode.Clamp;
            dst.name = tex.name + "-mip0";
            palettes[tex] = dst;
            return dst;
        }
    }
}