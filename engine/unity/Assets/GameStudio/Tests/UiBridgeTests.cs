// T-0055: JSON trạng thái HUD gửi trang (SCR-RTM-02): nhãn hành động, nhiệm vụ đã nhận, vật phẩm khác 0; thoát chuỗi.
using System.Collections.Generic;
using NUnit.Framework;

namespace GameStudio.Tests
{
    public class UiBridgeTests
    {
        [Test]
        public void HudJson()
        {
            var s = GameState.From(new Dictionary<string, object> { ["gat_lua"] = "chua_nhan", ["an"] = "xong" }, new[] { "bo_lua", "gao" });
            s.Apply("give_item", "bo_lua", 2, true);
            Assert.AreEqual("{\"t\":\"hud\",\"action\":\"Nói \\\"chuyện\\\"\",\"quests\":[[\"an\",\"xong\"]],\"items\":[[\"bo_lua\",2]]}",
                UiBridgeSystem.Hud("Nói \"chuyện\"", s));
            Assert.AreEqual("{\"t\":\"hud\",\"action\":null,\"quests\":[],\"items\":[]}", UiBridgeSystem.Hud(null, null));
            Assert.AreEqual("\"a\\\\b\\u000a\"", UiBridgeSystem.Q("a\\b\n"));
        }
    }
}
