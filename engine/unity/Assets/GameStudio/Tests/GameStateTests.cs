// T-0054: biến game (FR-RTM-20, DTO-RTM-05), điều kiện biểu thức, hiệu ứng; khoá bản lưu (DTO-RTM-06).
using System.Collections.Generic;
using NUnit.Framework;

namespace GameStudio.Tests
{
    public class GameStateTests
    {
        static GameState Make() => GameState.From(new Dictionary<string, object>
        {
            ["lua"] = 0.0,
            ["gap_ong_ba"] = false,
            ["gat_lua"] = "chua_nhan",
            ["ghi_chu"] = "không phải nhiệm vụ", // chuỗi khác trạng thái nhiệm vụ → bỏ
        }, new[] { "bo_lua", "bo_lua", "" });

        [Test]
        public void PhanLoaiBienVaDieuKien()
        {
            var s = Make();
            CollectionAssert.AreEqual(new[] { "gap_ong_ba" }, s.Flags);
            CollectionAssert.AreEqual(new[] { "lua" }, s.Counters);
            CollectionAssert.AreEqual(new[] { "gat_lua" }, s.Quests);
            CollectionAssert.AreEqual(new[] { "bo_lua" }, s.Items);
            var c = s.Compile("quest.gat_lua.state == 'dang_lam' && counter.lua >= 3", "thu", out bool bad);
            Assert.IsFalse(bad);
            Assert.IsFalse(s.Check(c));
            Assert.IsTrue(s.Apply("quest_start", "gat_lua", 0, false));
            Assert.IsTrue(s.Apply("add_counter", "lua", 3, true));
            Assert.IsTrue(s.Check(c));
            Assert.IsTrue(s.Check(null)); // không điều kiện → luôn đúng
        }

        [Test]
        public void HieuUngVaLoi()
        {
            var s = Make();
            var warns = new List<string>();
            s.Warn = warns.Add;
            Assert.IsTrue(s.Apply("set_flag", "gap_ong_ba", 0, false));
            Assert.IsTrue(s.FlagV[0]);
            Assert.IsTrue(s.Apply("give_item", "bo_lua", 2, true));
            Assert.IsTrue(s.Apply("take_item", "bo_lua", 5, true));
            Assert.AreEqual(0, s.ItemV[0]); // không âm
            Assert.IsTrue(s.Apply("quest_complete", "gat_lua", 0, false));
            Assert.AreEqual(2, s.QuestV[0]);
            Assert.IsFalse(s.Apply("add_counter", "khong_co", 1, true));
            Assert.AreEqual(1, warns.Count);
            Assert.IsNull(s.Compile("counter.lua +", "thu", out bool bad));
            Assert.IsTrue(bad);
            Assert.IsNull(s.Compile("counter.lua + 1", "thu", out bad)); // không phải bool
            Assert.IsTrue(bad);
            var c = s.Compile("item.bo_lua == 0 && hour >= 0 && flag.gap_ong_ba", "thu", out bad);
            Assert.IsFalse(bad);
            Assert.IsTrue(s.Check(c));
        }

        [Test]
        public void KhoaBanLuu()
        {
            var m = new Manifest { GameId = "lang-que", DataHash = "sha256:abcdef0123456789", PublishVersion = 0 };
            Assert.AreEqual("lang-que@abcdef012345", SaveSystem.KeyFor(m));
            m.PublishVersion = 3;
            Assert.AreEqual("lang-que@3", SaveSystem.KeyFor(m));
        }
    }
}
