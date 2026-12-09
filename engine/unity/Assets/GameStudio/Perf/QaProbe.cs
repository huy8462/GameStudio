// T-0065 (điều kiện G-E7; FR-QA-08, PSC-CHR-07, MOD-CHR-10): lệnh kiểm qua UiCommand, CHỈ ở mode=test (không mở cho người chơi):
//   setflag:<id>                  GameState set_flag (vật visibleIf hiện, NavMesh dựng lại ô chạm)
//   navprobe:<x0>,<z0>,<x1>,<z1>  in một dòng "GS_NAVPROBE {json}": trạng thái dựng lại (rebuilds, khung tối đa từ lúc dựng lại),
//                                 mỗi họ tác nhân: NavMesh.Raycast đoạn (x0,z0)→(x1,z1) có bị chặn, đường CalculatePath dài bao nhiêu.
using System.Globalization;
using System.Text;
using UnityEngine;
using UnityEngine.AI;

namespace GameStudio
{
    public static class QaProbe
    {
        public static bool Try(EngineContext ctx, string k, string arg)
        {
            if (ctx == null || ctx.Mode != Mode.Test) return false;
            switch (k)
            {
                case "setflag": ctx.State?.Apply("set_flag", arg, 1, true); return true;
                case "navprobe": Debug.Log("GS_NAVPROBE " + Probe(ctx, arg)); return true;
            }
            return false;
        }

        static string F(double v) => System.Math.Round(v, 2).ToString(CultureInfo.InvariantCulture);

        public static string Probe(EngineContext ctx, string arg)
        {
            var p = arg.Split(',');
            var sb = new StringBuilder("{");
            var n = ctx.Nav?.Builder.Active;
            if (n == null || p.Length < 4) return "{\"error\":\"no-nav-or-args\"}";
            float x0 = Num(p[0]), z0 = Num(p[1]), x1 = Num(p[2]), z1 = Num(p[3]);
            sb.Append("\"sources\":").Append(n.Sources.Count).Append(",\"rebuilds\":").Append(n.Rebuilds)
              .Append(",\"allDone\":").Append(n.Queue.AllDone ? "true" : "false")
              .Append(",\"rebuildFrameMsMax\":").Append(F(n.RebuildFrameMsMax)).Append(",\"rebuildFramesOver100\":").Append(n.RebuildFramesOver100)
              .Append(",\"rebuildCallMsMax\":").Append(F(n.RebuildCallMsMax)).Append(",\"callMsMax\":").Append(F(n.CallMsMax))
              .Append(",\"frameMsMaxWhileBuilding\":").Append(F(n.FrameMsMax)).Append(",\"framesOver100\":").Append(n.FramesOver100)
              .Append(",\"version\":").Append(ctx.State != null ? ctx.State.Version : -1).Append(",\"agents\":[");
            var a = At(ctx, x0, z0);
            var b = At(ctx, x1, z1);
            for (int i = 0; i < n.Doc.Agents.Count; i++)
            {
                var t = n.Doc.Agents[i].Type;
                int id = ctx.Nav.Builder.AgentTypeId(t);
                var f = new NavMeshQueryFilter { agentTypeID = id, areaMask = NavMesh.AllAreas };
                bool sa = NavMesh.SamplePosition(a, out var ha, 3f, f), sb2 = NavMesh.SamplePosition(b, out var hb, 3f, f);
                bool blocked = sa && sb2 && NavMesh.Raycast(ha.position, hb.position, out var hr, f);
                var path = new NavMeshPath();
                float len = -1f;
                if (sa && sb2 && NavMesh.CalculatePath(ha.position, hb.position, f, path) && path.status == NavMeshPathStatus.PathComplete)
                {
                    len = 0f;
                    for (int c = 1; c < path.corners.Length; c++) len += Vector3.Distance(path.corners[c - 1], path.corners[c]);
                }
                if (i > 0) sb.Append(',');
                sb.Append("{\"type\":\"").Append(t).Append("\",\"sampled\":").Append(sa && sb2 ? "true" : "false")
                  .Append(",\"blocked\":").Append(blocked ? "true" : "false")
                  .Append(",\"straightM\":").Append(F(Vector3.Distance(a, b))).Append(",\"pathM\":").Append(F(len)).Append('}');
            }
            return sb.Append("]}").ToString();
        }

        static Vector3 At(EngineContext ctx, float x, float z)
        {
            float y = ctx.Terrain != null ? ctx.Terrain.HeightAt(x, z) : 0f;
            return new Vector3(x, float.IsNaN(y) ? 0f : y, z);
        }

        static float Num(string s) => float.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : 0f;
    }
}
