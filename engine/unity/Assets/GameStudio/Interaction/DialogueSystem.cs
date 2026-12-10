// T-0056 (FR-DLG-01, 02, 04; MOD-DLG-01, 02; IF-DLG-01; ADR-035 chỉ kịch bản tĩnh). Chạy cây thoại từ manifest.runtime.dialogues
// (đã qua bước dialogue.check): mở bằng điểm tương tác start_dialogue hoặc NPC (Open(id)); chọn nút bắt đầu có điều kiện đúng,
// ưu tiên cao nhất (cùng ưu tiên: thứ tự khai báo); mỗi nút gửi {t:'dlg', speaker, text, choices[]} cho khung thoại HTML
// (gs-hud.js, SCR-DLG-02), chỉ các lựa chọn có điều kiện đúng (tối đa 4); trang gửi lại 'dlg:<i>' (i = -1: tiếp) hoặc
// 'dlgclose'. Hiệu ứng `do` của nút và lựa chọn áp lên GameState; fire_event phát lên EventBus. Khi mở: khoá di chuyển.
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using GameStudio.Expr;

namespace GameStudio
{
    public sealed class DialogueSystem : SystemBase
    {
        public override string Id => "dialogue";
        public override int Order => GameStudio.Order.Interaction + 2;

        internal sealed class Act { public string Op, Target; public double Value; public bool Has; }
        internal sealed class Choice { public string Text, Next; public CompiledExpr If; public readonly List<Act> Do = new List<Act>(); }
        internal sealed class Node { public string Speaker, Text, Next; public readonly List<Act> Do = new List<Act>(); public readonly List<Choice> Choices = new List<Choice>(); }
        internal sealed class Start { public string Node; public CompiledExpr If; public int Priority; }
        public sealed class Tree
        {
            public string Id, Npc;
            internal readonly List<Start> Starts = new List<Start>();
            internal readonly Dictionary<string, Node> Nodes = new Dictionary<string, Node>();
            public readonly List<(string text, CompiledExpr cond)> Barks = new List<(string, CompiledExpr)>();
        }

        public static DialogueSystem Instance { get; private set; }
        public readonly Dictionary<string, Tree> Trees = new Dictionary<string, Tree>();
        EngineContext ctx;
        Tree open;
        Node node;
        readonly List<Choice> visible = new List<Choice>(4);
        public bool IsOpen => open != null;
        public string NodeText => node?.Text;

        public override void Init(EngineContext c)
        {
            ctx = c;
            Instance = this;
            InteractionSystem.OnDialogue += id => Open(id);
        }

        public override void OnZoneLoaded(LoadedZone z) { if (Trees.Count == 0) Load(); }

        /// <summary>Đọc cây thoại (gọi khi GameState đã có: biểu thức biên dịch theo spec của nó).</summary>
        public void Load()
        {
            if (ctx.State == null) return;
            var rt = ctx.Manifest?.Runtime;
            var arr = MiniJson.Arr(rt != null && rt.TryGetValue("dialogues", out var v) ? v : null);
            if (arr == null) return;
            foreach (var it in arr) LoadTree(MiniJson.Obj(it));
        }

        /// <summary>T-0088 (FR-WEB-17, IF-RTM-04): đọc (hoặc thay khi áp nóng) một cây thoại từ đối tượng JSON.</summary>
        public bool LoadTree(Dictionary<string, object> o)
        {
            {
                if (o == null || ctx.State == null || MiniJson.Str(o, "id") == null) return false;
                var t = new Tree { Id = MiniJson.Str(o, "id"), Npc = MiniJson.Str(o, "npc") };
                foreach (var s in MiniJson.Arr(o.TryGetValue("start", out var sv) ? sv : null) ?? new List<object>())
                {
                    var so = MiniJson.Obj(s);
                    t.Starts.Add(new Start { Node = MiniJson.Str(so, "node"), If = Cond(so, t.Id), Priority = (int)MiniJson.Num(so, "priority", 0) });
                }
                var nodes = MiniJson.Obj(o.TryGetValue("nodes", out var nv) ? nv : null);
                if (nodes != null)
                    foreach (var kv in nodes)
                    {
                        var no = MiniJson.Obj(kv.Value);
                        var n = new Node { Speaker = MiniJson.Str(no, "speaker"), Text = MiniJson.Str(no, "text"), Next = MiniJson.Str(no, "next") };
                        Acts(no, n.Do);
                        foreach (var ch in MiniJson.Arr(no.TryGetValue("choices", out var cv) ? cv : null) ?? new List<object>())
                        {
                            var co = MiniJson.Obj(ch);
                            var c = new Choice { Text = MiniJson.Str(co, "text"), Next = MiniJson.Str(co, "next"), If = Cond(co, t.Id) };
                            Acts(co, c.Do);
                            n.Choices.Add(c);
                        }
                        t.Nodes[kv.Key] = n;
                    }
                foreach (var b in MiniJson.Arr(o.TryGetValue("barks", out var bv) ? bv : null) ?? new List<object>())
                {
                    var bo = MiniJson.Obj(b);
                    t.Barks.Add((MiniJson.Str(bo, "text"), Cond(bo, t.Id)));
                }
                Trees[t.Id] = t;
                return true;
            }
        }

