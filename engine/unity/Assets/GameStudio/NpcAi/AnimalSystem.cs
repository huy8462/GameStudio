// T-0047 (FR-CHR-10, 24, 25; MOD-CHR-04; AC-05-02), T-0057, T-0058 (FR-CHR-13, 17, 19, 26…33, 37, 38, 40). Động vật và NPC theo
// dữ liệu zones/<id>/animals/animals.json (bước animals: `animals[]`, `npcs[]`): mỗi mô hình nạp glb một lần (glTFast, animation
// Legacy) rồi nhân bản; màu theo bảng màu + colors. Hành vi: AnimalBrain (thú, gia cầm, chim, cá) và NpcBrain (lịch trình).
// LOD hành vi (FR-CHR-37): < 30 m mỗi khung, 30–80 m 8 Hz, > 80 m 2 Hz (dt dồn lại nên vị trí "nhảy cóc" đúng thời gian đã
// trôi); ẩn hình > 60 m (chim 120 m). Tránh va chạm cục bộ (FR-CHR-19): lực đẩy giữa cá thể gần < 1 m, chỉ trong vùng gần.
// T-0063 (FR-CHR-22): thú, gia cầm, người xa hơn 40 m vẽ bằng CrowdInstancing (LOD thấp, instancing) tới 80…200 m theo tier.
// NPC có hội thoại: đăng ký điểm tương tác "Nói chuyện" gắn theo NPC (InteractionSystem.Anchors).
using System.Collections.Generic;
using System.Threading.Tasks;
using GLTFast;
using UnityEngine;

namespace GameStudio
{
    public sealed class AnimalSystem : SystemBase, AnimalBrain.IWorld
    {
        public override string Id => "animals";
        public override int Order => GameStudio.Order.Characters;
        public const float VisibleM = 60f, VisibleBirdM = 120f, NearM = 30f, MidM = 80f, MidHz = 8f, FarHz = 2f, PushM = 1f;
        float nextCull, nextBark;
        readonly CrowdInstancing crowd = new CrowdInstancing();
        int crowdMax;

        EngineContext ctx;
        readonly List<Agent> agents = new List<Agent>();
        public int Count => agents.Count;
        public int NpcCount { get; private set; }
        public IReadOnlyList<Agent> Agents => agents;

        public static AnimalSystem Instance { get; private set; }

        public override void Init(EngineContext c) { ctx = c; Instance = this; }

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
            "chim" => new[] { "idle", "peck" },
            _ => new[] { "idle" },
        };

        async Task Load(string zone)
        {
            var json = ctx.Zones?.Text($"zones/{zone}/animals/animals.json");
            if (json == null) return;
            var doc = MiniJson.Obj(MiniJson.Parse(json));
            var root = new GameObject($"animals-{zone}").transform;
            foreach (var it in MiniJson.Arr(doc != null && doc.TryGetValue("animals", out var av) ? av : null) ?? new List<object>())
                await Spawn(zone, root, MiniJson.Obj(it), false);
            foreach (var it in MiniJson.Arr(doc != null && doc.TryGetValue("npcs", out var nv) ? nv : null) ?? new List<object>())
                await Spawn(zone, root, MiniJson.Obj(it), true);
            ctx.Perf?.Extra.Add("animals", $"{{\"zone\":\"{zone}\",\"agents\":{agents.Count},\"npcs\":{NpcCount}}}");
        }

