// T-0045 (MOD-WLD-11 phần player, FR-WLD-25…27; PSC-WLD-12). Vẽ đối tượng bố trí của zone (placement/placement.json của bước
// placement): nạp glb mỗi asset một lần (glTFast, PropMaterials, cảnh ẩn chỉ lấy mesh), vẽ Graphics.RenderMeshInstanced theo
// (asset, mức): LOD0 < Lod0M (đổ bóng), xa hơn LOD1 (nếu có); phân loại lại 0,5 s hoặc khi camera nhảy. Collider đơn giản
// (collider.json: hộp hoặc viên nang) đặt một lần cho mọi đối tượng. Toạ độ dữ liệu: x đông, z bắc, yaw rad từ +x về +z;
// mesh glTFast đã lật X nên ma trận có S(−1, 1, 1) (shader TreeWind Cull Off).
// T-0064: đối tượng có visibleIf (biểu thức trạng thái game) chỉ vẽ và có va chạm khi đúng; đánh giá lại khi GameState đổi.
// T-0065 (điều kiện G-E7, PSC-CHR-07): đánh giá visibleIf ngay lúc nạp (trước PendingLoads = 0) để nguồn NavMesh tất định;
// hiện/ẩn sau đó báo NavService dựng lại các ô chạm (nơi trú dựng xong chặn đường thú và sinh vật đêm).
// T-0088 (MOD-RTM-16 phần W3): giữ id/yaw/tỉ lệ mỗi đối tượng để chế độ biên tập chọn và kéo (PlacementSystem.Edit.cs).
using System.Collections.Generic;
using System.Globalization;
using System.Threading.Tasks;
using GameStudio.Expr;
using GLTFast;
using UnityEngine;
using UnityEngine.Rendering;

namespace GameStudio
{
    public sealed partial class PlacementSystem : SystemBase
    {
        public override string Id => "placement";
        public override int Order => GameStudio.Order.Render - 1;
        public const float Lod0M = 40f, ClassifyS = 0.5f;
        const int Batch = 511;

        sealed class Kind
        {
            public string Ref;
            public TreeLod Lod0, Lod1;
            public readonly List<Matrix4x4> All = new List<Matrix4x4>();
            public readonly List<Vector3> Pos = new List<Vector3>();
            public readonly List<string> CondSrc = new List<string>();
            public readonly List<GameObject> Col = new List<GameObject>();
            public readonly List<string> Ids = new List<string>();
            public readonly List<float> YawDeg = new List<float>(), Scl = new List<float>();
            public CompiledExpr[] Cond;
            public bool[] Shown;
            public Matrix4x4[] Near = new Matrix4x4[16], Far = new Matrix4x4[16];
            public int NearN, FarN;
        }

        EngineContext ctx;
        readonly List<Kind> kinds = new List<Kind>();
        float nextClassify;
        int stateVersion = -1;
        Vector3 lastCam = new Vector3(float.MaxValue, 0, 0);
        Transform hidden;
        public int Objects { get; private set; }

        public override void Init(EngineContext c)
        {
            ctx = c;
            Instance = this; // T-0088
            var go = new GameObject("placement-src");
            go.SetActive(false);
            hidden = go.transform;
        }

        public override void OnZoneLoaded(LoadedZone z) => _ = Guarded(z.Id);

        async Task Guarded(string zone)
        {
            ctx.PendingLoads++;
            try { await Load(zone); }
            catch (System.Exception e) { ctx.Log.Warn($"{Id}: {e.Message}"); }
            finally { ctx.PendingLoads--; }
        }

