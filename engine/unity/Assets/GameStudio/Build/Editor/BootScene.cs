// T-0022 (MOD-RTM-01; SEQ-RTM-01): dựng cảnh Boot bằng mã: GameObject "GameStudio" (EngineRunner), camera, mặt trời.
// Cảnh không soạn tay; chạy lại PlayerBuild.Prepare là ra đúng cảnh này.
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace GameStudio.Build
{
    public static class BootScene
    {
        public const string Path = "Assets/GameStudio/Scenes/Boot.unity";
        public const string TerrainMaterialPath = "Assets/GameStudio/Render/Materials/Terrain.mat";
        public const string SplatMaterialPath = "Assets/GameStudio/Render/Materials/TerrainSplat.mat"; // T-0029
        public const string SplatShaderPath = "Assets/GameStudio/Render/Shaders/TerrainSplat.shader";
        public const string WaterMaterialPath = "Assets/GameStudio/Render/Materials/Water.mat"; // T-0033
        public const string WaterShaderPath = "Assets/GameStudio/Render/Shaders/Water.shader";
        public const string TierTablePath = "Assets/GameStudio/Tier/tier-table.json";

        public static void Create(RenderPipelineAsset[] urpByTier)
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            var camGo = new GameObject("Main Camera") { tag = "MainCamera" };
            var cam = camGo.AddComponent<Camera>();
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0.55f, 0.7f, 0.9f);
            cam.nearClipPlane = 0.3f;
            cam.farClipPlane = 1000f;
            var data = camGo.AddComponent<UniversalAdditionalCameraData>();
            data.antialiasing = AntialiasingMode.FastApproximateAntialiasing;
            data.renderPostProcessing = false;
            camGo.transform.position = new Vector3(0, 30, -60);
            camGo.AddComponent<AudioListener>();

            var sun = new GameObject("Sun").AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.shadows = LightShadows.Hard;
            sun.intensity = 1.2f;
            sun.transform.rotation = Quaternion.Euler(50, -30, 0);

            var runner = new GameObject("GameStudio").AddComponent<EngineRunner>(); // tên cố định: đích của SendMessage (IF-RTM-01)
            runner.mainCamera = cam;
            runner.urpByTier = urpByTier;
            runner.terrainMaterial = TerrainMaterial();
            runner.splatMaterial = ShaderMaterial(SplatShaderPath, SplatMaterialPath);
            runner.waterMaterial = ShaderMaterial(WaterShaderPath, WaterMaterialPath); // T-0033
            // T-0035: cây vẽ instancing: vỏ (Lit), lá (Lit alpha clip, hai mặt), impostor.
            runner.treeBarkMaterial = TreeMaterial("Assets/GameStudio/Render/Materials/TreeBark.mat", false);
            runner.treeLeafMaterial = TreeMaterial("Assets/GameStudio/Render/Materials/TreeLeaf.mat", true);
            runner.impostorMaterial = ShaderMaterial("Assets/GameStudio/Render/Shaders/Impostor.shader", "Assets/GameStudio/Render/Materials/Impostor.mat");
            runner.impostorMaterial.enableInstancing = true;
            runner.grassMaterial = ShaderMaterial("Assets/GameStudio/Render/Shaders/Grass.shader", "Assets/GameStudio/Render/Materials/Grass.mat"); // T-0036
            runner.grassMaterial.enableInstancing = true;
            EditorUtility.SetDirty(runner.grassMaterial);
            runner.skyMaterial = SkyMaterial(); // T-0037
            EditorUtility.SetDirty(runner.impostorMaterial);
            runner.tierTable = AssetDatabase.LoadAssetAtPath<TextAsset>(TierTablePath);
            if (runner.tierTable == null) throw new FileNotFoundException("Thiếu " + TierTablePath);

            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(Path));
            EditorSceneManager.SaveScene(scene, Path);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(Path, true) };
        }

        /// <summary>T-0029, T-0033: vật liệu của shader viết tay (splat, nước) nằm trong Render/Materials để WarmupBuild làm ấm.</summary>
        static Material ShaderMaterial(string shaderPath, string materialPath)
        {
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(shaderPath) ?? throw new FileNotFoundException("Thiếu " + shaderPath);
            var m = AssetDatabase.LoadAssetAtPath<Material>(materialPath);
            if (m == null)
            {
                m = new Material(shader);
                AssetDatabase.CreateAsset(m, materialPath);
            }
            m.shader = shader;
            EditorUtility.SetDirty(m);
            return m;
        }

        /// <summary>T-0035, T-0036: vật liệu cây (shader GameStudio/TreeWind, gió ở vertex), bật GPU instancing; lá: alpha clip
        /// 0,5 (_ALPHATEST_ON chỉ giữ cho khớp bộ làm ấm; shader cắt theo _AlphaClip), rung lá.</summary>
        static Material TreeMaterial(string path, bool leaf)
        {
            var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/GameStudio/Render/Shaders/TreeWind.shader")
                ?? throw new FileNotFoundException("Thiếu TreeWind.shader");
            var m = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (m == null)
            {
                m = new Material(shader);
                AssetDatabase.CreateAsset(m, path);
            }
            m.shader = shader;
            m.enableInstancing = true;
            m.SetFloat("_AlphaClip", leaf ? 1f : 0f);
            m.SetFloat("_Leaf", leaf ? 1f : 0f);
            m.SetFloat("_Cutoff", 0.5f);
            if (leaf) m.EnableKeyword("_ALPHATEST_ON"); else m.DisableKeyword("_ALPHATEST_ON");
            EditorUtility.SetDirty(m);
            return m;
        }

        /// <summary>T-0037: bầu trời thủ tục Skybox/Procedural (theo RenderSettings.sun), nằm trong Render/Materials để có trong bản build.</summary>
        static Material SkyMaterial()
        {
            const string path = "Assets/GameStudio/Render/Materials/Sky.mat";
            var m = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (m == null)
            {
                m = new Material(Shader.Find("Skybox/Procedural"));
                AssetDatabase.CreateAsset(m, path);
            }
            m.SetFloat("_SunDisk", 2f); // chất lượng cao
            EditorUtility.SetDirty(m);
            return m;
        }

        /// <summary>Vật liệu Lit tạo trong editor để shader không bị loại khi build (POC-U1). Tạm cho tới bước materials.</summary>
        static Material TerrainMaterial()
        {
            var m = AssetDatabase.LoadAssetAtPath<Material>(TerrainMaterialPath);
            if (m == null)
            {
                Directory.CreateDirectory(System.IO.Path.GetDirectoryName(TerrainMaterialPath));
                m = new Material(Shader.Find("Universal Render Pipeline/Lit"));
                AssetDatabase.CreateAsset(m, TerrainMaterialPath);
            }
            m.SetColor("_BaseColor", new Color(0.45f, 0.58f, 0.36f));
            m.SetFloat("_Smoothness", 0.1f);
            EditorUtility.SetDirty(m);
            return m;
        }
    }
}
