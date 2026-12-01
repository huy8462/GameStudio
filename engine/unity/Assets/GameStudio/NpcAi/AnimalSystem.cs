// T-0047 (FR-CHR-10, 24, 25; MOD-CHR-04 phần animation, MOD-CHR-08 Wander/Graze/Flee tối thiểu; AC-05-02). Động vật theo
// dữ liệu: zones/<id>/animals/animals.json (bước animals) → mỗi loài nạp glb một lần (glTFast, animation Legacy), tạo
// spawn.count cá thể quanh `around` (Pcg32 theo seed cá thể), màu theo phần ghi đè bằng `colors`. Hành vi tối giản (graph
// đầy đủ E6): thú/gia cầm/người: nghỉ (clip nghỉ của họ) ↔ đi tới điểm ngẫu nhiên trong bán kính, tránh nước; chạy trốn
// khi người chơi < fleeRadius; chim bay vòng; cá bơi vòng dưới mặt nước. Chuyển clip CrossFade 0,2 s; tốc độ clip = vận tốc /
// baseSpeed để chân không trượt (FR-CHR-10). IK chân: chưa (ghi CR).
using System.Collections.Generic;
using System.Threading.Tasks;
using GLTFast;
using UnityEngine;

namespace GameStudio
{
    public sealed class AnimalSystem : SystemBase
    {
        public override string Id => "animals";
        public override int Order => GameStudio.Order.Characters;
        public const float Blend = 0.2f;
        /// <summary>Ẩn cá thể xa camera (bớt draw call skinning; A56 T-0047). Chim xa hơn vì bay cao.</summary>
        public const float VisibleM = 60f, VisibleBirdM = 120f;
        float nextCull;

        static void SetVisible(Agent a, bool on)
        {
            if (a.Visible == on) return;
            a.Visible = on;
            foreach (var r in a.Renderers) r.enabled = on;
        }

        sealed class Species
        {
            public string Id, Family;
            public float Walk, Run, BaseWalk, BaseRun, Scale, Flee;
            public Vector2 Home;
            public float Radius;
            public string[] Rest;
        }

        sealed class Agent
        {
            public Species S;
            public Transform T;
            public Animation A;
            public Pcg32 Rng;
            public Vector3 Target;
            public float Until, Speed, Angle;
            public bool Moving, Visible = true;
            public Renderer[] Renderers;
            public string Clip;
        }

        EngineContext ctx;
        readonly List<Agent> agents = new List<Agent>();
        public int Count => agents.Count;

        public override void Init(EngineContext c) { ctx = c; }

        public override void OnZoneLoaded(LoadedZone z) => _ = Guarded(z.Id);

        async Task Guarded(string zone)
        {
            ctx.PendingLoads++;
            try { await Load(zone); }
            catch (System.Exception e) { ctx.Log.Warn($"{Id}: {e.Message}"); }
            finally { ctx.PendingLoads--; }
        }

        static string[] RestClips(string fam) => fam switch
        {
            "thu4_nho" => new[] { "idle", "sniff", "eat", "sit" },
            "thu4_lon" => new[] { "idle", "graze", "tail" },
            "gia_cam" => new[] { "idle", "peck" },
            "nguoi" => new[] { "idle", "talk" },
            _ => new[] { "idle" },
        };

