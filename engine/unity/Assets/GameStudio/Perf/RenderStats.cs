// T-0022 (MOD-RTM-13; DTO-RTM-08 drawCalls, tris): bộ đếm render qua ProfilerRecorder (có giá trị trong bản release, POC-U1).
using System;
using System.Collections.Generic;
using UnityEngine;
using Unity.Profiling;

namespace GameStudio
{
    public sealed class RenderStats : IDisposable
    {
        ProfilerRecorder drawCalls, batches, tris, setPass;
        // T-0062 (BO-04: ≤ 32 vật liệu, bộ nhớ): số vật liệu đang tồn tại, bộ nhớ dùng, bộ nhớ texture (Memory, có trong bản release).
        ProfilerRecorder materials, usedMem, texMem;
        public long MaterialsMax { get; private set; }
        public long UsedMemMBMax { get; private set; }
        public long TextureMemMBMax { get; private set; }
        long sumDraw, sumTris, samples;

        // T-0062: bộ đếm "Material Count" không có giá trị trong bản Web release (A56/cục bộ đều 0) → tự đếm số vật liệu
        // khác nhau được vẽ: renderer đang thấy (quét mỗi 30 mẫu) + vật liệu vẽ trực tiếp qua Graphics.Render* (Note).
        public static bool Track;
        static readonly HashSet<Material> drawn = new HashSet<Material>();
        readonly HashSet<Material> seen = new HashSet<Material>();
        int rendererMats;
        /// <summary>Gọi ở chỗ vẽ trực tiếp (RenderParams) — không tốn gì khi không đo.</summary>
        public static void Note(Material m) { if (Track && m != null) drawn.Add(m); }

        public long DrawCallsMax { get; private set; }
        public long BatchesMax { get; private set; }
        public long TrisMax { get; private set; }
        public long SetPassMax { get; private set; }
        public bool Valid => drawCalls.Valid && DrawCallsMax > 0;
        public long DrawCallsAvg => samples == 0 ? 0 : sumDraw / samples;
        public long TrisAvg => samples == 0 ? 0 : sumTris / samples;

        public RenderStats()
        {
            drawCalls = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Draw Calls Count");
            batches = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count");
            tris = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Triangles Count");
            setPass = ProfilerRecorder.StartNew(ProfilerCategory.Render, "SetPass Calls Count");
            materials = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "Material Count");
            usedMem = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "Total Used Memory");
            texMem = ProfilerRecorder.StartNew(ProfilerCategory.Memory, "Texture Memory");
        }

        /// <summary>Lấy mẫu một khung; true khi khung này lập đỉnh draw call mới (T-0053: ghi tư thế đỉnh).</summary>
        public bool Sample()
        {
            long d = drawCalls.LastValue, t = tris.LastValue;
            bool peak = d > DrawCallsMax;
            DrawCallsMax = Math.Max(DrawCallsMax, d);
            BatchesMax = Math.Max(BatchesMax, batches.LastValue);
            TrisMax = Math.Max(TrisMax, t);
            SetPassMax = Math.Max(SetPassMax, setPass.LastValue);
            if (samples % 30 == 0) rendererMats = CountRenderers();
            seen.Clear();
            seen.UnionWith(drawn);
            drawn.Clear();
            MaterialsMax = Math.Max(MaterialsMax, Math.Max(materials.Valid ? materials.LastValue : 0, seen.Count + rendererMats));
            if (usedMem.Valid) UsedMemMBMax = Math.Max(UsedMemMBMax, usedMem.LastValue >> 20);
            if (texMem.Valid) TextureMemMBMax = Math.Max(TextureMemMBMax, texMem.LastValue >> 20);
            sumDraw += d; sumTris += t; samples++;
            return peak;
        }

        readonly HashSet<Material> scan = new HashSet<Material>();
        int CountRenderers()
        {
            scan.Clear();
            foreach (var r in UnityEngine.Object.FindObjectsByType<Renderer>(FindObjectsSortMode.None))
                if (r.enabled && r.isVisible)
                    foreach (var m in r.sharedMaterials) if (m != null) scan.Add(m);
            return scan.Count;
        }

        public long LastDrawCalls => drawCalls.LastValue;
        public long LastTris => tris.LastValue;

        public void Dispose()
        {
            drawCalls.Dispose(); batches.Dispose(); tris.Dispose(); setPass.Dispose();
            materials.Dispose(); usedMem.Dispose(); texMem.Dispose();
        }
    }
}
