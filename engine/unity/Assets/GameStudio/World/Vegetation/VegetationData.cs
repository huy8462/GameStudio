// T-0035 (MOD-WLD-15 dữ liệu; DTO-WLD-04 GSIN; PSC-WLD-10): đọc manifest.vegetation.trees, vegetation.json + instances-*.bin
// của zone thành mảng phẳng (không cấp phát khi vẽ).
using System;
using System.Collections.Generic;
using UnityEngine;

namespace GameStudio
{
    public sealed class TreeEntry
    {
        public string Id, Lod0, Lod1, Impostor;
        public float HeightM, SpanM;
        public int Views = 8;
    }

    /// <summary>Instance của một lớp trong một zone: vị trí, yaw (rad), tỉ lệ, chỉ số loài trong Species.</summary>
    public sealed class VegLayer
    {
        public string Id;
        public string[] Species = new string[0];
        public float ImpostorDistance = 30f;
        public Vector3[] Pos = new Vector3[0];
        public float[] Yaw = new float[0], Scale = new float[0];
        public byte[] SpeciesIdx = new byte[0];
        /// <summary>T-0035: khối chunk 64 m (GSIN đã sắp theo chunk): đoạn [Start, Start+Len) và hộp bao instance.</summary>
        public int[] ChunkStart = new int[0], ChunkLen = new int[0];
        public Bounds[] ChunkBounds = new Bounds[0];
        public int Count => Pos.Length;
    }

    public static class VegetationData
    {
        public static List<TreeEntry> ReadTrees(Dictionary<string, object> manifest)
        {
            var r = new List<TreeEntry>();
            var veg = MiniJson.Obj(manifest.TryGetValue("vegetation", out var v) ? v : null);
            var trees = MiniJson.Arr(veg != null && veg.TryGetValue("trees", out var t) ? t : null);
            if (trees == null) return r;
            foreach (var it in trees)
            {
                var o = MiniJson.Obj(it);
                if (o == null) continue;
                string P(string k) { var f = MiniJson.Obj(o.TryGetValue(k, out var fv) ? fv : null); return f != null ? MiniJson.Str(f, "path") : null; }
                var info = MiniJson.Obj(o.TryGetValue("impostorInfo", out var iv) ? iv : null);
                r.Add(new TreeEntry
                {
                    Id = MiniJson.Str(o, "id"),
                    Lod0 = P("lod0"),
                    Lod1 = P("lod1"),
                    Impostor = P("impostor"),
                    HeightM = (float)MiniJson.Num(o, "heightM"),
                    SpanM = info != null ? (float)MiniJson.Num(info, "spanM") : 0f,
                    Views = info != null ? (int)MiniJson.Num(info, "views") : 8,
                });
            }
            return r;
        }

        /// <summary>Đọc một lớp: mục trong vegetation.json và tệp GSIN (header 16 byte + count × float32[8]).</summary>
        public static VegLayer ReadLayer(Dictionary<string, object> entry, byte[] bin)
        {
            if (bin == null || bin.Length < 16 || bin[0] != 'G' || bin[1] != 'S' || bin[2] != 'I' || bin[3] != 'N')
                throw new FormatException("instances: không phải tệp GSIN");
            int count = (int)BitConverter.ToUInt32(bin, 8);
            if (bin.Length != 16 + count * 32) throw new FormatException($"instances: dài {bin.Length}, cần {16 + count * 32}");
            var sp = MiniJson.Arr(entry.TryGetValue("species", out var s) ? s : null);
            var l = new VegLayer
            {
                Id = MiniJson.Str(entry, "id"),
                ImpostorDistance = entry.TryGetValue("impostorDistance", out var d) && d is double dd ? (float)dd : 30f,
                Species = new string[sp?.Count ?? 0],
                Pos = new Vector3[count],
                Yaw = new float[count],
                Scale = new float[count],
                SpeciesIdx = new byte[count],
            };
            for (int i = 0; i < l.Species.Length; i++) l.Species[i] = sp[i] as string;
            var f = new float[count * 8];
            Buffer.BlockCopy(bin, 16, f, 0, count * 32);
            for (int i = 0; i < count; i++)
            {
                int o = i * 8;
                l.Pos[i] = new Vector3(f[o], f[o + 1], f[o + 2]);
                l.Yaw[i] = f[o + 3];
                l.Scale[i] = f[o + 6];
                l.SpeciesIdx[i] = (byte)Mathf.Clamp((int)f[o + 7], 0, 255);
            }
            ReadChunks(entry, l);
            return l;
        }

        /// <summary>Chỉ mục chunk {"cx_cz": [start, count]}; thiếu thì cả lớp là một khối. Hộp bao nới theo chiều cao cây tối đa.</summary>
        static void ReadChunks(Dictionary<string, object> entry, VegLayer l)
        {
            var idx = MiniJson.Obj(entry.TryGetValue("chunks", out var cv) ? cv : null);
            var starts = new List<int>();
            var lens = new List<int>();
            if (idx != null)
                foreach (var kv in idx)
                {
                    var a = MiniJson.Arr(kv.Value);
                    if (a == null || a.Count != 2 || !(a[0] is double s) || !(a[1] is double n)) continue;
                    starts.Add((int)s); lens.Add((int)n);
                }
            if (starts.Count == 0 && l.Count > 0) { starts.Add(0); lens.Add(l.Count); }
            l.ChunkStart = starts.ToArray();
            l.ChunkLen = lens.ToArray();
            l.ChunkBounds = new Bounds[starts.Count];
            for (int c = 0; c < starts.Count; c++)
            {
                var b = new Bounds(l.Pos[starts[c]], Vector3.zero);
                for (int i = starts[c]; i < starts[c] + lens[c] && i < l.Count; i++) b.Encapsulate(l.Pos[i]);
                b.Expand(new Vector3(24f, 48f, 24f)); // tán và chiều cao cây (≤ 24 m có tỉ lệ)
                b.center += new Vector3(0, 12f, 0);
                l.ChunkBounds[c] = b;
            }
        }
    }
}
