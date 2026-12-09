// T-0063 (FR-CHR-22, BR-59; MOD-CHR-05; PSC-CHR-15 phần runtime, bản LOD thấp): đám đông ở xa. Cá thể (trừ chim, cá) xa hơn
// NearM: tắt renderer skinning và Animation, vẽ bằng một lưới tĩnh đã nướng (dáng idle khung 0, không skinning) qua
// Graphics.RenderMeshInstanced, không đổ bóng; nhấp nhô nhẹ theo bước khi đang đi. Xa hơn FarFor(tier): không vẽ.
// Lệch PSC-CHR-15 (CR-11): chưa nướng clip vào texture (VAT, bước characters-bake); mô hình đám đông hiện ~200 tam giác.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace GameStudio
{
    public sealed class CrowdInstancing
    {
        public const float NearM = 40f;
        public static float FarFor(Tier tier) => tier switch { Tier.Thap => 80f, Tier.Vua => 120f, Tier.Cao => 160f, _ => 200f };

        sealed class Kind
        {
            public Mesh Mesh;
            public RenderParams Rp;
            public Matrix4x4[] M = new Matrix4x4[64];
            public int N;
        }

        readonly Dictionary<AgentKind, Kind> kinds = new Dictionary<AgentKind, Kind>();
        public int Drawn { get; private set; }

        public static bool Eligible(AgentKind k) => k.Family != "chim" && k.Family != "ca";

        /// <summary>Nướng lưới của mẫu (gọi một lần mỗi loài, ngay sau khi tạo mẫu). Lưới về hệ toạ độ gốc cá thể.</summary>
        public void Bake(AgentKind k, Transform agentRoot, Animation anim)
        {
            if (!Eligible(k) || kinds.ContainsKey(k)) return;
            var smr = agentRoot.GetComponentInChildren<SkinnedMeshRenderer>();
            if (smr == null || smr.sharedMesh == null) return;
            if (anim != null)
            {
                var clip = anim.GetClip("idle");
                if (clip == null) foreach (AnimationState s in anim) { clip = s.clip; break; }
                if (clip != null) clip.SampleAnimation(anim.gameObject, 0f);
            }
            var mesh = new Mesh { name = "crowd-" + k.Id };
            smr.BakeMesh(mesh, true); // đỉnh = TRS(vị trí, hướng, 1) của renderer ⋅ v, đã gồm tỉ lệ (cả lật X của glTFast)
            var rel = agentRoot.worldToLocalMatrix * Matrix4x4.TRS(smr.transform.position, smr.transform.rotation, Vector3.one);
            var v = mesh.vertices;
            for (int i = 0; i < v.Length; i++) v[i] = rel.MultiplyPoint3x4(v[i]);
            mesh.vertices = v;
            var ls = smr.transform.lossyScale;
            if (ls.x * ls.y * ls.z < 0f)
                for (int sm = 0; sm < mesh.subMeshCount; sm++)
                {
                    var t = mesh.GetTriangles(sm);
                    for (int i = 0; i < t.Length; i += 3) (t[i + 1], t[i + 2]) = (t[i + 2], t[i + 1]);
                    mesh.SetTriangles(t, sm);
                }
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            mesh.UploadMeshData(true);
            var mat = new Material(smr.sharedMaterial) { name = "crowd-" + k.Id, enableInstancing = true };
            kinds[k] = new Kind
            {
                Mesh = mesh,
                Rp = new RenderParams(mat) { shadowCastingMode = ShadowCastingMode.Off, receiveShadows = true, layer = smr.gameObject.layer },
            };
        }

        /// <summary>Gom cá thể dải xa trong khung này; gọi Draw() sau khi gom xong.</summary>
        public void Add(Agent a, float t)
        {
            if (!kinds.TryGetValue(a.K, out var k)) return;
            if (k.N == k.M.Length) System.Array.Resize(ref k.M, k.N * 2);
            var m = a.T.localToWorldMatrix;
            if (a.Moving) m = Matrix4x4.Translate(new Vector3(0, Mathf.Abs(Mathf.Sin(t * 7f + a.Index)) * 0.04f * a.K.Scale, 0)) * m;
            k.M[k.N++] = m;
        }

        public bool Has(AgentKind k) => kinds.ContainsKey(k);

        public void Draw()
        {
            Drawn = 0;
            foreach (var k in kinds.Values)
            {
                if (k.N == 0) continue;
                RenderStats.Note(k.Rp.material);
                Graphics.RenderMeshInstanced(k.Rp, k.Mesh, 0, k.M, k.N);
                Drawn += k.N;
                k.N = 0;
            }
        }
    }
}
