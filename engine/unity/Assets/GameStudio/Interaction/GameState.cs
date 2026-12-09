// T-0054 (FR-RTM-20; DTO-RTM-05 GameState; PSC-RTM-04, 05; ALG-RTM-04, 05; ADR-022). Biến game từ manifest.runtime.state
// (game.json.state): giá trị bool → flag.<tên>, số → counter.<tên>, chuỗi 'chua_nhan' | 'dang_lam' | 'xong' → quest.<tên>.state;
// thêm item.<id> (số lượng vật phẩm, khai báo từ điểm tương tác/hội thoại) và hour (giờ trong game). Biểu thức biên dịch
// một lần với ExprContextSpec chung, đánh giá không cấp phát (mảng theo chỉ số). Hiệu ứng: set_flag, add_counter,
// quest_start, quest_complete, give_item, take_item. Id lạ lúc chạy → bỏ qua + log (không cấp phát mới).
using System.Collections.Generic;
using GameStudio.Expr;
using UnityEngine;

namespace GameStudio
{
    public sealed class GameState : IExprEnv
    {
        public static readonly string[] QuestStates = { "chua_nhan", "dang_lam", "xong" };
        enum Kind : byte { Flag, Counter, Quest, Item, Hour }

        public readonly List<string> Flags = new List<string>(), Counters = new List<string>(), Quests = new List<string>(), Items = new List<string>();
        public bool[] FlagV = new bool[0];
        public double[] CounterV = new double[0];
        public byte[] QuestV = new byte[0];
        public int[] ItemV = new int[0];
        public readonly ExprContextSpec Spec = new ExprContextSpec();
        Kind[] slotKind = new Kind[0];
        int[] slotIdx = new int[0];
        /// <summary>Tăng mỗi lần đổi biến (UI/điểm tương tác so để biết cần tính lại).</summary>
        public int Version { get; private set; }
        public System.Action<string> Warn;

        /// <summary>Dựng từ state khởi tạo và danh sách vật phẩm (id) đã biết.</summary>
        public static GameState From(Dictionary<string, object> state, IEnumerable<string> items)
        {
            var s = new GameState();
            var flags = new List<bool>();
            var counters = new List<double>();
            var quests = new List<byte>();
            if (state != null)
            {
                var keys = new List<string>(state.Keys);
                keys.Sort(string.CompareOrdinal);
                foreach (var k in keys)
                {
                    var v = state[k];
                    if (v is bool b) { s.Flags.Add(k); flags.Add(b); }
                    else if (v is double || v is long || v is int) { s.Counters.Add(k); counters.Add(System.Convert.ToDouble(v)); }
                    else if (v is string str && System.Array.IndexOf(QuestStates, str) >= 0) { s.Quests.Add(k); quests.Add((byte)System.Array.IndexOf(QuestStates, str)); }
                }
            }
            var it = new SortedSet<string>(System.StringComparer.Ordinal);
            if (items != null) foreach (var i in items) if (!string.IsNullOrEmpty(i)) it.Add(i);
            s.Items.AddRange(it);
            s.FlagV = flags.ToArray(); s.CounterV = counters.ToArray(); s.QuestV = quests.ToArray(); s.ItemV = new int[s.Items.Count];
            var kinds = new List<Kind>();
            var idx = new List<int>();
            void Add(string name, ExprType t, Kind k, int i) { s.Spec.Ident(name, t); kinds.Add(k); idx.Add(i); }
            for (int i = 0; i < s.Flags.Count; i++) Add("flag." + s.Flags[i], ExprType.Bool, Kind.Flag, i);
            for (int i = 0; i < s.Counters.Count; i++) Add("counter." + s.Counters[i], ExprType.Number, Kind.Counter, i);
            for (int i = 0; i < s.Quests.Count; i++) Add("quest." + s.Quests[i] + ".state", ExprType.String, Kind.Quest, i);
            for (int i = 0; i < s.Items.Count; i++) Add("item." + s.Items[i], ExprType.Number, Kind.Item, i);
            Add("hour", ExprType.Number, Kind.Hour, 0);
            s.slotKind = kinds.ToArray();
            s.slotIdx = idx.ToArray();
            return s;
        }

        public ExprValue Ident(int slot)
        {
            int i = slotIdx[slot];
            switch (slotKind[slot])
            {
                case Kind.Flag: return ExprValue.Of(FlagV[i]);
                case Kind.Counter: return ExprValue.Of(CounterV[i]);
                case Kind.Quest: return ExprValue.Of(QuestStates[QuestV[i]]);
                case Kind.Item: return ExprValue.Of((double)ItemV[i]);
                default: return ExprValue.Of((double)TimeOfDaySystem.Hour);
            }
        }

        public ExprValue Call(int fnSlot, double a0, double a1) => ExprValue.Of(0.0);

        /// <summary>Biên dịch điều kiện; rỗng → null (luôn đúng). Lỗi → null + cảnh báo, điều kiện coi như sai.</summary>
        public CompiledExpr Compile(string src, string owner, out bool invalid)
        {
            invalid = false;
            if (string.IsNullOrEmpty(src)) return null;
            if (ExprCompiler.TryCompile(src, Spec, out var c, out var err) && c.Type == ExprType.Bool) return c;
            invalid = true;
            Warn?.Invoke($"{owner}: điều kiện lỗi '{src}' ({(err != null ? err.ToString() : "không phải bool")})");
            return null;
        }

        /// <summary>T-0065: giá trị đổi ngoài Apply (nạp bản lưu): tăng Version để visibleIf, HUD đánh giá lại.</summary>
        public void Touch() => Version++;

        public bool Check(CompiledExpr c) => c == null || c.Eval(this).Bool;

        /// <summary>Áp một hiệu ứng (FR-DLG-02 dùng chung). Trả false khi id lạ.</summary>
        public bool Apply(string op, string target, double value, bool hasValue)
        {
            int i;
            switch (op)
            {
                case "set_flag":
                    if ((i = Flags.IndexOf(target)) < 0) break;
                    FlagV[i] = !hasValue || value != 0; Version++; return true;
                case "add_counter":
                    if ((i = Counters.IndexOf(target)) < 0) break;
                    CounterV[i] += hasValue ? value : 1; Version++; return true;
                case "quest_start":
                    if ((i = Quests.IndexOf(target)) < 0) break;
                    if (QuestV[i] == 0) QuestV[i] = 1; Version++; return true;
                case "quest_complete":
                    if ((i = Quests.IndexOf(target)) < 0) break;
                    QuestV[i] = 2; Version++; return true;
                case "give_item":
                case "take_item":
                    if ((i = Items.IndexOf(target)) < 0) break;
                    int n = hasValue ? (int)value : 1;
                    ItemV[i] = Mathf.Max(0, ItemV[i] + (op == "give_item" ? n : -n)); Version++; return true;
            }
            Warn?.Invoke($"hiệu ứng {op}: không có biến '{target}'");
            return false;
        }
    }
}
