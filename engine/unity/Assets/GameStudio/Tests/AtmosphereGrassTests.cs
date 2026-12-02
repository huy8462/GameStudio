// T-0036, T-0037: chọn mốc thời điểm, màu nắng, cỏ theo tier, lưới cụm cỏ (FR-WLD-23, 24, 33…35).
using System.Collections.Generic;
using NUnit.Framework;
using UnityEngine;

namespace GameStudio.Tests
{
    public class AtmosphereGrassTests
    {
        [Test]
        public void ImpostorTheoTierTangDan()
        {
            Assert.AreEqual(20f, VegetationSystem.ImpostorMaxM(Tier.Vua));
            Assert.Less(VegetationSystem.ImpostorMaxM(Tier.Thap), VegetationSystem.ImpostorMaxM(Tier.Vua));
            Assert.Less(VegetationSystem.ImpostorMaxM(Tier.Vua), VegetationSystem.ImpostorMaxM(Tier.Cao));
            Assert.Greater(VegetationSystem.ImpostorMaxM(Tier.Thap), VegetationSystem.Lod0For(Tier.Thap));
            Assert.Less(VegetationSystem.Lod0For(Tier.Vua), VegetationSystem.Lod0For(Tier.Cao)); // T-0061
        }

        [Test]
        public void ChonMocMatTroiCaoDauTien()
        {
            var tod = MiniJson.Arr(MiniJson.Parse(
                "[{\"id\":\"sang\",\"hour\":6,\"sun\":{\"elevation\":5,\"azimuth\":100}},{\"id\":\"trua\",\"hour\":12,\"sun\":{\"elevation\":70,\"azimuth\":180}}]"));
            var s = Atmosphere.PickStop(tod);
            Assert.AreEqual("trua", s.Id);
            Assert.AreEqual(70f, s.Elevation);
            var dem = MiniJson.Arr(MiniJson.Parse("[{\"id\":\"dem\",\"hour\":22,\"sun\":{\"elevation\":-20,\"azimuth\":200}}]"));
            Assert.AreEqual("dem", Atmosphere.PickStop(dem).Id);
            Assert.AreEqual("mac-dinh", Atmosphere.PickStop(new List<object>()).Id);
            Assert.Greater(Atmosphere.SunColor(60).b, Atmosphere.SunColor(2).b);
        }

        [Test]
        public void CoTheoTierVaLuoiCum()
        {
            Assert.AreEqual(20f, GrassSystem.RadiusFor(Tier.Thap));
            Assert.AreEqual(35f, GrassSystem.RadiusFor(Tier.Vua));
            Assert.AreEqual(60f, GrassSystem.RadiusFor(Tier.Cao));
            var m = GrassSystem.Blades();
            Assert.AreEqual(9, m.vertexCount);
            Assert.AreEqual(3, m.triangles.Length / 3);
            Assert.AreEqual(1f, m.bounds.max.y, 1e-5f);
            Object.DestroyImmediate(m);
        }
    }
}
