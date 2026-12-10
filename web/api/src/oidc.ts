// Đăng nhập Google OIDC (FR-WEB-02, EP-WEB-01, SEQ-WEB-01, PSC-WEB-01; ADR-030): mã + PKCE, state, nonce.
// Thư viện openid-client kiểm iss/aud/exp/nonce của id_token. Bí mật client chỉ đọc từ biến môi trường.
import * as client from 'openid-client';

export interface OidcState {
  verifier: string;
  state: string;
  nonce: string;
}

export interface OidcClaims {
  email: string;
  emailVerified: boolean;
  name: string;
}

export interface OidcProvider {
  start(redirectUri: string): Promise<{ url: string; st: OidcState }>;
  callback(currentUrl: URL, st: OidcState): Promise<OidcClaims>;
}

export async function googleOidc(clientId: string, clientSecret: string): Promise<OidcProvider> {
  const config = await client.discovery(new URL('https://accounts.google.com'), clientId, clientSecret);
  return {
    async start(redirectUri) {
      const st: OidcState = {
        verifier: client.randomPKCECodeVerifier(),
        state: client.randomState(),
        nonce: client.randomNonce(),
      };
      const url = client.buildAuthorizationUrl(config, {
        redirect_uri: redirectUri,
        scope: 'openid email profile',
        code_challenge: await client.calculatePKCECodeChallenge(st.verifier),
        code_challenge_method: 'S256',
        state: st.state,
        nonce: st.nonce,
        prompt: 'select_account',
      });
      return { url: url.href, st };
    },
    async callback(currentUrl, st) {
      const tokens = await client.authorizationCodeGrant(config, currentUrl, {
        pkceCodeVerifier: st.verifier,
        expectedState: st.state,
        expectedNonce: st.nonce,
        idTokenExpected: true,
      });
      const c = tokens.claims();
      if (!c) throw new Error('Thiếu id_token');
      return {
        email: typeof c['email'] === 'string' ? c['email'] : '',
        emailVerified: c['email_verified'] === true,
        name: typeof c['name'] === 'string' ? c['name'] : '',
      };
    },
  };
}
