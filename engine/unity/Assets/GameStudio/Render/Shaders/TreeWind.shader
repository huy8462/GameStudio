// T-0036 (MOD-WLD-15 Wind; PSC-WLD-11 gió; FR-WLD-24). Vật liệu cây vẽ instancing (thay URP Lit của T-0035): PBR URP,
// alpha clip khi _AlphaClip > 0,5 (lá), gió ở vertex dùng chung cho cả ba pass (màu, bóng, depth):
//   phase = dot(gốc instance.xz, (0,13; 0,07)); h = y_obj / _TreeHeight
//   lắc thân = sin(t·1,7 + phase) · _GsWind · h² (theo hướng gió _GsWindDir); lá rung thêm sin(t·4 + 3·phase)·0,05·_GsWind
// _GsWind, _GsTime là biến toàn cục (weather.wind, tier Thấp = 0; ?view= = 0). T-0038: ShadowCaster, DepthOnly tự viết
// cùng CBUFFER (pass mượn của Lit đọc CBUFFER khác bố cục → ảnh lá không lặp lại giữa các lần nạp, depth không lắc theo gió).
// Từ khoá _ALPHATEST_ON giữ trên vật liệu lá chỉ để khớp bộ làm ấm cũ; shader không dùng.
Shader "GameStudio/TreeWind"
{
    Properties
    {
        _BaseMap ("Texture", 2D) = "white" {}
        _BaseColor ("Màu", Color) = (1, 1, 1, 1)
        _AlphaClip ("Cắt alpha (0/1)", Float) = 0
        _Cutoff ("Ngưỡng", Float) = 0.5
        _TreeHeight ("Cao cây (m)", Float) = 10
        _Leaf ("Là lá (0/1)", Float) = 0
        _Smoothness ("Độ bóng", Float) = 0.1
    }

    HLSLINCLUDE
    #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

    TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
    CBUFFER_START(UnityPerMaterial)
        float4 _BaseMap_ST;
        half4 _BaseColor;
        float _AlphaClip, _Cutoff, _TreeHeight, _Leaf, _Smoothness;
    CBUFFER_END
    float _GsTime; // T-0038: thời gian shader do EngineRunner đặt (0 khi chụp ?view= cho visual regression)
    float _GsWind;
    float4 _GsWindDir;

    float3 WindWS(float3 positionOS)
    {
        float4x4 m = GetObjectToWorldMatrix();
        float3 root = float3(m._m03, m._m13, m._m23);
        float phase = dot(root.xz, float2(0.13, 0.07));
        float h = saturate(positionOS.y / max(_TreeHeight, 0.1));
        float t = _GsTime;
        float sway = sin(t * 1.7 + phase) * _GsWind * h * h;
        float flutter = _Leaf * sin(t * 4.0 + phase * 3.0) * 0.05 * _GsWind;
        float3 ws = TransformObjectToWorld(positionOS);
        float2 dir = normalize(_GsWindDir.xy + float2(1e-4, 0));
        ws.xz += dir * (sway + flutter) * max(_TreeHeight, 1) * 0.08;
        ws.y += flutter * 0.5;
        return ws;
    }

    void ClipLeaf(float2 uv)
    {
        if (_AlphaClip > 0.5) clip(SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, uv).a * _BaseColor.a - _Cutoff);
    }

    struct AttrMin { float4 positionOS : POSITION; float3 normalOS : NORMAL; float2 uv : TEXCOORD0; UNITY_VERTEX_INPUT_INSTANCE_ID };
    struct VaryMin { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; };
    ENDHLSL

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
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile _ _ADDITIONAL_LIGHTS // T-0052 đèn động
            #pragma multi_compile_fog
            #pragma shader_feature_local_fragment _ALPHATEST_ON

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float2 uv : TEXCOORD2;
                float fogFactor : TEXCOORD3;
            };

            Varyings Vert(AttrMin v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                Varyings o;
                float3 ws = WindWS(v.positionOS.xyz);
                o.positionWS = ws;
                o.positionCS = TransformWorldToHClip(ws);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.uv = TRANSFORM_TEX(v.uv, _BaseMap);
                o.fogFactor = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i, bool front : SV_IsFrontFace) : SV_Target
            {
                half4 c = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv) * _BaseColor;
                if (_AlphaClip > 0.5) clip(c.a - _Cutoff);
                InputData input = (InputData)0;
                input.positionWS = i.positionWS;
                input.normalWS = normalize(i.normalWS) * (front ? 1 : -1);
                input.viewDirectionWS = GetWorldSpaceNormalizeViewDir(i.positionWS);
                input.shadowCoord = TransformWorldToShadowCoord(i.positionWS);
                input.fogCoord = i.fogFactor;
                input.bakedGI = SampleSH(input.normalWS);
                input.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(i.positionCS);
                input.shadowMask = half4(1, 1, 1, 1);
                SurfaceData s = (SurfaceData)0;
                s.albedo = c.rgb;
                s.smoothness = _Smoothness;
                s.occlusion = 1;
                s.alpha = 1;
                s.normalTS = half3(0, 0, 1);
                half4 col = UniversalFragmentPBR(input, s);
                col.rgb = MixFog(col.rgb, input.fogCoord);
                return half4(col.rgb, 1);
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }
            ZWrite On
            ZTest LEqual
            ColorMask 0
            Cull Off

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #pragma shader_feature_local_fragment _ALPHATEST_ON

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Shadows.hlsl"
            float3 _LightDirection;

            VaryMin Vert(AttrMin v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                VaryMin o;
                float3 ws = WindWS(v.positionOS.xyz);
                float3 n = TransformObjectToWorldNormal(v.normalOS);
                float4 cs = TransformWorldToHClip(ApplyShadowBias(ws, n, _LightDirection));
            #if UNITY_REVERSED_Z
                cs.z = min(cs.z, UNITY_NEAR_CLIP_VALUE);
            #else
                cs.z = max(cs.z, UNITY_NEAR_CLIP_VALUE);
            #endif
                o.positionCS = cs;
                o.uv = TRANSFORM_TEX(v.uv, _BaseMap);
                return o;
            }

            half4 Frag(VaryMin i) : SV_Target { ClipLeaf(i.uv); return 0; }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ZWrite On
            ColorMask R
            Cull Off

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #pragma shader_feature_local_fragment _ALPHATEST_ON

            VaryMin Vert(AttrMin v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                VaryMin o;
                o.positionCS = TransformWorldToHClip(WindWS(v.positionOS.xyz));
                o.uv = TRANSFORM_TEX(v.uv, _BaseMap);
                return o;
            }

            half Frag(VaryMin i) : SV_Target { ClipLeaf(i.uv); return i.positionCS.z; }
            ENDHLSL
        }
    }
    FallBack "Hidden/Universal Render Pipeline/FallbackError"
}
