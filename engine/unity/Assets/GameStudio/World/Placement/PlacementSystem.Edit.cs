// T-0088 (MOD-RTM-16 phần W3; FR-WEB-21, 22; UIUX SCR-SCN-01): phần chế độ biên tập của PlacementSystem.
// Chỉ đối tượng đặt tay (có id, từ world.placedObjects) mới chọn và kéo được; đối tượng theo luật (không id) chỉ để xem.
// Kéo sửa ma trận vẽ, vị trí phân loại LOD và collider ngay trong khung; bản đúng sau build vẫn do bước placement dựng.
using System.Collections.Generic;
using UnityEngine;

namespace GameStudio
{
    public sealed partial class PlacementSystem
    {
        public static PlacementSystem Instance { get; private set; }

        /// <summary>Một đối tượng đặt tay: id, vị trí, yaw (độ, quy ước Unity), tỉ lệ đều.</summary>
        public struct Editable
        {
            public string Id;
            public Vector3 Pos;
            public float YawDeg, Scale;
        }

        /// <summary>Mọi đối tượng có id (thứ tự ổn định theo asset rồi thứ tự trong tệp).</summary>
        public void Editables(List<Editable> into)
        {
            into.Clear();
            foreach (var k in kinds)
                for (int i = 0; i < k.Ids.Count; i++)
                    if (!string.IsNullOrEmpty(k.Ids[i]) && (k.Shown == null || k.Shown[i]))
                        into.Add(new Editable { Id = k.Ids[i], Pos = k.Pos[i], YawDeg = k.YawDeg[i], Scale = k.Scl[i] });
        }

        public bool Find(string id, out Editable e)
        {
            e = default;
            if (string.IsNullOrEmpty(id)) return false;
            foreach (var k in kinds)
            {
                int i = k.Ids.IndexOf(id);
                if (i < 0) continue;
                e = new Editable { Id = id, Pos = k.Pos[i], YawDeg = k.YawDeg[i], Scale = k.Scl[i] };
                return true;
            }
            return false;
        }

        /// <summary>Đặt lại tư thế đối tượng id (kéo gizmo). Trả false khi không có id đó.</summary>
        public bool SetInstance(string id, Vector3 p, float yawDeg, float scale)
        {
            if (string.IsNullOrEmpty(id)) return false;
            scale = Mathf.Max(0.05f, scale);
            foreach (var k in kinds)
            {
                int i = k.Ids.IndexOf(id);
                if (i < 0) continue;
                var rot = Quaternion.Euler(0, yawDeg, 0);
                float ratio = scale / Mathf.Max(0.05f, k.Scl[i]);
                k.All[i] = Matrix4x4.TRS(p, rot, new Vector3(-scale, scale, scale)); // glTFast lật X (như Load)
                k.Pos[i] = p;
                k.YawDeg[i] = yawDeg;
                k.Scl[i] = scale;
                var col = k.Col[i];
                if (col != null)
                {
                    col.transform.SetPositionAndRotation(p, rot);
                    // collider dựng theo tỉ lệ lúc nạp; đổi tỉ lệ thì nhân thêm phần chênh
                    col.transform.localScale *= ratio;
                }
                nextClassify = 0f;
                return true;
            }
            return false;
        }
    }
}
