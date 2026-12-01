// T-0059: bước chân theo bề mặt (FR-CHR-11), âm nền theo mốc thời điểm (FR-AST-20), manifest.audio.sfx.
using System.Collections.Generic;
using NUnit.Framework;

namespace GameStudio.Tests
{
    public class SfxTests
    {
        [Test]
        public void BeMatBuocChan()
        {
            Assert.AreEqual("buoc-nuoc", SfxSystem.SurfaceId(true, 40f));
            Assert.AreEqual("buoc-da", SfxSystem.SurfaceId(false, 30f));
            Assert.AreEqual("buoc-co", SfxSystem.SurfaceId(false, 5f));
        }

        [Test]
        public void AmNenTheoMoc()
        {
            var m = new Manifest();
            var o = MiniJson.Obj(MiniJson.Parse(
                "{\"audio\":{\"sfx\":{\"ga-cuc\":\"audio/ga-cuc.m4a\"},\"ambience\":[" +
                "{\"zone\":\"z1\",\"todIds\":[],\"ref\":\"gio\",\"volume\":0.6,\"loop\":true,\"durationS\":3,\"file\":{\"path\":\"audio/gio.m4a\"}}," +
                "{\"zone\":\"z1\",\"todIds\":[\"dem\",\"hoang-hon\"],\"ref\":\"de-keu\",\"volume\":0.5,\"loop\":true,\"durationS\":6,\"file\":{\"path\":\"audio/de-keu.m4a\"}}]}}"));
            AudioManifest.Read(o, m);
            Assert.AreEqual("audio/ga-cuc.m4a", m.Sfx["ga-cuc"]);
            Assert.AreEqual("gio", AudioManifest.ForZoneTod(m, "z1", "trua").Ref);
            Assert.AreEqual("de-keu", AudioManifest.ForZoneTod(m, "z1", "dem").Ref);
            Assert.AreEqual("gio", AudioManifest.ForZoneTod(m, "z1", null).Ref);
        }
    }
}
