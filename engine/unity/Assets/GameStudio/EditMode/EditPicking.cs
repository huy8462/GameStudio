// T-0088 (MOD-RTM-16 phần W3; FR-WEB-21, 22; UIUX SCR-SCN-01): phép tính thuần của chế độ biên tập (chọn theo tia, bám
// đất, bám lưới), tách khỏi MonoBehaviour để test EditMode. Chọn theo khoảng cách tia tới tâm đối tượng (không cần collider:
// đối tượng bố trí vẽ instanced, nhiều vật không có collider).
using System;
using System.Collections.Generic;
using UnityEngine;

namespace GameStudio
{
    public static class EditPicking
    {
        public const float MaxRayM = 600f, StepM = 1f;

        /// <summary>Khoảng cách vuông góc từ p tới tia; along = độ dài chiếu trên tia (âm = sau camera).</summary>
        public static float RayDistance(Ray r, Vector3 p, out float along)
        {
            var d = p - r.origin;
            along = Vector3.Dot(d, r.direction);
            return (d - r.direction * along).magnitude;
        }

        /// <summary>Chỉ số điểm gần camera nhất mà tia đi qua trong bán kính; -1 khi không trúng.</summary>
        public static int Nearest(Ray r, IReadOnlyList<Vector3> pts, IReadOnlyList<float> radii)
        {
            int best = -1;
            float bestAlong = float.MaxValue;
            for (int i = 0; i < pts.Count; i++)
            {
                float dist = RayDistance(r, pts[i], out float along);
                if (along <= 0f || along > MaxRayM || dist > radii[i]) continue;
                if (along < bestAlong) { bestAlong = along; best = i; }
            }
            return best;
        }

        /// <summary>Bám lưới theo trục x, z (grid ≤ 0 = không bám).</summary>
        public static Vector3 Snap(Vector3 p, float grid)
        {
            if (grid <= 0f) return p;
            return new Vector3(Mathf.Round(p.x / grid) * grid, p.y, Mathf.Round(p.z / grid) * grid);
        }

        /// <summary>Giao tia với mặt đất cho bởi height(x, z) (NaN ngoài địa hình): bước 1 m rồi chia đôi 12 lần.
        /// Không có địa hình dưới tia thì giao mặt phẳng y = 0.</summary>
        public static bool Ground(Ray r, Func<float, float, float> height, out Vector3 hit)
        {
            hit = default;
            Vector3 prev = r.origin;
            bool prevAbove = true;
            if (height != null)
                for (float s = StepM; s <= MaxRayM; s += StepM)
                {
                    var p = r.GetPoint(s);
                    float h = height(p.x, p.z);
                    if (float.IsNaN(h)) { prev = p; continue; }
                    bool above = p.y > h;
                    if (!above && prevAbove)
                    {
                        Vector3 a = prev, b = p;
                        for (int i = 0; i < 12; i++)
                        {
                            var m = (a + b) * 0.5f;
                            float hm = height(m.x, m.z);
                            if (!float.IsNaN(hm) && m.y <= hm) b = m; else a = m;
                        }
                        float hb = height(b.x, b.z);
                        hit = new Vector3(b.x, float.IsNaN(hb) ? b.y : hb, b.z);
                        return true;
                    }
                    prev = p;
                    prevAbove = above;
                }
            if (Mathf.Abs(r.direction.y) < 1e-4f) return false;
            float t = -r.origin.y / r.direction.y;
            if (t <= 0f || t > MaxRayM) return false;
            hit = r.GetPoint(t);
            return true;
        }

        /// <summary>Toạ độ màn hình Unity (gốc dưới-trái) từ phần khung (0..1, gốc trên-trái) trang gửi.</summary>
        public static Vector2 FromFraction(float fx, float fy, int w, int h) => new Vector2(Mathf.Clamp01(fx) * w, (1f - Mathf.Clamp01(fy)) * h);

        public static string F(float v) => v.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);
    }
}
