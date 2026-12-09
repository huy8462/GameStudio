// T-0051 (MOD-WLD-16 TimeOfDay; PSC-WLD-14 chuyển mốc; FR-WLD-29, 31; AC-02-05; CFG-WLD-06). Mốc thời điểm và lightmap:
// đọc timeOfDay (manifest.runtime) và zones/<id>/lighting/lighting.json (bước lighting.bake), đặt biến toàn cục shader
// _GsLmA/_GsLmB (KTX2 RGBM, đã nạp ở lõi zone), _GsLmBlend, _GsLmRect (x0, z0, rộng, sâu), _GsLmOn. Chuyển mốc trộn 3 s:
// lightmap A→B, hướng/màu/cường độ nắng, màu sương (tuyến tính); mốc không baked (đêm) → lmB = lmA, _GsLmOn tắt dần.
// Chu kỳ ngày đêm (dayNightCycle.enabled): giờ tăng theo minutesPerDay, nội suy giữa hai mốc kề. Đổi mốc: ?tod=<id>,
// SendMessage('GameStudio','SetTimeOfDay','<id>') hoặc 'NextTimeOfDay'. Số đo: ctx.Perf.Extra["todSwitch"] (khung chậm nhất
// trong lần chuyển gần nhất, AC-02-05 ≤ 50 ms).
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;

namespace GameStudio
{
    public sealed class TimeOfDaySystem : SystemBase
    {
        public override string Id => "timeOfDay";
        public override int Order => GameStudio.Order.Fx;
        public const float BlendS = 3f;

        public sealed class TodStop
        {
            public string Id;
            public float Hour, Elevation, Azimuth;
            public bool Baked;
            public Texture2D Lightmap;
        }

        static readonly int LmA = Shader.PropertyToID("_GsLmA"), LmB = Shader.PropertyToID("_GsLmB"),
            LmBlend = Shader.PropertyToID("_GsLmBlend"), LmRect = Shader.PropertyToID("_GsLmRect"), LmOn = Shader.PropertyToID("_GsLmOn");

        EngineContext ctx;
        public readonly List<TodStop> Stops = new List<TodStop>();
        public TodStop Current { get; private set; }
        TodStop from;
        float u = 1f, fromOn, toOn, cycleHour;
        bool cycle;
        float minutesPerDay = 24f, cycleStart = 12f;
        double switchStartMs;
        float switchMaxMs;
        static TimeOfDaySystem instance;
        UnityEngine.Rendering.SphericalHarmonicsL2 baseProbe;
        bool haveProbe;
        int envVersion;
        UnityEngine.Rendering.SphericalHarmonicsL2 lastApplied;

        /// <summary>Giờ hiện tại (mốc đang hiện hoặc giờ chu kỳ ngày đêm) cho đèn động (T-0052).</summary>
        /// <summary>T-0064: bot đặt lại giờ chu kỳ về mốc đầu lúc bắt đầu (thời gian nạp thực khác nhau giữa các lần chạy).</summary>
        public static void ResetCycle() { if (instance != null && instance.cycle) instance.cycleHour = instance.cycleStart; }

        public static float Hour => instance == null ? 12f : instance.cycle ? instance.cycleHour : instance.Current?.Hour ?? 12f;

        /// <summary>T-0054: mốc đang hiện (bản lưu).</summary>
        public static string CurrentId => instance?.Current?.Id;

        /// <summary>T-0088 (FR-CHR-42 tua giờ khi xem lịch NPC): chu kỳ ngày đêm thì đặt giờ; không thì chọn mốc gần giờ nhất.</summary>
        public static void SetHour(float h)
        {
            if (instance == null) return;
            h = ((h % 24f) + 24f) % 24f;
            if (instance.cycle) { instance.cycleHour = h; return; }
            TodStop best = null;
            foreach (var s in instance.Stops)
                if (best == null || Mathf.Abs(Mathf.DeltaAngle(s.Hour * 15f, h * 15f)) < Mathf.Abs(Mathf.DeltaAngle(best.Hour * 15f, h * 15f))) best = s;
            if (best != null) instance.SetStop(best.Id);
        }
        public static void Request(string id) => instance?.SetStop(id);
        public static void RequestNext()
        {
            if (instance == null || instance.Stops.Count == 0) return;
            int i = instance.Stops.IndexOf(instance.Current);
            instance.SetStop(instance.Stops[(i + 1) % instance.Stops.Count].Id);
        }

