// T-0060 (FR-QA-08, NFR-QA-02, AC-04-07; MOD-QA-03 phía player, MOD-RTM-17). Bot playtest trong player: ?bot=<giây> bật,
// ?botseed=<n> seed, ?botgoals=x,z;x,z… kịch bản mục tiêu (hết thì đi ngẫu nhiên trong bao zone). Bước thời gian cố định
// (Time.captureDeltaTime = 1/20 s) và tắt vẽ camera nên kết quả chỉ phụ thuộc seed + dữ liệu, không phụ thuộc tốc độ máy.
// Bot đặt InputState.Move (theo hướng camera) tới mục tiêu; ghi: kẹt (lệnh đi mà dời < 0,5 m trong 5 s), rơi (thấp hơn mặt đất
// > 2 m), ra ngoài bao zone, xuyên vật thể (tâm người chơi nằm trong collider khác), quãng đường, số mục tiêu tới. Kết thúc:
// GsBridge.BotReport(JSON bot/1) → window.__GS_BOT__.
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using UnityEngine;
using UnityEngine.AI;

namespace GameStudio
{
    public sealed class BotSystem : SystemBase
    {
        public override string Id => "bot";
        public override int Order => GameStudio.Order.Input + 1;
        public const float StepS = 0.05f, StuckS = 5f, StuckM = 0.5f, ReachM = 1.5f, GoalTimeoutS = 60f, WanderM = 50f;

        EngineContext ctx;
        float duration, t0 = -1f, lastCheckT, goalT;
        Pcg32 rng;
        uint seed;
        readonly List<Vector2> script = new List<Vector2>();
        int scriptI, reached, targets, falls, outs, penetrations;
        Vector3 target, lastCheck, last;
        float distance;
        bool done, active;
        readonly StringBuilder stuck = new StringBuilder();
        int stuckN;
        readonly Collider[] hits = new Collider[8];
        Bounds area;
        // Đường NavMesh tới mục tiêu (họ nguoi): bot đi theo góc, không đâm thẳng vào nhà/hàng rào.
        readonly NavMeshPath path = new NavMeshPath();
        readonly Vector3[] corners = new Vector3[64];
        int cornerN, cornerI, routed, sampled, blocked;
        // T-0061: né cục bộ như người chơi: 1 s không tiến > 0,3 m (vướng thân cây, chum) → lệch ±70° trong 1,5 s.
        Vector3 lastSec;
        float lastSecT, detourUntil, detourSign = 1f;
        bool wasBlocked;
        string navNote = "";

