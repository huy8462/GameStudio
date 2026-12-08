// T-0058 (FR-CHR-26, 27, 31, 32, 33, 38; AC-05-03, 04, 06, 07). Hành vi động vật theo họ và tính cách, mọi lựa chọn ngẫu
// nhiên dùng Pcg32 riêng của cá thể (seed = hash(game, zone, loài, chỉ số)):
// - thú, gia cầm: nghỉ (clip nghỉ của họ) ↔ đi tới điểm trong vùng; `herd`: con đầu đàn (chỉ số 0) đi, con khác theo vị trí
//   quanh con đầu; than_thien lại gần người chơi (≤ 6 m) rồi đứng nhìn; nhut_nhat chạy khỏi fleeRadius; tho_o tránh đường
//   khi người chơi < 1,5 m rồi tiếp tục; gia cầm tán loạn (vỗ cánh) rồi tụ lại về nhà sau 3–6 s.
// - chim: đậu dưới đất (mổ/nghỉ); người chơi < fleeRadius (mặc định 8 m) → cả đàn bay theo boids (tách, căn, gắn kết, kéo
//   về nhà) 8–15 s rồi đáp xuống điểm mới.
// - cá: bơi giữa các điểm có độ sâu ≥ minDepth; mỗi bước giữ trong mask nước (bước ra ngoài → đổi đích); né khi người chơi
//   ở gần mép (< 4 m).
using UnityEngine;

namespace GameStudio
{
    public static class AnimalBrain
    {
        public const float FriendlyM = 6f, AvoidM = 1.5f, FishShyM = 4f, BirdFleeM = 8f;

        public interface IWorld
        {
            Vector3 Ground(Vector3 p, string family);
            bool InWater(Vector3 p);
            float Depth(Vector3 p);
            Vector3 RandomPoint(AgentKind k, Pcg32 rng);
        }

        public static void Tick(Agent a, IWorld w, Vector3 player, float dt, float t)
        {
            switch (a.K.Family)
            {
                case "chim": Bird(a, w, player, dt, t); return;
                case "ca": Fish(a, w, player, dt, t); return;
                default: Ground(a, w, player, dt, t); return;
            }
        }

        public static void Rest(Agent a, float t)
        {
            a.Moving = false;
            a.Until = t + 2f + (float)a.Rng.Float() * 5f;
            a.Play(a.K.Rest[(int)a.Rng.Int(0, a.K.Rest.Length - 1)]);
        }

        static void Ground(Agent a, IWorld w, Vector3 player, float dt, float t)
        {
            var pos = a.T.position;
            var k = a.K;
            float d2 = (player - pos).sqrMagnitude;
            // Tính cách (FR-CHR-27).
            if (k.Temperament == "nhut_nhat" && k.Flee > 0f && d2 < k.Flee * k.Flee && (!a.Moving || !a.Scared))
            {
                var away = pos - player;
                away.y = 0;
                // Gia cầm tán loạn: hướng chạy lệch ngẫu nhiên ±60°.
                float jitter = k.Family == "gia_cam" ? ((float)a.Rng.Float() - 0.5f) * 120f : 0f;
                a.Target = pos + Quaternion.Euler(0, jitter, 0) * away.normalized * k.Flee * 1.5f;
                a.Moving = true; a.Scared = true; a.Speed = k.Run;
                a.Until = t + 3f + (float)a.Rng.Float() * 3f;
            }
            else if (k.Temperament == "than_thien" && d2 < FriendlyM * FriendlyM)
            {
                if (d2 > 2.25f) { a.Target = player; a.Moving = true; a.Speed = k.Walk; a.Until = t + 5f; }
                else if (a.Moving) { Face(a, player, dt); Rest(a, t); }
            }
            else if (k.Temperament != "nhut_nhat" && k.Night == null && d2 < AvoidM * AvoidM && !a.Scared)
            {
                // tho_o: bước sang bên rồi làm tiếp.
                var side = Vector3.Cross(Vector3.up, (player - pos).normalized);
                a.Target = pos + side * 2f;
                a.Moving = true; a.Speed = k.Walk; a.Until = t + 2f;
            }
            if (!a.Moving)
            {
                if (t < a.Until) return;
                a.Target = k.Herd && a.Index > 0 && k.Members.Count > 0 ? FollowLeader(a) : w.RandomPoint(k, a.Rng);
                if (a.Scared && k.Family == "gia_cam") a.Target = new Vector3(k.Home.x, 0, k.Home.y); // tụ lại
                bool regroup = a.Scared && k.Family == "gia_cam";
                a.Moving = true; a.Speed = regroup ? (k.Walk + k.Run) * 0.5f : k.Walk; a.Until = t + 20f;
                a.Scared = false;
            }
            if (k.Herd && a.Index > 0 && !a.Scared && k.Members[0].Moving) a.Target = FollowLeader(a);
            if (t > a.Until) { Rest(a, t); return; }
            var to = a.Target - pos;
            to.y = 0;
            var next = pos + to.normalized * Mathf.Min(a.Speed * dt, to.magnitude);
            if (w.InWater(next)) { Rest(a, t); return; }
            if (a.StepTo(a.Target, a.Speed, dt, w))
                Rest(a, t);
            if (a.Scared && k.Family == "gia_cam" && a.HasClip("flap")) a.Play("flap");
        }