        async Task Spawn(string zone, Transform root, Dictionary<string, object> o, bool npc)
        {
            if (o == null) return;
            var sp = MiniJson.Obj(o.TryGetValue("speed", out var spv) ? spv : null);
            var bs = MiniJson.Obj(o.TryGetValue("baseSpeed", out var bsv) ? bsv : null);
            var spawn = MiniJson.Obj(o.TryGetValue("spawn", out var sv) ? sv : null);
            var around = MiniJson.Arr(npc ? (o.TryGetValue("home", out var hv) ? hv : null) : spawn != null && spawn.TryGetValue("around", out var ar) ? ar : null);
            var k = new AgentKind
            {
                Id = MiniJson.Str(o, "id"), Family = MiniJson.Str(o, "family") ?? "nguoi",
                Walk = (float)MiniJson.Num(sp, "walk", 1), Run = (float)MiniJson.Num(sp, "run", 3),
                BaseWalk = (float)MiniJson.Num(bs, "walk", 1), BaseRun = (float)MiniJson.Num(bs, "run", 3),
                Scale = (float)MiniJson.Num(o, "scale", 1), Flee = (float)MiniJson.Num(o, "fleeRadius", 0),
                Home = around != null && around.Count >= 2 ? new Vector2(System.Convert.ToSingle(around[0]), System.Convert.ToSingle(around[1])) : Vector2.zero,
                Radius = (float)MiniJson.Num(spawn, "radiusM", 15), MinDepth = (float)MiniJson.Num(o, "minDepth", 0.4),
                Temperament = MiniJson.Str(o, "temperament") ?? "tho_o", Herd = o.TryGetValue("herd", out var hb) && hb is bool hbb && hbb,
            };
            if (k.Temperament == "san_dem") k.Night = NightChase.Read(MiniJson.Obj(o.TryGetValue("nightChase", out var ncv) ? ncv : null)) ?? new NightChase();
            k.Rest = RestClips(k.Family);
            var snd = MiniJson.Obj(o.TryGetValue("sounds", out var sdv) ? sdv : null);
            if (snd != null && snd.Count > 0)
            {
                k.Sounds = new Dictionary<string, string[]>();
                foreach (var kv in snd) { var l = MiniJson.Arr(kv.Value); if (l != null) k.Sounds[kv.Key] = l.ConvertAll(x => x as string).FindAll(x => x != null).ToArray(); }
            }
            int count = npc ? 1 : (int)MiniJson.Num(spawn, "count", 0);
            var import = new GltfImport(null, null, new PropMaterials(ctx.TreeBarkMaterial, ctx.TreeLeafMaterial));
            if (!await import.Load(ctx.Zones.Url($"zones/{zone}/animals/{MiniJson.Str(o, "model")}"), new ImportSettings { AnimationMethod = AnimationMethod.Legacy }))
            {
                ctx.Log.Warn("animals: không nạp được " + k.Id);
                return;
            }
            var colors = MiniJson.Obj(o.TryGetValue("colors", out var cv) ? cv : null);
            Transform proto = null;
            for (int i = 0; i < count; i++)
            {
                var go = new GameObject($"{k.Id}-{i}");
                go.transform.SetParent(root, false);
                Transform body;
                if (proto == null)
                {
                    body = new GameObject("model").transform;
                    body.SetParent(go.transform, false);
                    body.localScale = new Vector3(-k.Scale, k.Scale, k.Scale); // glTFast lật X
                    if (!await import.InstantiateMainSceneAsync(body)) { Object.Destroy(go); break; }
                    ApplyLook(body, MiniJson.Arr(o.TryGetValue("parts", out var pv) ? pv : null), colors, k.Family == "nguoi" || k.Family == "thu4_lon");
                    proto = body;
                    crowd.Bake(k, go.transform, body.GetComponentInChildren<Animation>());
                }
                else body = Object.Instantiate(proto, go.transform, false);
                var a = new Agent { K = k, Index = i, T = go.transform, A = body.GetComponentInChildren<Animation>(), Seed = Pcg32.DeriveSeed("animal", zone, k.Id, i), Renderers = go.GetComponentsInChildren<Renderer>() };
                if (npc) a.Npc = ReadNpc(o);
                Place(a, 0f);
                k.Members.Add(a);
                agents.Add(a);
                if (npc) Register(a);
            }
        }

        /// <summary>Trạng thái đầu của cá thể từ hạt giống (lúc sinh, và T-0064 khi bot bắt đầu: tất định dù nạp lâu ngắn).</summary>
        void Place(Agent a, float t)
        {
            var k = a.K;
            a.Rng = new Pcg32(a.Seed);
            a.Angle = (float)a.Rng.Float() * 360f;
            a.Chasing = a.Moving = false;
            if (k.Night != null) a.Hidden = !k.Night.IsNight(TimeOfDaySystem.Hour);
            if (a.Hidden) a.SetVisible(false); // ảnh QA (dt = 0) không chạy Cull
            var p = a.Npc != null ? new Vector3(k.Home.x, 0, k.Home.y) : RandomPoint(k, a.Rng);
            a.T.SetPositionAndRotation(Ground(p, k.Family), Quaternion.Euler(0, a.Npc != null ? a.Npc.Yaw : a.Angle, 0));
            AnimalBrain.Rest(a, t);
            a.NextSound = t + 3f + (float)a.Rng.Float() * 10f;
        }

        public void ResetForBot(float t) { foreach (var a in agents) Place(a, t); NightHunter.Reset(); }

