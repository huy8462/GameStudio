// T-0035 (MOD-WLD-15 InstancedSpecies, ImpostorMaterial; PSC-WLD-11): nạp cây (glb LOD0, LOD1 của tree_gen.py) và atlas
// impostor. Vật liệu glTF thay bằng bản sao mẫu của player (TreeBark/TreeLeaf: URP Lit, instancing, lá alpha clip) để đã
// làm ấm; texture lá lấy từ glb. Mesh lấy từ cảnh glTFast dựng ẩn (không vẽ cảnh đó, chỉ dùng mesh + vật liệu).
using System.Collections.Generic;
using System.Threading.Tasks;
using GLTFast;
using GLTFast.Logging;
using GLTFast.Materials;
using UnityEngine;
using UnityEngine.Networking;

namespace GameStudio
{
    /// <summary>Một mức LOD của cây: các phần (thân, lá) mỗi phần một mesh + vật liệu.</summary>
    public sealed class TreeLod
    {
        public readonly List<Mesh> Meshes = new List<Mesh>();
        public readonly List<Material> Materials = new List<Material>();
        /// <summary>T-0045: submesh theo từng phần (cây: luôn 0).</summary>
        public readonly List<int> SubMeshes = new List<int>();
        /// <summary>T-0064: biến đổi mesh → gốc glb (node của glb lượng tử hoá mang tỉ lệ + dời); thiếu = đơn vị.</summary>
        public readonly List<Matrix4x4> Local = new List<Matrix4x4>();
    }

    public sealed class TreeModel
    {
        public string Id;
        public TreeLod Lod0, Lod1;
        public Material Impostor;
        public float SpanM;
    }

    public static class TreeAssets
    {
        sealed class TreeMaterials : IMaterialGenerator
        {
            readonly Material bark, leaf;
            public TreeMaterials(Material bark, Material leaf) { this.bark = bark; this.leaf = leaf; }
            public Material GetDefaultMaterial(bool pointsSupport = false) => bark;
            public Material GenerateMaterial(GLTFast.Schema.MaterialBase m, IGltfReadable gltf, bool pointsSupport = false)
            {
                bool isLeaf = m.GetAlphaMode() == GLTFast.Schema.MaterialBase.AlphaMode.Mask;
                var mat = new Material(isLeaf ? leaf : bark) { name = (isLeaf ? "leaf:" : "bark:") + m.name };
                var pbr = m.PbrMetallicRoughness;
                if (pbr != null)
                {
                    mat.SetColor("_BaseColor", pbr.BaseColor);
                    var ti = pbr.BaseColorTexture;
                    if (ti != null && ti.index >= 0) mat.SetTexture("_BaseMap", gltf.GetTexture(ti.index));
                }
                return mat;
            }
            public void SetLogger(ICodeLogger logger) { }
        }

        static async Task<TreeLod> LoadLod(string url, Material bark, Material leaf, Transform hidden)
        {
            var import = new GltfImport(null, null, new TreeMaterials(bark, leaf));
            if (!await import.Load(url)) return null;
            var go = new GameObject(url);
            go.transform.SetParent(hidden, false);
            if (!await import.InstantiateSceneAsync(go.transform, 0)) return null;
            var lod = new TreeLod();
            foreach (var r in go.GetComponentsInChildren<MeshRenderer>())
            {
                var mf = r.GetComponent<MeshFilter>();
                if (mf == null || mf.sharedMesh == null) continue;
                lod.Meshes.Add(mf.sharedMesh);
                lod.Materials.Add(r.sharedMaterial);
            }
            return lod;
        }

        static async Task<Texture2D> LoadPng(string url)
        {
            using var req = UnityWebRequest.Get(url);
            await req.SendWebRequest();
            if (req.result != UnityWebRequest.Result.Success) return null;
            var t = new Texture2D(2, 2, TextureFormat.RGBA32, true) { wrapMode = TextureWrapMode.Clamp };
            return t.LoadImage(req.downloadHandler.data) ? t : null;
        }

        /// <summary>Nạp mọi cây của manifest; cây lỗi bị bỏ (cảnh báo), không chặn khởi động.</summary>
        public static async Task<Dictionary<string, TreeModel>> LoadAll(string manifestUrl, Manifest m, EngineContext ctx, Transform hidden)
        {
            var r = new Dictionary<string, TreeModel>();
            foreach (var t in m.Trees)
            {
                if (ctx.TreeBarkMaterial == null || ctx.TreeLeafMaterial == null) break;
                var lod0 = await LoadLod(AudioManifest.Resolve(manifestUrl, t.Lod0), ctx.TreeBarkMaterial, ctx.TreeLeafMaterial, hidden);
                var lod1 = await LoadLod(AudioManifest.Resolve(manifestUrl, t.Lod1), ctx.TreeBarkMaterial, ctx.TreeLeafMaterial, hidden);
                if (lod0 == null || lod1 == null) { ctx.Log.Warn("Không nạp được cây " + t.Id); continue; }
                Material imp = null;
                if (!string.IsNullOrEmpty(t.Impostor) && ctx.ImpostorMaterial != null)
                {
                    var tex = await LoadPng(AudioManifest.Resolve(manifestUrl, t.Impostor));
                    if (tex != null)
                    {
                        imp = new Material(ctx.ImpostorMaterial) { name = "impostor:" + t.Id };
                        imp.SetTexture("_BaseMap", tex);
                        imp.SetFloat("_Views", t.Views);
                    }
                }
                foreach (var lod in new[] { lod0, lod1 })
                    foreach (var mat in lod.Materials) mat.SetFloat("_TreeHeight", t.HeightM > 0 ? t.HeightM : 10f); // T-0036 gió
                r[t.Id] = new TreeModel { Id = t.Id, Lod0 = lod0, Lod1 = lod1, Impostor = imp, SpanM = t.SpanM > 0 ? t.SpanM : t.HeightM };
            }
            // T-0040: dấu mesh cây (chẩn đoán ảnh visual regression không lặp lại giữa các lần nạp).
            if (ctx.Perf != null)
            {
                var sb = new System.Text.StringBuilder("{");
                foreach (var kv in r)
                    foreach (var (name, lod) in new[] { ("lod0", kv.Value.Lod0), ("lod1", kv.Value.Lod1) })
                        for (int k = 0; k < lod.Meshes.Count; k++)
                        {
                            var v = lod.Meshes[k].vertices;
                            double s = 0;
                            for (int i = 0; i < v.Length; i++) s += v[i].x * 1.3 + v[i].y * 0.7 + v[i].z * 1.1 + i % 7;
                            if (sb.Length > 1) sb.Append(',');
                            sb.Append($"\"{kv.Key}/{name}/{k}/{lod.Materials[k].name.Split(':')[0]}\":\"{v.Length}:{s:F2}:{lod.Meshes[k].subMeshCount}\"");
                        }
                ctx.Perf.Extra["treeMeshes"] = sb.Append('}').ToString();
            }
            return r;
        }
    }
}
