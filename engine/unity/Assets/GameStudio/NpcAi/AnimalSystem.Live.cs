// T-0088 (MOD-RTM-16 phần W3; FR-WEB-17, FR-CHR-42, 44; IF-RTM-04): áp nóng NPC/động vật từ Web Studio.
// Trang gửi nguyên giá trị tệp dữ liệu (entities/npc/<id>.json, entities/animals/<id>.json); nguồn đóng gói của bước animals
// (sources) giữ phần build tính (model, parts, colors, baseSpeed, sounds); dữ liệu biên tập đè phần còn lại rồi đặt lại cá thể
// từ hạt giống (tất định). Đổi model/số cá thể/loài mới cần build lại (trả false, trang báo "Cần build").
using System.Collections.Generic;
using UnityEngine;

namespace GameStudio
{
    public sealed partial class AnimalSystem
    {
        readonly Dictionary<string, Dictionary<string, object>> sources = new Dictionary<string, Dictionary<string, object>>();

        /// <summary>Khoá do build tính, dữ liệu biên tập không đè.</summary>
        static readonly HashSet<string> BuildKeys = new HashSet<string> { "model", "parts", "colors", "baseSpeed", "sounds" };

        /// <summary>Đọc trường loài từ đối tượng runtime (dùng chung lúc sinh và lúc áp nóng).</summary>
        static void FillKind(AgentKind k, Dictionary<string, object> o, bool npc)
        {
            var sp = MiniJson.Obj(o.TryGetValue("speed", out var spv) ? spv : null);
            var bs = MiniJson.Obj(o.TryGetValue("baseSpeed", out var bsv) ? bsv : null);
            var spawn = MiniJson.Obj(o.TryGetValue("spawn", out var sv) ? sv : null);
            var around = MiniJson.Arr(npc ? (o.TryGetValue("home", out var hv) ? hv : null) : spawn != null && spawn.TryGetValue("around", out var ar) ? ar : null);
            k.Id = MiniJson.Str(o, "id");
            k.Family = MiniJson.Str(o, "family") ?? "nguoi";
            k.Walk = (float)MiniJson.Num(sp, "walk", 1);
            k.Run = (float)MiniJson.Num(sp, "run", 3);
            k.BaseWalk = (float)MiniJson.Num(bs, "walk", 1);
            k.BaseRun = (float)MiniJson.Num(bs, "run", 3);
            k.Scale = (float)MiniJson.Num(o, "scale", 1);
            k.Flee = (float)MiniJson.Num(o, "fleeRadius", 0);
            k.Home = around != null && around.Count >= 2 ? new Vector2(System.Convert.ToSingle(around[0]), System.Convert.ToSingle(around[1])) : Vector2.zero;
            k.Radius = (float)MiniJson.Num(spawn, "radiusM", 15);
            k.MinDepth = (float)MiniJson.Num(o, "minDepth", 0.4);
            k.Temperament = MiniJson.Str(o, "temperament") ?? "tho_o";
            k.Herd = o.TryGetValue("herd", out var hb) && hb is bool hbb && hbb;
            k.Night = k.Temperament == "san_dem" ? NightChase.Read(MiniJson.Obj(o.TryGetValue("nightChase", out var ncv) ? ncv : null)) ?? new NightChase() : null;
            k.Rest = RestClips(k.Family);
            k.Sounds = null;
            var snd = MiniJson.Obj(o.TryGetValue("sounds", out var sdv) ? sdv : null);
            if (snd != null && snd.Count > 0)
            {
                k.Sounds = new Dictionary<string, string[]>();
                foreach (var kv in snd) { var l = MiniJson.Arr(kv.Value); if (l != null) k.Sounds[kv.Key] = l.ConvertAll(x => x as string).FindAll(x => x != null).ToArray(); }
            }
        }

        /// <summary>Gộp dữ liệu biên tập lên nguồn đóng gói (nông, trừ BuildKeys). Thuần, để test.</summary>
        public static Dictionary<string, object> Merge(Dictionary<string, object> packaged, Dictionary<string, object> edited)
        {
            var r = new Dictionary<string, object>(packaged);
            foreach (var kv in edited)
                if (!BuildKeys.Contains(kv.Key)) r[kv.Key] = kv.Value;
            return r;
        }

        /// <summary>Áp nóng một loài/NPC. false khi cần build lại (chưa có trong gói hoặc đổi số cá thể; đổi model bị bỏ qua tới lần build sau).</summary>
        public bool Reapply(Dictionary<string, object> edited, bool npc, float t)
        {
            var id = MiniJson.Str(edited, "id");
            if (id == null || !sources.TryGetValue(id, out var src)) return false;
            var merged = Merge(src, edited);
            AgentKind kind = null;
            foreach (var a in agents) if (a.K.Id == id) { kind = a.K; break; }
            if (kind == null) return false;
            if (!npc)
            {
                var sp = MiniJson.Obj(merged.TryGetValue("spawn", out var sv) ? sv : null);
                if ((int)MiniJson.Num(sp, "count", 0) != kind.Members.Count) return false;
            }
            float oldScale = kind.Scale;
            FillKind(kind, merged, npc);
            sources[id] = merged;
            foreach (var a in kind.Members)
            {
                if (!Mathf.Approximately(oldScale, kind.Scale))
                {
                    var body = a.T.Find("model");
                    if (body != null) body.localScale = new Vector3(-kind.Scale, kind.Scale, kind.Scale);
                }
                if (npc)
                {
                    a.Npc = ReadNpc(merged);
                    InteractionSystem.Anchors[a.Npc.Id] = a.T;
                }
                Place(a, t);
            }
            return true;
        }

        /// <summary>FR-CHR-44 "Đặt lại hạt giống": mọi cá thể về trạng thái đầu (id rỗng = tất cả).</summary>
        public void ResetSeeds(string id, float t)
        {
            foreach (var a in agents)
                if (string.IsNullOrEmpty(id) || a.K.Id == id) Place(a, t);
        }

        /// <summary>Cá thể cho chế độ biên tập chọn: (id loài, vị trí, là NPC).</summary>
        public void Pickables(List<(string id, Vector3 pos, bool npc)> into)
        {
            into.Clear();
            foreach (var a in agents)
                if (!a.Hidden) into.Add((a.K.Id, a.T.position, a.Npc != null));
        }
    }
}
