// T-0088 (MOD-RTM-16 phần W3; FR-WEB-16, 21, 22, FR-CHR-42; UIUX SCR-SCN-01, PSC-WEB-13): chế độ biên tập trong player khi
// Boot mode=preview. Bật: chặn input người chơi, camera bay tự do (WASD, Q/E, chuột phải xoay, Shift nhanh); chạm trái chọn đối
// tượng đặt tay/NPC/động vật (gs:pick), kéo gizmo di chuyển (bám đất, bám lưới), xoay, tỉ lệ (gs:gizmo, done khi nhả);
// công cụ points trả điểm mặt đất (gs:point, tuần tra/lịch NPC). Vòng đánh dấu thay viền (CR-15); hộp proxy cho vật chờ build.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.InputSystem;

namespace GameStudio
{
    public sealed class EditModeSystem : SystemBase
    {
        public override string Id => "editmode";
        public override int Order => GameStudio.Order.CameraPlayer + 5; // sau PlayerSystem: camera bay đè camera người chơi
        public static EditModeSystem Instance { get; private set; }

        public bool Active { get; private set; }
        public bool FreeCam { get; private set; } = true;
        public string Tool { get; private set; } = "select";
        public bool GroundSnap = true;
        public float Grid;

        EngineContext ctx;
        float yaw, pitch, nextGizmo;
        string dragId, highlightId;
        Vector2 dragStart;
        PlacementSystem.Editable dragFrom, dragNow;
        LineRenderer ring;
        readonly Dictionary<string, GameObject> proxies = new Dictionary<string, GameObject>();
        readonly List<PlacementSystem.Editable> editables = new List<PlacementSystem.Editable>();
        readonly List<(string id, Vector3 pos, bool npc)> agents = new List<(string, Vector3, bool)>();
        readonly List<Vector3> pts = new List<Vector3>();
        readonly List<float> radii = new List<float>();

        static PlacementSystem Placement => PlacementSystem.Instance;

        public override void Init(EngineContext c) { ctx = c; Instance = this; }

        public void SetActive(bool on)
        {
            Active = on;
            InputSystemGs.Blocked = on;
            ctx.CameraOverride = on && FreeCam;
            if (on && ctx.Camera != null)
            {
                var e = ctx.Camera.transform.eulerAngles;
                yaw = e.y; pitch = e.x > 180f ? e.x - 360f : e.x;
            }
            if (!on) { dragId = null; Highlight(null); }
        }

        public void SetCamera(string mode)
        {
            FreeCam = mode != "player";
            ctx.CameraOverride = Active && FreeCam;
        }

        public void SetTool(string tool, bool groundSnap, float grid)
        {
            Tool = string.IsNullOrEmpty(tool) ? "select" : tool;
            GroundSnap = groundSnap;
            Grid = Mathf.Max(0f, grid);
        }

        public override void Tick(float dt, float t)
        {
            if (!Active || ctx.Camera == null) return;
            if (FreeCam) Fly(dt);
            Pointer(t);
            if (ring != null && highlightId != null && Where(highlightId, out var p)) ring.transform.position = p + Vector3.up * 0.1f;
        }

        void Fly(float dt)
        {
            var kb = Keyboard.current;
            var ms = Mouse.current;
            var tr = ctx.Camera.transform;
            if (ms != null && ms.rightButton.isPressed)
            {
                var d = ms.delta.ReadValue();
                yaw += d.x * 0.15f;
                pitch = Mathf.Clamp(pitch - d.y * 0.15f, -89f, 89f);
            }
            tr.rotation = Quaternion.Euler(pitch, yaw, 0f);
            if (kb == null) return;
            var v = Vector3.zero;
            if (kb.wKey.isPressed) v += tr.forward;
            if (kb.sKey.isPressed) v -= tr.forward;
            if (kb.dKey.isPressed) v += tr.right;
            if (kb.aKey.isPressed) v -= tr.right;
            if (kb.eKey.isPressed) v += Vector3.up;
            if (kb.qKey.isPressed) v -= Vector3.up;
            float speed = kb.shiftKey.isPressed ? 40f : 10f;
            tr.position += v * speed * dt;
        }