        static NpcInfo ReadNpc(Dictionary<string, object> o)
        {
            var n = new NpcInfo
            {
                Id = MiniJson.Str(o, "id"), Name = MiniJson.Str(o, "name"), Dialogue = MiniJson.Str(o, "dialogue"), Yaw = (float)MiniJson.Num(o, "yaw", 0),
                LookAt = !(o.TryGetValue("lookAtPlayer", out var lv) && lv is bool lb && !lb), Interactable = o.TryGetValue("interactable", out var iv) && iv is bool ib && ib,
            };
            foreach (var it in MiniJson.Arr(o.TryGetValue("schedule", out var sv) ? sv : null) ?? new List<object>())
            {
                var e = MiniJson.Obj(it);
                var s = new ScheduleEntry { From = (float)MiniJson.Num(e, "from"), To = (float)MiniJson.Num(e, "to"), Behavior = MiniJson.Str(e, "behavior") ?? "idle", Clip = MiniJson.Str(e, "clip"), Radius = (float)MiniJson.Num(e, "radiusM", 6) };
                var tg = MiniJson.Arr(e.TryGetValue("target", out var tv) ? tv : null);
                if (tg != null && tg.Count == 2) { s.Target = new Vector2(System.Convert.ToSingle(tg[0]), System.Convert.ToSingle(tg[1])); s.HasTarget = true; }
                foreach (var q in MiniJson.Arr(e.TryGetValue("path", out var pv) ? pv : null) ?? new List<object>())
                {
                    var xz = MiniJson.Arr(q);
                    if (xz != null && xz.Count == 2) s.Path.Add(new Vector2(System.Convert.ToSingle(xz[0]), System.Convert.ToSingle(xz[1])));
                }
                n.Schedule.Add(s);
            }
            return n;
        }

        void Register(Agent a)
        {
            NpcCount++;
            InteractionSystem.Anchors[a.Npc.Id] = a.T;
            if (!a.Npc.Interactable || a.Npc.Dialogue == null || InteractionSystem.Instance == null) return;
            InteractionSystem.Instance.Points.Add(new InteractionSystem.Point
            {
                Id = "npc-" + a.Npc.Id, Label = "Nói chuyện với " + a.Npc.Name, Attach = a.Npc.Id, Kind = "start_dialogue", Dialogue = a.Npc.Dialogue, Radius = 2.5f,
            });
        }

