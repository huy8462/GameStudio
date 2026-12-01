// T-0031 (MOD-RTM-01 hệ thống UiAudio, PSC-AST-11 ambience, ADR-037 AAC/M4A; SRS-04 §2.1 Order.UiAudio): âm nền zone xuất phát.
// Init tải M4A của manifest.audio.ambience (zone xuất phát) bằng UnityWebRequestMultimedia, không chặn khởi động; lỗi tải chỉ
// cảnh báo. Phát khi Engine sang DangChay (nút "Chơi" là tương tác người dùng: trình duyệt cho mở AudioContext), tạm dừng ở
// TamDung, dừng khi Loi/DaHuy. Lặp theo loopPoints ở AmbienceLoop. Chưa đổi âm nền theo zone/mốc giờ (chưa có prefetch zone).
using System;
using UnityEngine; // GetAwaiter cho AsyncOperation
using UnityEngine.Networking;

namespace GameStudio
{
    public sealed class AudioSystem : SystemBase
    {
        public override string Id => "audio";
        public override int Order => GameStudio.Order.UiAudio;

        readonly string manifestUrl;
        readonly Engine engine;
        EngineContext ctx;
        GameObject go;
        AudioSource src;
        AmbienceLoop loop;
        bool started, disposed;
        // T-0059 (FR-AST-20): âm nền đổi theo mốc thời điểm, mờ dần 1 s rồi hiện lại.
        AmbienceEntry cur, pending;
        float nextTod;

        public AudioSystem(string manifestUrl, Engine engine)
        {
            this.manifestUrl = manifestUrl;
            this.engine = engine;
        }

        /// <summary>Kiểu tải: Web giải mã bằng decodeAudioData của trình duyệt (AAC được); nền khác để Unity tự nhận.</summary>
        public static AudioType ClipType =>
#if UNITY_WEBGL && !UNITY_EDITOR
            AudioType.MPEG;
#else
            AudioType.UNKNOWN;
#endif

        public override void Init(EngineContext c)
        {
            ctx = c;
            engine.StateChanged += OnState;
            var m = c.Manifest;
            var amb = m != null ? AudioManifest.ForZone(m, m.StartZone) : null;
            if (amb == null) return;
            go = new GameObject("GsAudio");
            src = go.AddComponent<AudioSource>();
            src.playOnAwake = false;
            src.spatialBlend = 0f;            // âm nền 2D
            src.loop = true;                  // lưới an toàn khi lỡ điểm nhảy (khung khựng > đệm 100 ms)
            src.volume = amb.Volume;
            if (amb.HasLoopPoints) loop = new AmbienceLoop(src, amb.LoopStartS, amb.LoopEndS);
            cur = amb;
            if (c.Camera != null && UnityEngine.Object.FindAnyObjectByType<AudioListener>() == null)
                c.Camera.gameObject.AddComponent<AudioListener>();
            Load(AudioManifest.Resolve(manifestUrl, amb.File.Path), amb.Ref);
        }

        async void Load(string url, string id)
        {
            try
            {
                using var req = UnityWebRequestMultimedia.GetAudioClip(url, ClipType);
                await req.SendWebRequest();
                if (disposed) return;
                if (req.result != UnityWebRequest.Result.Success)
                {
                    ctx.Log.Warn($"audio: không tải được {id}: {req.error}");
                    return;
                }
                var clip = DownloadHandlerAudioClip.GetContent(req);
                if (clip == null || src == null) return;
                clip.name = id;
                src.clip = clip;
                if (ctx.Perf != null)
                    ctx.Perf.Extra["audio"] = $"{{\"ambience\":\"{id}\",\"hz\":{clip.frequency},\"lenS\":{clip.length.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture)}}}";
                if (started) src.Play();
                else if (engine.State == EngineState.DangChay) Begin();
            }
            catch (Exception e)
            {
                ctx?.Log.Warn($"audio: lỗi nạp {id}: {e.Message}");
            }
        }

        void Begin()
        {
            if (started || src == null || src.clip == null) return;
            started = true;
            src.Play(); // từ 0: đệm đầu là đuôi vòng, nối liền vào startS
        }

        void OnState(EngineState s)
        {
            if (src == null) return;
            switch (s)
            {
                case EngineState.DangChay:
                    if (!started) Begin(); else src.UnPause();
                    break;
                case EngineState.TamDung:
                    src.Pause();
                    break;
                case EngineState.Loi:
                case EngineState.DaHuy:
                    src.Stop();
                    break;
            }
        }

        public override void Tick(float dt, float t)
        {
            loop?.Update();
            if (src == null || cur == null) return;
            if (t >= nextTod)
            {
                nextTod = t + 1f;
                var want = AudioManifest.ForZoneTod(ctx.Manifest, ctx.Manifest.StartZone, TimeOfDaySystem.CurrentId);
                if (want != null && want.Ref != cur.Ref && pending == null) pending = want;
            }
            if (pending != null)
            {
                src.volume = Mathf.Max(0f, src.volume - dt);
                if (src.volume > 0f) return;
                cur = pending;
                pending = null;
                loop = cur.HasLoopPoints ? new AmbienceLoop(src, cur.LoopStartS, cur.LoopEndS) : null;
                Load(AudioManifest.Resolve(manifestUrl, cur.File.Path), cur.Ref);
            }
            else if (src.volume < cur.Volume) src.volume = Mathf.Min(cur.Volume, src.volume + dt * 0.5f);
        }

        public override void Dispose()
        {
            disposed = true;
            engine.StateChanged -= OnState;
            if (src != null) src.Stop();
            if (go != null) UnityEngine.Object.Destroy(go);
            go = null;
            src = null;
        }
    }
}