        CompiledExpr Cond(Dictionary<string, object> o, string tree) => ctx.State.Compile(MiniJson.Str(o, "if"), "hội thoại " + tree, out _);

        static void Acts(Dictionary<string, object> o, List<Act> into)
        {
            foreach (var x in MiniJson.Arr(o != null && o.TryGetValue("do", out var dv) ? dv : null) ?? new List<object>())
            {
                var a = MiniJson.Obj(x);
                if (a == null) continue;
                bool has = a.TryGetValue("value", out var vv) && vv != null;
                into.Add(new Act
                {
                    Op = MiniJson.Str(a, "op"), Target = MiniJson.Str(a, "target"), Has = has,
                    Value = !has ? 0 : vv is bool bb ? (bb ? 1 : 0) : System.Convert.ToDouble(vv, CultureInfo.InvariantCulture),
                });
            }
        }

        /// <summary>Mở cây thoại theo id (hoặc cây đầu tiên của NPC có id đó). Trả false khi không có nút bắt đầu nào đúng.</summary>
        public bool Open(string id)
        {
            if (Trees.Count == 0) Load();
            if (!Trees.TryGetValue(id ?? "", out var t)) { foreach (var x in Trees.Values) if (x.Npc == id) { t = x; break; } }
            if (t == null) { ctx.Log.Warn("không có cây thoại " + id); return false; }
            Start best = null;
            foreach (var s in t.Starts)
                if (ctx.State.Check(s.If) && (best == null || s.Priority > best.Priority)) best = s;
            if (best == null || !t.Nodes.ContainsKey(best.Node)) return false;
            open = t;
            InputSystemGs.Blocked = true;
            Enter(best.Node);
            return true;
        }

        void Enter(string id)
        {
            if (id == null || id == "end" || !open.Nodes.TryGetValue(id, out node)) { Close(); return; }
            Apply(node.Do);
            visible.Clear();
            foreach (var c in node.Choices) if (visible.Count < 4 && ctx.State.Check(c.If)) visible.Add(c);
            var sb = new StringBuilder("{\"t\":\"dlg\",\"speaker\":").Append(UiBridgeSystem.Q(node.Speaker)).Append(",\"text\":")
                .Append(UiBridgeSystem.Q(node.Text)).Append(",\"choices\":[");
            for (int i = 0; i < visible.Count; i++) sb.Append(i > 0 ? "," : "").Append(UiBridgeSystem.Q(visible[i].Text));
            GsBridge.Ui(sb.Append("]}").ToString());
        }

        /// <summary>Người chơi chọn lựa chọn i (−1: tiếp nút next khi không có lựa chọn).</summary>
        public void Choose(int i)
        {
            if (open == null || node == null) return;
            if (i >= 0 && i < visible.Count) { var c = visible[i]; Apply(c.Do); Enter(c.Next); }
            else if (visible.Count == 0) Enter(node.Next);
        }

        public void Close()
        {
            open = null;
            node = null;
            InputSystemGs.Blocked = false;
            GsBridge.Ui("{\"t\":\"dlg\",\"end\":true}");
        }

        void Apply(List<Act> acts)
        {
            foreach (var a in acts)
            {
                if (a.Op == "fire_event")
                {
                    if (!InteractionSystem.EventNames.Contains(a.Target)) InteractionSystem.EventNames.Add(a.Target);
                    ctx.Bus?.Emit(InteractionSystem.EvtGame, 0, 0, InteractionSystem.EventNames.IndexOf(a.Target));
                }
                else ctx.State.Apply(a.Op, a.Target, a.Value, a.Has);
            }
        }
    }
}
