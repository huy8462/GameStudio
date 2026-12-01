// T-0057 (FR-CHR-15, 16, 17, 18, 20, 21; FR-DLG-03; AC-05-05). Hành vi NPC theo lịch trình giờ trong game (TimeOfDaySystem.Hour):
// mục lịch đang hiệu lực (from ≤ giờ < to, qua nửa đêm khi from > to) chọn idle | wander | goto | patrol | follow; đi bằng
// đường NavMesh (NavMesh.CalculatePath, mảng góc dùng lại) khi ô đã dựng, không thì đi thẳng. Không tiến được > 5 s khi có đích
// → dịch về điểm NavMesh gần nhất + log `stuck` (bot playtest đọc). Người chơi < 4 m khi NPC đứng → quay người về phía người
// chơi (giới hạn ±70° quanh hướng đứng; mô hình chưa có xương đầu riêng). Câu bâng quơ: người chơi < 5 m, mỗi NPC ≤ 1 câu / 30 s.
using UnityEngine;
using UnityEngine.AI;

namespace GameStudio
{
    public static class NpcBrain
    {
        public const float LookM = 4f, LookMaxDeg = 70f, StuckS = 5f, StuckM = 0.5f, BarkM = 5f, BarkEveryS = 30f, FollowM = 2f;
        static readonly NavMeshPath path = new NavMeshPath();
        public static int StuckCount;

        public static ScheduleEntry Current(NpcInfo n, float hour)
        {
            foreach (var e in n.Schedule)
            {
                bool inside = e.From <= e.To ? hour >= e.From && hour < e.To : hour >= e.From || hour < e.To;
                if (inside) return e;
            }
            return null;
        }

        public static void Tick(Agent a, AnimalBrain.IWorld w, Vector3 player, float dt, float t, ILog log, NavService nav)
        {
            var e = Current(a.Npc, TimeOfDaySystem.Hour);
            var pos = a.T.position;
            var home = new Vector3(a.K.Home.x, 0, a.K.Home.y);
            Vector3? goal = null;
            float speed = a.K.Walk;
            switch (e?.Behavior ?? "idle")
            {
                case "goto": goal = e.HasTarget ? new Vector3(e.Target.x, 0, e.Target.y) : home; break;
                case "follow":
                    if ((player - pos).sqrMagnitude > FollowM * FollowM * 2f) { goal = player; if ((player - pos).sqrMagnitude > 64f) speed = a.K.Run; }
                    break;
                case "patrol":
                    if (e.Path.Count >= 2)
                    {
                        var p = e.Path[a.PathIdx % e.Path.Count];
                        goal = new Vector3(p.x, 0, p.y);
                        if (Flat(goal.Value - pos) < 0.5f) { a.PathIdx++; a.CornerN = 0; }
                    }
                    break;
                case "wander":
                    if (!a.Moving && t >= a.Until)
                    {
                        var c = e.HasTarget ? e.Target : a.K.Home;
                        float ang = (float)a.Rng.Float() * 6.2832f, r = Mathf.Sqrt((float)a.Rng.Float()) * e.Radius;
                        a.Target = new Vector3(c.x + Mathf.Cos(ang) * r, 0, c.y + Mathf.Sin(ang) * r);
                        a.Moving = true; a.Until = t + 20f; a.CornerN = 0;
                    }
                    if (a.Moving) goal = a.Target;
                    break;
            }
            if (goal.HasValue && Flat(goal.Value - pos) > 0.4f && !w.InWater(goal.Value))
            {
                Move(a, w, goal.Value, speed, dt, t, log, nav);
                return;
            }
            // Đứng: clip của mục lịch, nhìn người chơi khi gần.
            if (a.Moving) { a.Moving = false; a.Until = t + 2f + (float)a.Rng.Float() * 4f; a.CornerN = 0; }
            a.StuckSince = t;
            a.Play(e?.Clip != null && a.HasClip(e.Clip) ? e.Clip : "idle");
            if (a.Npc.LookAt && (player - pos).sqrMagnitude < LookM * LookM) LookAt(a, player, dt);
        }

        static float Flat(Vector3 d) { d.y = 0; return d.magnitude; }

        static void Move(Agent a, AnimalBrain.IWorld w, Vector3 goal, float speed, float dt, float t, ILog log, NavService nav)
        {
            var pos = a.T.position;
            // Đường NavMesh: tính lại khi đích đổi > 1 m hoặc đi hết góc.
            if (a.CornerN == 0 || (a.Corners[a.CornerN - 1] - goal).sqrMagnitude > 1f)
            {
                a.CornerN = 0; a.CornerI = 0;
                if (nav != null && nav.FindPath(pos, w.Ground(goal, "nguoi"), AgentType.Nguoi, path))
                    a.CornerN = path.GetCornersNonAlloc(a.Corners);
                if (a.CornerN == 0) { a.Corners[0] = goal; a.CornerN = 1; }
                a.LastPos = pos; a.StuckSince = t;
            }
            var c = a.Corners[Mathf.Min(a.CornerI, a.CornerN - 1)];
            if (a.StepTo(c, speed, dt, w) && a.CornerI < a.CornerN - 1) a.CornerI++;
            // Chống kẹt (FR-CHR-20).
            if ((a.T.position - a.LastPos).sqrMagnitude > StuckM * StuckM) { a.LastPos = a.T.position; a.StuckSince = t; }
            else if (t - a.StuckSince > StuckS)
            {
                StuckCount++;
                log?.Warn($"stuck npc={a.Npc.Id} at={pos.x:0.0},{pos.z:0.0}");
                if (nav != null && nav.NearestValid(pos, AgentType.Nguoi, out var q, 6f)) a.T.position = q;
                a.StuckSince = t; a.LastPos = a.T.position; a.CornerN = 0;
                a.Moving = false; a.Until = t + 3f;
            }
        }

        static void LookAt(Agent a, Vector3 player, float dt)
        {
            var d = player - a.T.position;
            d.y = 0;
            if (d.sqrMagnitude < 0.01f) return;
            float baseYaw = a.Npc.Yaw;
            float want = Mathf.Atan2(d.x, d.z) * Mathf.Rad2Deg;
            float delta = Mathf.Clamp(Mathf.DeltaAngle(baseYaw, want), -LookMaxDeg, LookMaxDeg);
            a.T.rotation = Quaternion.Slerp(a.T.rotation, Quaternion.Euler(0, baseYaw + delta, 0), Mathf.Clamp01(dt * 3f));
        }

        /// <summary>Câu bâng quơ của NPC (cây thoại của NPC, barks có điều kiện đúng), trả null khi chưa tới lượt.</summary>
        public static string Bark(Agent a, Vector3 player, float t, GameState s)
        {
            if (s == null || DialogueSystem.Instance == null || t - a.Npc.LastBark < BarkEveryS) return null;
            if ((player - a.T.position).sqrMagnitude > BarkM * BarkM) return null;
            DialogueSystem.Tree tree = null;
            foreach (var x in DialogueSystem.Instance.Trees.Values) if (x.Npc == a.Npc.Id) { tree = x; break; }
            if (tree == null || tree.Barks.Count == 0) return null;
            int n = 0;
            foreach (var b in tree.Barks) if (s.Check(b.cond)) n++;
            if (n == 0) return null;
            int pick = (int)a.Rng.Int(0, n - 1);
            foreach (var b in tree.Barks)
                if (s.Check(b.cond) && pick-- == 0) { a.Npc.LastBark = t; return a.Npc.Name + ": " + b.text; }
            return null;
        }
    }
}
