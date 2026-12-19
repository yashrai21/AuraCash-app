import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from 'jose';
import type { Config } from '../../config.js';
import type { OAuthProfile } from './google.js';
import { sha256 } from '../../lib/crypto.js';

const APPLE_ISSUER = 'https://appleid.apple.com';
const APPLE_JWKS = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));

const redirectUri = (cfg: Config) => `${cfg.APP_ORIGIN}/api/auth/oauth/apple/callback`;

export function appleAuthorizeUrl(cfg: Config, p: { state: string; nonce: string }) {
  const url = new URL('https://appleid.apple.com/auth/authorize');
  url.search = new URLSearchParams({
    client_id: cfg.APPLE_SERVICES_ID!,
    redirect_uri: redirectUri(cfg),
    response_type: 'code',
    response_mode: 'form_post', // required when requesting name/email scopes
    scope: 'name email',
    state: p.state,
    nonce: sha256(p.nonce),
  }).toString();
  return url.toString();
}

/** Apple requires a short-lived ES256 JWT signed with your Sign in with Apple key as the client secret. */
async function clientSecret(cfg: Config) {
  const pem = cfg.APPLE_PRIVATE_KEY!.replace(/\\n/g, '\n');
  const key = await importPKCS8(pem, 'ES256');
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: cfg.APPLE_KEY_ID! })
    .setIssuer(cfg.APPLE_TEAM_ID!)
    .setSubject(cfg.APPLE_SERVICES_ID!)
    .setAudience(APPLE_ISSUER)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key);
}

export async function appleExchange(cfg: Config, code: string, nonce: string, firstTimeUser?: string): Promise<OAuthProfile> {
  const res = await fetch('https://appleid.apple.com/auth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.APPLE_SERVICES_ID!,
      client_secret: await clientSecret(cfg),
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri(cfg),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Apple token exchange failed (${res.status})`);
  const { id_token } = (await res.json()) as { id_token?: string };
  if (!id_token) throw new Error('Apple did not return an id_token');
  const { payload } = await jwtVerify(id_token, APPLE_JWKS, { issuer: APPLE_ISSUER, audience: cfg.APPLE_SERVICES_ID! });
  if (payload.nonce !== sha256(nonce)) throw new Error('Apple id_token nonce mismatch');

  // Apple only sends the user's name on the very first authorisation, in the form body.
  let name: string | undefined;
  if (firstTimeUser) {
    try {
      const u = JSON.parse(firstTimeUser) as { name?: { firstName?: string; lastName?: string } };
      name = [u.name?.firstName, u.name?.lastName].filter(Boolean).join(' ') || undefined;
    } catch {
      /* ignore malformed */
    }
  }
  return {
    subject: String(payload.sub),
    email: typeof payload.email === 'string' ? payload.email : undefined,
    emailVerified: payload.email_verified === true || payload.email_verified === 'true',
    name,
  };
}
