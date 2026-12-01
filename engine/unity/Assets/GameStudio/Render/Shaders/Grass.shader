// T-0036 (MOD-WLD-15 Grass; PSC-WLD-10 "cỏ runtime"; FR-WLD-23, 24). Cụm cỏ (T-0053: lưới mảnh gộp sẵn, không instancing): lưới cụm có
// màu theo chiều cao (gốc tối, ngọn sáng), gió lắc ngọn theo _GsWind (tắt ở tier Thấp), mờ dần ở mép bán kính (_FadeStart/_FadeEnd).
Shader "GameStudio/Grass"
{
    Properties
    {
        _Root ("Màu gốc", Color) = (0.16, 0.26, 0.08, 1)
        _Tip ("Màu ngọn", Color) = (0.48, 0.62, 0.24, 1)
        _FadeStart ("Bắt đầu mờ (m)", Float) = 25
        _FadeEnd ("Hết (m)", Float) = 35
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "Queue" = "Geometry+10" "RenderPipeline" = "UniversalPipeline" }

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

            CBUFFER_START(UnityPerMaterial)
                half4 _Root, _Tip;
                float _FadeStart, _FadeEnd;
            CBUFFER_END
            TEXTURE2D(_GsLmA); SAMPLER(sampler_GsLmA); TEXTURE2D(_GsLmB); float4 _GsLmRect; float _GsLmBlend, _GsLmOn; // T-0051
            float _GsTime; // T-0038: thời gian shader do EngineRunner đặt (0 khi chụp ?view= cho visual regression)
            float _GsWind;
            float4 _GsWindDir;

            // T-0053: lưới mảnh gộp sẵn (GrassSystem): POSITION = độ lệch đỉnh so với gốc cụm, TEXCOORD0 = (gốc thế giới, h 0..1).
            struct Attributes { float4 positionOS : POSITION; float4 rootH : TEXCOORD0; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct Varyings { float4 positionCS : SV_POSITION; half h : TEXCOORD0; float fogFactor : TEXCOORD1; half3 light : TEXCOORD2; };

            Varyings Vert(Attributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                Varyings o;
                float3 root = v.rootH.xyz;
                float d = distance(root.xz, _WorldSpaceCameraPos.xz);
                float shrink = 1 - saturate((d - _FadeStart) / max(_FadeEnd - _FadeStart, 0.01));
                float h = saturate(v.rootH.w);
                float3 ws = root + float3(v.positionOS.x, v.positionOS.y * shrink, v.positionOS.z);
                float phase = dot(root.xz, float2(0.31, 0.17));
                float2 dir = normalize(_GsWindDir.xy + float2(1e-4, 0));
                ws.xz += dir * sin(_GsTime * 2.3 + phase) * _GsWind * 0.25 * h * h;
                o.positionCS = TransformWorldToHClip(ws);
                o.h = h;
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                Light sun = GetMainLight();
                o.light = sun.color * (0.45 + 0.4 * saturate(sun.direction.y)) + SampleSH(float3(0, 1, 0)) * 0.6;
                if (_GsLmOn > 0.001) // T-0051: cỏ lấy ánh sáng nướng của mặt đất tại gốc
                {
                    float2 luv = (ws.xz - _GsLmRect.xy) / _GsLmRect.zw;
                    half4 a = SAMPLE_TEXTURE2D_LOD(_GsLmA, sampler_GsLmA, luv, 0), b = SAMPLE_TEXTURE2D_LOD(_GsLmB, sampler_GsLmA, luv, 0);
                    o.light = lerp(o.light, lerp(a.rgb * a.a, b.rgb * b.a, _GsLmBlend) * 8.0, _GsLmOn);
                }
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                half3 c = lerp(_Root.rgb, _Tip.rgb, i.h) * i.light;
                return half4(MixFog(c, i.fogFactor), 1);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
