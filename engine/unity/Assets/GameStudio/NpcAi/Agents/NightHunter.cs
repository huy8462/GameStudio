// T-0064 (FR-CHR-27 mở rộng, BR-63; game mẫu E7 "sinh vật nguy hiểm trong đêm"): tính cách san_dem. Ban ngày ẩn, đứng ở chỗ
// xuất hiện; ban đêm (giờ TimeOfDaySystem trong [fromHour, toHour)) hiện, lang thang, đuổi người chơi trong radiusM nếu người
// chơi không ở vùng an toàn (safe[]: tâm, bán kính, điều kiện biểu thức). Bắt được (≤ catchM): thông báo + effects (vd
// add_counter mau -1), nghỉ cooldownS; khi respawnIf đúng: người chơi về điểm xuất phát + respawnEffects. Không phải chiến
// đấu (features.combat tắt): không có đòn đánh, không máu của sinh vật.
using System.Collections.Generic;
using GameStudio.Expr;
using UnityEngine;

namespace GameStudio
{
    public sealed class NightChase
    {
        public float RadiusM = 18f, CatchM = 1.2f, CooldownS = 3f, FromHour = 19f, ToHour = 5f;
        public string Message = "Bị sinh vật đêm tấn công!", RespawnMessage;
        public readonly List<(string op, string target, double value, bool has)> Effects = new List<(string, string, double, bool)>(),
            RespawnEffects = new List<(string, string, double, bool)>();
        public readonly List<(Vector2 c, float r, string src)> Safe = new List<(Vector2, float, string)>();
        public CompiledExpr[] SafeCond;
        public string RespawnSrc;
        public CompiledExpr RespawnCond;
        public bool Compiled;

        public static NightChase Read(Dictionary<string, object> o)
        {
            if (o == null) return null;
            var n = new NightChase
            {
                RadiusM = (float)MiniJson.Num(o, "radiusM", 18), CatchM = (float)MiniJson.Num(o, "catchM", 1.2),
                CooldownS = (float)MiniJson.Num(o, "cooldownS", 3), FromHour = (float)MiniJson.Num(o, "fromHour", 19),
                ToHour = (float)MiniJson.Num(o, "toHour", 5), RespawnSrc = MiniJson.Str(o, "respawnIf"),
                RespawnMessage = MiniJson.Str(o, "respawnMessage"),
            };
            n.Message = MiniJson.Str(o, "message") ?? n.Message;
            ReadEffects(o, "effects", n.Effects);
            ReadEffects(o, "respawnEffects", n.RespawnEffects);
            foreach (var it in MiniJson.Arr(o.TryGetValue("safe", out var sv) ? sv : null) ?? new List<object>())
            {
                var s = MiniJson.Obj(it);
                var c = MiniJson.Arr(s != null && s.TryGetValue("center", out var cv) ? cv : null);
                if (c == null || c.Count < 2) continue;
                n.Safe.Add((new Vector2(System.Convert.ToSingle(c[0]), System.Convert.ToSingle(c[1])), (float)MiniJson.Num(s, "radiusM", 5), MiniJson.Str(s, "if")));
            }
            return n;
        }

        static void ReadEffects(Dictionary<string, object> o, string key, List<(string, string, double, bool)> into)
        {
            foreach (var it in MiniJson.Arr(o.TryGetValue(key, out var ev) ? ev : null) ?? new List<object>())
            {
                var e = MiniJson.Obj(it);
                if (e == null) continue;
                bool has = e.TryGetValue("value", out var vv) && vv != null;
                double val = !has ? 0 : vv is bool bv ? (bv ? 1 : 0) : System.Convert.ToDouble(vv, System.Globalization.CultureInfo.InvariantCulture);
                into.Add((MiniJson.Str(e, "op"), MiniJson.Str(e, "target"), val, has));
            }
        }

        public bool IsNight(float hour) => FromHour > ToHour ? hour >= FromHour || hour < ToHour : hour >= FromHour && hour < ToHour;
    }

    public static class NightHunter
    {
        static float cooldownUntil = -1e6f;
        public static void Reset() => cooldownUntil = -1e6f;

        /// <summary>Trả false khi ban ngày (agent ẩn, không chạy hành vi thường).</summary>
        public static bool Tick(Agent a, AnimalBrain.IWorld w, Vector3 player, float dt, float t, GameState st)
        {
            var n = a.K.Night;
            if (!n.Compiled && st != null)
            {
                n.Compiled = true;
                n.SafeCond = new CompiledExpr[n.Safe.Count];
                for (int i = 0; i < n.Safe.Count; i++) n.SafeCond[i] = st.Compile(n.Safe[i].src, "vùng an toàn " + a.K.Id, out _);
                n.RespawnCond = st.Compile(n.RespawnSrc, "respawnIf " + a.K.Id, out _);
            }
            bool night = n.IsNight(TimeOfDaySystem.Hour);
            a.Hidden = !night;
            if (!night) { a.Moving = false; return false; }
            var pos = a.T.position;
            if (!Safe(n, player, st) && (player - pos).sqrMagnitude < n.RadiusM * n.RadiusM)
            {
                a.Target = player; a.Moving = true; a.Speed = a.K.Run; a.Until = t + 1f; a.Chasing = true;
                if ((player - pos).sqrMagnitude < n.CatchM * n.CatchM && t >= cooldownUntil) Catch(n, st, t);
                return true;
            }
            if (a.Chasing) { a.Chasing = false; a.Moving = false; } // mất dấu: quay về lang thang
            return true;
        }

        static bool Safe(NightChase n, Vector3 p, GameState st)
        {
            for (int i = 0; i < n.Safe.Count; i++)
            {
                var (c, r, _) = n.Safe[i];
                if ((new Vector2(p.x, p.z) - c).sqrMagnitude < r * r && (st == null || st.Check(n.SafeCond?[i]))) return true;
            }
            return false;
        }

        static void Catch(NightChase n, GameState st, float t)
        {
            cooldownUntil = t + n.CooldownS;
            InteractionSystem.OnInfo?.Invoke(n.Message);
            if (st == null) return;
            foreach (var e in n.Effects) st.Apply(e.op, e.target, e.value, e.has);
            if (n.RespawnCond == null || !st.Check(n.RespawnCond)) return;
            foreach (var e in n.RespawnEffects) st.Apply(e.op, e.target, e.value, e.has);
            PlayerSystem.Instance?.Respawn();
            if (n.RespawnMessage != null) InteractionSystem.OnInfo?.Invoke(n.RespawnMessage);
        }
    }
}
