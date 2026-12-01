// T-0060 chẩn đoán: NavMesh dựng lúc chạy bằng NavMesh.CreateSettings + nguồn mesh có truy vấn được theo agentTypeID không.
using System.Collections.Generic;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.AI;

namespace GameStudio.Tests
{
    public class NavQueryTests
    {
        [Test]
        public void TruyVanTheoLoaiTacNhanTuTao()
        {
            var mesh = new Mesh();
            mesh.SetVertices(new List<Vector3> { new Vector3(-20, 0, -20), new Vector3(20, 0, -20), new Vector3(-20, 0, 20), new Vector3(20, 0, 20) });
            mesh.SetTriangles(new[] { 0, 2, 1, 1, 2, 3 }, 0);
            mesh.RecalculateBounds();
            var s = NavMesh.CreateSettings();
            s.agentRadius = 0.3f; s.agentHeight = 1.7f; s.agentSlope = 40; s.agentClimb = 0.35f;
            s.overrideVoxelSize = true; s.voxelSize = 0.2f; s.overrideTileSize = true; s.tileSize = 64;
            var src = new NavMeshBuildSource { shape = NavMeshBuildSourceShape.Mesh, sourceObject = mesh, transform = Matrix4x4.identity, area = 0 };
            var data = NavMeshBuilder.BuildNavMeshData(s, new List<NavMeshBuildSource> { src }, new Bounds(Vector3.zero, new Vector3(50, 10, 50)), Vector3.zero, Quaternion.identity);
            var inst = NavMesh.AddNavMeshData(data);
            try
            {
                var f = new NavMeshQueryFilter { agentTypeID = s.agentTypeID, areaMask = NavMesh.AllAreas };
                Assert.IsTrue(NavMesh.SamplePosition(new Vector3(1, 0.5f, 1), out var hit, 4f, f), "sample agentTypeID " + s.agentTypeID);
                var path = new NavMeshPath();
                Assert.IsTrue(NavMesh.CalculatePath(new Vector3(-10, 0, -10), new Vector3(10, 0, 10), f, path));
                Assert.AreEqual(NavMeshPathStatus.PathComplete, path.status);
            }
            finally
            {
                inst.Remove();
                NavMesh.RemoveSettings(s.agentTypeID);
                Object.DestroyImmediate(data);
                Object.DestroyImmediate(mesh);
            }
        }
    }
}
