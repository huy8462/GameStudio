// T-0033: đọc water.json + depth.r8, texture độ sâu, người chơi dừng ở mép nước sâu (PSC-WLD-09, PSC-CHR-02, FR-WLD-19).
using System;
using NUnit.Framework;
using UnityEngine;

namespace GameStudio.Tests
{
    public class WaterTests
    {
        const string Json = "{\"schema\":\"water-zone/1\",\"zone\":\"z1\",\"deepM\":1.2," +
            "\"grid\":{\"width\":33,\"height\":33,\"cellM\":4,\"originLocal\":[-64,-64]},\"bodies\":[{\"id\":\"ho\",\"kind\":\"ho\",\"level\":2}]}";

        /// <summary>Hồ sâu 3 m ở nửa z > 8, nông ngoài đó.</summary>
        static byte[] Depth()
        {
            var r8 = new byte[33 * 33];
            for (int r = 0; r < 33; r++) for (int c = 0; c < 33; c++) r8[r * 33 + c] = (byte)(-64 + r * 4 > 8 ? 30 : 0);
            return r8;
        }

        GameObject root;
        [SetUp] public void SetUp() => root = new GameObject("test-root");
        [TearDown] public void TearDown()
        {
            UnityEngine.Object.DestroyImmediate(root);
            var p = GameObject.Find("Player");
            if (p != null) UnityEngine.Object.DestroyImmediate(p);
        }

        [Test]
        public void WaterZone_DocVaTraDoSau()
        {
            var wz = WaterZone.Parse(Json, Depth());
            Assert.AreEqual(1, wz.Bodies);
            Assert.AreEqual(1.2f, wz.DeepM, 1e-5f);
            Assert.AreEqual(3f, wz.Depth.HeightAt(0, 20), 1e-4f);
            Assert.AreEqual(0f, wz.Depth.HeightAt(0, -20), 1e-4f);
            var t = WaterZone.DepthTexture(Depth(), 33, 33);
            Assert.AreEqual(TextureFormat.R8, t.format);
            UnityEngine.Object.DestroyImmediate(t);
            Assert.Throws<FormatException>(() => WaterZone.Parse(Json, new byte[10]));
        }

        [Test]
        public void NguoiChoi_DungOMepNuocSau()
        {
            var flat = new float[33 * 33];
            var g = new HeightGrid(33, 33, 4, -64, -64, flat);
            TerrainColliderBuilder.Build(g, root.transform);
            Physics.SyncTransforms();
            var terrain = new TerrainHeights();
            terrain.Set("z1", g);
            var water = new TerrainHeights();
            water.Set("z1", WaterZone.Parse(Json, Depth()).Depth);
            var pc = new PlayerController(new PlayerConfig(), terrain) { Water = water, DeepM = 1.2f };
            pc.Teleport(new Vector3(0, 0.05f, 0), 0);
            pc.Enable(true);
            var input = new InputState { Move = new Vector2(0, 1), Run = true };
            for (int i = 0; i < 90; i++) { pc.Tick(1f / 30f, input, 0f); Physics.SyncTransforms(); }
            // Độ sâu nội suy 0 m (z = 8) → 3 m (z = 12): vượt 1,2 m tại z = 9,6.
            Assert.Less(pc.Pos.z, 9.7f, "dừng ở mép nước sâu");
            Assert.Greater(pc.Pos.z, 4f, "vẫn đi được tới gần mép");
            pc.Destroy();
        }
    }
}
