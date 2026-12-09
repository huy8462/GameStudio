// T-0088 (IF-RTM-04 Engine.applyRuntimeData, MOD-RTM-16 phần W3; FR-WEB-17, FR-CHR-42): áp nóng dữ liệu chỉ-runtime từ Web
// Studio. Trang gửi {"files":{"<tệp dữ liệu>":<giá trị>}} (nguyên tệp sau thao tác, không gửi JSON Patch: player không giữ
// bản dữ liệu gốc). Hỗ trợ: dialogue/*.json (thay cây thoại), entities/npc/*.json, entities/animals/*.json (đè nguồn đóng gói,
// đặt lại cá thể). Tệp khác (world.json khí quyển/hậu kỳ, game.json trạng thái) chưa áp nóng: báo reload (CR-15).
// Kết quả gửi trang: gs:applied {applied:[tệp], reload:[tệp]}.
using System.Collections.Generic;
using System.Text;

namespace GameStudio
{
    public static class RuntimeDataApplier
    {
        public enum Target { Dialogue, Npc, Animal, Other }

        public static Target Classify(string file)
        {
            if (file == null) return Target.Other;
            if (file.StartsWith("dialogue/") && file.EndsWith(".json")) return Target.Dialogue;
            if (file.StartsWith("entities/npc/") && file.EndsWith(".json")) return Target.Npc;
            if (file.StartsWith("entities/animals/") && file.EndsWith(".json")) return Target.Animal;
            return Target.Other;
        }

        /// <summary>Áp payload; trả JSON kết quả (cũng gửi gs:applied).</summary>
        public static string Apply(string json, float t)
        {
            var applied = new List<string>();
            var reload = new List<string>();
            var doc = MiniJson.Obj(SafeParse(json));
            var files = MiniJson.Obj(doc != null && doc.TryGetValue("files", out var fv) ? fv : null);
            if (files != null)
            {
                var keys = new List<string>(files.Keys);
                keys.Sort(System.StringComparer.Ordinal); // thứ tự tất định
                foreach (var file in keys)
                {
                    var o = MiniJson.Obj(files[file]);
                    bool ok = o != null && ApplyOne(file, o, t);
                    (ok ? applied : reload).Add(file);
                }
            }
            var r = "{\"applied\":" + Arr(applied) + ",\"reload\":" + Arr(reload) + "}";
            GsBridge.Editor("applied", r);
            return r;
        }

        static bool ApplyOne(string file, Dictionary<string, object> o, float t)
        {
            switch (Classify(file))
            {
                case Target.Dialogue:
                    return DialogueSystem.Instance != null && DialogueSystem.Instance.LoadTree(o);
                case Target.Npc: return AnimalSystem.Instance != null && AnimalSystem.Instance.Reapply(o, true, t);
                case Target.Animal: return AnimalSystem.Instance != null && AnimalSystem.Instance.Reapply(o, false, t);
                default: return false;
            }
        }

        static object SafeParse(string json)
        {
            try { return MiniJson.Parse(json ?? ""); }
            catch (System.Exception) { return null; }
        }

        static string Arr(List<string> l)
        {
            var b = new StringBuilder("[");
            for (int i = 0; i < l.Count; i++) { if (i > 0) b.Append(','); b.Append(MiniJson.Quote(l[i])); }
            return b.Append(']').ToString();
        }
    }
}