        static Vector3 FollowLeader(Agent a)
        {
            var lead = a.K.Members[0].T.position;
            float ang = a.Index * 2.39996f; // góc vàng: rải đều quanh con đầu
            float r = 1.6f + 0.6f * Mathf.Sqrt(a.Index);
            return lead + new Vector3(Mathf.Cos(ang), 0, Mathf.Sin(ang)) * r;
        }

        static void Face(Agent a, Vector3 p, float dt)
        {
            var d = p - a.T.position;
            d.y = 0;
            if (d.sqrMagnitude > 0.01f) a.T.rotation = Quaternion.Slerp(a.T.rotation, Quaternion.LookRotation(d), Mathf.Clamp01(dt * 4f));
        }

        static void Bird(Agent a, IWorld w, Vector3 player, float dt, float t)
        {
            var k = a.K;
            var pos = a.T.position;
            float flee = k.Flee > 0f ? k.Flee : BirdFleeM;
            if (!a.Flying)
            {
                if ((player - pos).sqrMagnitude < flee * flee)
                    foreach (var m in k.Members) { m.Flying = true; m.Until = t + 8f + (float)m.Rng.Float() * 7f; m.Vel = Vector3.up * 3f; }
                else
                {
                    if (t >= a.Until) Rest(a, t);
                    return;
                }
            }
            // Boids (FR-CHR-32): tách < 1,5 m, căn hướng và gắn kết với đàn, kéo về nhà ở độ cao 9–14 m.
            Vector3 sep = Vector3.zero, ali = Vector3.zero, coh = Vector3.zero;
            int n = 0;
            foreach (var m in k.Members)
            {
                if (m == a || !m.Flying) continue;
                var d = pos - m.T.position;
                float dd = d.sqrMagnitude;
                if (dd < 2.25f && dd > 1e-4f) sep += d / dd;
                ali += m.Vel; coh += m.T.position; n++;
            }
            var home = new Vector3(k.Home.x, w.Ground(new Vector3(k.Home.x, 0, k.Home.y), "chim").y + 11f, k.Home.y);
            var acc = sep * 2f + (home - pos) * 0.08f;
            if (n > 0) acc += (ali / n - a.Vel) * 0.5f + (coh / n - pos) * 0.15f;
            a.Vel = Vector3.ClampMagnitude(a.Vel + acc * dt, Mathf.Max(2f, k.Run));
            var next = pos + a.Vel * dt;
            if (t > a.Until)
            {
                // Đáp xuống: hạ dần về điểm mới trên mặt đất.
                if (a.Altitude <= 0f) a.Target = w.RandomPoint(k, a.Rng);
                a.Altitude = 1f;
                var g = w.Ground(a.Target, "thu4_nho");
                next = Vector3.MoveTowards(pos, g, k.Walk * 2.5f * dt);
                if ((next - g).sqrMagnitude < 0.04f) { a.Flying = false; a.Altitude = 0f; a.Vel = Vector3.zero; Rest(a, t); }
            }
            if (a.Vel.sqrMagnitude > 0.01f) a.T.SetPositionAndRotation(next, Quaternion.LookRotation(new Vector3(a.Vel.x, 0, a.Vel.z) + Vector3.forward * 1e-3f));
            else a.T.position = next;
            a.Play(a.Vel.y < -0.5f && a.HasClip("glide") ? "glide" : "fly");
        }

        static void Fish(Agent a, IWorld w, Vector3 player, float dt, float t)
        {
            var k = a.K;
            var pos = a.T.position;
            bool shy = (player - pos).sqrMagnitude < FishShyM * FishShyM;
            if (!a.Moving || t > a.Until || shy && !a.Scared)
            {
                a.Target = PickWater(a, w, shy ? pos + (pos - player).normalized * 5f : (Vector3?)null);
                a.Scared = shy; a.Moving = true; a.Until = t + 12f;
                a.Speed = shy ? k.Run : k.Walk;
            }
            var to = a.Target - pos;
            to.y = 0;
            if (to.sqrMagnitude < 0.09f) { a.Moving = false; return; }
            var next = pos + to.normalized * Mathf.Min(a.Speed * dt, to.magnitude);
            // Ràng buộc vị trí mỗi bước (AC-05-07): không ra khỏi nước đủ sâu.
            if (w.Depth(next) < k.MinDepth) { a.Moving = false; return; }
            a.T.SetPositionAndRotation(w.Ground(next, "ca"), Quaternion.Slerp(a.T.rotation, Quaternion.LookRotation(to.normalized), Mathf.Clamp01(dt * 4f)));
            a.Play("swim", a.Speed / Mathf.Max(0.05f, k.BaseWalk));
        }

        static Vector3 PickWater(Agent a, IWorld w, Vector3? around)
        {
            for (int i = 0; i < 12; i++)
            {
                Vector3 p;
                if (around.HasValue) p = around.Value + new Vector3(((float)a.Rng.Float() - 0.5f) * 4f, 0, ((float)a.Rng.Float() - 0.5f) * 4f);
                else p = w.RandomPoint(a.K, a.Rng);
                if (w.Depth(p) >= a.K.MinDepth) return p;
            }
            return a.T.position;
        }
    }
}
