// T-0031 (PSC-AST-11, DTO-AST-05 loopPoints; ADR-037; FR-RTM-23): lặp clip âm nền theo loopPoints, không lặp cả clip.
// Tệp M4A có 100 ms đệm hai đầu (đầu = 100 ms cuối vòng, cuối = 100 ms đầu vòng, @gamestudio/audio). Player phát từ 0
// (đệm đầu nối liền nội dung vào startS) và mỗi khung xem vị trí phát: qua endS thì lùi đúng một vòng (endS − startS).
// Vì phần sau endS chính là đầu vòng, trễ tới một khung (≤ 0,1 s = GameClock.MaxDt ≤ đệm) vẫn nghe liền.
// Web: AudioSource chạy trên Web Audio, trình duyệt có thể lấy mẫu lại theo AudioContext nên Unity khuyên tua bằng
// AudioSource.time (giây); nền khác tua bằng timeSamples theo clip.frequency (chính xác tới mẫu).
// Không dùng hai nguồn + PlayScheduled: trên Web không chắc vị trí bắt đầu khi lên lịch, và gấp đôi bộ giải mã.
using System;
using UnityEngine;

namespace GameStudio
{
    public sealed class AmbienceLoop
    {
        readonly AudioSource src;
        readonly double startS, endS;

        public int Wraps { get; private set; }

        public AmbienceLoop(AudioSource src, double startS, double endS)
        {
            this.src = src;
            this.startS = startS;
            this.endS = endS;
        }

        /// <summary>Gọi mỗi khung khi đang phát; không cấp phát.</summary>
        public void Update()
        {
            if (src == null || src.clip == null || !src.isPlaying || endS <= startS) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            double t = src.time;
            double w = WrapSeconds(t, startS, endS);
            if (w != t) { src.time = (float)w; Wraps++; }
#else
            int f = src.clip.frequency;
            int s0 = ToSamples(startS, f), s1 = ToSamples(endS, f);
            int p = src.timeSamples;
            int w = WrapSamples(p, s0, s1);
            if (w != p) { src.timeSamples = w; Wraps++; }
#endif
        }

        /// <summary>Giây → chỉ số mẫu (làm tròn gần nhất).</summary>
        public static int ToSamples(double seconds, int frequency) => (int)Math.Round(seconds * frequency);

        /// <summary>Vị trí sau khi lặp: p &lt; end giữ nguyên; p ≥ end lùi về start + (p − end) mod (end − start).</summary>
        public static int WrapSamples(int p, int start, int end)
        {
            if (end <= start || p < end) return p;
            return start + (p - end) % (end - start);
        }

        public static double WrapSeconds(double t, double start, double end)
        {
            if (end <= start || t < end) return t;
            return start + (t - end) % (end - start);
        }
    }
}
