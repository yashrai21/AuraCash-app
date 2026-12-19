import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Config } from '../../config.js';

const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export function googleAuthorizeUrl(cfg: Config, p: { state: string; nonce: string; codeChallenge: string }) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: cfg.GOOGLE_CLIENT_ID!,
    redirect_uri: `${cfg.APP_ORIGIN}/api/auth/oauth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state: p.state,
    nonce: p.nonce,
    code_challenge: p.codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return url.toString();
}

export interface OAuthProfile {
  subject: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
}

export async function googleExchange(cfg: Config, code: string, codeVerifier: string, nonce: string): Promise<OAuthProfile> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: cfg.GOOGLE_CLIENT_ID!,
      client_secret: cfg.GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${cfg.APP_ORIGIN}/api/auth/oauth/google/callback`,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status})`);
  const { id_token } = (await res.json()) as { id_token?: string };
  if (!id_token) throw new Error('Google did not return an id_token');
  const { payload } = await jwtVerify(id_token, GOOGLE_JWKS, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience: cfg.GOOGLE_CLIENT_ID!,
  });
  if (payload.nonce !== nonce) throw new Error('Google id_token nonce mismatch');
  return {
    subject: String(payload.sub),
    email: typeof payload.email === 'string' ? payload.email : undefined,
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name : undefined,
  };
}
