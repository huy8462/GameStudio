// T-0057, T-0058: lịch trình NPC theo giờ (qua nửa đêm), cá không ra khỏi ao 10 phút seed cố định (AC-05-07), hành vi tất định
// theo seed (FR-CHR-38), gia cầm tán loạn rồi tụ lại (AC-05-04), đàn theo con đầu (FR-CHR-26).
using NUnit.Framework;
using UnityEngine;

namespace GameStudio.Tests
{
    public class AgentTests
    {
        sealed class Pond : AnimalBrain.IWorld
        {
            public Vector3 Ground(Vector3 p, string family) => new Vector3(p.x, family == "ca" ? -0.35f : 0f, p.z);
            public bool InWater(Vector3 p) => Depth(p) > 0.05f;
            public float Depth(Vector3 p) => new Vector2(p.x - 30f, p.z).magnitude < 10f ? 1.2f : 0f; // ao tròn bán kính 10 m tại (30, 0)
            public Vector3 RandomPoint(AgentKind k, Pcg32 rng)
            {
                float a = (float)rng.Float() * 6.2832f, r = Mathf.Sqrt((float)rng.Float()) * k.Radius;
                return new Vector3(k.Home.x + Mathf.Cos(a) * r, 0, k.Home.y + Mathf.Sin(a) * r);
            }
        }

        static Agent Make(AgentKind k, int i, Vector3 at, uint seed)
        {
            var a = new Agent { K = k, Index = i, T = new GameObject("a" + i).transform, Rng = new Pcg32(seed + (uint)i), Renderers = new Renderer[0] };
            a.T.position = at;
            k.Members.Add(a);
            return a;
        }

        [Test]
        public void LichTrinhQuaNuaDem()
        {
            var n = new NpcInfo();
            n.Schedule.Add(new ScheduleEntry { From = 6, To = 18, Behavior = "goto" });
            n.Schedule.Add(new ScheduleEntry { From = 18, To = 6, Behavior = "idle" });
            Assert.AreEqual("goto", NpcBrain.Current(n, 6f).Behavior);
            Assert.AreEqual("idle", NpcBrain.Current(n, 18f).Behavior);
            Assert.AreEqual("idle", NpcBrain.Current(n, 2f).Behavior);
            Assert.IsNull(NpcBrain.Current(new NpcInfo(), 9f));
        }

        static Vector3[] RunFish(uint seed, out bool outside)
        {
            var k = new AgentKind { Id = "ca", Family = "ca", Walk = 0.6f, Run = 2f, BaseWalk = 0.6f, BaseRun = 2f, Home = new Vector2(30, 0), Radius = 12f, MinDepth = 0.4f, Rest = new[] { "idle" } };
            var w = new Pond();
            var fish = new Agent[10];
            for (int i = 0; i < fish.Length; i++) fish[i] = Make(k, i, new Vector3(30 + i * 0.5f, -0.35f, 0), seed);
            outside = false;
            float t = 0f;
            for (int s = 0; s < 6000; s++, t += 0.1f) // 10 phút
            {
                var player = new Vector3(30 + 11f * Mathf.Cos(t * 0.05f), 0, 11f * Mathf.Sin(t * 0.05f)); // đi quanh mép ao
                foreach (var f in fish)
                {
                    AnimalBrain.Tick(f, w, player, 0.1f, t);
                    if (w.Depth(f.T.position) < k.MinDepth) outside = true;
                }
            }
            var pos = new Vector3[fish.Length];
            for (int i = 0; i < fish.Length; i++) { pos[i] = fish[i].T.position; Object.DestroyImmediate(fish[i].T.gameObject); }
            return pos;
        }

        [Test]
        public void CaKhongRaKhoiAoVaTatDinh()
        {
            var a = RunFish(7, out bool outA);
            var b = RunFish(7, out bool outB);
            Assert.IsFalse(outA);
            Assert.IsFalse(outB);
            CollectionAssert.AreEqual(a, b);
        }

        [Test]
        public void GaTanLoanRoiTuLai()
        {
            var k = new AgentKind { Id = "ga", Family = "gia_cam", Walk = 0.5f, Run = 2.5f, BaseWalk = 0.5f, BaseRun = 2.5f, Flee = 4f, Temperament = "nhut_nhat", Home = new Vector2(0, 0), Radius = 3f, Rest = new[] { "idle" } };
            var w = new Pond();
            var g = Make(k, 0, new Vector3(1, 0, 0), 3);
            AnimalBrain.Tick(g, w, new Vector3(0, 0, 0), 0.1f, 0f);
            Assert.IsTrue(g.Scared && g.Moving);
            float until = g.Until;
            Assert.That(until, Is.InRange(3f, 6f));
            float t = 0f;
            for (; t < 30f; t += 0.1f) AnimalBrain.Tick(g, w, new Vector3(50, 0, 50), 0.1f, t); // người chơi đi xa
            Assert.IsFalse(g.Scared);
            Assert.Less(new Vector2(g.T.position.x, g.T.position.z).magnitude, 4f); // về gần nhà
            Object.DestroyImmediate(g.T.gameObject);
        }

        [Test]
        public void DanTheoConDau()
        {
            var k = new AgentKind { Id = "trau", Family = "thu4_lon", Walk = 1f, Run = 3f, BaseWalk = 1f, BaseRun = 3f, Herd = true, Home = new Vector2(0, 0), Radius = 40f, Rest = new[] { "idle" } };
            var w = new Pond();
            var lead = Make(k, 0, new Vector3(-20, 0, 0), 5);
            var b = Make(k, 1, new Vector3(-20, 0, 5), 5);
            float t = 0f;
            for (; t < 60f; t += 0.1f) { AnimalBrain.Tick(lead, w, new Vector3(500, 0, 0), 0.1f, t); AnimalBrain.Tick(b, w, new Vector3(500, 0, 0), 0.1f, t); }
            Assert.Less((lead.T.position - b.T.position).magnitude, 8f);
            Object.DestroyImmediate(lead.T.gameObject);
            Object.DestroyImmediate(b.T.gameObject);
        }
    }
}