        /// <summary>T-0047: mô hình một vật liệu "palette"; ảnh bảng màu rộng 2ⁿ ≥ 4 × cao 4 theo `parts` + colors. Tắt bóng con nhỏ.</summary>
        static void ApplyLook(Transform body, List<object> parts, Dictionary<string, object> colors, bool shadows)
        {
            Texture2D pal = null;
            if (parts != null && parts.Count > 0)
            {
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

        // AnimalBrain.IWorld
        public Vector3 RandomPoint(AgentKind k, Pcg32 rng)
        {
            for (int i = 0; i < 8; i++)
            {
                float a = (float)rng.Float() * Mathf.PI * 2f, r = Mathf.Sqrt((float)rng.Float()) * k.Radius;
                var p = new Vector3(k.Home.x + Mathf.Cos(a) * r, 0, k.Home.y + Mathf.Sin(a) * r);
                if (k.Family == "ca" || !InWater(p)) return p;
            }
            return new Vector3(k.Home.x, 0, k.Home.y);
        }

        public float Depth(Vector3 p)
        {
            var w = ctx.Water?.Find(p.x, p.z);
            var g = ctx.Terrain?.Find(p.x, p.z);
            return w != null && g != null ? w.HeightAt(p.x, p.z) - g.HeightAt(p.x, p.z) : 0f;
        }

        public bool InWater(Vector3 p) => Depth(p) > 0.05f;

        public Vector3 Ground(Vector3 p, string fam)
        {
            var g = ctx.Terrain?.Find(p.x, p.z);
            float y = g != null ? g.HeightAt(p.x, p.z) : 0f;
            if (fam == "ca")
            {
                var w = ctx.Water?.Find(p.x, p.z);
                y = w != null ? w.HeightAt(p.x, p.z) - 0.35f : y + 0.2f;
            }
            return new Vector3(p.x, y, p.z);
        }

        public override void Tick(float dt, float t)
        {
            // ?view= (ảnh QA, T-0038): đứng yên ở vị trí xuất hiện để ảnh lặp lại được.
            if (agents.Count == 0 || dt <= 0f) return;
            if (ctx.CameraOverride)
            {
                // Dáng đứng yên ở khung 0 của clip hiện tại.
                // T-0063: ảnh QA cũng vẽ dải đám đông xa như lúc chơi.
                var vc = ctx.Camera != null ? ctx.Camera.transform.position : Vector3.zero;
                float vf = CrowdInstancing.FarFor(ctx.Tier);
                foreach (var a in agents)
                {
                    if (a.A != null && a.Clip != null && a.A[a.Clip] != null) { a.A[a.Clip].time = 0f; a.A[a.Clip].speed = 0f; }
                    if (a.K.Night != null) a.Hidden = !a.K.Night.IsNight(TimeOfDaySystem.Hour); // giờ đặt sau lúc sinh
                    Cull(a, (a.T.position - vc).sqrMagnitude, vf);
                    if (a.Far) crowd.Add(a, 0f);
                }
                crowd.Draw();
                return;
            }
            var player = ctx.Player != null ? ctx.Player.position : new Vector3(1e6f, 0, 0);
            var cam = ctx.Camera != null ? ctx.Camera.transform.position : player;
            bool cull = t >= nextCull;
            if (cull) nextCull = t + 0.5f;
            bool bark = t >= nextBark;
            if (bark) nextBark = t + 1f;
            float crowdFar = CrowdInstancing.FarFor(ctx.Tier);
            foreach (var a in agents)
            {
                var pos = a.T.position;
                float d2 = (pos - cam).sqrMagnitude;
                bool bird = a.K.Family == "chim";
                if (cull) Cull(a, d2, crowdFar);
                if (a.Far) crowd.Add(a, t);
                // LOD hành vi: dồn dt, chạy khi đủ chu kỳ của dải khoảng cách.
                a.Accum += dt;
                float period = d2 < NearM * NearM ? 0f : d2 < MidM * MidM ? 1f / MidHz : 1f / FarHz;
                if (a.Accum < period) continue;
                float step = Mathf.Min(a.Accum, 1f);
                a.Accum = 0f;
                if (a.Npc != null)
                {
                    NpcBrain.Tick(a, this, player, step, t, ctx.Log, ctx.Nav);
                    if (bark) { var line = NpcBrain.Bark(a, player, t, ctx.State); if (line != null) GsBridge.Ui("{\"t\":\"info\",\"text\":" + UiBridgeSystem.Q(line) + "}"); }
                }
                else if (a.K.Night != null && !NightHunter.Tick(a, this, player, step, t, ctx.State)) { a.SetVisible(false); a.Far = false; }
                else AnimalBrain.Tick(a, this, player, step, t);
                if (period == 0f && !bird && a.K.Family != "ca") Push(a);
            }
            crowd.Draw();
            if (crowd.Drawn > crowdMax) { crowdMax = crowd.Drawn; if (ctx.Perf != null) ctx.Perf.Extra["crowd"] = $"{{\"farMax\":{crowdMax},\"farM\":{crowdFar:0}}}"; }
        }

        /// <summary>Dải hiển thị: đủ chi tiết / đám đông xa (CrowdInstancing) / ẩn.</summary>
        void Cull(Agent a, float d2, float crowdFar)
        {
            if (a.Hidden) { a.SetVisible(false); a.Far = false; return; }
            if (crowd.Has(a.K))
            {
                bool near = d2 < CrowdInstancing.NearM * CrowdInstancing.NearM;
                a.SetVisible(near);
                a.Far = !near && d2 < crowdFar * crowdFar;
                if (a.A != null) a.A.enabled = near; // dải xa không cần tính khung xương
            }
            else a.SetVisible(d2 < (a.K.Family == "chim" ? VisibleBirdM * VisibleBirdM : VisibleM * VisibleM));
        }

        /// <summary>Tránh va chạm cục bộ: đẩy nhẹ khỏi cá thể và người chơi gần hơn PushM (chỉ dải gần, n nhỏ).</summary>
        void Push(Agent a)
        {
            var pos = a.T.position;
            var acc = Vector3.zero;
            foreach (var b in agents)
            {
                if (b == a || b.K.Family == "chim" || b.K.Family == "ca") continue;
                var d = pos - b.T.position;
                d.y = 0;
                float dd = d.sqrMagnitude;
                if (dd < PushM * PushM && dd > 1e-6f) acc += d.normalized * (PushM - Mathf.Sqrt(dd)) * 0.5f;
            }
            if (acc.sqrMagnitude > 1e-6f) a.T.position = Ground(pos + acc, a.K.Family);
        }
    }
}
