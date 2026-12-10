// T-0022 (IF-RTM-03; DDD-04 §3.1): ngữ cảnh dùng chung của các hệ thống.
// Khung chỉ có phần đã làm; Rng, Data, Nav, Audio, Ui, Save, State thêm ở phiếu của từng phần.
using UnityEngine;

namespace GameStudio
{
    public sealed class EngineContext
    {
        public Camera Camera;
        public Tier Tier;
        public TierBudget Budgets;
        public GameClock Clock;
        public EventBus Bus;
        public ZoneStreamer Zones;
        public ILog Log;
        public Mode Mode;
        public InputState Input;
        /// <summary>T-0053: true khi Engine ở DangChay (EngineRunner đặt mỗi khung), để tách số đo lúc nạp với lúc chơi.</summary>
        public bool Playing;
        public Manifest Manifest;
        /// <summary>Người chơi (do PlayerSystem tạo); null trước khi hệ thống đó Init.</summary>
        public Transform Player;
        public PerfMonitor Perf;
        /// <summary>NavMesh theo ô (T-0019); NavSystem gán lúc Init.</summary>
        public NavService Nav;
        /// <summary>Độ cao địa hình theo zone (T-0028, collider LOD1); null khi dữ liệu không có collider LOD1.</summary>
        public TerrainHeights Terrain;
        /// <summary>Vật liệu địa hình tạm (tới khi có bước materials).</summary>
        public Material TerrainMaterial;
        /// <summary>Vật liệu splat 4 lớp (T-0029); ZoneStreamer tạo bản sao cho mỗi zone.</summary>
        public Material TerrainSplatMaterial;
        /// <summary>T-0033: vật liệu nước mẫu; độ sâu nước theo zone (m) và ngưỡng nước sâu chặn người chơi.</summary>
        public Material WaterMaterial;
        public TerrainHeights Water;
        public float WaterDeepM = 1.2f;
        /// <summary>T-0035: vật liệu mẫu cây (URP Lit, instancing), impostor; cây đã nạp theo id.</summary>
        public Material TreeBarkMaterial, TreeLeafMaterial, ImpostorMaterial;
        public System.Collections.Generic.Dictionary<string, TreeModel> Trees;
        /// <summary>T-0036: cường độ gió 0..1 (world.weather.wind; T-0037 đọc từ manifest.runtime).</summary>
        public float Wind = 0.3f;
        /// <summary>T-0036: vật liệu mẫu cỏ.</summary>
        public Material GrassMaterial;
        /// <summary>T-0037: vật liệu mẫu bầu trời thủ tục (Skybox/Procedural).</summary>
        public Material SkyMaterial;
        /// <summary>T-0038: camera do ?view= giữ (PlayerSystem không đặt camera).</summary>
        public bool CameraOverride;
        /// <summary>T-0045/T-0047: số việc nạp bất đồng bộ sau khi zone nạp (bố trí, động vật); ?view= chờ về 0 rồi mới báo sẵn sàng.</summary>
        public int PendingLoads;
        /// <summary>T-0054: biến game (flag, counter, quest, item, hour) cho biểu thức điều kiện và hiệu ứng.</summary>
        public GameState State;
    }

    [System.Serializable]
    public struct BootOptions
    {
        public string manifestUrl;
        public string mode;   // "play" | "preview" | "test"
        public long seed;
        public string tier;   // "auto" | "thap" | "vua" | "cao" | "toi_da"
        public bool liveRuntimeData;
        /// <summary>T-0079 (FR-WEB-18): zone xuất phát khi xem trước (rỗng = startZone của manifest).</summary>
        public string zone;

        public Mode ParsedMode => mode == "preview" ? Mode.Preview : mode == "test" ? Mode.Test : Mode.Play;
    }
}