        async Task Load(string zone)
        {
            var json = ctx.Zones?.Text($"zones/{zone}/animals/animals.json");
            if (json == null) return;
            var doc = MiniJson.Obj(MiniJson.Parse(json));
            var arr = MiniJson.Arr(doc != null && doc.TryGetValue("animals", out var av) ? av : null);
            if (arr == null) return;
            var root = new GameObject($"animals-{zone}").transform;
            foreach (var it in arr)
            {
                var o = MiniJson.Obj(it);
                if (o == null) continue;
                var sp = MiniJson.Obj(o.TryGetValue("speed", out var spv) ? spv : null);
                var bs = MiniJson.Obj(o.TryGetValue("baseSpeed", out var bsv) ? bsv : null);
                var spawn = MiniJson.Obj(o.TryGetValue("spawn", out var sv) ? sv : null);
                var around = MiniJson.Arr(spawn != null && spawn.TryGetValue("around", out var ar) ? ar : null);
                var s = new Species
                {
                    Id = MiniJson.Str(o, "id"),
                    Family = MiniJson.Str(o, "family"),
                    Walk = (float)MiniJson.Num(sp, "walk", 1),
                    Run = (float)MiniJson.Num(sp, "run", 3),
                    BaseWalk = (float)MiniJson.Num(bs, "walk", 1),
                    BaseRun = (float)MiniJson.Num(bs, "run", 3),
                    Scale = (float)MiniJson.Num(o, "scale", 1),
                    Flee = (float)MiniJson.Num(o, "fleeRadius", 0),
                    Home = around != null && around.Count >= 2 ? new Vector2(System.Convert.ToSingle(around[0]), System.Convert.ToSingle(around[1])) : Vector2.zero,
                    Radius = (float)MiniJson.Num(spawn, "radiusM", 15),
                };
                s.Rest = RestClips(s.Family);
                int count = (int)MiniJson.Num(spawn, "count", 0);
                var colors = MiniJson.Obj(o.TryGetValue("colors", out var cv) ? cv : null);
                var import = new GltfImport(null, null, new PropMaterials(ctx.TreeBarkMaterial, ctx.TreeLeafMaterial));
                var settings = new ImportSettings { AnimationMethod = AnimationMethod.Legacy };
                if (!await import.Load(ctx.Zones.Url($"zones/{zone}/animals/{MiniJson.Str(o, "model")}"), settings))
                {
                    ctx.Log.Warn("animals: không nạp được " + s.Id);
                    continue;
                }
                // Dựng một bản bằng glTFast rồi nhân bản đồng bộ (Object.Instantiate giữ Animation + clip), tránh chờ glTFast
                // dựng lại từng cá thể (đo T-0047: 27 cá thể đôi khi treo khi chụp ?view=).
                Transform proto = null;
                for (int i = 0; i < count; i++)
                {
                    var go = new GameObject($"{s.Id}-{i}");
                    go.transform.SetParent(root, false);
                    Transform body;
                    if (proto == null)
                    {
                        body = new GameObject("model").transform;
                        body.SetParent(go.transform, false);
                        body.localScale = new Vector3(-s.Scale, s.Scale, s.Scale); // glTFast lật X
                        if (!await import.InstantiateMainSceneAsync(body)) { Object.Destroy(go); break; }
                        ApplyLook(body, MiniJson.Arr(o.TryGetValue("parts", out var pv) ? pv : null), colors, s.Family == "nguoi" || s.Family == "thu4_lon");
                        proto = body;
                    }
                    else body = Object.Instantiate(proto, go.transform, false);
                    var anim = body.GetComponentInChildren<Animation>();
                    var rng = new Pcg32(Pcg32.DeriveSeed("animal", zone, s.Id, i));
                    var a = new Agent { S = s, T = go.transform, A = anim, Rng = rng, Angle = (float)rng.Float() * 360f, Renderers = go.GetComponentsInChildren<Renderer>() };
                    var p = RandomPoint(s, rng);
                    go.transform.position = Ground(p, s.Family);
                    go.transform.rotation = Quaternion.Euler(0, a.Angle, 0);
                    Rest(a, 0f);
                    agents.Add(a);
                }
            }
            ctx.Perf?.Extra.Add("animals", $"{{\"zone\":\"{zone}\",\"agents\":{agents.Count}}}");
        }

        /// <summary>T-0047 (A56: 357 draw call): mô hình một vật liệu "palette" + ảnh bảng màu N×1 theo `parts`; dựng lại ảnh với
        /// màu ghi đè của animal.colors (Closest, không mip), gán cho mọi bản sao của loài. Tắt bóng với con nhỏ (&lt; 0,6 m).</summary>
        static void ApplyLook(Transform body, List<object> parts, Dictionary<string, object> colors, bool shadows)
        {
            Texture2D pal = null;
            if (parts != null && parts.Count > 0)
            {
                // Cùng kích thước ảnh bảng màu trong glb: rộng luỹ thừa 2 ≥ 4, cao 4 (creature_gen.py).
                int w = 4;
                while (w < parts.Count) w *= 2;
                pal = new Texture2D(w, 4, TextureFormat.RGBA32, false) { filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp, name = "palette" };
                for (int i = 0; i < w; i++)
                {
                    var pt = MiniJson.Obj(parts[Mathf.Min(i, parts.Count - 1)]);
                    string name = MiniJson.Str(pt, "name"), hex = MiniJson.Str(pt, "color");
                    if (colors != null && colors.TryGetValue(name ?? "", out var hv) && hv is string over) hex = over;
                    var col = ColorUtility.TryParseHtmlString(hex ?? "#808080", out var c) ? c : Color.gray;
                    for (int y = 0; y < 4; y++) pal.SetPixel(i, y, col);
                }
                pal.Apply(false, true);
            }
            foreach (var r in body.GetComponentsInChildren<Renderer>())
            {
                r.shadowCastingMode = shadows ? UnityEngine.Rendering.ShadowCastingMode.On : UnityEngine.Rendering.ShadowCastingMode.Off;
                if (pal != null) r.material.SetTexture("_BaseMap", pal);
            }
        }

        Vector3 RandomPoint(Species s, Pcg32 rng)
        {
            for (int k = 0; k < 8; k++)
            {
                float a = (float)rng.Float() * Mathf.PI * 2f, r = Mathf.Sqrt((float)rng.Float()) * s.Radius;
                var p = new Vector3(s.Home.x + Mathf.Cos(a) * r, 0, s.Home.y + Mathf.Sin(a) * r);
                if (s.Family == "ca" || s.Family == "chim" || !InWater(p)) return p;
            }
            return new Vector3(s.Home.x, 0, s.Home.y);
        }

