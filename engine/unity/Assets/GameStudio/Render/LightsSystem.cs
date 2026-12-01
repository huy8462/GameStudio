// T-0052 (FR-WLD-32; MOD-WLD-16 DynamicLights; PSC-WLD-15 tối giản). Nguồn sáng động theo dữ liệu (manifest.runtime.lights:
// id, position, snap, color, intensity, rangeM, hours [từ, tới], flicker): tạo Light điểm cho mỗi đèn; mỗi 0,25 s chỉ bật
// tối đa TierBudget.DynamicLights đèn gần camera nhất đang trong giờ bật (vượt → tắt đèn xa nhất), đèn tắt thì Light.enabled
// = false (URP không tính). Nhấp nháy (đuốc) bằng nhiễu sin tất định theo id, không dùng Random.
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;

namespace GameStudio
{
    public sealed class LightsSystem : SystemBase
    {
        public override string Id => "lights";
        public override int Order => GameStudio.Order.Fx + 1;
        public const float UpdateS = 0.25f;

        sealed class Lamp
        {
            public Light L;
            public Vector3 P;
            public float Base, From = -1f, To = -1f, Phase;
            public bool Flicker, Snap;
        }

        EngineContext ctx;
        readonly List<Lamp> lamps = new List<Lamp>();
        readonly List<Lamp> order = new List<Lamp>();
        int max;
        float next;
        bool grounded;
        public int Active { get; private set; }

        public override void Init(EngineContext c)
        {
            ctx = c;
            max = TierBudget.For(c.Tier).DynamicLights;
            var rt = c.Manifest?.Runtime;
            var arr = MiniJson.Arr(rt != null && rt.TryGetValue("lights", out var lv) ? lv : null);
            if (arr == null) return;
            var root = new GameObject("dynamic-lights").transform;
            foreach (var it in arr)
            {
                var o = MiniJson.Obj(it);
                var pos = MiniJson.Arr(o != null && o.TryGetValue("position", out var pv) ? pv : null);
                if (o == null || pos == null || pos.Count < 3) continue;
                var go = new GameObject(MiniJson.Str(o, "id"));
                go.transform.SetParent(root, false);
                var l = go.AddComponent<Light>();
                l.type = LightType.Point;
                l.range = (float)MiniJson.Num(o, "rangeM", 8);
                l.color = ColorUtility.TryParseHtmlString(MiniJson.Str(o, "color") ?? "#ffb060", out var col) ? col : new Color(1f, 0.7f, 0.4f);
                l.shadows = LightShadows.None;
                l.enabled = false;
                var hours = MiniJson.Arr(o.TryGetValue("hours", out var hv) ? hv : null);
                var lamp = new Lamp
                {
                    L = l,
                    P = new Vector3(F(pos[0]), F(pos[1]), F(pos[2])),
                    Base = (float)MiniJson.Num(o, "intensity", 2),
                    Flicker = o.TryGetValue("flicker", out var fv) && fv is bool fb && fb,
                    Snap = o.TryGetValue("snap", out var sv) && sv is bool sb && sb,
                    Phase = (Pcg32.DeriveSeed("light", MiniJson.Str(o, "id") ?? "") % 1000u) / 1000f * 6.283f,
                };
                if (hours != null && hours.Count == 2) { lamp.From = F(hours[0]); lamp.To = F(hours[1]); }
                go.transform.position = lamp.P;
                lamps.Add(lamp);
                order.Add(lamp);
            }
        }

        static float F(object v) => System.Convert.ToSingle(v, CultureInfo.InvariantCulture);

        static bool InHours(Lamp l, float h)
        {
            if (l.From < 0f) return true;
            return l.From <= l.To ? h >= l.From && h < l.To : h >= l.From || h < l.To; // vòng qua nửa đêm
        }

        public override void Tick(float dt, float t)
        {
            if (lamps.Count == 0 || ctx.Camera == null) return;
            if (!grounded && ctx.Terrain != null)
            {
                foreach (var l in lamps)
                {
                    var g = ctx.Terrain.Find(l.P.x, l.P.z);
                    if (l.Snap && g != null) l.L.transform.position = new Vector3(l.P.x, l.P.y + g.HeightAt(l.P.x, l.P.z), l.P.z);
                }
                grounded = true;
            }
            if (t >= next)
            {
                next = t + UpdateS;
                var cam = ctx.Camera.transform.position;
                float h = TimeOfDaySystem.Hour;
                order.Sort((a, b) => (a.L.transform.position - cam).sqrMagnitude.CompareTo((b.L.transform.position - cam).sqrMagnitude));
                Active = 0;
                foreach (var l in order)
                {
                    bool on = Active < max && InHours(l, h) && (l.L.transform.position - cam).sqrMagnitude < (l.L.range * 6f) * (l.L.range * 6f);
                    if (on) Active++;
                    if (l.L.enabled != on) l.L.enabled = on;
                }
            }
            foreach (var l in lamps)
                if (l.L.enabled)
                    l.L.intensity = l.Flicker ? l.Base * (0.85f + 0.1f * Mathf.Sin(t * 13f + l.Phase) + 0.05f * Mathf.Sin(t * 29f + l.Phase * 2f)) : l.Base;
        }
    }
}
