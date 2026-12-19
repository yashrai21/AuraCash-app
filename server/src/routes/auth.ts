import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { createHash, randomUUID } from 'node:crypto';
import type { AppContext } from '../context.js';
import { integrationStatus } from '../config.js';
import { parse, isUuid } from '../lib/validate.js';
import { maskPhone, normalizeEmail, normalizePhone, nameSchema } from '../lib/contact.js';
import { badRequest, conflict, forbidden, HttpError, notFound, unavailable } from '../lib/errors.js';
import { hmac, randomToken, safeEqual } from '../lib/crypto.js';
import { startOtp, verifyOtp } from '../services/otp.js';
import { buildMe, claimContact, findOrCreateByContact } from '../services/users.js';
import { burnPasswordCheck, hashPassword, newPasswordSchema, verifyPassword } from '../lib/password.js';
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

  const adminSignupOn = () => (cfg.ADMIN_SIGNUP_KEY?.length ?? 0) >= 12;
  // Few tries per IP: the admin key is the only thing standing between the internet and an admin account.
  const adminLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: cfg.NODE_ENV === 'test' ? 1000 : 8,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({ error: { code: 'rate_limited', message: 'Too many attempts. Please wait 15 minutes.' } }),
  });

  r.get('/methods', (_req, res) => {
    const s = integrationStatus(cfg);
    res.json({ password: cfg.PASSWORD_SIGNIN, phone: s.sms, email: s.email, google: s.google, apple: s.apple, adminSignup: adminSignupOn() });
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

  // ── Mobile number + password ──
  // Works without any SMS provider. The number stays unverified until it is proven by OTP;
  // if someone else proves it first, claimContact() revokes this password (see services/users.ts).
  const LOCK_AFTER = 10;
  const LOCK_MINUTES = 15;
  const requirePasswordSignin = () => {
    if (!cfg.PASSWORD_SIGNIN) throw unavailable('Password sign-in is turned off for this site.', 'password_disabled');
  };
  const phoneField = z.string().min(10, 'Enter a valid mobile number.').max(20, 'Enter a valid mobile number.');
  const badCredentials = () => badRequest('Incorrect mobile number or password.', 'invalid_credentials');

  r.post('/password/register', authLimiter, async (req, res) => {
    requirePasswordSignin();
    const body = parse(
      z.object({ fullName: nameSchema, phone: phoneField, password: newPasswordSchema }),
      req.body,
    );
    const phone = normalizePhone(body.phone);
    if (body.password.replace(/\D/g, '').includes(phone.slice(-10))) {
      throw badRequest('Don’t use your mobile number in your password.', 'weak_password');
    }
    const hash = await hashPassword(body.password);
    const row = await db.one(
      `INSERT INTO users (full_name, phone, password_hash, password_updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (phone) DO NOTHING RETURNING id`,
      [body.fullName, phone, hash],
    );
    if (!row) throw conflict('An account with this mobile number already exists. Sign in instead.', 'phone_taken');
    await createSession(ctx, req, res, row.id);
    await audit(ctx, { actorId: row.id, action: 'auth.signup', meta: { method: 'password' }, ip: req.ip });
    res.status(201).json({ user: await buildMe(ctx, row.id), isNewUser: true });
  });

  r.post('/password/login', authLimiter, async (req, res) => {
    requirePasswordSignin();
    const body = parse(z.object({ phone: phoneField, password: z.string().min(1, 'Enter your password.').max(128) }), req.body);
    let phone: string;
    try {
      phone = normalizePhone(body.phone);
    } catch {
      throw badCredentials();
    }
    const u = await db.one(
      `SELECT id, status, password_hash, locked_until, locked_until > now() AS locked FROM users WHERE phone = $1`,
      [phone],
    );
    if (u?.locked) {
      const mins = Math.max(1, Math.ceil((new Date(u.locked_until).getTime() - Date.now()) / 60_000));
      throw new HttpError(429, 'account_locked', `Too many incorrect attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
    }
    const ok = u?.password_hash ? await verifyPassword(body.password, u.password_hash) : (await burnPasswordCheck(body.password), false);
    if (!u || !ok) {
      if (u) {
        const f = await db.one(
          `UPDATE users SET failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END,
                            locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END
            WHERE id = $1 RETURNING locked_until > now() AS locked`,
          [u.id, LOCK_AFTER, LOCK_MINUTES],
        );
        await audit(ctx, { actorId: u.id, action: f?.locked ? 'auth.password_locked' : 'auth.password_failed', ip: req.ip });
      }
      throw badCredentials();
    }
    if (u.status !== 'active') throw forbidden('This account has been suspended. Contact support.', 'account_suspended');
    await db.query('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [u.id]);
    await createSession(ctx, req, res, u.id);
    await audit(ctx, { actorId: u.id, action: 'auth.login', meta: { method: 'password' }, ip: req.ip });
    res.json({ user: await buildMe(ctx, u.id), isNewUser: false });
  });

  // ── Admin sign-up: needs the ADMIN_SIGNUP_KEY set on the server ──
  // New number → creates an admin account. Existing number → its password must match; the account becomes admin.
  r.post('/admin/signup', adminLimiter, async (req, res) => {
    if (!adminSignupOn()) throw unavailable('Admin sign-up is turned off. Set ADMIN_SIGNUP_KEY on the server to turn it on.', 'admin_signup_disabled');
    const body = parse(
      z.object({
        fullName: nameSchema,
        phone: phoneField,
        password: z.string().min(1, 'Enter a password.').max(128),
        adminKey: z.string().min(1, 'Enter the admin key.').max(512),
      }),
      req.body,
    );
    const keyOk = safeEqual(hmac(body.adminKey.trim(), 'admin-key'), hmac(cfg.ADMIN_SIGNUP_KEY!, 'admin-key'));
    if (!keyOk) {
      await audit(ctx, { action: 'auth.admin_signup_rejected', ip: req.ip });
      throw forbidden('That admin key is not correct.', 'bad_admin_key');
    }
    const phone = normalizePhone(body.phone);
    const existing = await db.one(`SELECT id, status, password_hash, locked_until > now() AS locked FROM users WHERE phone = $1`, [phone]);
    let userId: string;
    let created = false;
    if (existing) {
      if (existing.locked) throw new HttpError(429, 'account_locked', 'Too many incorrect attempts on this account. Try again later.');
      if (!existing.password_hash) {
        throw conflict('This number has an account without a password. Sign in, set a password in Security, then try again.', 'no_password');
      }
      if (!(await verifyPassword(body.password, existing.password_hash))) {
        throw badRequest('This number already has an account and the password doesn’t match it.', 'invalid_credentials');
      }
      if (existing.status !== 'active') throw forbidden('This account has been suspended.', 'account_suspended');
      await db.query('UPDATE users SET is_admin = true, failed_logins = 0, locked_until = NULL, updated_at = now() WHERE id = $1', [existing.id]);
      userId = existing.id;
    } else {
      parse(z.object({ password: newPasswordSchema }), { password: body.password });
      if (body.password.replace(/\D/g, '').includes(phone.slice(-10))) {
        throw badRequest('Don’t use your mobile number in your password.', 'weak_password');
      }
      const row = await db.one(
        `INSERT INTO users (full_name, phone, password_hash, password_updated_at, is_admin) VALUES ($1, $2, $3, now(), true)
         ON CONFLICT (phone) DO NOTHING RETURNING id`,
        [body.fullName, phone, await hashPassword(body.password)],
      );
      if (!row) throw conflict('An account with this number was just created. Try again.', 'phone_taken');
      userId = row.id;
      created = true;
    }
    await createSession(ctx, req, res, userId);
    await audit(ctx, { actorId: userId, action: 'admin.granted', entity: 'user', entityId: userId, meta: { via: 'admin_signup', created }, ip: req.ip });
    res.status(created ? 201 : 200).json({ user: await buildMe(ctx, userId), isNewUser: created });
  });

  // Forgotten password: prove the number with an SMS code (needs an SMS provider).
  r.post('/password/reset/start', authLimiter, async (req, res) => {
    requirePasswordSignin();
    if (!ctx.messaging.sms) {
      throw unavailable('Resetting a password by SMS isn’t available yet. Contact support to recover your account.', 'channel_unavailable');
    }
    const phone = normalizePhone(parse(z.object({ phone: phoneField }), req.body).phone);
    const exists = await db.one('SELECT 1 FROM users WHERE phone = $1', [phone]);
    if (!exists) {
      // Same response whether or not the account exists, so numbers can't be enumerated.
      return res.status(201).json({
        challengeId: randomUUID(), channel: 'sms', maskedDestination: maskPhone(phone),
        expiresAt: new Date(Date.now() + cfg.OTP_TTL_SECONDS * 1000).toISOString(),
        resendAvailableAt: new Date(Date.now() + cfg.OTP_RESEND_COOLDOWN_SECONDS * 1000).toISOString(),
      });
    }
    res.status(201).json(await startOtp(ctx, { channel: 'sms', destination: phone, purpose: 'password_reset', ip: req.ip }));
  });

  r.post('/password/reset/complete', authLimiter, async (req, res) => {
    requirePasswordSignin();
    const body = parse(
      z.object({
        challengeId: z.string().refine(isUuid, 'Invalid request.'),
        code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.'),
        password: newPasswordSchema,
      }),
      req.body,
    );
    const { destination } = await verifyOtp(ctx, { challengeId: body.challengeId, code: body.code, purpose: 'password_reset' });
    const u = await db.one('SELECT id, status FROM users WHERE phone = $1', [destination]);
    if (!u) throw badRequest('This code has expired or is no longer valid. Request a new code.', 'otp_expired');
    if (u.status !== 'active') throw forbidden('This account has been suspended. Contact support.', 'account_suspended');
    await db.query(
      `UPDATE users SET password_hash = $2, password_updated_at = now(), failed_logins = 0, locked_until = NULL,
                        phone_verified_at = COALESCE(phone_verified_at, now()), updated_at = now() WHERE id = $1`,
      [u.id, await hashPassword(body.password)],
    );
    await db.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [u.id]);
    await createSession(ctx, req, res, u.id);
    await audit(ctx, { actorId: u.id, action: 'auth.password_reset', ip: req.ip });
    res.json({ user: await buildMe(ctx, u.id) });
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
        await claimContact(ctx, byEmail.id, 'email');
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