        public override void Init(EngineContext c)
        {
            ctx = c;
            instance = this;
            var rt = c.Manifest?.Runtime;
            var tod = MiniJson.Arr(rt != null && rt.TryGetValue("timeOfDay", out var tv) ? tv : null);
            if (tod != null)
                foreach (var it in tod)
                {
                    var o = MiniJson.Obj(it);
                    if (o == null) continue;
                    var sun = MiniJson.Obj(o.TryGetValue("sun", out var sv) ? sv : null);
                    Stops.Add(new TodStop
                    {
                        Id = MiniJson.Str(o, "id"),
                        Hour = (float)MiniJson.Num(o, "hour"),
                        Elevation = (float)MiniJson.Num(sun, "elevation", 45),
                        Azimuth = (float)MiniJson.Num(sun, "azimuth", 180),
                        Baked = o.TryGetValue("baked", out var bv) && bv is bool bb && bb,
                    });
                }
            Stops.Sort((a, b) => a.Hour.CompareTo(b.Hour));
            var dnc = MiniJson.Obj(rt != null && rt.TryGetValue("dayNightCycle", out var dv) ? dv : null);
            cycle = dnc != null && dnc.TryGetValue("enabled", out var ev) && ev is bool eb && eb;
            minutesPerDay = Mathf.Max(1f, (float)MiniJson.Num(dnc, "minutesPerDay", 24));
            var pick = Atmosphere.PickStop(tod);
            Current = Stops.Find(s => s.Id == QueryTod()) ?? Stops.Find(s => s.Id == pick.Id) ?? (Stops.Count > 0 ? Stops[0] : null);
            cycleHour = cycleStart = Current?.Hour ?? 12f;
            Shader.SetGlobalFloat(LmOn, 0f);
            Shader.SetGlobalFloat("_GsLmDebug", LmDebug ? 1f : 0f);
        }

        static string QueryTod()
        {
            var q = GsBridge.Query();
            int i = q.IndexOf("tod=", System.StringComparison.Ordinal);
            if (i < 0) return null;
            var v = q.Substring(i + 4);
            int amp = v.IndexOf('&');
            return amp >= 0 ? v.Substring(0, amp) : v;
        }

        public override void OnZoneLoaded(LoadedZone z)
        {
            var json = ctx.Zones?.Text($"zones/{z.Id}/lighting/lighting.json");
            if (json == null) return;
            var doc = MiniJson.Obj(MiniJson.Parse(json));
            var rect = MiniJson.Arr(doc != null && doc.TryGetValue("rect", out var rv) ? rv : null);
            if (rect != null && rect.Count == 4)
            {
                float x0 = F(rect[0]), z0 = F(rect[1]), x1 = F(rect[2]), z1 = F(rect[3]);
                // T-0064: ảnh PNG → KTX2 giữ hàng đầu = z lớn nhất, Unity coi hàng đầu là v = 0 → bóng nướng bị lật
                // theo z (bóng lửa trại ở (3, 3) hiện ở (3, −3)). Đảo v ở đây: v = (z1 − z) / D, cả địa hình lẫn cỏ.
                Shader.SetGlobalVector(LmRect, new Vector4(x0, z1, Mathf.Max(1f, x1 - x0), -Mathf.Max(1f, z1 - z0)));
            }
            var arr = MiniJson.Arr(doc != null && doc.TryGetValue("stops", out var sv) ? sv : null);
            if (arr != null)
                foreach (var it in arr)
                {
                    var o = MiniJson.Obj(it);
                    var s = Stops.Find(x => x.Id == MiniJson.Str(o, "id"));
                    if (s != null) s.Lightmap = ctx.Zones.Texture($"zones/{z.Id}/lighting/{MiniJson.Str(o, "file")}");
                    if (s != null) ctx.Log.Info(s.Lightmap != null ? $"lightmap {s.Id}: {s.Lightmap.width}x{s.Lightmap.height} {s.Lightmap.format}" : $"lightmap {s.Id}: thiếu texture");
                }
            if (Current != null) Apply(Current, Current, 1f, On(Current), On(Current));
        }

        static float F(object v) => System.Convert.ToSingle(v, CultureInfo.InvariantCulture);
        /// <summary>?lm=0 tắt lightmap (so sánh trước/sau cho G-E5).</summary>
        static readonly bool LmDisabled = GsBridge.QueryHas("lm=0");
        /// <summary>?lmdebug=1: shader địa hình hiện thẳng giá trị lightmap đã giải mã (gỡ lỗi).</summary>
        static readonly bool LmDebug = GsBridge.QueryHas("lmdebug=1");
        static float On(TodStop s) => !LmDisabled && s != null && s.Baked && s.Lightmap != null ? 1f : 0f;

