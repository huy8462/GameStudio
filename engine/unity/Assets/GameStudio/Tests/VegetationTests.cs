// T-0035: đọc GSIN và manifest.vegetation (DTO-WLD-04), quad impostor (MOD-WLD-15).
using System;
using System.Collections.Generic;
using NUnit.Framework;
using UnityEngine;

namespace GameStudio.Tests
{
    public class VegetationTests
    {
        static byte[] Gsin(params float[][] inst)
        {
            var b = new byte[16 + inst.Length * 32];
            b[0] = (byte)'G'; b[1] = (byte)'S'; b[2] = (byte)'I'; b[3] = (byte)'N';
            BitConverter.GetBytes((ushort)1).CopyTo(b, 4);
            BitConverter.GetBytes((uint)inst.Length).CopyTo(b, 8);
            for (int i = 0; i < inst.Length; i++) Buffer.BlockCopy(inst[i], 0, b, 16 + i * 32, 32);
            return b;
        }

        [Test]
        public void DocLopInstance()
        {
            var entry = MiniJson.Obj(MiniJson.Parse("{\"id\":\"rung\",\"file\":\"instances-rung.bin\",\"species\":[\"tree-a\",\"tree-b\"],\"impostorDistance\":25}"));
            var l = VegetationData.ReadLayer(entry, Gsin(new float[] { 1, 2, 3, 0.5f, 0, 0, 1.2f, 1 }, new float[] { -4, 5, 6, 0, 0, 0, 0.9f, 0 }));
            Assert.AreEqual(2, l.Count);
            Assert.AreEqual(new Vector3(1, 2, 3), l.Pos[0]);
            Assert.AreEqual(0.5f, l.Yaw[0]);
            Assert.AreEqual(1.2f, l.Scale[0], 1e-6f);
            Assert.AreEqual(1, l.SpeciesIdx[0]);
            Assert.AreEqual("tree-b", l.Species[l.SpeciesIdx[0]]);
            Assert.AreEqual(25f, l.ImpostorDistance);
            Assert.Throws<FormatException>(() => VegetationData.ReadLayer(entry, new byte[20]));
        }

        [Test]
        public void DocManifestCay()
        {
            var o = MiniJson.Obj(MiniJson.Parse(
                "{\"vegetation\":{\"trees\":[{\"id\":\"tree-a\",\"heightM\":9,\"crownRadiusM\":4," +
                "\"lod0\":{\"path\":\"trees/tree-a/lod0.glb\"},\"lod1\":{\"path\":\"trees/tree-a/lod1.glb\"}," +
                "\"impostor\":{\"path\":\"trees/tree-a/impostor.png\"},\"impostorInfo\":{\"views\":8,\"sizePx\":256,\"spanM\":17.2,\"pivotY\":8.6}}]}}"));
            List<TreeEntry> t = VegetationData.ReadTrees(o);
            Assert.AreEqual(1, t.Count);
            Assert.AreEqual("trees/tree-a/impostor.png", t[0].Impostor);
            Assert.AreEqual(17.2f, t[0].SpanM, 1e-4f);
            Assert.AreEqual(8, t[0].Views);
            Assert.AreEqual(0, VegetationData.ReadTrees(new Dictionary<string, object>()).Count);
        }

        [Test]
        public void QuadImpostor()
        {
            var q = VegetationSystem.Quad();
            Assert.AreEqual(4, q.vertexCount);
            Assert.AreEqual(0f, q.bounds.min.y, 1e-6f);
            Assert.AreEqual(1f, q.bounds.max.y, 1e-6f);
            UnityEngine.Object.DestroyImmediate(q);
        }
    }
}
