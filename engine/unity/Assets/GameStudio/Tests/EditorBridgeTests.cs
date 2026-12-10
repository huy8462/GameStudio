// T-0079: JSON số đo sống của khung xem trước (IF-WEB-05 stats) và bật/tắt theo mode (FR-WEB-20).
using NUnit.Framework;

namespace GameStudio.Tests
{
    public class EditorBridgeTests
    {
        [Test]
        public void StatsJson()
        {
            Assert.AreEqual("{\"fps\":29.5,\"drawCalls\":66,\"tris\":650000,\"memMB\":512}", EditorBridgeReceiver.Json(29.46f, 66, 650000, 512));
        }

        [Test]
        public void ChiBatKhiXemTruoc()
        {
            var r = new EditorBridgeReceiver();
            r.SetStream("1000", false);
            Assert.IsFalse(r.Active);
            r.SetStream("100", true);
            Assert.IsTrue(r.Active);
            r.SetStream("0", true);
            Assert.IsFalse(r.Active);
            r.Dispose();
        }
    }
}
