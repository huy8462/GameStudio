// T-0055 (FR-RTM-18, 22; MOD-RTM-10; SCR-RTM-02…05). Cầu giao diện: HUD, menu, cài đặt, credit vẽ bằng HTML trên trang
// (WebGLTemplates/GameStudio/gs-hud.js) thay UI Toolkit (CR-10: chữ tiếng Việt, cỡ ≥ 16 px CSS, không tốn draw call).
// Player gửi {t:'hud', action, quests, items} khi đổi (nhãn điểm tương tác hiện tại, GameState.Version) và {t:'info', text}
// khi show_info; trang gửi lại UiCommand: interact | volume:<0..1> | sens:<0,5..2> (T-0065: mode=test thêm setflag, navprobe: QaProbe).
using System.Globalization;
using System.Text;
using UnityEngine;

namespace GameStudio
{
    public sealed class UiBridgeSystem : SystemBase
    {
        public override string Id => "ui";
        public override int Order => GameStudio.Order.UiAudio - 1;

        EngineContext ctx;
        static EngineContext cur; // T-0065: lệnh kiểm QaProbe (mode=test)
        string lastAction = "\0";
        int lastVersion = -1;

        public override void Init(EngineContext c)
        {
            ctx = c;
            cur = c;
            InteractionSystem.OnInfo += text => GsBridge.Ui("{\"t\":\"info\",\"text\":" + Q(text) + "}");
        }

        public static void Command(string cmd)
        {
            if (string.IsNullOrEmpty(cmd)) return;
            int i = cmd.IndexOf(':');
            string k = i < 0 ? cmd : cmd.Substring(0, i);
            if (QaProbe.Try(cur, k, i < 0 ? "" : cmd.Substring(i + 1))) return;
            float v = i < 0 ? 0f : float.TryParse(cmd.Substring(i + 1), NumberStyles.Float, CultureInfo.InvariantCulture, out var f) ? f : 0f;
            switch (k)
            {
                case "interact": InteractionSystem.RequestInteract(); break;
                case "volume": AudioListener.volume = Mathf.Clamp01(v); break;
                case "sens": InputSystemGs.LookScale = Mathf.Clamp(v, 0.5f, 2f); break;
                case "dlg": DialogueSystem.Instance?.Choose(Mathf.RoundToInt(v)); break;
                case "dlgclose": DialogueSystem.Instance?.Close(); break;
            }
        }

        public override void Tick(float dt, float t)
        {
            var cur = InteractionSystem.Instance?.Current;
            string action = DialogueSystem.Instance != null && DialogueSystem.Instance.IsOpen ? null : cur?.Label;
            int ver = ctx.State?.Version ?? 0;
            if (action == lastAction && ver == lastVersion) return;
            lastAction = action;
            lastVersion = ver;
            GsBridge.Ui(Hud(action, ctx.State));
        }

        public static string Hud(string action, GameState s)
        {
            var sb = new StringBuilder("{\"t\":\"hud\",\"action\":");
            sb.Append(action == null ? "null" : Q(action)).Append(",\"quests\":[");
            if (s != null)
            {
                bool first = true;
                for (int i = 0; i < s.Quests.Count; i++)
                {
                    if (s.QuestV[i] == 0) continue;
                    sb.Append(first ? "" : ",").Append('[').Append(Q(s.Quests[i])).Append(',').Append(Q(GameState.QuestStates[s.QuestV[i]])).Append(']');
                    first = false;
                }
                sb.Append("],\"items\":[");
                first = true;
                for (int i = 0; i < s.Items.Count; i++)
                {
                    if (s.ItemV[i] == 0) continue;
                    sb.Append(first ? "" : ",").Append('[').Append(Q(s.Items[i])).Append(',').Append(s.ItemV[i]).Append(']');
                    first = false;
                }
            }
            else sb.Append("],\"items\":[");
            return sb.Append("]}").ToString();
        }

        public static string Q(string s)
        {
            var sb = new StringBuilder("\"");
            foreach (char ch in s ?? "")
            {
                if (ch == '"' || ch == '\\') sb.Append('\\').Append(ch);
                else if (ch < 0x20) sb.Append("\\u").Append(((int)ch).ToString("x4"));
                else sb.Append(ch);
            }
            return sb.Append('"').ToString();
        }
    }
}
