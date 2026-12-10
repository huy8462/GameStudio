// T-0022 (IF-RTM-01, EP-RTM-01; gs-bridge.jslib): lời gọi từ player ra trang nạp. Ngoài nền Web thì ghi log.
using System.Runtime.InteropServices;
using UnityEngine;

namespace GameStudio
{
    public static class GsBridge
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] static extern double GsNowMs();
        [DllImport("__Internal")] static extern string GsQuery();
        [DllImport("__Internal")] static extern void GsProgress(string phase, int loaded, int total);
        [DllImport("__Internal")] static extern void GsState(string state, string message);
        [DllImport("__Internal")] static extern void GsPerfReport(string json);
        [DllImport("__Internal")] static extern string GsDeviceInfo();
        [DllImport("__Internal")] static extern void GsUi(string json);
        [DllImport("__Internal")] static extern void GsBotReport(string json);
        [DllImport("__Internal")] static extern void GsStats(string json);
        [DllImport("__Internal")] static extern void GsEditor(string kind, string json);
#else
        static double GsNowMs() => Time.realtimeSinceStartupAsDouble * 1000.0;
        static string GsQuery() => "";
        static void GsProgress(string phase, int loaded, int total) { }
        static void GsState(string state, string message) => Debug.Log($"GS_STATE {state} {message}");
        static void GsPerfReport(string json) => Debug.Log("GS_PERF " + json);
        static string GsDeviceInfo() => "{}";
        static void GsUi(string json) { LastUi = json; }
        static void GsBotReport(string json) => Debug.Log("GS_BOT " + json);
        static void GsStats(string json) { LastStats = json; }
        static void GsEditor(string kind, string json) { LastEditorKind = kind; LastEditor = json; }
#endif

        /// <summary>Mili giây kể từ lúc trang bắt đầu điều hướng.</summary>
        public static double NowMs() => GsNowMs();
        public static string Query() => GsQuery() ?? "";
        public static void Progress(string phase, int loaded, int total) => GsProgress(phase, loaded, total);
        public static void State(EngineState state, string message = "") => GsState(state.ToString(), message ?? "");
        public static void PerfReport(string json) => GsPerfReport(json);
        public static string DeviceJson() => GsDeviceInfo() ?? "{}";
        /// <summary>T-0055: gửi trạng thái giao diện (JSON) cho trang; ngoài Web giữ bản cuối để test.</summary>
        public static void Ui(string json) => GsUi(json);
        public static string LastUi;
        /// <summary>T-0060: kết quả bot playtest (bot/1) → window.__GS_BOT__.</summary>
        public static void BotReport(string json) => GsBotReport(json);
        /// <summary>T-0079: số đo sống cho khung xem trước (gs:stats); ngoài Web giữ bản cuối để test.</summary>
        public static void Stats(string json) => GsStats(json);
        public static string LastStats;
        /// <summary>T-0088 (MOD-RTM-16 phần W3): sự kiện chế độ biên tập gs:&lt;kind&gt; (pick, gizmo, point, ground, applied).</summary>
        public static void Editor(string kind, string json) => GsEditor(kind, json);
        public static string LastEditorKind, LastEditor;

        public static bool QueryHas(string flag)
        {
            string q = Query();
            return q.Contains("?" + flag) || q.Contains("&" + flag);
        }
    }
}