        void Pointer(float t)
        {
            var ms = Mouse.current;
            if (ms == null || Tool == "none") return;
            var pos = ms.position.ReadValue();
            var ray = ctx.Camera.ScreenPointToRay(pos);
            if (ms.leftButton.wasPressedThisFrame)
            {
                if (Tool == "points") { EmitGround("point", ray, -1); return; }
                Pick(ray, pos);
            }
            if (dragId == null) return;
            if (ms.leftButton.isPressed)
            {
                dragNow = Drag(ray, pos);
                Placement?.SetInstance(dragId, dragNow.Pos, dragNow.YawDeg, dragNow.Scale);
                if (t >= nextGizmo) { nextGizmo = t + 0.1f; EmitGizmo(false); }
            }
            else { EmitGizmo(true); dragId = null; }
        }

        void Pick(Ray ray, Vector2 pos)
        {
            pts.Clear(); radii.Clear();
            Placement?.Editables(editables);
            foreach (var e in editables) { pts.Add(e.Pos + Vector3.up * e.Scale); radii.Add(1.5f * Mathf.Max(1f, e.Scale)); }
            AnimalSystem.Instance?.Pickables(agents);
            foreach (var a in agents) { pts.Add(a.pos + Vector3.up * 0.8f); radii.Add(1.2f); }
            int i = EditPicking.Nearest(ray, pts, radii);
            string id = null, kind = null, pointer = null;
            if (i >= 0 && i < editables.Count) { id = editables[i].Id; kind = "placed"; pointer = id; }
            else if (i >= editables.Count) { var a = agents[i - editables.Count]; id = a.id; kind = a.npc ? "npc" : "animal"; pointer = (a.npc ? "entities/npc/" : "entities/animals/") + a.id + ".json"; }
            GsBridge.Editor("pick", id == null ? "{\"objectId\":\"\",\"pointer\":\"\"}" : $"{{\"objectId\":{MiniJson.Quote(id)},\"pointer\":{MiniJson.Quote(pointer)},\"kind\":\"{kind}\"}}");
            Highlight(id);
            if (kind == "placed" && (Tool == "move" || Tool == "rotate" || Tool == "scale") && Placement.Find(id, out dragFrom))
            {
                dragId = id; dragStart = pos; dragNow = dragFrom;
            }
        }

        PlacementSystem.Editable Drag(Ray ray, Vector2 pos)
        {
            var e = dragFrom;
            var d = pos - dragStart;
            if (Tool == "move")
            {
                if (GroundSnap && EditPicking.Ground(ray, Height, out var hit)) e.Pos = EditPicking.Snap(hit, Grid);
                else if (!GroundSnap)
                {
                    var plane = new Plane(Vector3.up, dragFrom.Pos);
                    if (plane.Raycast(ray, out float s)) e.Pos = EditPicking.Snap(ray.GetPoint(s), Grid);
                }
                if (GroundSnap) e.Pos.y = HeightOr(e.Pos);
            }
            else if (Tool == "rotate") e.YawDeg = dragFrom.YawDeg + d.x * 0.5f;
            else if (Tool == "scale") e.Scale = Mathf.Clamp(dragFrom.Scale * (1f + d.y * 0.01f), 0.1f, 20f);
            return e;
        }

        void EmitGizmo(bool done)
        {
            var e = dragNow;
            string kind, value;
            if (Tool == "move") { kind = "position"; value = $"[{EditPicking.F(e.Pos.x)},{(GroundSnap ? "0" : EditPicking.F(e.Pos.y))},{EditPicking.F(e.Pos.z)}]"; }
            else if (Tool == "rotate") { kind = "rotation"; value = $"[{EditPicking.F(Mathf.Repeat(-e.YawDeg, 360f))},0,0]"; } // dữ liệu: yaw độ ngược chiều Unity
            else { kind = "scale"; var s = EditPicking.F(e.Scale); value = $"[{s},{s},{s}]"; }
            GsBridge.Editor("gizmo", $"{{\"pointer\":{MiniJson.Quote(dragId)},\"kind\":\"{kind}\",\"value\":{value},\"done\":{(done ? "true" : "false")}}}");
        }

