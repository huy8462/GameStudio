// T-0044 (MOD-AST-10 player ?turntable=; PSC-AST-06; FR-AST-31; CR-02). Chế độ turntable của player: không nạp manifest,
// nạp một glb asset (?turntable=<url>), ánh sáng studio cố định (đèn chính 50°/−35°, môi trường ba màu, nền xám trung
// tính — thay HDRI studio_small_09 khi chưa tải HDRI CC0), camera FOV 35°, khoảng cách = bán kính bao / sin(17,5°) · 1,1,
// cao 25 % chiều cao. Trang gọi SendMessage('GameStudio','TurntableYaw','<độ>'); sau 3 khung player báo
// {"schema":"turntable-frame/1","yaw":<độ>} qua GsBridge.PerfReport. Sẵn sàng: {"schema":"turntable-ready/1", bounds}.
using System.Globalization;
using System.Threading.Tasks;
using GLTFast;
using GLTFast.Logging;
using GLTFast.Materials;
using UnityEngine;

namespace GameStudio
{
    public sealed class Turntable
    {
        public const float Fov = 35f;
        readonly Transform pivot;
        int pendingFrames = -1;
        float yaw;

        Turntable(Transform pivot) { this.pivot = pivot; }

        /// <summary>?turntable=<đường dẫn glb> tương đối với trang (theo manifestUrl tuyệt đối mà trang gửi); không có → null.</summary>
        public static string UrlFromQuery(string query, string manifestUrl)
        {
            int i = query.IndexOf("turntable=", System.StringComparison.Ordinal);
            if (i < 0) return null;
            var raw = query.Substring(i + 10);
            int amp = raw.IndexOf('&');
            if (amp >= 0) raw = raw.Substring(0, amp);
            raw = System.Uri.UnescapeDataString(raw);
            if (raw.Length == 0) return null;
            return string.IsNullOrEmpty(manifestUrl) ? raw : new System.Uri(new System.Uri(manifestUrl), raw).AbsoluteUri;
        }

        /// <summary>Khoảng cách camera để vật bán kính r vừa khung FOV 35° (PSC-AST-06).</summary>
        public static float Distance(float radius) => radius / Mathf.Sin(Fov * 0.5f * Mathf.Deg2Rad) * 1.1f;

        public static async Task<Turntable> Run(EngineRunner host, string url)
        {
            Shader.SetGlobalFloat("_GsWind", 0f);
            Shader.SetGlobalFloat("_GsTime", 0f);
            var cam = host.mainCamera;
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0.5f, 0.52f, 0.55f);
            cam.fieldOfView = Fov;
            RenderSettings.fog = false;
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = new Color(0.75f, 0.78f, 0.82f);
            RenderSettings.ambientEquatorColor = new Color(0.55f, 0.55f, 0.55f);
            RenderSettings.ambientGroundColor = new Color(0.3f, 0.28f, 0.26f);
            var sun = RenderSettings.sun != null ? RenderSettings.sun : Object.FindFirstObjectByType<Light>();
            if (sun != null) { sun.transform.rotation = Quaternion.Euler(50f, -35f, 0f); sun.color = Color.white; sun.intensity = 1.2f; }

            var pivot = new GameObject("turntable").transform;
            var model = new GameObject("model").transform;
            model.SetParent(pivot, false);
            var import = new GltfImport(null, null, new PropMaterials(host.treeBarkMaterial, host.treeLeafMaterial));
            if (!await import.Load(url) || !await import.InstantiateMainSceneAsync(model))
                throw new System.InvalidOperationException("ERR-RTM-02 không nạp được asset " + url);
            model.localScale = new Vector3(-1f, 1f, 1f); // glTFast lật X (như ZoneStreamer)

            var b = new Bounds(pivot.position, Vector3.zero);
            bool any = false;
            foreach (var r in model.GetComponentsInChildren<Renderer>())
            {
                if (!any) { b = r.bounds; any = true; } else b.Encapsulate(r.bounds);
            }
            float radius = Mathf.Max(0.05f, b.extents.magnitude);
            model.position += new Vector3(-b.center.x, 0f, -b.center.z); // pivot ở gốc = tâm đáy; quay pivot quanh Y
            float d = Distance(radius);
            float h = b.size.y * 0.25f + b.min.y;
            cam.transform.SetPositionAndRotation(new Vector3(0f, h + d * 0.18f, -d), Quaternion.identity);
            cam.transform.LookAt(new Vector3(0f, b.min.y + b.size.y * 0.45f, 0f));
            cam.nearClipPlane = Mathf.Max(0.01f, d * 0.02f);
            cam.farClipPlane = d * 4f + 10f;

            var tt = new Turntable(pivot);
            var inv = CultureInfo.InvariantCulture;
            GsBridge.PerfReport("{\"schema\":\"turntable-ready/1\",\"size\":[" + b.size.x.ToString("0.###", inv) + "," +
                b.size.y.ToString("0.###", inv) + "," + b.size.z.ToString("0.###", inv) + "],\"radius\":" + radius.ToString("0.###", inv) + "}");
            return tt;
        }

        public void SetYaw(float deg)
        {
            yaw = deg;
            pivot.rotation = Quaternion.Euler(0f, deg, 0f);
            pendingFrames = 3;
        }

        /// <summary>Gọi mỗi khung (EngineRunner.LateUpdate).</summary>
        public void Tick()
        {
            if (pendingFrames < 0) return;
            if (--pendingFrames > 0) return;
            pendingFrames = -1;
            GsBridge.PerfReport("{\"schema\":\"turntable-frame/1\",\"yaw\":" + yaw.ToString("0.##", CultureInfo.InvariantCulture) + "}");
        }
    }
}
