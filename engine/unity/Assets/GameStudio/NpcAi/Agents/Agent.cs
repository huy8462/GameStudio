// T-0057, T-0058 (MOD-CHR-04, 08; FR-CHR-10, 26…33, 37, 38, 40): dữ liệu chung của cá thể động vật và NPC, phát clip
// (CrossFade 0,2 s, tốc độ clip theo vận tốc để chân không trượt), đặt lên mặt đất/nước. Không cấp phát trong vòng hành vi.
using System.Collections.Generic;
using UnityEngine;

namespace GameStudio
{
    public sealed class AgentKind
    {
        public string Id, Family, Temperament = "tho_o";
        public float Walk, Run, BaseWalk, BaseRun, Scale, Flee, Radius, MinDepth = 0.4f;
        public bool Herd;
        public Vector2 Home;
        public string[] Rest;
        /// <summary>T-0059: animal.sounds (hành vi → id clip); null khi loài không có tiếng.</summary>
        public Dictionary<string, string[]> Sounds;
        /// <summary>T-0064: tính cách san_dem (animal.nightChase); null với loài khác.</summary>
        public NightChase Night;
        public readonly List<Agent> Members = new List<Agent>();
    }

    public sealed class NpcInfo
    {
        public string Id, Name, Dialogue;
        public bool LookAt = true, Interactable;
        public float Yaw;
        public readonly List<ScheduleEntry> Schedule = new List<ScheduleEntry>();
        public float LastBark = -1e6f;
    }

    public sealed class ScheduleEntry
    {
        public float From, To, Radius = 6f;
        public string Behavior = "idle", Clip;
        public Vector2 Target;
        public bool HasTarget;
        public readonly List<Vector2> Path = new List<Vector2>();
    }

    public sealed class Agent
    {
        public AgentKind K;
        public NpcInfo Npc;
        public int Index;
        public Transform T;
        public Animation A;
        public Pcg32 Rng;
        /// <summary>T-0064: hạt giống lúc sinh, để bot đặt lại cá thể về trạng thái đầu (tất định).</summary>
        public uint Seed;
        public Vector3 Target, Vel, LastPos;
        public float Until, Speed, Angle, Accum, StuckSince, Altitude;
        public bool Moving, Visible = true, Flying, Scared, SoundFlee;
        /// <summary>T-0063: đang ở dải đám đông xa (CrowdInstancing vẽ thay renderer).</summary>
        public bool Far;
        /// <summary>T-0064: sinh vật đêm ban ngày (ẩn, không chạy hành vi); đang đuổi người chơi.</summary>
        public bool Hidden, Chasing;
        public float NextSound;
        public int PathIdx;
        public Renderer[] Renderers;
        public string Clip;
        /// <summary>Đường NavMesh hiện tại (điểm góc), dùng lại mảng.</summary>
        public readonly Vector3[] Corners = new Vector3[32];
        public int CornerN, CornerI;

        public const float Blend = 0.2f;

        public void Play(string clip, float speed = 1f)
        {
            if (A == null || A.GetClip(clip) == null) return;
            if (Clip != clip)
            {
                A[clip].wrapMode = clip == "lie" || clip == "sit" || clip == "bend" ? WrapMode.ClampForever : WrapMode.Loop;
                A.CrossFade(clip, Blend);
                Clip = clip;
            }
            A[clip].speed = speed;
        }

        public bool HasClip(string clip) => A != null && A.GetClip(clip) != null;

        public void SetVisible(bool on)
        {
            if (Visible == on) return;
            Visible = on;
            foreach (var r in Renderers) r.enabled = on;
        }

        /// <summary>Đi một bước tới đích trên mặt phẳng; trả true khi tới (≤ 0,3 m).</summary>
        public bool StepTo(Vector3 target, float speed, float dt, AnimalBrain.IWorld w)
        {
            var pos = T.position;
            var to = target - pos;
            to.y = 0;
            if (to.sqrMagnitude < 0.09f) return true;
            var dir = to.normalized;
            var next = w.Ground(pos + dir * Mathf.Min(speed * dt, to.magnitude), K.Family);
            T.SetPositionAndRotation(next, Quaternion.Slerp(T.rotation, Quaternion.LookRotation(dir), Mathf.Clamp01(dt * 6f)));
            bool run = speed > (K.Walk + K.Run) * 0.5f;
            Play(run ? "run" : HasClip("walk") ? "walk" : "walk_slow", speed / Mathf.Max(0.05f, run ? K.BaseRun : K.BaseWalk));
            return false;
        }
    }
}
