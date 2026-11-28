// T-0031 (TST: PSC-AST-11, DTO-AST-05 loopPoints, ADR-037; ERR-RTM-03): đọc manifest.audio và tính điểm nhảy vòng lặp.
using NUnit.Framework;

namespace GameStudio.Tests
{
    public class AudioTests
    {
        const string Head = @"""schema"": ""manifest/1"", ""gameId"": ""thu"", ""engineVersion"": ""0.1.0"", ""schemaVersion"": 1,
          ""tiers"": [""vua""], ""startZone"": ""z1"", ""spawn"": { ""zone"": ""z1"", ""pos"": [0, 0, 0], ""yaw"": 0 },
          ""zones"": [{ ""id"": ""z1"", ""bounds"": { ""min"": [-64, -64], ""max"": [64, 64] }, ""parts"": { ""vua"": { ""core"": [], ""full"": [] } } }]";

        static Manifest Parse(string audio) => ManifestCheck.Parse("{" + Head + (audio == null ? "" : ", \"audio\": " + audio) + "}");

        const string Amb = @"{ ""ambience"": [
            { ""zone"": ""z1"", ""todIds"": [""toi""], ""ref"": ""dem"", ""volume"": 0.3, ""loop"": true, ""durationS"": 2,
              ""file"": { ""path"": ""audio/dem.m4a"", ""bytes"": 10, ""sha256"": ""a"" } },
            { ""zone"": ""z1"", ""todIds"": [], ""ref"": ""gio"", ""volume"": 0.6, ""loop"": true,
              ""loopPoints"": { ""startS"": 0.1, ""endS"": 3.05 }, ""durationS"": 3.15,
              ""file"": { ""path"": ""audio/gio.m4a"", ""bytes"": 36000, ""sha256"": ""ab"" },
              ""sidecar"": { ""path"": ""audio/gio.audio.json"", ""bytes"": 200, ""sha256"": ""cd"" } },
            { ""zone"": ""z2"", ""todIds"": [], ""ref"": ""chim"", ""volume"": 1, ""loop"": false,
              ""file"": { ""path"": ""audio/chim.m4a"", ""bytes"": 1, ""sha256"": ""e"" } }
          ] }";

        [Test]
        public void ReadsAmbience()
        {
            var m = Parse(Amb);
            Assert.AreEqual(3, m.Ambience.Count);
            var g = AudioManifest.ForZone(m, "z1");
            Assert.AreEqual("gio", g.Ref, "ưu tiên mục không gắn mốc");
            Assert.AreEqual(0.6f, g.Volume, 1e-6f);
            Assert.IsTrue(g.HasLoopPoints);
            Assert.AreEqual(0.1, g.LoopStartS, 1e-9);
            Assert.AreEqual(3.05, g.LoopEndS, 1e-9);
            Assert.AreEqual("audio/gio.m4a", g.File.Path);
            Assert.AreEqual(36000, g.File.Bytes);
            Assert.AreEqual("audio/gio.audio.json", g.Sidecar.Path);
            Assert.IsFalse(m.Ambience[0].HasLoopPoints, "loop mà không có loopPoints thì không tự lặp theo điểm");
            Assert.AreEqual(new[] { "toi" }, m.Ambience[0].TodIds);
            Assert.AreEqual("chim", AudioManifest.ForZone(m, "z2").Ref);
            Assert.IsNull(AudioManifest.ForZone(m, "z9"));
        }

        [Test]
        public void NoAudioIsEmpty()
        {
            Assert.AreEqual(0, Parse(null).Ambience.Count);
            Assert.AreEqual(0, Parse("{}").Ambience.Count);
            Assert.IsNull(AudioManifest.ForZone(Parse(null), "z1"));
        }

        [TestCase(@"{ ""ambience"": [ { ""ref"": ""x"", ""file"": { ""path"": ""a.m4a"" } } ] }", "/audio/ambience/0/zone")]
        [TestCase(@"{ ""ambience"": [ { ""zone"": ""z1"", ""ref"": ""x"" } ] }", "/audio/ambience/0/file")]
        [TestCase(@"{ ""ambience"": [ { ""zone"": ""z1"", ""ref"": ""x"", ""volume"": 2, ""file"": { ""path"": ""a.m4a"" } } ] }", "/audio/ambience/0/volume")]
        [TestCase(@"{ ""ambience"": [ { ""zone"": ""z1"", ""ref"": ""x"", ""loopPoints"": { ""startS"": 2, ""endS"": 1 }, ""file"": { ""path"": ""a.m4a"" } } ] }", "/audio/ambience/0/loopPoints")]
        public void RejectsBadEntry(string audio, string path)
        {
            var e = Assert.Throws<ManifestException>(() => Parse(audio));
            Assert.AreEqual("ERR-RTM-03", e.Code);
            Assert.AreEqual(path, e.Path);
        }

        [Test]
        public void ResolvesNextToManifest()
        {
            Assert.AreEqual("https://x/pkg/audio/gio.m4a", AudioManifest.Resolve("https://x/pkg/manifest.json", "audio/gio.m4a"));
            Assert.AreEqual("audio/gio.m4a", AudioManifest.Resolve("manifest.json", "audio/gio.m4a"));
        }

        [Test]
        public void WrapsBySamples()
        {
            int s0 = AmbienceLoop.ToSamples(0.1, 48000), s1 = AmbienceLoop.ToSamples(3.05, 48000);
            Assert.AreEqual(4800, s0);
            Assert.AreEqual(146400, s1);
            Assert.AreEqual(0, AmbienceLoop.WrapSamples(0, s0, s1), "đệm đầu phát bình thường");
            Assert.AreEqual(s1 - 1, AmbienceLoop.WrapSamples(s1 - 1, s0, s1));
            Assert.AreEqual(s0, AmbienceLoop.WrapSamples(s1, s0, s1), "đúng endS → startS");
            Assert.AreEqual(s0 + 1600, AmbienceLoop.WrapSamples(s1 + 1600, s0, s1), "trễ một khung 1/30 s giữ phần dư");
            Assert.AreEqual(s0 + 7, AmbienceLoop.WrapSamples(s1 + (s1 - s0) + 7, s0, s1), "trễ hơn một vòng");
            Assert.AreEqual(5, AmbienceLoop.WrapSamples(5, 10, 10), "đoạn rỗng không nhảy");
            Assert.AreEqual(AmbienceLoop.ToSamples(0.1, 44100), 4410, "trình duyệt lấy mẫu lại 44,1 kHz");
        }

        [Test]
        public void WrapsBySeconds()
        {
            Assert.AreEqual(2.0, AmbienceLoop.WrapSeconds(2.0, 0.1, 3.05), 1e-9);
            Assert.AreEqual(0.1, AmbienceLoop.WrapSeconds(3.05, 0.1, 3.05), 1e-9);
            Assert.AreEqual(0.133, AmbienceLoop.WrapSeconds(3.083, 0.1, 3.05), 1e-9);
        }
    }
}
