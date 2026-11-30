// T-0038 (MOD-QA-02 chụp góc chuẩn qua player; FR-QA-05; TST-QA-01): ?view=x,y,z,yaw,pitch đặt camera cố định để chụp ảnh
// so baseline. Khi DangChay: dừng thời gian (Time.timeScale = 0, _GsTime = 0, gió 0) để ảnh lặp lại được, giữ camera ở tư
// thế đó, sau ReadyFrames khung báo trang bằng GsBridge.PerfReport {"schema":"view-ready/1"} (trang đặt __GS_PERF__).
using System.Globalization;
using UnityEngine;

namespace GameStudio
{
    public sealed class ViewPose
    {
        public const int ReadyFrames = 20;
        public readonly bool Enabled;
        public readonly Vector3 Pos;
        public readonly float Yaw, Pitch;
        /// <summary>T-0040: mặc định tắt bóng camera khi chụp: bản đồ bóng của player Web (SwiftShader) không lặp lại giữa các lần
        /// nạp (đo 30/11/2026: có bóng 2/4 góc lệch tới 4,6 %, tắt bóng 4/4 góc khớp từng điểm ảnh qua 4 lần). ?viewshadow=1 giữ bóng.</summary>
        public readonly bool NoShadow;
        int frames, waitFrames;
        public const int MaxWaitFrames = 1800;
        bool reported;

        public ViewPose(string query)
        {
            int i = query.IndexOf("view=", System.StringComparison.Ordinal);
            if (i < 0) return;
            var raw = query.Substring(i + 5);
            int amp = raw.IndexOf('&');
            if (amp >= 0) raw = raw.Substring(0, amp);
            var p = System.Uri.UnescapeDataString(raw).Split(',');
            if (p.Length != 5) return;
            var v = new float[5];
            for (int k = 0; k < 5; k++)
                if (!float.TryParse(p[k], NumberStyles.Float, CultureInfo.InvariantCulture, out v[k])) return;
            Pos = new Vector3(v[0], v[1], v[2]);
            Yaw = v[3];
            Pitch = v[4];
            Enabled = true;
            NoShadow = !query.Contains("viewshadow=1");
        }

        /// <summary>Gọi mỗi khung (EngineRunner.LateUpdate) khi Enabled.</summary>
        public void Apply(EngineState state, EngineContext ctx)
        {
            if (!Enabled || ctx == null) return;
            Shader.SetGlobalFloat("_GsTime", 0f);
            if (state != EngineState.DangChay) return;
            ctx.CameraOverride = true;
            Time.timeScale = 0f;
            Shader.SetGlobalFloat("_GsWind", 0f);
            if (ctx.Camera != null) ctx.Camera.transform.SetPositionAndRotation(Pos, Quaternion.Euler(Pitch, Yaw, 0));
            if (NoShadow && ctx.Camera != null)
            {
                var d = ctx.Camera.GetComponent<UnityEngine.Rendering.Universal.UniversalAdditionalCameraData>();
                if (d != null) d.renderShadows = false;
            }
            if (ctx.PendingLoads > 0 && ++waitFrames < MaxWaitFrames) { frames = 0; return; } // chờ bố trí, động vật nạp xong (có giới hạn)
            if (!reported && ++frames >= ReadyFrames)
            {
                reported = true;
                // Chẩn đoán cho QA: biến toàn cục shader và số cây vẽ theo mức (ảnh khác baseline thì xem ở đây trước).
                string veg = ctx.Perf != null && ctx.Perf.Extra.TryGetValue("vegetationView", out var vv) ? vv : "null";
                GsBridge.PerfReport("{\"schema\":\"view-ready/1\",\"gsTime\":" + Shader.GetGlobalFloat("_GsTime").ToString(CultureInfo.InvariantCulture)
                    + ",\"gsWind\":" + Shader.GetGlobalFloat("_GsWind").ToString(CultureInfo.InvariantCulture) + ",\"vegetationView\":" + veg + ",\"treeMeshes\":" + (ctx.Perf != null && ctx.Perf.Extra.TryGetValue("treeMeshes", out var tm) ? tm : "null") + "}");
            }
        }
    }
}