        public override void Init(EngineContext c)
        {
            ctx = c;
            var q = GsBridge.Query();
            duration = NavSystem.QueryNum(q, "bot", 0f, 1f, 7200f);
            if (duration <= 0f) return;
            seed = (uint)NavSystem.QueryNum(q, "botseed", 1f, 0f, 1e9f);
            rng = new Pcg32(Pcg32.DeriveSeed("bot", seed));
            int i = q.IndexOf("botgoals=", System.StringComparison.Ordinal);
            if (i >= 0)
            {
                var s = q.Substring(i + 9);
                int amp = s.IndexOf('&');
                foreach (var pair in (amp >= 0 ? s.Substring(0, amp) : s).Split(';'))
                {
                    var xz = pair.Split(',');
                    if (xz.Length == 2 && float.TryParse(xz[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var x) && float.TryParse(xz[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var z))
                        script.Add(new Vector2(x, z));
                }
            }
            active = true;
            Time.captureDeltaTime = StepS;
        }

        public override void Tick(float dt, float t)
        {
            if (!active || done || !ctx.Playing || ctx.Player == null || ctx.Terrain == null) return;
            // Chờ NavMesh của zone dựng xong (thời gian thực khác nhau giữa các lần chạy; chờ để kết quả tất định).
            if (t0 < 0f && ctx.Nav != null && ctx.Manifest != null && !ctx.Nav.ZoneReady(ctx.Manifest.StartZone)) return;
            if (t0 < 0f)
            {
                t0 = t; last = lastCheck = ctx.Player.position; lastCheckT = t;
                TimeOfDaySystem.ResetCycle(); // T-0064: chu kỳ ngày đêm và động vật tất định theo bước bot
                AnimalSystem.Instance?.ResetForBot(t);
                if (ctx.Camera != null) ctx.Camera.enabled = false; // không cần hình: chạy nhanh
                var z = ctx.Manifest?.Zone(ctx.Manifest.StartZone);
                area = z != null ? new Bounds(new Vector3(z.Bounds.center.x, 0, z.Bounds.center.z), new Vector3(z.Bounds.size.x, 1e4f, z.Bounds.size.z)) : new Bounds(Vector3.zero, new Vector3(400, 1e4f, 400));
                NextGoal(t);
            }
            var p = ctx.Player.position;
            distance += new Vector2(p.x - last.x, p.z - last.z).magnitude;
            last = p;
            var to = target - p;
            to.y = 0;
            if (to.magnitude < ReachM) { reached++; NextGoal(t); to = target - p; to.y = 0; }
            if (cornerI < cornerN)
            {
                var c = corners[cornerI] - p;
                c.y = 0;
                if (c.magnitude < 0.6f && cornerI < cornerN - 1) cornerI++;
                to = corners[cornerI] - p;
                to.y = 0;
            }
            else if (t - goalT > GoalTimeoutS) NextGoal(t);
            // Lệnh đi theo hướng camera (PlayerController đi theo yaw camera).
            if (t - lastSecT >= 1f)
            {
                if (new Vector2(p.x - lastSec.x, p.z - lastSec.z).magnitude < 0.3f && t >= detourUntil) { detourUntil = t + 1.5f; detourSign = -detourSign; }
                lastSec = p; lastSecT = t;
            }
            if (t < detourUntil) to = Quaternion.Euler(0, 70f * detourSign, 0) * to;
            float yaw = PlayerSystem.Instance != null ? PlayerSystem.Instance.CameraYaw : 0f;
            var local = Quaternion.Euler(0, -yaw, 0) * to.normalized;
            ctx.Input.Clear();
            ctx.Input.Move = new Vector2(local.x, local.z);
            // Phát hiện.
            if (t - lastCheckT >= StuckS)
            {
                bool still = new Vector2(p.x - lastCheck.x, p.z - lastCheck.z).magnitude < StuckM;
                // Lần đầu không tiến: bị chắn (dốc, bờ nước, nhà) → đổi mục tiêu. Hai cửa sổ liền nhau vẫn đứng yên dù đã đổi
                // hướng: kẹt thật (nhân vật mắc kẹt, FR-QA-08).
                if (still && !wasBlocked) { blocked++; wasBlocked = true; NextGoal(t); }
                else if (!still) wasBlocked = false;
                else
                {
                    wasBlocked = false;
                    stuckN++;
                    if (stuck.Length > 0) stuck.Append(',');
                    stuck.Append("[").Append(F(t - t0)).Append(',').Append(F(p.x)).Append(',').Append(F(p.z)).Append(']');
                    NextGoal(t);
                }
                lastCheck = p; lastCheckT = t;
            }
            var g = ctx.Terrain.Find(p.x, p.z);
            if (g != null && p.y < g.HeightAt(p.x, p.z) - 2f) falls++;
            if (!area.Contains(new Vector3(p.x, 0, p.z))) outs++;
            int n = Physics.OverlapSphereNonAlloc(p + Vector3.up * 0.9f, 0.05f, hits, ~0, QueryTriggerInteraction.Ignore);
            for (int k = 0; k < n; k++) if (!hits[k].transform.IsChildOf(ctx.Player) && !(hits[k] is TerrainCollider) && !(hits[k] is MeshCollider)) { penetrations++; break; }
            if (t - t0 >= duration) Finish(t);
        }

        void NextGoal(float t)
        {
            goalT = t;
            targets++;
            if (scriptI < script.Count) { var s = script[scriptI++]; target = new Vector3(s.x, 0, s.y); Route(); return; }
            for (int k = 0; k < 16; k++)
            {
                var pp = ctx.Player.position;
                float x = Mathf.Clamp(pp.x + ((float)rng.Float() * 2f - 1f) * WanderM, area.min.x + 4f, area.max.x - 4f);
                float z = Mathf.Clamp(pp.z + ((float)rng.Float() * 2f - 1f) * WanderM, area.min.z + 4f, area.max.z - 4f);
                var w = ctx.Water?.Find(x, z);
                var g = ctx.Terrain.Find(x, z);
                bool deep = w != null && g != null && w.HeightAt(x, z) - g.HeightAt(x, z) > ctx.WaterDeepM;
                target = new Vector3(x, 0, z);
                if (!deep) break;
            }
            Route();
        }

        static string NavDbg(Vector3 p)
        {
            var tri = NavMesh.CalculateTriangulation();
            var bb = new Bounds(tri.vertices.Length > 0 ? tri.vertices[0] : Vector3.zero, Vector3.zero);
            foreach (var v in tri.vertices) bb.Encapsulate(v);
            bool any = NavMesh.SamplePosition(p, out var h, 50f, NavMesh.AllAreas);
            return tri.vertices.Length + " bb=" + bb.min + ".." + bb.max + " anyAgent50=" + any + (any ? " at=" + h.position : "");
        }

        void Route()
        {
            cornerN = cornerI = 0;
            var p = ctx.Player.position;
            var g = ctx.Terrain.Find(target.x, target.z);
            var tg = new Vector3(target.x, g != null ? g.HeightAt(target.x, target.z) : p.y, target.z);
            if (ctx.Nav != null && ctx.Nav.FindPath(p, tg, AgentType.Nguoi, path, true)) { cornerN = path.GetCornersNonAlloc(corners); routed++; }
            else if (ctx.Nav != null && navNote.Length == 0)
            {
                bool s = ctx.Nav.NearestValid(p, AgentType.Nguoi, out _, 4f);
                if (s) sampled++;
                navNote = "agent=" + ctx.Nav.Builder.AgentTypeId(AgentType.Nguoi) + " sample=" + s + " status=" + path.status + " ready=" + ctx.Nav.ZoneReady(ctx.Manifest.StartZone) + " verts=" + NavDbg(p) + " p=" + p + " jobs=" + (ctx.Nav.Builder.Active != null ? ctx.Nav.Builder.Active.Jobs : -1);
            }
        }

        static string F(float v) => v.ToString("0.0#", CultureInfo.InvariantCulture);

        void Finish(float t)
        {
            done = true;
            ctx.Input.Clear();
            Time.captureDeltaTime = 0f;
            if (ctx.Camera != null) ctx.Camera.enabled = true;
            var p = ctx.Player.position;
            var json = new StringBuilder("{\"schema\":\"bot/1\",\"seed\":").Append(seed).Append(",\"durationS\":").Append(F(t - t0))
                .Append(",\"stepS\":").Append(F(StepS)).Append(",\"targets\":").Append(targets).Append(",\"reached\":").Append(reached)
                .Append(",\"distanceM\":").Append(Mathf.RoundToInt(distance)).Append(",\"stuck\":[").Append(stuck).Append("],\"stuckCount\":").Append(stuckN).Append(",\"blocked\":").Append(blocked)
                .Append(",\"falls\":").Append(falls).Append(",\"outOfBounds\":").Append(outs).Append(",\"penetrations\":").Append(penetrations)
                .Append(",\"npcStuck\":").Append(NpcBrain.StuckCount).Append(",\"routed\":").Append(routed)
                .Append(",\"navSources\":").Append(ctx.Nav?.Builder.Active != null ? ctx.Nav.Builder.Active.Sources.Count : -1) // T-0065: so cặp lệch
                .Append(",\"navRebuilds\":").Append(ctx.Nav?.Builder.Active != null ? ctx.Nav.Builder.Active.Rebuilds : 0).Append(",\"navNote\":").Append(UiBridgeSystem.Q(navNote)).Append(",\"final\":[").Append(F(p.x)).Append(',').Append(F(p.z)).Append("]}");
            GsBridge.BotReport(json.ToString());
        }
    }
}
