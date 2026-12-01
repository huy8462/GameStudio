// T-0035 (MOD-WLD-15 Impostor; PSC-WLD-11; FR-WLD-23). Impostor cây vẽ bằng Graphics.RenderMeshInstanced trên một quad
// đơn vị (x −0,5..0,5, y 0..1). Mỗi instance: ma trận TRS (vị trí gốc cây, yaw, tỉ lệ = cạnh khung nướng × scale cây).
// Quad quay theo trục đứng về phía camera; cột atlas chọn theo góc nhìn so với yaw của cây (8 hướng nướng bằng
// tree_gen.py, nhìn từ phía (sin a, −cos a) theo hệ Blender Z-lên = (sin a, ·, cos a)·(−1) sau đổi Y-lên của glTF).
Shader "GameStudio/Impostor"
{
    Properties
    {
        _BaseMap ("Atlas (views × 1)", 2D) = "white" {}
        _Views ("Số hướng", Float) = 8
        _Cutoff ("Alpha cắt", Float) = 0.5
    }

    SubShader
    {
        Tags { "RenderType" = "TransparentCutout" "Queue" = "AlphaTest" "RenderPipeline" = "UniversalPipeline" }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Cull Off

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #pragma multi_compile_fog

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                float _Views, _Cutoff;
            CBUFFER_END

            // T-0053: TEXCOORD1 = (cạnh, sin yaw, cos yaw, khoảng impostor) cho lưới gộp sẵn (ImpostorBatch.cs); 0 khi instancing.
            struct Attributes { float4 positionOS : POSITION; float2 uv : TEXCOORD0; float4 data : TEXCOORD1; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Varyings { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; float fogFactor : TEXCOORD1; half3 sh : TEXCOORD2; };

            Varyings Vert(Attributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                Varyings o;
                float3 root, fwd;
                float size;
                if (v.data.x > 0)
                {
                    root = TransformObjectToWorld(v.positionOS.xyz);       // lưới gộp: mọi đỉnh của cây ở gốc
                    size = v.data.x;
                    fwd = float3(v.data.y, 0, v.data.z);
                }
                else
                {
                    float4x4 m = GetObjectToWorldMatrix();
                    root = float3(m._m03, m._m13, m._m23);
                    size = length(float3(m._m00, m._m10, m._m20));
                    fwd = normalize(float3(m._m02, 0, m._m22));          // hướng +Z của cây (yaw)
                }
                float3 toCam = _WorldSpaceCameraPos - root;
                // Lưới gộp: cây gần hơn khoảng impostor do LOD0/LOD1 vẽ → thu quad về một điểm (cùng ngưỡng với VegetationSystem).
                if (v.data.w > 0 && dot(toCam.xz, toCam.xz) < v.data.w * v.data.w) size = 0;
                float3 flat = normalize(float3(toCam.x, 0, toCam.z) + float3(1e-4, 0, 0));
                float3 right = normalize(cross(float3(0, 1, 0), flat));
                float2 corner = float2(v.uv.x - 0.5, v.uv.y);
                float3 pos = root + right * (corner.x * size) + float3(0, 1, 0) * (corner.y * size);
                o.positionCS = TransformWorldToHClip(pos);

                // Góc camera quanh cây so với hướng cây → cột atlas.
                float a = atan2(dot(cross(fwd, flat), float3(0, 1, 0)), dot(fwd, flat));
                float col = floor(frac(a / (2 * PI) + 0.5 / _Views) * _Views);
                o.uv = float2((col + v.uv.x) / _Views, v.uv.y);
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                o.sh = SampleSH(float3(0, 1, 0));
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                half4 c = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv);
                clip(c.a - _Cutoff);
                Light sun = GetMainLight();
                half3 rgb = c.rgb * (sun.color * 0.55 + i.sh * 0.6);
                return half4(MixFog(rgb, i.fogFactor), 1);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
