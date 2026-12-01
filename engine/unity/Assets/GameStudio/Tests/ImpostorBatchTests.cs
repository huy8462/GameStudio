// T-0053: impostor gộp sẵn theo (lớp, loài, góc phần tư) (MOD-WLD-15, PSC-WLD-11; điều kiện G-E5 draw call).
using System.Collections.Generic;
using NUnit.Framework;
using UnityEngine;

namespace GameStudio.Tests
{
    public class ImpostorBatchTests
    {
        [Test]
        public void GopTheoLoaiVaGocPhanTu()
        {
            var mat = new Material(Shader.Find("Hidden/InternalErrorShader"));
            var l = new VegLayer
            {
                Species = new[] { "tree-a", "tree-b" },
                ImpostorDistance = 30f,
                Pos = new[] { new Vector3(-10, 0, -10), new Vector3(-12, 1, -9), new Vector3(10, 0, 10), new Vector3(10, 0, -10) },
                Yaw = new[] { 0f, 1f, 2f, 3f },
                Scale = new[] { 1f, 1f, 2f, 1f },
                SpeciesIdx = new byte[] { 0, 0, 0, 1 },
            };
            var trees = new Dictionary<string, TreeModel>
            {
                ["tree-a"] = new TreeModel { Id = "tree-a", Impostor = mat, SpanM = 10f },
                ["tree-b"] = new TreeModel { Id = "tree-b", Impostor = null, SpanM = 8f }, // không có atlas → bỏ
            };
            var items = ImpostorBatch.Build(new[] { l }, trees, Tier.Vua);
            Assert.AreEqual(2, items.Count); // tree-a ở góc (−,−) và (+,+)
            Assert.AreEqual(2, items[0].Trees);
            Assert.AreEqual(8, items[0].Mesh.vertexCount);
            Assert.AreEqual(1, items[1].Trees);
            // Hộp bao phủ quad đứng cao = cạnh (2 × 10 m) quanh gốc (10, 0, 10).
            Assert.IsTrue(items[1].Mesh.bounds.Contains(new Vector3(10, 19, 10)));
            foreach (var it in items) Object.DestroyImmediate(it.Mesh);
            Object.DestroyImmediate(mat);
        }
    }
}
