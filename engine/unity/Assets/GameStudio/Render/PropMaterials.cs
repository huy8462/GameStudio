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
                if (ti != null && ti.index >= 0) mat.SetTexture("_BaseMap", gltf.GetTexture(ti.index));
            }
            return mat;
        }
        public void SetLogger(ICodeLogger logger) { }
    }
}