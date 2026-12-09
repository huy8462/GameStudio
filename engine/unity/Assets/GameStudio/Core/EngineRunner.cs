// T-0022 (MOD-RTM-01, IF-RTM-01; DDD-04 §3.1): MonoBehaviour trên GameObject tên "GameStudio".
// Trang nạp gọi unityInstance.SendMessage('GameStudio', 'Boot', json) rồi SendMessage('GameStudio', 'Play').
using UnityEngine;
using UnityEngine.Rendering;

namespace GameStudio
{
    public sealed class EngineRunner : MonoBehaviour
    {
        // Các trường dưới do Build/Editor gắn khi dựng cảnh Boot.
        public Camera mainCamera;
        public TextAsset tierTable;
        public RenderPipelineAsset[] urpByTier = new RenderPipelineAsset[0];
        public Material terrainMaterial;
        public Material splatMaterial; // T-0029
        public Material waterMaterial; // T-0033
        public Material treeBarkMaterial, treeLeafMaterial, impostorMaterial; // T-0035
        public Material grassMaterial; // T-0036
        public Material skyMaterial; // T-0037

        public Engine Engine { get; private set; }
        public PerfMonitor Perf { get; private set; }

        bool booted, overlay;
        GUIStyle style;

        void Awake()
        {
            Application.targetFrameRate = -1; // nền Web: để trình duyệt điều nhịp bằng requestAnimationFrame
            QualitySettings.vSyncCount = 0;
            bool perf = GsBridge.QueryHas("perf=1");
            overlay = perf || GsBridge.QueryHas("dev=1");
            Perf = new PerfMonitor(perf);
            View = new ViewPose(GsBridge.Query()); // T-0038
        }

        /// <summary>T-0038: tư thế camera cố định cho visual regression (?view=).</summary>
        public ViewPose View { get; private set; }
        Turntable turntable;

        /// <summary>T-0044: trang gọi khi chụp turntable (độ, chuỗi số).</summary>
        public void TurntableYaw(string deg) => turntable?.SetYaw(float.Parse(deg, System.Globalization.CultureInfo.InvariantCulture));

        /// <summary>IF-RTM-01. json là BootOptions.</summary>
        public async void Boot(string json)
        {
            if (booted) return;
            booted = true;
            var opt = JsonUtility.FromJson<BootOptions>(json);
            previewMode = opt.mode == "preview";
            var tt = Turntable.UrlFromQuery(GsBridge.Query(), opt.manifestUrl);
            if (tt != null)
            {
                // T-0044: chế độ turntable (không manifest, không hệ thống game).
                try { turntable = await Turntable.Run(this, tt); GsBridge.State(EngineState.DangChay); }
                catch (System.Exception e) { GsBridge.State(EngineState.Loi, e.Message); }
                return;
            }
            await GameStudio.Boot.Run(this, opt);
        }

        /// <summary>Người chơi chạm "Chơi" (STM-RTM-01 SanSang → DangChay).</summary>
        public void Play() => Engine?.Start();

        /// <summary>T-0051: trang đổi mốc thời điểm (id) hoặc sang mốc kế (AC-02-05).</summary>
        public void SetTimeOfDay(string id) => TimeOfDaySystem.Request(id);
        public void NextTimeOfDay(string _) => TimeOfDaySystem.RequestNext();

        /// <summary>T-0055: lệnh từ HUD HTML (interact, volume:x, sens:x).</summary>
        public void UiCommand(string cmd) => UiBridgeSystem.Command(cmd);

        /// <summary>T-0079 (IF-WEB-05 stats, FR-WEB-20): số đo sống mỗi chu kỳ ms; chỉ khi Boot với mode=preview.</summary>
        public void StatsStream(string ms) => editorBridge.SetStream(ms, previewMode);
        readonly EditorBridgeReceiver editorBridge = new EditorBridgeReceiver();
        bool previewMode;

        public void Pause() => Engine?.Pause();
        public void Resume() => Engine?.Resume();

        /// <summary>IF-RTM-04. Khung chưa áp nóng dữ liệu (phiếu xem trước).</summary>
        public void ApplyRuntimeData(string jsonPatch) => Debug.LogWarning("GS ApplyRuntimeData chưa hỗ trợ ở khung T-0022");

        public void Attach(Engine engine)
        {
            Engine = engine;
            engine.StateChanged += s => GsBridge.State(s, engine.Error);
            GsBridge.State(engine.State);
        }

        void Update()
        {
            var state = Engine != null ? Engine.State : EngineState.KhoiTao;
            if (Engine != null) Engine.Ctx.Playing = state == EngineState.DangChay;
            if (Engine != null) Perf.OnFrame(Time.unscaledDeltaTime, state, Engine.Ctx);
            // T-0038: thời gian cho shader nước, gió; ?view= giữ 0 ngay từ Update (trước mọi lần vẽ của khung).
            bool frozen = View != null && View.Enabled && state == EngineState.DangChay;
            Shader.SetGlobalFloat("_GsTime", frozen ? 0f : Time.timeSinceLevelLoad);
            if (frozen) Shader.SetGlobalFloat("_GsWind", 0f);
            Engine?.Tick(Time.deltaTime);
            editorBridge.Tick(Time.unscaledDeltaTime);
        }

        void LateUpdate()
        {
            turntable?.Tick();
            if (Engine != null && View != null && View.Enabled) View.Apply(Engine.State, Engine.Ctx); // sau PlayerSystem đặt camera
        }

        void OnApplicationFocus(bool focus)
        {
            // STM-RTM-01: mất tiêu điểm → TamDung. Không tự chạy lại khi đang đo để số đo không lẫn khoảng dừng.
            if (Engine == null || Perf.Enabled) return;
            if (focus) Engine.Resume(); else Engine.Pause();
        }

        void OnDestroy()
        {
            Engine?.Dispose();
            Perf?.Dispose();
            editorBridge.Dispose();
        }

        void OnGUI()
        {
            if (!overlay || Engine == null) return;
            if (style == null) style = new GUIStyle(GUI.skin.label) { fontSize = Mathf.Max(14, Screen.height / 50) };
            string text = Engine.State == EngineState.Loi ? "Lỗi: " + Engine.Error : $"{Engine.State} | {TierNames.Key(Engine.Ctx.Tier)}\n{Perf.Status}";
            GUI.Label(new Rect(8, 8, Screen.width - 16, Screen.height / 3f), text, style);
        }
    }
}
