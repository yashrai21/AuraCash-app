import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { createHash } from 'node:crypto';
import type { AppContext } from '../context.js';
import { integrationStatus } from '../config.js';
import { parse, isUuid } from '../lib/validate.js';
import { normalizeEmail, normalizePhone } from '../lib/contact.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { hmac, randomToken, safeEqual } from '../lib/crypto.js';
import { startOtp, verifyOtp } from '../services/otp.js';
import { buildMe, findOrCreateByContact } from '../services/users.js';
import { audit } from '../services/platform.js';
import { clearSessionCookie, createSession, requireAuth } from '../middleware/session.js';
import { googleAuthorizeUrl, googleExchange, type OAuthProfile } from '../services/oauth/google.js';
import { appleAuthorizeUrl, appleExchange } from '../services/oauth/apple.js';

const OAUTH_COOKIE = 'ac_oauth';

export function authRoutes(ctx: AppContext) {
  const r = Router();
  const { cfg, db } = ctx;

  // Coarse per-IP limiter for all auth endpoints; finer OTP limits live in the OTP service.
  const authLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: cfg.NODE_ENV === 'test' ? 1000 : 40,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({ error: { code: 'rate_limited', message: 'Too many attempts. Please wait a few minutes.' } }),
  });

  r.get('/methods', (_req, res) => {
    const s = integrationStatus(cfg);
    res.json({ phone: s.sms, email: s.email, google: s.google, apple: s.apple });
  });

  // ── OTP sign-in (creates the account on first verification) ──
  r.post('/otp/start', authLimiter, async (req, res) => {
    const body = parse(
      z.object({ channel: z.enum(['sms', 'email']), destination: z.string().min(3).max(254) }),
      req.body,
    );
    const destination = body.channel === 'sms' ? normalizePhone(body.destination) : normalizeEmail(body.destination);
    const result = await startOtp(ctx, { channel: body.channel, destination, purpose: 'login', ip: req.ip });
    res.status(201).json(result);
  });

  r.post('/otp/verify', authLimiter, async (req, res) => {
    const body = parse(
      z.object({ challengeId: z.string().refine(isUuid, 'Invalid request.'), code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.') }),
      req.body,
    );
    const { channel, destination } = await verifyOtp(ctx, { ...body, purpose: 'login' });
    const user = await findOrCreateByContact(ctx, channel, destination);
    if (user.status !== 'active') throw forbidden('This account has been suspended. Contact support.', 'account_suspended');
    await createSession(ctx, req, res, user.id);
    await audit(ctx, { actorId: user.id, action: user.created ? 'auth.signup' : 'auth.login', meta: { method: channel }, ip: req.ip });
    res.json({ user: await buildMe(ctx, user.id), isNewUser: user.created });
  });

  r.post('/logout', async (req, res) => {
    if (req.sessionId) await db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [req.sessionId]);
    clearSessionCookie(ctx, res);
    res.json({ ok: true });
  });

  // ── Session management ──
  r.get('/sessions', requireAuth, async (req, res) => {
    const rows = await db.query(
      `SELECT id, ip, user_agent, created_at, last_seen_at FROM sessions
        WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY last_seen_at DESC`,
      [req.user!.id],
    );
    res.json({
      sessions: rows.map((s) => ({
        id: s.id, ip: s.ip, userAgent: s.user_agent, createdAt: s.created_at, lastSeenAt: s.last_seen_at, current: s.id === req.sessionId,
      })),
    });
  });

  r.delete('/sessions/:id', requireAuth, async (req, res) => {
    if (!isUuid(String(req.params.id))) throw notFound();
    await db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2', [req.params.id, req.user!.id]);
    res.json({ ok: true });
  });

  r.post('/logout-all', requireAuth, async (req, res) => {
    await db.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [req.user!.id]);
    await audit(ctx, { actorId: req.user!.id, action: 'auth.logout_all', ip: req.ip });
    clearSessionCookie(ctx, res);
    res.json({ ok: true });
  });

  // ── OAuth (Google / Apple) ──
  const sign = (payload: string) => `${payload}.${hmac(cfg.OTP_SECRET, `oauth:${payload}`)}`;
  const unsign = (value: string | undefined) => {
    if (!value) return null;
    const i = value.lastIndexOf('.');
    if (i < 0) return null;
    const payload = value.slice(0, i);
    if (!safeEqual(value.slice(i + 1), hmac(cfg.OTP_SECRET, `oauth:${payload}`))) return null;
    try {
      return JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
        p: 'google' | 'apple'; s: string; n: string; v?: string; l?: string; e: number;
      };
    } catch {
      return null;
    }
  };
  const secure = cfg.NODE_ENV === 'production' || cfg.APP_ORIGIN.startsWith('https://');

  r.get('/oauth/:provider/start', authLimiter, (req, res) => {
    const provider = req.params.provider;
    const status = integrationStatus(cfg);
    if (provider !== 'google' && provider !== 'apple') throw notFound();
    if (!status[provider]) return res.redirect(303, `/login?error=${provider}_unavailable`);

    const linking = req.query.intent === 'link' && req.user;
    const state = randomToken(24);
    const nonce = randomToken(24);
    const verifier = randomToken(48);
    const payload = Buffer.from(
      JSON.stringify({ p: provider, s: state, n: nonce, v: verifier, l: linking ? req.user!.id : undefined, e: Date.now() + 10 * 60_000 }),
    ).toString('base64url');

    // Apple returns via a cross-site POST, so its state cookie must be SameSite=None (which requires Secure).
    res.cookie(OAUTH_COOKIE, sign(payload), {
      httpOnly: true,
      secure,
      sameSite: provider === 'apple' && secure ? 'none' : 'lax',
      path: '/api/auth/oauth',
      maxAge: 10 * 60_000,
    });
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    res.redirect(
      303,
      provider === 'google'
        ? googleAuthorizeUrl(cfg, { state, nonce, codeChallenge: challenge })
        : appleAuthorizeUrl(cfg, { state, nonce }),
    );
  });

  async function completeOAuth(
    req: import('express').Request,
    res: import('express').Response,
    provider: 'google' | 'apple',
    params: { state?: string; code?: string; error?: string; user?: string },
  ) {
    const st = unsign(req.cookies?.[OAUTH_COOKIE]);
    res.clearCookie(OAUTH_COOKIE, { path: '/api/auth/oauth' });
    const fail = (code: string) => res.redirect(303, st?.l ? `/app/profile?oauth_error=${code}` : `/login?error=${code}`);

    if (params.error) return fail('oauth_cancelled');
    if (!st || st.p !== provider || st.e < Date.now() || !params.state || !safeEqual(params.state, st.s) || !params.code) {
      return fail('oauth_state');
    }

    let profile: OAuthProfile;
    try {
      profile =
        provider === 'google'
          ? await googleExchange(cfg, params.code, st.v!, st.n)
          : await appleExchange(cfg, params.code, st.n, params.user);
    } catch (err) {
      ctx.log('warn', 'OAuth exchange failed', { provider, error: (err as Error).message });
      return fail('oauth_failed');
    }

    const identity = await db.one('SELECT user_id FROM oauth_identities WHERE provider = $1 AND subject = $2', [provider, profile.subject]);

    // Linking a provider to an existing, signed-in account.
    if (st.l) {
      if (identity && identity.user_id !== st.l) return fail('oauth_already_linked');
      if (!identity) {
        await db.query(
          `INSERT INTO oauth_identities (user_id, provider, subject, email) VALUES ($1, $2, $3, $4)
           ON CONFLICT (user_id, provider) DO NOTHING`,
          [st.l, provider, profile.subject, profile.email ?? null],
        );
        await audit(ctx, { actorId: st.l, action: 'auth.oauth_linked', meta: { provider }, ip: req.ip });
      }
      return res.redirect(303, `/app/profile?linked=${provider}`);
    }

    let userId: string | undefined = identity?.user_id;
    let created = false;
    if (!userId) {
      const email = profile.email && profile.emailVerified ? profile.email.toLowerCase() : undefined;
      const byEmail = email ? await db.one('SELECT id FROM users WHERE email = $1', [email]) : undefined;
      if (byEmail) {
        userId = byEmail.id;
        await db.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [userId]);
      } else {
        const row = await db.one(
          `INSERT INTO users (full_name, email, email_verified_at) VALUES ($1, $2, CASE WHEN $2::text IS NULL THEN NULL ELSE now() END) RETURNING id`,
          [profile.name ?? null, email ?? null],
        );
        userId = row!.id;
        created = true;
      }
      const prior = await db.one('SELECT 1 FROM oauth_identities WHERE user_id = $1 AND provider = $2', [userId, provider]);
      if (prior) return fail('oauth_account_conflict');
      await db.query('INSERT INTO oauth_identities (user_id, provider, subject, email) VALUES ($1, $2, $3, $4)', [
        userId, provider, profile.subject, profile.email ?? null,
      ]);
    }

    const u = await db.one('SELECT status, full_name FROM users WHERE id = $1', [userId]);
    if (u!.status !== 'active') return fail('account_suspended');
    await createSession(ctx, req, res, userId!);
    await audit(ctx, { actorId: userId, action: created ? 'auth.signup' : 'auth.login', meta: { method: provider }, ip: req.ip });
    res.redirect(303, u!.full_name ? '/app' : '/onboarding');
  }

  r.get('/oauth/google/callback', (req, res) =>
    completeOAuth(req, res, 'google', {
      state: req.query.state as string | undefined,
      code: req.query.code as string | undefined,
      error: req.query.error as string | undefined,
    }),
  );

  r.post('/oauth/apple/callback', (req, res) => {
    if (!req.body || typeof req.body !== 'object') throw badRequest('Malformed callback.');
    return completeOAuth(req, res, 'apple', {
      state: req.body.state, code: req.body.code, error: req.body.error, user: req.body.user,
    });
  });

  return r;
}
