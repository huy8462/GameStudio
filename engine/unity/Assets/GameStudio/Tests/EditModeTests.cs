// T-0088 (MOD-RTM-16 phần W3; FR-WEB-17, 21, 22): phép tính chế độ biên tập (chọn theo tia, bám đất/lưới), phân loại tệp áp
// nóng, gộp dữ liệu biên tập lên nguồn đóng gói, chuỗi JSON sự kiện.
using System.Collections.Generic;
using NUnit.Framework;
using UnityEngine;

namespace GameStudio.Tests
{
    public class EditModeTests
    {
        [Test]
        public void ChonDiemGanCameraNhat()
        {
            var ray = new Ray(Vector3.zero, Vector3.forward);
            var pts = new List<Vector3> { new Vector3(0.5f, 0, 20), new Vector3(0, 0, 10), new Vector3(5, 0, 5), new Vector3(0, 0, -3) };
            var radii = new List<float> { 1, 1, 1, 1 };
            Assert.AreEqual(1, EditPicking.Nearest(ray, pts, radii));
            Assert.AreEqual(-1, EditPicking.Nearest(new Ray(Vector3.zero, Vector3.up), pts, radii));
        }

        [Test]
        public void BamLuoi()
        {
            Assert.AreEqual(new Vector3(5, 2.3f, 10), EditPicking.Snap(new Vector3(6.2f, 2.3f, 8.9f), 5));
            Assert.AreEqual(new Vector3(1.5f, 0, -0.5f), EditPicking.Snap(new Vector3(1.4f, 0, -0.6f), 0.5f));
            Assert.AreEqual(new Vector3(1.23f, 0, 4.56f), EditPicking.Snap(new Vector3(1.23f, 0, 4.56f), 0));
        }

        [Test]
        public void GiaoTiaVoiDat()
        {
            var ray = new Ray(new Vector3(0, 10, 0), new Vector3(0, -1, 1).normalized);
            Assert.IsTrue(EditPicking.Ground(ray, (x, z) => 2f, out var hit));
            Assert.AreEqual(2f, hit.y, 1e-3f);
            Assert.AreEqual(8f, hit.z, 0.01f);
            // ngoài địa hình (NaN) → mặt phẳng y = 0
            Assert.IsTrue(EditPicking.Ground(ray, (x, z) => float.NaN, out var flat));
            Assert.AreEqual(10f, flat.z, 0.01f);
            Assert.IsFalse(EditPicking.Ground(new Ray(Vector3.up, Vector3.up), null, out _));
        }

        [Test]
        public void PhanKhungSangManHinh()
        {
            Assert.AreEqual(new Vector2(200, 300), EditPicking.FromFraction(0.25f, 0.25f, 800, 400));
        }

        [Test]
        public void PhanLoaiTepApNong()
        {
            Assert.AreEqual(RuntimeDataApplier.Target.Dialogue, RuntimeDataApplier.Classify("dialogue/ba-lan.json"));
            Assert.AreEqual(RuntimeDataApplier.Target.Npc, RuntimeDataApplier.Classify("entities/npc/ba-lan.json"));
            Assert.AreEqual(RuntimeDataApplier.Target.Animal, RuntimeDataApplier.Classify("entities/animals/ga.json"));
            Assert.AreEqual(RuntimeDataApplier.Target.Other, RuntimeDataApplier.Classify("world.json"));
        }

        [Test]
        public void ApNongKhongCoHeThongThiBaoReload()
        {
            var r = RuntimeDataApplier.Apply("{\"files\":{\"world.json\":{},\"dialogue/a.json\":{\"id\":\"a\"}}}", 0f);
            Assert.AreEqual("{\"applied\":[],\"reload\":[\"dialogue/a.json\",\"world.json\"]}", r);
            Assert.AreEqual("applied", GsBridge.LastEditorKind);
            Assert.AreEqual("{\"applied\":[],\"reload\":[]}", RuntimeDataApplier.Apply("không phải json", 0f));
        }

        [Test]
        public void GopDuLieuGiuPhanBuild()
        {
            var packaged = new Dictionary<string, object> { ["id"] = "ga", ["model"] = "assets/ga.glb", ["scale"] = 1.0, ["fleeRadius"] = 4.0 };
            var edited = new Dictionary<string, object> { ["id"] = "ga", ["model"] = "asset:ga@2", ["scale"] = 1.5 };
            var m = AnimalSystem.Merge(packaged, edited);
            Assert.AreEqual("assets/ga.glb", m["model"]);
            Assert.AreEqual(1.5, m["scale"]);
            Assert.AreEqual(4.0, m["fleeRadius"]);
        }

        [Test]
        public void ChuoiJson()
        {
            Assert.AreEqual("\"a\\\"b\\\\c\\u000a\"", MiniJson.Quote("a\"b\\c\n"));
            Assert.AreEqual("null", MiniJson.Quote(null));
        }
    }
}
