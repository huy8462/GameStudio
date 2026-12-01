// T-0031 (MOD-RTM-04 phía player; PSC-AST-11 ambience, DTO-AST-05 loopPoints; ADR-037): đọc manifest.audio của packager.
// manifest.audio.ambience[] {zone, todIds[], ref, volume, loop, loopPoints?, durationS, file: FileRef, sidecar: FileRef}
// là trường ngoài DTO-RTM-01 (chờ CR). Thiếu "audio" thì không có âm nền; mục sai dạng → ERR-RTM-03 như phần còn lại.
using System.Collections.Generic;

namespace GameStudio
{
    public sealed class AmbienceEntry
    {
        public string Zone, Ref;
        public string[] TodIds = new string[0];
        public float Volume = 1f;
        public bool Loop;
        /// <summary>Có đoạn lặp khi LoopEndS &gt; LoopStartS (giây trên dòng thời gian clip đã giải mã).</summary>
        public double LoopStartS, LoopEndS, DurationS;
        public FileRef File, Sidecar;

        public bool HasLoopPoints => Loop && LoopEndS > LoopStartS;
    }

    public static class AudioManifest
    {
        /// <summary>Đọc o["audio"] vào m.Ambience; gọi từ ManifestCheck.Parse.</summary>
        public static void Read(Dictionary<string, object> o, Manifest m)
        {
            var audio = MiniJson.Obj(o.TryGetValue("audio", out var av) ? av : null);
            if (audio == null) return;
            var sfx = MiniJson.Obj(audio.TryGetValue("sfx", out var sv) ? sv : null);
            if (sfx != null) foreach (var kv in sfx) if (kv.Value is string p) m.Sfx[kv.Key] = p;
            var list = MiniJson.Arr(audio.TryGetValue("ambience", out var lv) ? lv : null);
            if (list == null) return;
            for (int i = 0; i < list.Count; i++) m.Ambience.Add(Entry(MiniJson.Obj(list[i]), $"/audio/ambience/{i}"));
        }

        static AmbienceEntry Entry(Dictionary<string, object> o, string at)
        {
            if (o == null) throw Bad(at, "cần object");
            var e = new AmbienceEntry
            {
                Zone = Req(o, "zone", at),
                Ref = Req(o, "ref", at),
                Volume = (float)MiniJson.Num(o, "volume", 1),
                Loop = o.TryGetValue("loop", out var lv) && lv is bool b && b,
                DurationS = MiniJson.Num(o, "durationS"),
                File = Ref(o, "file", at),
                Sidecar = MiniJson.Has(o, "sidecar") ? Ref(o, "sidecar", at) : null,
            };
            if (e.Volume < 0f || e.Volume > 1f) throw Bad(at + "/volume", "ngoài [0; 1]");
            var tods = MiniJson.Arr(o.TryGetValue("todIds", out var tv) ? tv : null);
            if (tods != null)
            {
                e.TodIds = new string[tods.Count];
                for (int i = 0; i < tods.Count; i++) e.TodIds[i] = tods[i] as string ?? throw Bad($"{at}/todIds/{i}", "cần chuỗi");
            }
            var lp = MiniJson.Obj(o.TryGetValue("loopPoints", out var pv) ? pv : null);
            if (lp != null)
            {
                e.LoopStartS = MiniJson.Num(lp, "startS");
                e.LoopEndS = MiniJson.Num(lp, "endS");
                if (e.LoopStartS < 0 || e.LoopEndS <= e.LoopStartS) throw Bad(at + "/loopPoints", "cần 0 ≤ startS < endS");
            }
            return e;
        }

        /// <summary>Âm nền của zone: ưu tiên mục không gắn mốc (todIds rỗng); chưa có hệ thống giờ trong ngày nên bỏ qua mốc.</summary>
        public static AmbienceEntry ForZone(Manifest m, string zone)
        {
            AmbienceEntry first = null;
            for (int i = 0; i < m.Ambience.Count; i++)
            {
                var e = m.Ambience[i];
                if (e.Zone != zone) continue;
                if (e.TodIds.Length == 0) return e;
                if (first == null) first = e;
            }
            return first;
        }

        /// <summary>T-0059 (FR-AST-20): âm nền của zone theo mốc: mục có todIds chứa mốc, không thì mục không gắn mốc.</summary>
        public static AmbienceEntry ForZoneTod(Manifest m, string zone, string tod)
        {
            if (tod != null)
                for (int i = 0; i < m.Ambience.Count; i++)
                    if (m.Ambience[i].Zone == zone && System.Array.IndexOf(m.Ambience[i].TodIds, tod) >= 0) return m.Ambience[i];
            return ForZone(m, zone);
        }

        /// <summary>URL tệp trong gói: cùng thư mục với manifest (như ZoneStreamer).</summary>
        public static string Resolve(string manifestUrl, string path)
        {
            var u = manifestUrl ?? "";
            int cut = u.LastIndexOf('/');
            return (cut >= 0 ? u.Substring(0, cut + 1) : "") + path;
        }

        static FileRef Ref(Dictionary<string, object> o, string key, string at)
        {
            var f = MiniJson.Obj(o.TryGetValue(key, out var v) ? v : null) ?? throw Bad($"{at}/{key}", "cần FileRef");
            return new FileRef { Path = Req(f, "path", $"{at}/{key}"), Bytes = (long)MiniJson.Num(f, "bytes"), Sha256 = MiniJson.Str(f, "sha256") };
        }

        static string Req(Dictionary<string, object> o, string key, string at)
        {
            var s = MiniJson.Str(o, key);
            if (string.IsNullOrEmpty(s)) throw Bad($"{at}/{key}", "thiếu");
            return s;
        }

        static ManifestException Bad(string path, string msg) => new ManifestException("ERR-RTM-03", path, $"{path}: {msg}");
    }
}