        async Task Load(string zone)
        {
            var json = ctx.Zones?.Text($"zones/{zone}/placement/placement.json");
            if (json == null) return;
            var doc = MiniJson.Obj(MiniJson.Parse(json));
            var assets = MiniJson.Obj(doc != null && doc.TryGetValue("assets", out var av) ? av : null);
            var objs = MiniJson.Arr(doc != null && doc.TryGetValue("objects", out var ov) ? ov : null);
            if (assets == null || objs == null) return;
            var byRef = new Dictionary<string, Kind>();
            // Sửa lỗi A56 "table index is out of bounds" (G-W4, PSC-CHR-07): Kind chỉ vào `kinds` khi đã đủ đối tượng. Trước đây
            // Kind vào `kinds` ngay sau LOD rồi `await` LOD kế; Tick gọi Refresh giữa chừng tạo Cond rỗng (All.Count = 0), sau đó
            // đọc Cond[i] vượt mảng; WebGL không kiểm biên ngầm nên gọi delegate rác (call_indirect hỏng).
            var fresh = new List<Kind>();
            var keys = new List<string>(assets.Keys);
            keys.Sort(System.StringComparer.Ordinal);
            foreach (var key in keys)
            {
                var f = MiniJson.Obj(assets[key]);
                if (f == null) continue;
                var k = new Kind { Ref = key };
                k.Lod0 = await LoadLod(ctx.Zones.Url($"zones/{zone}/placement/{MiniJson.Str(f, "lod0")}"));
                var l1 = MiniJson.Str(f, "lod1");
                if (!string.IsNullOrEmpty(l1)) k.Lod1 = await LoadLod(ctx.Zones.Url($"zones/{zone}/placement/{l1}"));
                if (k.Lod0 == null) { ctx.Log.Warn("placement: không nạp được " + key); continue; }
                byRef[key] = k;
                fresh.Add(k);
                var col = MiniJson.Str(f, "collider");
                if (!string.IsNullOrEmpty(col)) colliderOf[key] = MiniJson.Obj(MiniJson.Parse(ctx.Zones.Text($"zones/{zone}/placement/{col}") ?? "{}"));
            }
            var root = new GameObject($"placement-{zone}").transform;
            foreach (var it in objs)
            {
                var o = MiniJson.Obj(it);
                if (o == null || !byRef.TryGetValue(MiniJson.Str(o, "asset"), out var k)) continue;
                var p = new Vector3((float)MiniJson.Num(o, "x"), (float)MiniJson.Num(o, "y"), (float)MiniJson.Num(o, "z"));
                float yawDeg = -(float)MiniJson.Num(o, "yaw") * Mathf.Rad2Deg;
                float s = (float)MiniJson.Num(o, "scale", 1);
                var rot = Quaternion.Euler(0, yawDeg, 0);
                k.All.Add(Matrix4x4.TRS(p, rot, new Vector3(-s, s, s)));
                k.Pos.Add(p);
                k.CondSrc.Add(MiniJson.Str(o, "visibleIf"));
                k.Col.Add(AddCollider(root, k.Ref, p, rot, s));
                k.Ids.Add(MiniJson.Str(o, "id"));
                k.YawDeg.Add(yawDeg);
                k.Scl.Add(s);
                Objects++;
            }
            kinds.AddRange(fresh);
            nextClassify = 0;
            stateVersion = -1; // đánh giá visibleIf cho đối tượng mới nạp
            Refresh(false); // T-0065: collider đúng trạng thái trước khi NavSystem thu nguồn (trước đây đua với khung đầu)
            ctx.Perf?.Extra.Add("placement", $"{{\"zone\":\"{zone}\",\"objects\":{Objects},\"assets\":{kinds.Count}}}");
        }

        readonly Dictionary<string, Dictionary<string, object>> colliderOf = new Dictionary<string, Dictionary<string, object>>();

        GameObject AddCollider(Transform root, string key, Vector3 p, Quaternion rot, float s)
        {
            if (!colliderOf.TryGetValue(key, out var c) || c == null) return null;
            var go = new GameObject(key);
            go.transform.SetParent(root, false);
            go.transform.SetPositionAndRotation(p, rot);
            var center = V3(c, "center") * s;
            if (MiniJson.Str(c, "shape") == "capsule")
            {
                var cc = go.AddComponent<CapsuleCollider>();
                cc.center = center;
                cc.radius = (float)MiniJson.Num(c, "radius") * s;
                cc.height = (float)MiniJson.Num(c, "height") * s;
                var ax = MiniJson.Str(c, "axis");
                cc.direction = ax == "x" ? 0 : ax == "z" ? 2 : 1;
            }
            else
            {
                var bc = go.AddComponent<BoxCollider>();
                bc.center = center;
                bc.size = V3(c, "size") * s;
            }
            return go;
        }

        /// <summary>T-0064: biên dịch visibleIf một lần, đánh giá lại khi GameState.Version đổi; bật/tắt collider theo.
        /// T-0065: nav = true thì báo NavMesh dựng lại vùng collider vừa hiện/ẩn.</summary>
        void Refresh(bool nav)
        {
            var st = ctx.State;
            if (st == null || st.Version == stateVersion) return;
            stateVersion = st.Version;
            foreach (var k in kinds)
            {
                int n = k.All.Count;
                if (k.Cond == null || k.Cond.Length != n)
                {
                    // Giữ phần đã biên dịch; phần mới (đối tượng thêm sau, vd PlacementSystem.Edit) biên dịch thêm.
                    int old = k.Cond?.Length ?? 0;
                    System.Array.Resize(ref k.Cond, n);
                    System.Array.Resize(ref k.Shown, n);
                    for (int i = old; i < n; i++)
                    {
                        k.Shown[i] = true;
                        if (!string.IsNullOrEmpty(k.CondSrc[i])) k.Cond[i] = st.Compile(k.CondSrc[i], "bố trí " + k.Ref, out _);
                    }
                }
                for (int i = 0; i < n; i++)
                {
                    if (k.Cond[i] == null) continue;
                    bool on = st.Check(k.Cond[i]);
                    if (on == k.Shown[i]) continue;
                    k.Shown[i] = on;
                    var col = k.Col[i];
                    if (col != null)
                    {
                        if (on) col.SetActive(true);
                        if (nav) ctx.Nav?.ColliderToggled(col, on);
                        if (!on) col.SetActive(false);
                    }
                    nextClassify = 0f;
                }
            }
        }