        bool InWater(Vector3 p)
        {
            var w = ctx.Water?.Find(p.x, p.z);
            var g = ctx.Terrain?.Find(p.x, p.z);
            return w != null && g != null && w.HeightAt(p.x, p.z) > g.HeightAt(p.x, p.z) + 0.05f;
        }

        Vector3 Ground(Vector3 p, string fam)
        {
            var g = ctx.Terrain?.Find(p.x, p.z);
            float y = g != null ? g.HeightAt(p.x, p.z) : 0f;
            if (fam == "ca")
            {
                var w = ctx.Water?.Find(p.x, p.z);
                y = w != null ? w.HeightAt(p.x, p.z) - 0.35f : y + 0.2f;
            }
            else if (fam == "chim") y += 9f;
            return new Vector3(p.x, y, p.z);
        }

        void Play(Agent a, string clip, float speed = 1f)
        {
            if (a.A == null || a.A.GetClip(clip) == null) return;
            if (a.Clip != clip)
            {
                a.A[clip].wrapMode = clip == "lie" || clip == "sit" || clip == "bend" ? WrapMode.ClampForever : WrapMode.Loop;
                a.A.CrossFade(clip, Blend);
                a.Clip = clip;
            }
            a.A[clip].speed = speed;
        }

        void Rest(Agent a, float t)
        {
            a.Moving = false;
            a.Until = t + 2f + (float)a.Rng.Float() * 5f;
            Play(a, a.S.Rest[(int)a.Rng.Int(0, a.S.Rest.Length - 1)]);
        }

        public override void Tick(float dt, float t)
        {
            if (agents.Count == 0 || dt <= 0f) return;
            var player = ctx.Player != null ? ctx.Player.position : new Vector3(1e6f, 0, 0);
            bool cull = t >= nextCull;
            if (cull) nextCull = t + 0.5f;
            var cam = ctx.Camera != null ? ctx.Camera.transform.position : player;
            foreach (var a in agents)
            {
                var pos = a.T.position;
                if (cull) SetVisible(a, (pos - cam).sqrMagnitude < (a.S.Family == "chim" ? VisibleBirdM * VisibleBirdM : VisibleM * VisibleM));
                if (a.S.Family == "chim" || a.S.Family == "ca")
                {
                    // Bay/bơi vòng quanh nhà: vận tốc theo walk, clip fly/swim.
                    a.Angle += dt * a.S.Walk / Mathf.Max(2f, a.S.Radius) * Mathf.Rad2Deg;
                    var c = new Vector3(a.S.Home.x, 0, a.S.Home.y);
                    var dir = Quaternion.Euler(0, a.Angle, 0) * Vector3.forward;
                    var p = Ground(c + dir * a.S.Radius * 0.6f, a.S.Family);
                    a.T.SetPositionAndRotation(p, Quaternion.LookRotation(Quaternion.Euler(0, 90, 0) * dir));
                    Play(a, a.S.Family == "chim" ? (Mathf.Sin(t * 0.3f + a.Angle) > 0.3f ? "glide" : "fly") : "swim");
                    continue;
                }
                bool flee = a.S.Flee > 0f && (player - pos).sqrMagnitude < a.S.Flee * a.S.Flee;
                if (flee && (!a.Moving || a.Speed < a.S.Run))
                {
                    var away = pos - player;
                    away.y = 0;
                    a.Target = pos + away.normalized * a.S.Flee * 1.5f;
                    a.Moving = true;
                    a.Speed = a.S.Run;
                    a.Until = t + 4f;
                }
                if (!a.Moving)
                {
                    if (t < a.Until) continue;
                    a.Target = RandomPoint(a.S, a.Rng);
                    a.Moving = true;
                    a.Speed = a.S.Walk;
                    a.Until = t + 20f;
                }
                var to = a.Target - pos;
                to.y = 0;
                if (to.sqrMagnitude < 0.09f || t > a.Until) { Rest(a, t); continue; }
                var step = to.normalized * Mathf.Min(a.Speed * dt, to.magnitude);
                var next = Ground(pos + step, a.S.Family);
                if (InWater(next)) { Rest(a, t); continue; }
                a.T.SetPositionAndRotation(next, Quaternion.Slerp(a.T.rotation, Quaternion.LookRotation(to.normalized), Mathf.Clamp01(dt * 6f)));
                bool run = a.Speed > (a.S.Walk + a.S.Run) * 0.5f;
                string clip = run ? "run" : (a.A != null && a.A.GetClip("walk") != null ? "walk" : "walk_slow");
                Play(a, clip, a.Speed / Mathf.Max(0.05f, run ? a.S.BaseRun : a.S.BaseWalk));
            }
        }
    }
}
