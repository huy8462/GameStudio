// T-0054 (FR-RTM-19, 20; MOD-RTM-09, 14; PSC-RTM-05, 06; ALG-RTM-05, 06). Điểm tương tác từ manifest.runtime.interactions:
// mỗi khung tìm điểm gần người chơi nhất trong bán kính mà điều kiện đúng (Current, HUD hiện nút); phím E / nút HUD
// (RequestInteract) thực hiện hành động: show_info, start_dialogue, pick_item, change_zone, fire_event, rồi áp effects[]
// lên GameState; `once` → không hiện lại. Điểm gắn entity (attachTo) đi theo Anchors (NPC/động vật đăng ký).
// Danh sách nhỏ (≤ vài trăm) nên duyệt thẳng thay lưới ô 8 m của PSC-RTM-06 (ghi ở CR-10).
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using GameStudio.Expr;
using UnityEngine;

namespace GameStudio
{
    public sealed class InteractionSystem : SystemBase
    {
        public override string Id => "interaction";
        public override int Order => GameStudio.Order.Interaction;
        public const int EvtGame = 1000;

        public sealed class Point
        {
            public string Id, Label, Zone, Attach, Kind, Text, Dialogue, Item, TargetZone, Event, CondSrc;
            public int Count = 1;
            public Vector3 Pos;
            public bool Snap = true, Once, Done, Grounded;
            public float Radius = 2f;
            public CompiledExpr Cond;
            public readonly List<(string op, string target, double value, bool has)> Effects = new List<(string, string, double, bool)>();
        }

        public static readonly Dictionary<string, Transform> Anchors = new Dictionary<string, Transform>();
        /// <summary>Giao diện (T-0055, T-0056) nghe: hiện chữ, mở hội thoại, đổi vùng.</summary>
        public static System.Action<string> OnInfo, OnDialogue, OnChangeZone;
        public static System.Action<Point> OnDone;
        public static InteractionSystem Instance { get; private set; }
        public static readonly List<string> EventNames = new List<string>();
        static bool requested;

        EngineContext ctx;
        public readonly List<Point> Points = new List<Point>();
        public Point Current { get; private set; }

        public static void RequestInteract() => requested = true;

        public override void Init(EngineContext c)
        {
            ctx = c;
            Instance = this;
            var rt = c.Manifest?.Runtime;
            var arr = MiniJson.Arr(rt != null && rt.TryGetValue("interactions", out var v) ? v : null);
            if (arr != null) foreach (var it in arr) { var p = Parse(MiniJson.Obj(it)); if (p != null) Points.Add(p); }
            var items = new List<string>();
            foreach (var p in Points)
            {
                if (p.Item != null) items.Add(p.Item);
                foreach (var e in p.Effects) if (e.op == "give_item" || e.op == "take_item") items.Add(e.target);
            }
            if (c.State == null)
            {
                var st = MiniJson.Obj(rt != null && rt.TryGetValue("state", out var sv) ? sv : null);
                c.State = GameState.From(st, items.Concat(DialogueItems(rt)));
                c.State.Warn = m => c.Log.Warn(m);
            }
            foreach (var p in Points) p.Cond = c.State.Compile(p.CondSrc, "tương tác " + p.Id, out _);
        }

        /// <summary>Vật phẩm nhắc tới trong hội thoại (T-0056 thêm runtime.dialogues) cũng là biến item.&lt;id&gt;.</summary>
        static IEnumerable<string> DialogueItems(Dictionary<string, object> rt)
        {
            var arr = MiniJson.Arr(rt != null && rt.TryGetValue("dialogueItems", out var v) ? v : null);
            if (arr == null) yield break;
            foreach (var x in arr) if (x is string s) yield return s;
        }

