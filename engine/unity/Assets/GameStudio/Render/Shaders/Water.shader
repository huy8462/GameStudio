// T-0033 (MOD-WLD-14 shader nước; FR-WLD-18 theo tier; PSC-WLD-09 độ sâu). HLSL viết tay như TerrainSplat (T-0029).
// Thấp (_Quality 0): màu theo độ sâu + pháp tuyến động. Vừa trở lên (_Quality ≥ 1): thêm phản chiếu bầu trời
// (cubemap HDRI, T-0030) theo Fresnel và bọt bờ (độ sâu < _FoamDepth). Cao/Tối đa: phản chiếu cảnh, khúc xạ: chưa có.
// Độ sâu đọc từ _DepthTex (R8, 0,1 m/bậc, lưới collider LOD1) theo toạ độ thế giới XZ trong _DepthRect.
Shader "GameStudio/Water"
{
    Properties
    {
        _DepthTex ("Độ sâu (R8, 0,1 m/bậc)", 2D) = "black" {}
        _DepthRect ("x0, z0, rộng, sâu (m)", Vector) = (0, 0, 1, 1)
        _Shallow ("Màu nông", Color) = (0.25, 0.55, 0.55, 0.55)
        _Deep ("Màu sâu", Color) = (0.05, 0.18, 0.25, 0.92)
        _DeepAt ("Độ sâu đạt màu sâu (m)", Float) = 3
        _FoamDepth ("Bọt bờ dưới (m)", Float) = 0.35
        _Flow ("Hướng chảy xz, tốc độ", Vector) = (1, 0, 0.3, 0)
        _Quality ("Mức tier (0 Thấp, 1 Vừa+)", Float) = 1
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "Queue" = "Transparent" "RenderPipeline" = "UniversalPipeline" }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite Off
            Cull Off

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_fog

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            TEXTURE2D(_DepthTex); SAMPLER(sampler_DepthTex);

            CBUFFER_START(UnityPerMaterial)
                float4 _DepthTex_ST;
                float4 _DepthRect;
                half4 _Shallow, _Deep;
                float _DeepAt, _FoamDepth, _Quality;
                float4 _Flow;
            CBUFFER_END
            float _GsTime; // T-0038: thời gian shader do EngineRunner đặt (0 khi chụp ?view= cho visual regression)

            struct Attributes { float4 positionOS : POSITION; };
            struct Varyings { float4 positionCS : SV_POSITION; float3 positionWS : TEXCOORD0; float fogFactor : TEXCOORD1; };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                VertexPositionInputs p = GetVertexPositionInputs(v.positionOS.xyz);
                o.positionCS = p.positionCS;
                o.positionWS = p.positionWS;
                o.fogFactor = ComputeFogFactor(p.positionCS.z);
                return o;
            }

            // Pháp tuyến từ tổng 4 sóng sin theo hướng chảy (không cần texture).
            float3 WaveNormal(float2 xz, float t)
            {
                float2 d0 = normalize(_Flow.xy + float2(1e-4, 0));
                float2 d1 = float2(-d0.y, d0.x);
                float2 dirs[4] = { d0, d1, normalize(d0 + d1), normalize(d0 - d1) };
                float freq[4] = { 0.35, 0.6, 1.1, 1.9 };
                float amp[4] = { 0.06, 0.04, 0.025, 0.015 };
                float2 g = 0;
                [unroll] for (int k = 0; k < 4; k++)
                {
                    float ph = dot(dirs[k], xz) * freq[k] + t * (0.8 + freq[k]) * (0.5 + _Flow.z);
                    g += dirs[k] * freq[k] * amp[k] * cos(ph);
                }
                return normalize(float3(-g.x, 1, -g.y));
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float2 xz = i.positionWS.xz;
                float depth = SAMPLE_TEXTURE2D(_DepthTex, sampler_DepthTex, (xz - _DepthRect.xy) / _DepthRect.zw).r * 25.5;
                half4 col = lerp(_Shallow, _Deep, saturate(depth / _DeepAt));

                float3 n = WaveNormal(xz, _GsTime);
                float3 v = GetWorldSpaceNormalizeViewDir(i.positionWS);
                Light sun = GetMainLight();
                half diff = saturate(dot(n, sun.direction)) * 0.6 + 0.4;
                half3 rgb = col.rgb * sun.color * diff + SampleSH(n) * col.rgb * 0.3;

                float3 h = normalize(sun.direction + v);
                rgb += sun.color * pow(saturate(dot(n, h)), 180) * 1.5;   // lấp lánh mặt trời

                if (_Quality >= 1)
                {
                    half fres = 0.02 + 0.98 * pow(1 - saturate(dot(n, v)), 5);
                    half3 refl = GlossyEnvironmentReflection(reflect(-v, n), 0.05h, 1.0h);
                    rgb = lerp(rgb, refl, fres * 0.8);
                    half foam = saturate(1 - depth / _FoamDepth) * (0.6 + 0.4 * sin(_GsTime * 2 + xz.x * 1.7 + xz.y * 1.3));
                    rgb = lerp(rgb, half3(0.92, 0.95, 0.95), foam * 0.7);
                    col.a = max(col.a, foam);
                }
                col.a = saturate(col.a * saturate(depth * 4 + 0.15)); // mép rất nông gần trong suốt
                rgb = MixFog(rgb, i.fogFactor);
                return half4(rgb, col.a);
            }
            ENDHLSL
        }
    }
    FallBack "Hidden/Universal Render Pipeline/FallbackError"
}