        public void SetStop(string id)
        {
            var to = Stops.Find(s => s.Id == id);
            if (to == null || to == Current) return;
            from = Current;
            Current = to;
            fromOn = On(from);
            toOn = On(to);
            u = 0f;
            cycle = false;
            switchStartMs = GsBridge.NowMs();
            switchMaxMs = 0f;
        }

        /// <summary>Đặt trạng thái trộn giữa hai mốc (u 0..1): lightmap, nắng, sương.</summary>
        void Apply(TodStop a, TodStop b, float t, float onA, float onB)
        {
            var la = a.Lightmap != null ? a.Lightmap : b.Lightmap;
            var lb = b.Lightmap != null ? b.Lightmap : la;
            if (la != null) Shader.SetGlobalTexture(LmA, la);
            if (lb != null) Shader.SetGlobalTexture(LmB, lb);
            Shader.SetGlobalFloat(LmBlend, t);
            Shader.SetGlobalFloat(LmOn, Mathf.Lerp(onA, onB, t));
            float elev = Mathf.Lerp(a.Elevation, b.Elevation, t);
            float az = Mathf.LerpAngle(a.Azimuth, b.Azimuth, t);
            var sun = RenderSettings.sun;
            if (sun != null)
            {
                sun.transform.rotation = Quaternion.Euler(Mathf.Max(elev, 2f), az + 180f, 0);
                sun.color = Atmosphere.SunColor(elev);
                sun.intensity = elev <= 0f ? 0.08f : Mathf.Lerp(0.6f, 1.25f, Mathf.Clamp01(elev / 50f));
            }
            RenderSettings.fogColor = Color.Lerp(new Color(0.72f, 0.8f, 0.9f), Atmosphere.SunColor(elev), 0.15f) * (elev <= 0f ? 0.25f : 1f);
            // Đêm: giảm ánh sáng môi trường SH (ambientIntensity không tác động SH tuỳ biến của player).
            float day = Mathf.Clamp01((elev + 6f) / 16f);
            if (haveProbe) RenderSettings.ambientProbe = lastApplied = baseProbe * Mathf.Lerp(0.12f, 1f, day);
            RenderSettings.reflectionIntensity = Mathf.Lerp(0.1f, 1f, day); // phản chiếu cubemap HDRI ban ngày, đêm gần như tắt
        }

        public override void Tick(float dt, float t)
        {
            if (Current == null) return;
            if (envVersion != EnvironmentLighting.Version && EnvironmentLighting.Version > 0)
            {
                // SH môi trường (HDRI, T-0030) nạp sau zone: lấy làm mốc khi nạp xong (T-0061) để tối dần ban đêm.
                envVersion = EnvironmentLighting.Version;
                baseProbe = RenderSettings.ambientProbe;
                haveProbe = true;
                if (u >= 1f) Apply(Current, Current, 1f, On(Current), On(Current));
            }
            if (u < 1f && from != null)
            {
                switchMaxMs = Mathf.Max(switchMaxMs, Time.unscaledDeltaTime * 1000f);
                u = Mathf.Min(1f, u + Time.unscaledDeltaTime / BlendS);
                Apply(from, Current, Mathf.SmoothStep(0f, 1f, u), fromOn, toOn);
                if (u >= 1f && ctx.Perf != null)
                    ctx.Perf.Extra["todSwitch"] = $"{{\"from\":\"{from.Id}\",\"to\":\"{Current.Id}\",\"ms\":{GsBridge.NowMs() - switchStartMs:0},\"maxFrameMs\":{switchMaxMs.ToString("0.0", CultureInfo.InvariantCulture)}}}";
                return;
            }
            if (!cycle || Stops.Count < 2 || dt <= 0f) return;
            cycleHour = (cycleHour + dt * 24f / (minutesPerDay * 60f)) % 24f;
            int k = Stops.FindLastIndex(s => s.Hour <= cycleHour);
            var a = Stops[k < 0 ? Stops.Count - 1 : k];
            var b = Stops[(k + 1) % Stops.Count];
            float span = (b.Hour - a.Hour + 24f) % 24f;
            float w = span <= 0f ? 0f : ((cycleHour - a.Hour + 24f) % 24f) / span;
            Current = w < 0.5f ? a : b;
            Apply(a, b, w, On(a), On(b));
        }
    }
}