        Point Parse(Dictionary<string, object> o)
        {
            if (o == null) return null;
            var a = MiniJson.Obj(o.TryGetValue("action", out var av) ? av : null);
            var p = new Point
            {
                Id = MiniJson.Str(o, "id"), Label = MiniJson.Str(o, "label") ?? "", Zone = MiniJson.Str(o, "zone"), Attach = MiniJson.Str(o, "attachTo"),
                Radius = (float)MiniJson.Num(o, "radiusM", 2), Once = o.TryGetValue("once", out var ov) && ov is bool ob && ob,
                Snap = !(o.TryGetValue("snap", out var sv) && sv is bool sb && !sb),
                Kind = MiniJson.Str(a, "kind"), Text = MiniJson.Str(a, "text"), Dialogue = MiniJson.Str(a, "dialogue"), Item = MiniJson.Str(a, "item"),
                TargetZone = MiniJson.Str(a, "zone"), Event = MiniJson.Str(a, "event"), Count = (int)MiniJson.Num(a, "count", 1),
                CondSrc = MiniJson.Str(o, "condition"),
            };
            var pos = MiniJson.Arr(o.TryGetValue("position", out var pv) ? pv : null);
            if (pos != null && pos.Count == 3) p.Pos = new Vector3(F(pos[0]), F(pos[1]), F(pos[2]));
            var eff = MiniJson.Arr(o.TryGetValue("effects", out var ev) ? ev : null);
            if (eff != null)
                foreach (var x in eff)
                {
                    var e = MiniJson.Obj(x);
                    if (e == null) continue;
                    bool has = e.TryGetValue("value", out var vv) && vv != null;
                    double val = !has ? 0 : vv is bool bv ? (bv ? 1 : 0) : System.Convert.ToDouble(vv, CultureInfo.InvariantCulture);
                    p.Effects.Add((MiniJson.Str(e, "op"), MiniJson.Str(e, "target"), val, has));
                }
            if (p.Event != null && !EventNames.Contains(p.Event)) EventNames.Add(p.Event);
            return p;
        }

        static float F(object v) => System.Convert.ToSingle(v, CultureInfo.InvariantCulture);

        Vector3 WorldPos(Point p)
        {
            if (p.Attach != null) return Anchors.TryGetValue(p.Attach, out var t) && t != null ? t.position : new Vector3(float.NaN, 0, 0);
            if (p.Snap && !p.Grounded && ctx.Terrain != null)
            {
                var g = ctx.Terrain.Find(p.Pos.x, p.Pos.z);
                if (g != null) { p.Pos.y += g.HeightAt(p.Pos.x, p.Pos.z); p.Grounded = true; }
            }
            return p.Pos;
        }

        public override void Tick(float dt, float t)
        {
            if (ctx.Player == null || ctx.State == null) { requested = false; return; }
            var pl = ctx.Player.position;
            Point best = null;
            float bestD2 = float.MaxValue;
            foreach (var p in Points)
            {
                if (p.Done) continue;
                var w = WorldPos(p);
                if (float.IsNaN(w.x)) continue;
                float d2 = (w - pl).sqrMagnitude;
                if (d2 > p.Radius * p.Radius || d2 >= bestD2) continue;
                if (!ctx.State.Check(p.Cond)) continue;
                best = p; bestD2 = d2;
            }
            Current = best;
            bool go = requested || (ctx.Input != null && ctx.Input.Interact);
            requested = false;
            if (go && best != null) Perform(best);
        }

        public void Perform(Point p)
        {
            switch (p.Kind)
            {
                case "show_info": OnInfo?.Invoke(p.Text); break;
                case "start_dialogue": OnDialogue?.Invoke(p.Dialogue); break;
                case "pick_item": ctx.State.Apply("give_item", p.Item, p.Count, true); break;
                case "change_zone": OnChangeZone?.Invoke(p.TargetZone); break;
                case "fire_event": ctx.Bus?.Emit(EvtGame, 0, 0, EventNames.IndexOf(p.Event)); break;
            }
            foreach (var e in p.Effects) ctx.State.Apply(e.op, e.target, e.value, e.has);
            if (p.Once) p.Done = true;
            ctx.Log.Info($"tương tác {p.Id}: {p.Kind}");
            OnDone?.Invoke(p);
        }
    }
}
