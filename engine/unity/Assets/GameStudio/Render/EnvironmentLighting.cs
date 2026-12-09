// T-0030 (MOD-AST-12 phần runtime, PSC-AST-10: "Runtime gán cubemap cho RenderSettings.customReflectionTexture và SH cho
// RenderSettings.ambientProbe, không tính lọc lúc chạy"; FR-AST-18). Đọc manifest.environment.hdri[0] (T-0026, ngoài
// DTO-RTM-01): sh.json (9 hệ số SH radiance, cơ sở thực chuẩn) và env-rgbm.bin (cubemap GGX theo mip, RGBM dải 8).
// SH Unity: đích là E(n)/π = Σ L_lm · A_l/π · Y_lm(n) (A = π, 2π/3, π/4; môi trường hằng L → L); hằng chuẩn hoá của
// Unity đo bằng SphericalHarmonicsL2.Evaluate (UnityScale).
// Thiếu dữ liệu → giữ ánh sáng mặc định, chỉ cảnh báo.
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.Rendering;

namespace GameStudio
{
    public static class EnvironmentLighting
    {
        public const float RgbmRange = 8f;
        static readonly float[] Band = { 1f, 2f / 3f, 2f / 3f, 2f / 3f, 0.25f, 0.25f, 0.25f, 0.25f, 0.25f };

        /// <summary>Cơ sở SH thực chuẩn tại hướng đơn vị n (thứ tự như sh.json).</summary>
        public static float Y(int i, Vector3 n)
        {
            switch (i)
            {
                case 0: return 0.282094791773878f;
                case 1: return 0.488602511902920f * n.y;
                case 2: return 0.488602511902920f * n.z;
                case 3: return 0.488602511902920f * n.x;
                case 4: return 1.092548430592079f * n.x * n.y;
                case 5: return 1.092548430592079f * n.y * n.z;
                case 6: return 0.315391565252520f * (3f * n.z * n.z - 1f);
                case 7: return 1.092548430592079f * n.x * n.z;
                default: return 0.546274215296040f * (n.x * n.x - n.y * n.y);
            }
        }

        static readonly Vector3[] Probe =
        {
            Vector3.up, Vector3.up, Vector3.forward, Vector3.right, new Vector3(1, 1, 0).normalized,
            new Vector3(0, 1, 1).normalized, Vector3.forward, new Vector3(1, 0, 1).normalized, Vector3.right,
        };
        static float[] unityScale;

        /// <summary>
        /// Tỉ lệ giữa cơ sở mà SphericalHarmonicsL2 của Unity dùng khi đánh giá và cơ sở chuẩn, đo một lần bằng chính
        /// SphericalHarmonicsL2.Evaluate (Unity không công bố hằng chuẩn hoá); test EditMode kiểm ở nhiều hướng.
        /// </summary>
        static float[] UnityScale()
        {
            if (unityScale != null) return unityScale;
            var s = new float[9];
            var res = new Color[1];
            for (int i = 0; i < 9; i++)
            {
                var sh = new SphericalHarmonicsL2();
                sh[0, i] = 1f;
                sh.Evaluate(new[] { Probe[i] }, res);
                s[i] = res[0].r / Y(i, Probe[i]);
            }
            return unityScale = s;
        }

        /// <summary>Hệ số SH radiance [9][3] → SphericalHarmonicsL2 đánh giá ra E(n)/π (radiance tán xạ của mặt trắng).</summary>
        public static SphericalHarmonicsL2 ToUnity(float[,] coeff)
        {
            var scale = UnityScale();
            var sh = new SphericalHarmonicsL2();
            for (int i = 0; i < 9; i++)
                for (int c = 0; c < 3; c++)
                    sh[c, i] = coeff[i, c] * Band[i] / scale[i];
            return sh;
        }

        /// <summary>E(n)/π chuẩn từ hệ số radiance (để kiểm).</summary>
        public static Color Reference(float[,] coeff, Vector3 n)
        {
            var r = new float[3];
            for (int i = 0; i < 9; i++) for (int c = 0; c < 3; c++) r[c] += coeff[i, c] * Band[i] * Y(i, n);
            return new Color(r[0], r[1], r[2]);
        }
        public static float[,] ParseSh(string json)
        {
            var o = MiniJson.Obj(MiniJson.Parse(json)) ?? throw new FormatException("sh.json không phải object");
            var arr = MiniJson.Arr(o.TryGetValue("coefficients", out var v) ? v : null);
            if (arr == null || arr.Count != 9) throw new FormatException("sh.json cần 9 hệ số");
            var r = new float[9, 3];
            for (int i = 0; i < 9; i++)
            {
                var row = MiniJson.Arr(arr[i]);
                if (row == null || row.Count != 3) throw new FormatException($"sh.json hệ số {i} cần [r, g, b]");
                for (int c = 0; c < 3; c++) r[i, c] = (float)(double)row[c];
            }
            return r;
        }

