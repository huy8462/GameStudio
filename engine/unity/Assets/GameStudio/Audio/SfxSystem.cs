// T-0059 (FR-AST-21, 22; FR-CHR-11, 28; MOD-RTM-11 SpatialPool). Âm hiệu ứng từ manifest.audio.sfx (nạp lúc cần, giữ trong
// bộ nhớ): bước chân người chơi theo bề mặt (`buoc-<mặt>`: nuoc khi lội, da khi dốc > 25°, co còn lại; thiếu thì `buoc`),
// nhịp theo tốc độ; tiếng động vật theo loài (animal.sounds: hành vi → id clip) phát ngẫu nhiên 6–15 s một lần khi < 25 m,
// tiếng `flee` khi bắt đầu chạy trốn; âm UI (`ui-click` khi tương tác, `ui-open` khi mở hội thoại). Tối đa 8 nguồn 3D đồng
// thời (FR-CHR-28), nguồn bận thì thay nguồn xa người nghe nhất. Không cấp phát trong vòng phát (pool cố định).
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Networking;

namespace GameStudio
{
    public sealed class SfxSystem : SystemBase
    {
        public override string Id => "sfx";
        public override int Order => GameStudio.Order.UiAudio + 1;
        public const int Voices = 8;
        public const float AnimalM = 25f, SteepDeg = 25f;

        EngineContext ctx;
        readonly string manifestUrl;
        readonly Dictionary<string, AudioClip> clips = new Dictionary<string, AudioClip>();
        readonly HashSet<string> loading = new HashSet<string>();
        readonly AudioSource[] voices = new AudioSource[Voices];
        AudioSource ui;
        Vector3 lastStep;
        float stepT;
        Pcg32 rng;
        public int Played { get; private set; }

        public SfxSystem(string manifestUrl) { this.manifestUrl = manifestUrl; }

        public override void Init(EngineContext c)
        {
            ctx = c;
            rng = new Pcg32(Pcg32.DeriveSeed("sfx", c.Manifest?.GameId ?? ""));
            if (c.Manifest == null || c.Manifest.Sfx.Count == 0) return;
            var root = new GameObject("GsSfx");
            for (int i = 0; i < Voices; i++)
            {
                var go = new GameObject("voice-" + i);
                go.transform.SetParent(root.transform, false);
                var s = voices[i] = go.AddComponent<AudioSource>();
                s.playOnAwake = false; s.spatialBlend = 1f; s.rolloffMode = AudioRolloffMode.Linear; s.minDistance = 2f; s.maxDistance = AnimalM;
            }
            ui = root.AddComponent<AudioSource>();
            ui.playOnAwake = false; ui.spatialBlend = 0f;
            InteractionSystem.OnDone += _ => PlayUi("ui-click");
            InteractionSystem.OnDialogue += _ => PlayUi("ui-open");
        }

        AudioClip Clip(string id)
        {
            if (id == null || ctx.Manifest == null) return null;
            if (clips.TryGetValue(id, out var c)) return c;
            if (!loading.Contains(id) && ctx.Manifest.Sfx.TryGetValue(id, out var path)) { loading.Add(id); Load(id, AudioManifest.Resolve(manifestUrl, path)); }
            return null;
        }

        async void Load(string id, string url)
        {
            using var req = UnityWebRequestMultimedia.GetAudioClip(url, AudioSystem.ClipType);
            await req.SendWebRequest();
            if (req.result == UnityWebRequest.Result.Success) { var c = DownloadHandlerAudioClip.GetContent(req); if (c != null) { c.name = id; clips[id] = c; } }
            else ctx.Log.Warn($"sfx: không tải được {id}");
        }

        public void PlayUi(string id)
        {
            var c = Clip(id);
            if (c != null && ui != null) { ui.PlayOneShot(c); Played++; }
        }

        /// <summary>Phát clip 3D tại p; hết nguồn rảnh thì lấy nguồn xa người nghe nhất (nếu xa hơn p).</summary>
        public bool PlayAt(string id, Vector3 p, float volume = 1f)
        {
            var c = Clip(id);
            if (c == null || voices[0] == null) return false;
            var ear = ctx.Camera != null ? ctx.Camera.transform.position : p;
            AudioSource pick = null;
            float far = (p - ear).sqrMagnitude;
            foreach (var v in voices)
            {
                if (!v.isPlaying) { pick = v; break; }
                float d = (v.transform.position - ear).sqrMagnitude;
                if (d > far) { far = d; pick = v; }
            }
            if (pick == null) return false;
            pick.transform.position = p;
            pick.clip = c; pick.volume = volume;
            pick.Play();
            Played++;
            return true;
        }

        public static string SurfaceId(bool water, float slopeDeg) => water ? "buoc-nuoc" : slopeDeg > SteepDeg ? "buoc-da" : "buoc-co";

        public override void Tick(float dt, float t)
        {
            if (voices[0] == null || ctx.Player == null || !ctx.Playing) return;
            // Bước chân.
            var pos = ctx.Player.position;
            float moved = new Vector2(pos.x - lastStep.x, pos.z - lastStep.z).magnitude;
            stepT += dt;
            float speed = moved / Mathf.Max(dt, 1e-3f);
            if (moved > 0.7f && stepT > 0.28f)
            {
                lastStep = pos; stepT = 0f;
                bool water = ctx.Water != null && ctx.Terrain != null && ctx.Water.Find(pos.x, pos.z) is var w && w != null
                    && ctx.Terrain.Find(pos.x, pos.z) is var g && g != null && w.HeightAt(pos.x, pos.z) > g.HeightAt(pos.x, pos.z) + 0.05f;
                var gg = ctx.Terrain?.Find(pos.x, pos.z);
                float slope = gg != null ? Vector3.Angle(ctx.Terrain.NormalAt(pos.x, pos.z), Vector3.up) : 0f;
                string id = SurfaceId(water, slope);
                if (!ctx.Manifest.Sfx.ContainsKey(id)) id = "buoc";
                PlayAt(id, pos, speed > 3f ? 0.9f : 0.6f);
            }
            else if (moved > 3f) lastStep = pos; // dịch chuyển tức thời
            // Tiếng động vật gần.
            var animals = AnimalSystem.Instance;
            if (animals == null) return;
            foreach (var a in animals.Agents)
            {
                if (a.K.Sounds == null || (a.T.position - pos).sqrMagnitude > AnimalM * AnimalM) continue;
                if (a.Scared && !a.SoundFlee) { a.SoundFlee = true; PlayAt(Pick(a, "flee"), a.T.position); continue; }
                if (!a.Scared) a.SoundFlee = false;
                if (t < a.NextSound) continue;
                a.NextSound = t + 6f + (float)rng.Float() * 9f;
                PlayAt(Pick(a, a.Moving ? "walk" : "idle"), a.T.position, 0.8f);
            }
        }

        string Pick(Agent a, string behavior)
        {
            if (!a.K.Sounds.TryGetValue(behavior, out var ids) && !a.K.Sounds.TryGetValue("idle", out ids)) return null;
            return ids.Length == 0 ? null : ids[(int)rng.Int(0, ids.Length - 1)];
        }
    }
}
