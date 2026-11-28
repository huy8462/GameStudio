// T-0029 (MOD-WLD-13 TerrainMaterial / "vật liệu splat URP"; FR-WLD-15, 16; DTO-WLD-03 layers.json; PSC-WLD-08).
// Trộn tối đa 4 lớp vật liệu theo splat-0 (RGBA = trọng số lớp 0..3). Toạ độ lấy theo vị trí thế giới XZ:
//   splat uv = (xz - _SplatRect.xy) / _SplatRect.zw  (hàng 0 của splat-0.png là z nhỏ nhất, T-0011),
//   lớp i uv = xz / _Tiling[i] (m mỗi lần lặp).
// Màu từ baseColor, độ nhám từ kênh G của ORM; ánh sáng URP PBR (UniversalFragmentPBR), bóng mặt trời theo tier.
// Chưa có: normal map lớp, triplanar (tier ≥ Cao), height blend, lớp 5–8 (splat-1).
Shader "GameStudio/TerrainSplat"
{
    Properties
    {
        _Splat0 ("Splat 0 (RGBA = lớp 0..3)", 2D) = "red" {}
        _Layer0 ("Lớp 0 baseColor", 2D) = "white" {}
        _Layer1 ("Lớp 1 baseColor", 2D) = "white" {}
        _Layer2 ("Lớp 2 baseColor", 2D) = "white" {}
        _Layer3 ("Lớp 3 baseColor", 2D) = "white" {}
        _Orm0 ("Lớp 0 ORM", 2D) = "white" {}
        _Orm1 ("Lớp 1 ORM", 2D) = "white" {}
        _Orm2 ("Lớp 2 ORM", 2D) = "white" {}
        _Orm3 ("Lớp 3 ORM", 2D) = "white" {}
        _SplatRect ("Splat x0, z0, rộng, sâu (m)", Vector) = (0, 0, 1, 1)
        _Tiling ("Lặp mỗi lớp (m)", Vector) = (4, 4, 6, 4)
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT
            #pragma multi_compile_fog

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            TEXTURE2D(_Splat0); SAMPLER(sampler_Splat0);
            TEXTURE2D(_Layer0); SAMPLER(sampler_Layer0);
            TEXTURE2D(_Layer1); TEXTURE2D(_Layer2); TEXTURE2D(_Layer3);
            TEXTURE2D(_Orm0); TEXTURE2D(_Orm1); TEXTURE2D(_Orm2); TEXTURE2D(_Orm3);

            CBUFFER_START(UnityPerMaterial)
                float4 _Splat0_ST, _Layer0_ST, _Layer1_ST, _Layer2_ST, _Layer3_ST;
                float4 _Orm0_ST, _Orm1_ST, _Orm2_ST, _Orm3_ST;
                float4 _SplatRect;
                float4 _Tiling;
            CBUFFER_END

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float fogFactor : TEXCOORD2;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                VertexPositionInputs p = GetVertexPositionInputs(v.positionOS.xyz);
                o.positionCS = p.positionCS;
                o.positionWS = p.positionWS;
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.fogFactor = ComputeFogFactor(p.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float2 xz = i.positionWS.xz;
                half4 w = SAMPLE_TEXTURE2D(_Splat0, sampler_Splat0, (xz - _SplatRect.xy) / _SplatRect.zw);
                w /= max(w.r + w.g + w.b + w.a, 1e-3h);
                float2 u0 = xz / _Tiling.x, u1 = xz / _Tiling.y, u2 = xz / _Tiling.z, u3 = xz / _Tiling.w;
                half3 albedo = SAMPLE_TEXTURE2D(_Layer0, sampler_Layer0, u0).rgb * w.r
                             + SAMPLE_TEXTURE2D(_Layer1, sampler_Layer0, u1).rgb * w.g
                             + SAMPLE_TEXTURE2D(_Layer2, sampler_Layer0, u2).rgb * w.b
                             + SAMPLE_TEXTURE2D(_Layer3, sampler_Layer0, u3).rgb * w.a;
                half3 orm = SAMPLE_TEXTURE2D(_Orm0, sampler_Layer0, u0).rgb * w.r
                          + SAMPLE_TEXTURE2D(_Orm1, sampler_Layer0, u1).rgb * w.g
                          + SAMPLE_TEXTURE2D(_Orm2, sampler_Layer0, u2).rgb * w.b
                          + SAMPLE_TEXTURE2D(_Orm3, sampler_Layer0, u3).rgb * w.a;

                InputData input = (InputData)0;
                input.positionWS = i.positionWS;
                input.normalWS = normalize(i.normalWS);
                input.viewDirectionWS = GetWorldSpaceNormalizeViewDir(i.positionWS);
                input.shadowCoord = TransformWorldToShadowCoord(i.positionWS);
                input.fogCoord = i.fogFactor;
                input.bakedGI = SampleSH(input.normalWS);
                input.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(i.positionCS);
                input.shadowMask = half4(1, 1, 1, 1);

                SurfaceData s = (SurfaceData)0;
                s.albedo = albedo;
                s.metallic = orm.b;
                s.smoothness = 1.0h - orm.g;
                s.occlusion = orm.r;
                s.alpha = 1.0h;
                s.specular = half3(0, 0, 0);
                s.normalTS = half3(0, 0, 1);

                half4 c = UniversalFragmentPBR(input, s);
                c.rgb = MixFog(c.rgb, input.fogCoord);
                return c;
            }
            ENDHLSL
        }

        UsePass "Universal Render Pipeline/Lit/ShadowCaster"
        UsePass "Universal Render Pipeline/Lit/DepthOnly"
        UsePass "Universal Render Pipeline/Lit/DepthNormals"
    }
    FallBack "Hidden/Universal Render Pipeline/FallbackError"
}
