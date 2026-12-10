// T-0079 (MOD-RTM-16 phần W2; IF-WEB-05 stats(), FR-WEB-20): số đo sống cho khung xem trước Web Studio.
// Trang gọi SendMessage('GameStudio','StatsStream','1000') (chu kỳ ms; '0' tắt) → mỗi chu kỳ gửi sự kiện gs:stats
// {fps, drawCalls, tris, memMB} qua GsBridge.Stats. Chỉ bật khi mode=preview (bản chơi bỏ qua lệnh).
using System.Globalization;

namespace GameStudio
{
    public sealed class EditorBridgeReceiver : System.IDisposable
    {
        RenderStats render;
        float periodS, accS;
        int frames;
        public bool Active => periodS > 0f;

        /// <summary>chu kỳ ms (≥ 250; 0 tắt).</summary>
        public void SetStream(string ms, bool previewMode)
        {
            float v = float.TryParse(ms, NumberStyles.Float, CultureInfo.InvariantCulture, out var x) ? x : 0f;
            periodS = previewMode && v > 0f ? System.Math.Max(0.25f, v / 1000f) : 0f;
            accS = 0f; frames = 0;
            if (Active && render == null) render = new RenderStats();
            if (!Active) { render?.Dispose(); render = null; }
        }

        /// <summary>Gọi mỗi khung từ EngineRunner.Update.</summary>
        public void Tick(float unscaledDt)
        {
            if (!Active) return;
            frames++;
            accS += unscaledDt;
            if (accS < periodS) return;
            render.Sample();
            GsBridge.Stats(Json(frames / accS, render.LastDrawCalls, render.LastTris, render.UsedMemMBMax));
            accS = 0f; frames = 0;
        }

        public static string Json(float fps, long drawCalls, long tris, long memMB) =>
            "{\"fps\":" + fps.ToString("0.0", CultureInfo.InvariantCulture) + ",\"drawCalls\":" + drawCalls +
            ",\"tris\":" + tris + ",\"memMB\":" + memMB + "}";

        public void Dispose() { render?.Dispose(); render = null; }
    }
}
