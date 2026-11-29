// T-0037 (MOD-WLD-16 khí quyển/bầu trời, FR-WLD-33…35; DTO-RTM-02 RuntimeData: timeOfDay, atmosphere, postFx, weather).
// Áp phần runtime của manifest lúc khởi động: mốc thời điểm ban đầu (mốc đầu tiên có mặt trời > 10°, không thì mốc đầu)
// → hướng/màu đèn mặt trời; bầu trời thủ tục (Skybox/Procedural theo mặt trời; HDRI dùng cho ánh sáng môi trường, T-0030);
// sương theo khoảng cách; gió (ctx.Wind); hậu kỳ URP Volume: tone mapping mọi tier, bloom khi postFx.bloom và tier ≥ Vừa.
// Chưa có: đổi mốc lúc chạy (chu kỳ ngày đêm), mây, mưa, sương mù sáng sớm theo độ cao, chỉnh màu theo style bible.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace GameStudio
{
    public static class Atmosphere
    {
        public struct Stop { public string Id; public float Hour, Elevation, Azimuth; }

        /// <summary>Mốc ban đầu: mốc đầu tiên có mặt trời cao > 10°; không có thì mốc đầu; danh sách rỗng → trưa mặc định.</summary>
        public static Stop PickStop(List<object> tod)
        {
            Stop first = new Stop { Id = "mac-dinh", Hour = 12, Elevation = 55, Azimuth = 160 };
            bool any = false;
            if (tod != null)
                foreach (var it in tod)
                {
                    var o = MiniJson.Obj(it);
                    if (o == null) continue;
                    var sun = MiniJson.Obj(o.TryGetValue("sun", out var sv) ? sv : null);
                    var s = new Stop
                    {
                        Id = MiniJson.Str(o, "id"),
                        Hour = (float)MiniJson.Num(o, "hour"),
                        Elevation = sun != null ? (float)MiniJson.Num(sun, "elevation") : 45f,
                        Azimuth = sun != null ? (float)MiniJson.Num(sun, "azimuth") : 180f,
                    };
                    if (!any) { first = s; any = true; }
                    if (s.Elevation > 10f) return s;
                }
            return first;
        }

        /// <summary>Màu nắng theo độ cao mặt trời: thấp → cam, cao → trắng ấm.</summary>
        public static Color SunColor(float elevation)
        {
            float k = Mathf.Clamp01(elevation / 40f);
            return Color.Lerp(new Color(1f, 0.62f, 0.38f), new Color(1f, 0.96f, 0.9f), k);
        }

        public static void Apply(Manifest m, EngineContext ctx, Material skyTemplate)
        {
            var rt = m.Runtime;
            var tod = MiniJson.Arr(rt != null && rt.TryGetValue("timeOfDay", out var tv) ? tv : null);
            var stop = PickStop(tod);
            var sun = RenderSettings.sun != null ? RenderSettings.sun : Object.FindFirstObjectByType<Light>();
            if (sun != null)
            {
                // Góc phương vị đo từ bắc (+Z) theo chiều kim đồng hồ; đèn chiếu theo trục forward.
                sun.transform.rotation = Quaternion.Euler(Mathf.Max(stop.Elevation, 2f), stop.Azimuth + 180f, 0);
                sun.color = SunColor(stop.Elevation);
                sun.intensity = Mathf.Lerp(0.6f, 1.25f, Mathf.Clamp01(stop.Elevation / 50f));
                RenderSettings.sun = sun;
            }
            var weather = MiniJson.Obj(rt != null && rt.TryGetValue("weather", out var wv) ? wv : null);
            if (weather != null && weather.TryGetValue("wind", out var w) && w is double wd) ctx.Wind = Mathf.Clamp01((float)wd);

            if (skyTemplate != null)
            {
                var sky = new Material(skyTemplate) { name = "Sky" };
                sky.SetFloat("_AtmosphereThickness", 0.9f);
                sky.SetFloat("_Exposure", 1.15f);
                RenderSettings.skybox = sky;
                if (ctx.Camera != null) ctx.Camera.clearFlags = CameraClearFlags.Skybox;
            }

            var atm = MiniJson.Obj(rt != null && rt.TryGetValue("atmosphere", out var av) ? av : null);
            var fog = MiniJson.Obj(atm != null && atm.TryGetValue("fog", out var fv) ? fv : null);
            RenderSettings.fog = fog == null || !(fog.TryGetValue("enabled", out var fe) && fe is bool b && !b);
            RenderSettings.fogMode = FogMode.ExponentialSquared;
            RenderSettings.fogDensity = fog != null && fog.TryGetValue("density", out var fd) && fd is double dd ? (float)dd : 0.0035f;
            RenderSettings.fogColor = Color.Lerp(new Color(0.72f, 0.8f, 0.9f), SunColor(stop.Elevation), 0.15f);

            var post = MiniJson.Obj(rt != null && rt.TryGetValue("postFx", out var pv) ? pv : null);
            ApplyPost(post, ctx);
            ctx.Log.Info($"khí quyển: mốc {stop.Id} ({stop.Hour}h), mặt trời {stop.Elevation}°/{stop.Azimuth}°, gió {ctx.Wind}");
        }

        static void ApplyPost(Dictionary<string, object> post, EngineContext ctx)
        {
            if (ctx.Camera == null) return;
            var data = ctx.Camera.GetComponent<UniversalAdditionalCameraData>();
            if (data != null) data.renderPostProcessing = true;
            var profile = ScriptableObject.CreateInstance<VolumeProfile>();
            var tm = profile.Add<Tonemapping>(true);
            string mode = post != null ? MiniJson.Str(post, "toneMapping") : "aces";
            // world/1: "aces" | "agx"; URP chưa có AgX nên dùng Neutral (gần hơn với AgX).
            tm.mode.value = mode == "agx" ? TonemappingMode.Neutral : TonemappingMode.ACES;
            bool bloom = post != null && post.TryGetValue("bloom", out var bv) && bv is bool bb && bb;
            if (bloom && ctx.Tier != Tier.Thap)
            {
                var bl = profile.Add<Bloom>(true);
                bl.intensity.value = 0.6f;
                bl.threshold.value = 0.9f;
            }
            var go = new GameObject("post-volume");
            var vol = go.AddComponent<Volume>();
            vol.isGlobal = true;
            vol.sharedProfile = profile;
        }
    }
}