        /// <summary>Điểm mặt đất dưới (fx, fy) phần khung (gs:ground, thả asset) hoặc dưới chuột (gs:point).</summary>
        public void PickGround(float fx, float fy, int req)
        {
            if (ctx.Camera == null) return;
            var sp = EditPicking.FromFraction(fx, fy, Screen.width, Screen.height);
            EmitGround("ground", ctx.Camera.ScreenPointToRay(sp), req);
        }

        void EmitGround(string kind, Ray ray, int req)
        {
            bool hit = EditPicking.Ground(ray, Height, out var p);
            if (hit) p = EditPicking.Snap(p, Grid);
            bool onNav = hit && ctx.Nav != null && ctx.Nav.NearestValid(p, AgentType.Nguoi, out _, 0.5f);
            GsBridge.Editor(kind, $"{{\"req\":{req},\"hit\":{(hit ? "true" : "false")},\"x\":{EditPicking.F(p.x)},\"y\":{EditPicking.F(p.y)},\"z\":{EditPicking.F(p.z)},\"onNav\":{(onNav ? "true" : "false")}}}");
        }

        float Height(float x, float z) => ctx.Terrain != null ? ctx.Terrain.HeightAt(x, z) : float.NaN;
        float HeightOr(Vector3 p) { float h = Height(p.x, p.z); return float.IsNaN(h) ? p.y : h; }

        bool Where(string id, out Vector3 p)
        {
            p = default;
            if (Placement != null && Placement.Find(id, out var e)) { p = e.Pos; return true; }
            if (InteractionSystem.Anchors.TryGetValue(id, out var tr) && tr != null) { p = tr.position; return true; }
            if (proxies.TryGetValue(id, out var go) && go != null) { p = go.transform.position; return true; }
            AnimalSystem.Instance?.Pickables(agents);
            foreach (var a in agents) if (a.id == id) { p = a.pos; return true; }
            return false;
        }

        /// <summary>Vòng đánh dấu quanh đối tượng (id rỗng tắt).</summary>
        public void Highlight(string id)
        {
            highlightId = string.IsNullOrEmpty(id) ? null : id;
            if (highlightId == null || !Where(highlightId, out var p)) { if (ring != null) ring.enabled = false; return; }
            if (ring == null) ring = MakeRing();
            if (ring == null) return;
            ring.enabled = true;
            ring.transform.position = p + Vector3.up * 0.1f;
        }

        static LineRenderer MakeRing()
        {
            var sh = Shader.Find("Universal Render Pipeline/Unlit");
            if (sh == null) return null; // shader bị lược khỏi bản build: bỏ vòng, trang vẫn tô chọn trong cây
            var go = new GameObject("edit-highlight");
            var lr = go.AddComponent<LineRenderer>();
            lr.useWorldSpace = false;
            lr.loop = true;
            lr.widthMultiplier = 0.12f;
            lr.material = new Material(sh) { color = new Color(1f, 0.75f, 0.1f) };
            lr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            const int n = 32;
            lr.positionCount = n;
            for (int i = 0; i < n; i++) { float a = i * Mathf.PI * 2f / n; lr.SetPosition(i, new Vector3(Mathf.Cos(a) * 1.6f, 0, Mathf.Sin(a) * 1.6f)); }
            return lr;
        }

        /// <summary>PSC-WEB-13: hộp proxy cho vật vừa thả, tới khi build xong (position theo dữ liệu: y tính từ mặt đất).</summary>
        public void ShowProxy(string id, Vector3 position)
        {
            if (string.IsNullOrEmpty(id)) return;
            if (!proxies.TryGetValue(id, out var go) || go == null)
            {
                go = GameObject.CreatePrimitive(PrimitiveType.Cube);
                go.name = "proxy-" + id;
                Object.Destroy(go.GetComponent<Collider>());
                if (ctx.TreeBarkMaterial != null) go.GetComponent<Renderer>().sharedMaterial = ctx.TreeBarkMaterial;
                proxies[id] = go;
            }
            var p = position;
            p.y += HeightOr(new Vector3(p.x, 0, p.z));
            go.transform.position = p + Vector3.up * 0.5f;
        }

        public override void Dispose()
        {
            foreach (var go in proxies.Values) if (go != null) Object.Destroy(go);
            proxies.Clear();
            if (ring != null) Object.Destroy(ring.gameObject);
            if (Instance == this) Instance = null;
        }
    }
}
