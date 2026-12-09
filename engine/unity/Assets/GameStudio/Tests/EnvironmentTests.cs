// T-0030: SH radiance → SphericalHarmonicsL2 của Unity, cubemap từ RGBM thô, đọc manifest.environment (MOD-AST-12, PSC-AST-10).
using NUnit.Framework;
using UnityEngine;

namespace GameStudio.Tests
{
    public class EnvironmentTests
    {
        [Test]
        public void Sh_MoiTruongHang_DanhGiaRaDungRadiance()
        {
            // Môi trường hằng radiance (1; 0,5; 0,25): chỉ hệ số Y00 = L·0,282095·4π.
            var c = new float[9, 3];
            float k = 0.282094791773878f * 4f * Mathf.PI;
            c[0, 0] = 1f * k; c[0, 1] = 0.5f * k; c[0, 2] = 0.25f * k;
            var sh = EnvironmentLighting.ToUnity(c);
            var dirs = new[] { Vector3.up, Vector3.down, Vector3.right };
            var outC = new Color[3];
            sh.Evaluate(dirs, outC);
            foreach (var col in outC)
            {
                Assert.AreEqual(1f, col.r, 0.02f);
                Assert.AreEqual(0.5f, col.g, 0.02f);
                Assert.AreEqual(0.25f, col.b, 0.02f);
            }
        }

        [Test]
        public void Sh_KhopThamChieuONhieuHuong()
        {
            var c = new float[9, 3];
            for (int i = 0; i < 9; i++) for (int k = 0; k < 3; k++) c[i, k] = 0.3f + 0.1f * ((i * 3 + k) % 7) - (i > 3 ? 0.2f : 0f);
            var sh = EnvironmentLighting.ToUnity(c);
            var dirs = new[] { Vector3.up, Vector3.down, Vector3.left, Vector3.back, new Vector3(1, 2, 3).normalized, new Vector3(-2, 0.5f, 1).normalized };
            var got = new Color[dirs.Length];
            sh.Evaluate(dirs, got);
            for (int d = 0; d < dirs.Length; d++)
            {
                var want = EnvironmentLighting.Reference(c, dirs[d]);
                Assert.AreEqual(want.r, got[d].r, 1e-3f, "hướng " + dirs[d]);
                Assert.AreEqual(want.b, got[d].b, 1e-3f, "hướng " + dirs[d]);
            }
        }

        [Test]
        public void Sh_DocJsonVaBaoLoi()
        {
            var json = "{\"coefficients\":[[1,2,3],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,1]]}";
            var c = EnvironmentLighting.ParseSh(json);
            Assert.AreEqual(3f, c[0, 2]); Assert.AreEqual(1f, c[8, 2]);
            Assert.Throws<System.FormatException>(() => EnvironmentLighting.ParseSh("{\"coefficients\":[[1,2,3]]}"));
        }

        [Test]
        public void Cubemap_TuRgbmTho()
        {
            // face 2, 2 mức: mức 0 = 6·4 px, mức 1 = 6·1 px. Giá trị (255, 0, 0, 255) → đỏ 8 (dải RGBM).
            var raw = new byte[(6 * 4 + 6) * 4];
            for (int i = 0; i < raw.Length; i += 4) { raw[i] = 255; raw[i + 3] = 255; }
            var cube = EnvironmentLighting.BuildCubemap(raw, 2, 2);
            Assert.AreEqual(2, cube.width);
            Assert.AreEqual(2, cube.mipmapCount);
            Object.DestroyImmediate(cube);
            // T-0061: tệp có ít mức hơn chuỗi đủ → cubemap chỉ có đúng số mức đó (không để mức thô chứa rác).
            var part = EnvironmentLighting.BuildCubemap(new byte[(6 * 16 + 6 * 4) * 4], 4, 2);
            Assert.AreEqual(2, part.mipmapCount);
            Object.DestroyImmediate(part);
            Assert.Throws<System.FormatException>(() => EnvironmentLighting.BuildCubemap(new byte[16], 2, 1));
        }

        [Test]
        public void Manifest_DocEnvironment()
        {
            var json = "{\"schema\":\"manifest/1\",\"gameId\":\"g\",\"engineVersion\":\"0.1.0\",\"schemaVersion\":1,\"tiers\":[\"vua\"]," +
                "\"startZone\":\"z1\",\"spawn\":{\"zone\":\"z1\",\"pos\":[0,0,0],\"yaw\":0}," +
                "\"zones\":[{\"id\":\"z1\",\"bounds\":{\"min\":[0,0],\"max\":[64,64]},\"parts\":{\"vua\":{\"core\":[],\"full\":[]}}}]," +
                "\"environment\":{\"hdri\":[{\"id\":\"t\",\"sh\":{\"path\":\"env/t/sh.json\",\"bytes\":1,\"sha256\":\"x\"}," +
                "\"envRaw\":{\"path\":\"env/t/env-rgbm.bin\",\"bytes\":1,\"sha256\":\"x\"}}],\"materials\":[]}}";
            var m = ManifestCheck.Parse(json);
            Assert.AreEqual("env/t/sh.json", m.EnvShPath);
            Assert.AreEqual("env/t/env-rgbm.bin", m.EnvRawPath);
        }
    }
}