        static Vector3 V3(Dictionary<string, object> o, string key)
        {
            var a = MiniJson.Arr(o.TryGetValue(key, out var v) ? v : null);
            if (a == null || a.Count < 3) return Vector3.zero;
            return new Vector3(System.Convert.ToSingle(a[0], CultureInfo.InvariantCulture), System.Convert.ToSingle(a[1], CultureInfo.InvariantCulture), System.Convert.ToSingle(a[2], CultureInfo.InvariantCulture));
        }

        async Task<TreeLod> LoadLod(string url)
        {
            var import = new GltfImport(null, null, new PropMaterials(ctx.TreeBarkMaterial, ctx.TreeLeafMaterial));
            if (!await import.Load(url)) return null;
            var go = new GameObject(url);
            go.transform.SetParent(hidden, false);
            if (!await import.InstantiateMainSceneAsync(go.transform)) return null;
            var lod = new TreeLod();
            foreach (var r in go.GetComponentsInChildren<MeshRenderer>(true))
            {
                var mf = r.GetComponent<MeshFilter>();
                if (mf == null || mf.sharedMesh == null) continue;
                var mats = r.sharedMaterials;
                // T-0064: glb lượng tử hoá (KHR_mesh_quantization) đặt tỉ lệ + dời trên node; vẽ instanced phải nhân vào,
                // nếu không vật bị co về hộp ~1 m (trước chỉ lộ ở vật lớn: cửa hang, tàn tích của game mẫu).
                var local = go.transform.worldToLocalMatrix * r.transform.localToWorldMatrix;
                for (int sm = 0; sm < mf.sharedMesh.subMeshCount && sm < mats.Length; sm++)
                {
                    lod.Local.Add(local);
                    lod.Meshes.Add(mf.sharedMesh);
                    lod.Materials.Add(mats[sm]);
                    lod.SubMeshes.Add(sm);
                }
            }
            return lod;
        }

        public override void Tick(float dt, float t)
        {
            if (kinds.Count == 0 || ctx.Camera == null) return;
            var cam = ctx.Camera.transform.position;
            Refresh(true);
            if (t >= nextClassify || (cam - lastCam).sqrMagnitude > 4f)
            {
                lastCam = cam;
                nextClassify = t + ClassifyS;
                foreach (var k in kinds)
                {
                    k.NearN = k.FarN = 0;
                    for (int i = 0; i < k.All.Count; i++)
                    {
                        if (k.Shown != null && !k.Shown[i]) continue;
                        bool near = k.Lod1 == null || (k.Pos[i] - cam).sqrMagnitude < Lod0M * Lod0M;
                        if (near) Push(ref k.Near, ref k.NearN, k.All[i]); else Push(ref k.Far, ref k.FarN, k.All[i]);
                    }
                }
            }
            foreach (var k in kinds)
            {
                Draw(k.Lod0, k.Near, k.NearN, ShadowCastingMode.On);
                if (k.Lod1 != null) Draw(k.Lod1, k.Far, k.FarN, ShadowCastingMode.Off);
            }
        }

        static void Push(ref Matrix4x4[] a, ref int n, Matrix4x4 m)
        {
            if (n == a.Length) System.Array.Resize(ref a, a.Length * 2); // chỉ khi tăng số đối tượng, không mỗi khung
            a[n++] = m;
        }

        static Matrix4x4[] scratch = new Matrix4x4[Batch];

        static void Draw(TreeLod lod, Matrix4x4[] m, int n, ShadowCastingMode shadows)
        {
            if (n == 0) return;
            for (int k = 0; k < lod.Meshes.Count; k++)
            {
                RenderStats.Note(lod.Materials[k]);
                var rp = new RenderParams(lod.Materials[k]) { shadowCastingMode = shadows, receiveShadows = true };
                int sub = k < lod.SubMeshes.Count ? lod.SubMeshes[k] : 0;
                var local = k < lod.Local.Count ? lod.Local[k] : Matrix4x4.identity;
                if (local.isIdentity)
                {
                    for (int s = 0; s < n; s += Batch) Graphics.RenderMeshInstanced(rp, lod.Meshes[k], sub, m, Mathf.Min(Batch, n - s), s);
                    continue;
                }
                for (int s = 0; s < n; s += Batch)
                {
                    int c = Mathf.Min(Batch, n - s);
                    for (int i = 0; i < c; i++) scratch[i] = m[s + i] * local;
                    Graphics.RenderMeshInstanced(rp, lod.Meshes[k], sub, scratch, c, 0);
                }
            }
        }
    }
}
