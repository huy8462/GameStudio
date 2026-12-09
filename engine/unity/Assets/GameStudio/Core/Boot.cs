// T-0022, T-0019, T-0021 (MOD-RTM-01, IF-RTM-01, SEQ-RTM-01, STM-RTM-01; PSC-RTM-01; ERR-RTM-02, 03, 04): trình tự khởi động.
// chọn tier → nạp và kiểm manifest → tạo hệ thống theo Order → nạp core zone xuất phát → làm ấm shader → SanSang (trang hiện nút "Chơi").
using System;
using System.Threading.Tasks;
using UnityEngine; // GetAwaiter cho AsyncOperation
using UnityEngine.Networking;

namespace GameStudio
{
    public static class Boot
    {
        public static async Task<Engine> Run(EngineRunner host, BootOptions opt)
        {
            var mode = opt.ParsedMode;
            var ctx = new EngineContext
            {
                Camera = host.mainCamera,
                Clock = new GameClock(mode == Mode.Test),
                Bus = new EventBus(),
                Log = new UnityLog(),
                Mode = mode,
                Input = new InputState(),
                Perf = host.Perf,
                TerrainMaterial = host.terrainMaterial,
                TerrainSplatMaterial = host.splatMaterial,
                WaterMaterial = host.waterMaterial,
                TreeBarkMaterial = host.treeBarkMaterial,
                TreeLeafMaterial = host.treeLeafMaterial,
                ImpostorMaterial = host.impostorMaterial,
                GrassMaterial = host.grassMaterial,
                SkyMaterial = host.skyMaterial,
            };
            var engine = new Engine(ctx);
            host.Attach(engine);
            try
            {
                var table = TierTable.Parse(host.tierTable != null ? host.tierTable.text : "{}");
                var choice = Detect.Decide(Detect.Read(), table, opt.tier);

                GsBridge.Progress("manifest", 0, 1);
                var manifest = ManifestCheck.Parse(await Fetch(opt.manifestUrl));
                // T-0079 (FR-WEB-18): xem trước chọn zone; zone lạ thì giữ startZone.
                if (opt.ParsedMode == Mode.Preview && !string.IsNullOrEmpty(opt.zone) && manifest.Zone(opt.zone) != null)
                    manifest.StartZone = opt.zone;
                ctx.Manifest = manifest;
                GsBridge.Progress("manifest", 1, 1);

                var tier = Detect.ClampToAvailable(choice.Tier, manifest.Tiers);
                ApplyTier.Apply(tier, host.urpByTier, engine);
                ctx.Log.Info($"tier={TierNames.Key(tier)} reason={choice.Reason} manual={choice.Manual}");

                Atmosphere.Apply(manifest, ctx, ctx.SkyMaterial); // T-0037: mốc thời điểm, trời, sương, gió, hậu kỳ (trước các hệ thống dùng gió)
                engine.Register(new InputSystemGs());
            engine.Register(new BotSystem()); // T-0060: bot playtest (?bot=)
                engine.Register(new PlayerSystem());
                engine.Register(new NavSystem()); // T-0019: NavMesh theo ô lúc nạp zone
                engine.Register(new GrassSystem()); // T-0036
                engine.Register(new VegetationSystem()); // T-0035
                engine.Register(new PlacementSystem()); // T-0045: đối tượng bố trí
                engine.Register(new AnimalSystem()); // T-0047: động vật theo JSON
                engine.Register(new TimeOfDaySystem()); // T-0051: mốc thời điểm, lightmap, chuyển mốc
                engine.Register(new LightsSystem()); // T-0052: đèn động theo dữ liệu
            engine.Register(new InteractionSystem()); // T-0054: biến game, điểm tương tác
            engine.Register(new DialogueSystem()); // T-0056: hội thoại tĩnh
            engine.Register(new SaveSystem()); // T-0054: lưu tiến trình IndexedDB
            engine.Register(new UiBridgeSystem()); // T-0055: HUD/menu HTML trên trang
                engine.Register(new RenderSystem());
                engine.Register(new AudioSystem(opt.manifestUrl, engine)); // T-0031: âm nền zone xuất phát (M4A, loopPoints)
            engine.Register(new SfxSystem(opt.manifestUrl)); // T-0059: bước chân, tiếng động vật, âm UI
                if (opt.ParsedMode == Mode.Preview) engine.Register(new EditModeSystem()); // T-0088: chế độ biên tập Web Studio
                foreach (var m in manifest.Modules) engine.EnableModule(m);

                engine.BeginLoad();
                var zones = new ZoneStreamer(manifest, opt.manifestUrl, engine, host.transform);
                zones.Progress += (done, total) => GsBridge.Progress("core", done, total);
                ctx.Zones = zones;
                await zones.LoadStart(manifest.StartZone);
                await EnvironmentLighting.Load(opt.manifestUrl, manifest, ctx.Log); // T-0030: SH + cubemap phản chiếu
                var hidden = new GameObject("trees-src"); // T-0035: cảnh glTF của cây chỉ để lấy mesh, không vẽ
                hidden.transform.SetParent(host.transform, false);
                hidden.SetActive(false);
                GsBridge.Progress("trees", 0, 1);
                ctx.Trees = await TreeAssets.LoadAll(opt.manifestUrl, manifest, ctx, hidden.transform);
                GsBridge.Progress("trees", 1, 1);

                // T-0021 (PSC-RTM-01): làm ấm shader của tier đã chọn, xong mới MarkReady (trang mới hiện nút "Chơi").
                GsBridge.Progress("warmup", 0, 1);
                var warm = await ShaderWarmup.Run(ctx.Tier);
                ctx.Perf?.Extra.Add("warmup", warm.Json());
                ctx.Log.Info($"warmup variants={warm.Variants} ms={warm.Ms:0} stepMax={warm.StepMsMax:0.0}");
                GsBridge.Progress("warmup", 1, 1);

                engine.MarkReady();
            }
            catch (ManifestException e)
            {
                // ERR-RTM-03: play chỉ hiện câu chung; dev/preview/test hiện đường dẫn trường.
                engine.Fail(mode == Mode.Play && e.Code == "ERR-RTM-03" ? "ERR-RTM-03 Dữ liệu game bị lỗi." : e.Code + " " + e.Message);
            }
            catch (Exception e)
            {
                ctx.Log.Error(e.ToString());
                engine.Fail(e.Message);
            }
            return engine;
        }

        static async Task<string> Fetch(string url)
        {
            if (string.IsNullOrEmpty(url)) throw new InvalidOperationException("Thiếu manifestUrl");
            using var req = UnityWebRequest.Get(url);
            await req.SendWebRequest();
            if (req.result != UnityWebRequest.Result.Success)
                throw new InvalidOperationException($"ERR-RTM-02 không tải được manifest: {req.error}");
            return req.downloadHandler.text;
        }
    }
}
