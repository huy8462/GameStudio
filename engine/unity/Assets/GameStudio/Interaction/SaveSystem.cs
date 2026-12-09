// T-0054 (FR-RTM-21; MOD-RTM-12 SaveStore; DTO-RTM-06; PSC-RTM-07). Lưu tiến trình cục bộ: IndexedDB `gs-save` (gs-save.jslib),
// khoá `<gameId>@<publishVersion>` (chưa xuất bản: 12 ký tự đầu dataHash); giá trị {v:1, pos, yaw, tod, flags, counters,
// quests, items, done} theo tên biến (đổi thứ tự biến không làm hỏng bản lưu). Lưu mỗi 60 s khi đang chơi và sau mỗi lần
// tương tác; nạp một lần khi vào DangChay. Tắt khi ?nosave=1, mode test/preview, ?view= (ảnh QA và bot phải lặp lại được).
// Không có IndexedDB (riêng tư) → không lưu, không lỗi. Không gửi lên máy chủ.
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using AOT;
using UnityEngine;

namespace GameStudio
{
    public sealed class SaveSystem : SystemBase
    {
        public override string Id => "save";
        public override int Order => GameStudio.Order.Interaction + 1;
        public const float EveryS = 60f;

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] static extern void GsSavePut(string key, string json);
        [DllImport("__Internal")] static extern void GsSaveLoad(string key, LoadCb cb);
#else
        static void GsSavePut(string key, string json) { }
        static void GsSaveLoad(string key, LoadCb cb) => cb("");
#endif
        delegate void LoadCb(string json);

        static string loaded;
        static bool loadDone;
        EngineContext ctx;
        string key;
        bool enabled, applied, dirty;
        float next;

        public static string KeyFor(Manifest m) =>
            m.GameId + "@" + (m.PublishVersion > 0 ? m.PublishVersion.ToString(CultureInfo.InvariantCulture)
                : (m.DataHash ?? "").Replace("sha256:", "").PadRight(12, '0').Substring(0, 12));

        public override void Init(EngineContext c)
        {
            ctx = c;
            enabled = c.Manifest != null && c.Mode == Mode.Play && !GsBridge.QueryHas("nosave=1") && !GsBridge.QueryHas("view=")
                && !GsBridge.QueryHas("perf=1");
            if (!enabled) return;
            key = KeyFor(c.Manifest);
            loadDone = false;
            GsSaveLoad(key, OnLoaded);
            InteractionSystem.OnDone += _ => dirty = true;
        }

        [MonoPInvokeCallback(typeof(LoadCb))]
        static void OnLoaded(string json) { loaded = json; loadDone = true; }

        public override void Tick(float dt, float t)
        {
            if (!enabled || !ctx.Playing || ctx.State == null || ctx.Player == null) return;
            if (!applied)
            {
                if (!loadDone) return;
                applied = true;
                if (!string.IsNullOrEmpty(loaded)) Restore(loaded);
                next = t + EveryS;
                return;
            }
            if (!dirty && t < next) return;
            dirty = false;
            next = t + EveryS;
            GsSavePut(key, Snapshot());
        }

        public string Snapshot()
        {
            var s = ctx.State;
            var sb = new StringBuilder(256);
            var p = ctx.Player.position;
            sb.Append("{\"v\":1,\"pos\":[").Append(N(p.x)).Append(',').Append(N(p.y)).Append(',').Append(N(p.z))
                .Append("],\"yaw\":").Append(N(ctx.Player.eulerAngles.y));
            var tod = TimeOfDaySystem.CurrentId;
            if (tod != null) sb.Append(",\"tod\":\"").Append(tod).Append('"');
            Map(sb, "flags", s.Flags, i => s.FlagV[i] ? "true" : "false");
            Map(sb, "counters", s.Counters, i => N(s.CounterV[i]));
            Map(sb, "quests", s.Quests, i => "\"" + GameState.QuestStates[s.QuestV[i]] + "\"");
            Map(sb, "items", s.Items, i => s.ItemV[i].ToString(CultureInfo.InvariantCulture));
            sb.Append(",\"done\":[");
            bool first = true;
            if (InteractionSystem.Instance != null)
                foreach (var pt in InteractionSystem.Instance.Points)
                    if (pt.Done) { if (!first) sb.Append(','); sb.Append('"').Append(pt.Id).Append('"'); first = false; }
            return sb.Append("]}").ToString();
        }

        static string N(double v) => v.ToString("0.###", CultureInfo.InvariantCulture);

        static void Map(StringBuilder sb, string name, List<string> keys, System.Func<int, string> val)
        {
            sb.Append(",\"").Append(name).Append("\":{");
            for (int i = 0; i < keys.Count; i++) sb.Append(i > 0 ? "," : "").Append('"').Append(keys[i]).Append("\":").Append(val(i));
            sb.Append('}');
        }

        public void Restore(string json)
        {
            var o = MiniJson.Obj(MiniJson.Parse(json));
            if (o == null || MiniJson.Num(o, "v", 0) != 1) return;
            var s = ctx.State;
            foreach (var kv in Obj(o, "flags")) { int i = s.Flags.IndexOf(kv.Key); if (i >= 0 && kv.Value is bool b) s.FlagV[i] = b; }
            foreach (var kv in Obj(o, "counters")) { int i = s.Counters.IndexOf(kv.Key); if (i >= 0 && kv.Value is double d) s.CounterV[i] = d; }
            foreach (var kv in Obj(o, "quests"))
            {
                int i = s.Quests.IndexOf(kv.Key), q = System.Array.IndexOf(GameState.QuestStates, kv.Value as string);
                if (i >= 0 && q >= 0) s.QuestV[i] = (byte)q;
            }
            foreach (var kv in Obj(o, "items")) { int i = s.Items.IndexOf(kv.Key); if (i >= 0 && kv.Value is double d) s.ItemV[i] = (int)d; }
            s.Touch(); // T-0065: trước đây không tăng Version → vật visibleIf (nơi trú) không hiện sau khi nạp bản lưu
            var done = MiniJson.Arr(o.TryGetValue("done", out var dv) ? dv : null);
            if (done != null && InteractionSystem.Instance != null)
                foreach (var pt in InteractionSystem.Instance.Points) if (done.Contains(pt.Id)) pt.Done = true;
            var pos = MiniJson.Arr(o.TryGetValue("pos", out var pv) ? pv : null);
            if (pos != null && pos.Count == 3 && PlayerSystem.Instance?.Controller != null)
                PlayerSystem.Instance.Controller.Teleport(new Vector3(F(pos[0]), F(pos[1]) + 0.05f, F(pos[2])), (float)MiniJson.Num(o, "yaw", 0));
            var tod = MiniJson.Str(o, "tod");
            if (tod != null) TimeOfDaySystem.Request(tod);
            ctx.Log.Info("đã nạp bản lưu " + key);
        }

        static float F(object v) => System.Convert.ToSingle(v, CultureInfo.InvariantCulture);

        static IEnumerable<KeyValuePair<string, object>> Obj(Dictionary<string, object> o, string k) =>
            MiniJson.Obj(o.TryGetValue(k, out var v) ? v : null) ?? new Dictionary<string, object>();
    }
}