        /// <summary>
        /// Dựng Cubemap RGBA32 tuyến tính từ RGBM thô (mức → mặt → hàng trên xuống → cột), kẹp ≤ 1. Bản RGBAHalf đầu tiên
        /// cho phản chiếu đen trên WebGL (lỗi "texture format và sampler type"), nên dùng định dạng LDR mà URP giải mã sẵn.
        /// </summary>
        public static Cubemap BuildCubemap(byte[] raw, int face, int mips)
        {
            // T-0061: đúng số mip có trong tệp. Trước dùng chuỗi mip đủ (log2(face)+1) mà chỉ ghi `mips` mức đầu: mức thô còn rác,
            // bề mặt nhám (chum, thân cây) phản chiếu loang hồng/xanh, đổi mỗi lần chạy (ảnh QA lệch).
            var cube = new Cubemap(face, UnityEngine.Experimental.Rendering.GraphicsFormat.R8G8B8A8_UNorm,
                mips > 1 ? UnityEngine.Experimental.Rendering.TextureCreationFlags.MipChain : UnityEngine.Experimental.Rendering.TextureCreationFlags.None, Mathf.Max(1, mips));
            int off = 0;
            for (int m = 0; m < mips; m++)
            {
                int n = Mathf.Max(1, face >> m);
                var px = new Color[n * n];
                for (int f = 0; f < 6; f++)
                {
                    if (off + n * n * 4 > raw.Length) throw new FormatException("env-rgbm.bin ngắn hơn khai báo");
                    for (int row = 0; row < n; row++)
                        for (int col = 0; col < n; col++, off += 4)
                        {
                            float s = raw[off + 3] / 255f * RgbmRange / 255f;
                            px[row * n + col] = new Color(raw[off] * s, raw[off + 1] * s, raw[off + 2] * s, 1f);
                        }
                    cube.SetPixels(px, (CubemapFace)f, m);
                }
            }
            cube.Apply(false, true);
            return cube;
        }

        /// <summary>T-0061: tăng sau mỗi lần Load kết thúc (có hay không có HDRI); TimeOfDaySystem lấy SH mốc khi số này đổi,
        /// không lấy ở khung đầu (khung đầu có thể chạy trước khi SH nạp xong → ảnh QA lệch màu giữa các lần).</summary>
        public static int Version { get; private set; }

        public static async Task Load(string manifestUrl, Manifest m, ILog log)
        {
            try { await LoadCore(manifestUrl, m, log); }
            finally { Version++; }
        }

        static async Task LoadCore(string manifestUrl, Manifest m, ILog log)
        {
            if (string.IsNullOrEmpty(m.EnvShPath)) return;
            try
            {
                var shJson = await Get(AudioManifest.Resolve(manifestUrl, m.EnvShPath));
                var doc = MiniJson.Obj(MiniJson.Parse(shJson.text));
                // T-0060: Custom (không Skybox): Unity không tự tính lại SH từ bầu trời thủ tục giữa chừng (ảnh QA lệch màu giữa các lần).
                RenderSettings.ambientMode = AmbientMode.Custom;
                RenderSettings.ambientProbe = ToUnity(ParseSh(shJson.text));
                var env = MiniJson.Obj(doc != null && doc.TryGetValue("env", out var ev) ? ev : null);
                if (env != null && !string.IsNullOrEmpty(m.EnvRawPath))
                {
                    int face = (int)MiniJson.Num(env, "face"), mips = (int)MiniJson.Num(env, "mips");
                    var raw = await Get(AudioManifest.Resolve(manifestUrl, m.EnvRawPath));
                    RenderSettings.customReflectionTexture = BuildCubemap(raw.data, face, mips);
                    RenderSettings.defaultReflectionMode = DefaultReflectionMode.Custom;
                }
                log.Info("môi trường: SH + cubemap phản chiếu từ " + m.EnvShPath);
            }
            catch (Exception e)
            {
                log.Warn("Không nạp được HDRI: " + e.Message);
            }
        }

        static async Task<DownloadHandler> Get(string url)
        {
            var req = UnityWebRequest.Get(url);
            await req.SendWebRequest();
            if (req.result != UnityWebRequest.Result.Success) throw new InvalidOperationException(url + ": " + req.error);
            return req.downloadHandler;
        }
    }
}
