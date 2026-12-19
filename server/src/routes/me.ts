import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parse, isUuid } from '../lib/validate.js';
import { nameSchema, normalizeEmail, normalizePhone } from '../lib/contact.js';
import { badRequest, conflict } from '../lib/errors.js';
import { startOtp, verifyOtp } from '../services/otp.js';
import { buildMe } from '../services/users.js';
import { audit, notify } from '../services/platform.js';
import { requireAuth } from '../middleware/session.js';
import { hashPassword, newPasswordSchema, verifyPassword } from '../lib/password.js';

export function meRoutes(ctx: AppContext) {
  const r = Router();
  const { db } = ctx;
  r.use(requireAuth);

  r.get('/', async (req, res) => {
    res.json({ user: await buildMe(ctx, req.user!.id) });
  });

  r.patch('/', async (req, res) => {
    const body = parse(z.object({ fullName: nameSchema }), req.body);
    await db.query('UPDATE users SET full_name = $1, updated_at = now() WHERE id = $2', [body.fullName, req.user!.id]);
    res.json({ user: await buildMe(ctx, req.user!.id) });
  });

  // Add or change the phone / email on the account (verified by OTP sent to the new contact).
  r.post('/contact/start', async (req, res) => {
    const body = parse(z.object({ channel: z.enum(['sms', 'email']), destination: z.string().min(3).max(254) }), req.body);
    const destination = body.channel === 'sms' ? normalizePhone(body.destination) : normalizeEmail(body.destination);
    const column = body.channel === 'sms' ? 'phone' : 'email';
    const taken = await db.one(`SELECT id FROM users WHERE ${column} = $1`, [destination]);
    if (taken && taken.id !== req.user!.id) throw conflict('That contact is already linked to another AuraCash account.', 'contact_taken');
    if (taken) throw badRequest('That contact is already on your account.', 'contact_unchanged');
    res.status(201).json(await startOtp(ctx, { channel: body.channel, destination, purpose: 'link_contact', ip: req.ip, userId: req.user!.id }));
  });

  r.post('/contact/verify', async (req, res) => {
    const body = parse(
      z.object({ challengeId: z.string().refine(isUuid, 'Invalid request.'), code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.') }),
      req.body,
    );
    const { channel, destination } = await verifyOtp(ctx, { ...body, purpose: 'link_contact', userId: req.user!.id });
    const column = channel === 'sms' ? 'phone' : 'email';
    try {
      await db.query(`UPDATE users SET ${column} = $1, ${column}_verified_at = now(), updated_at = now() WHERE id = $2`, [
        destination, req.user!.id,
      ]);
    } catch (err) {
      if ((err as any).code === '23505') throw conflict('That contact is already linked to another AuraCash account.', 'contact_taken');
      throw err;
    }
    await audit(ctx, { actorId: req.user!.id, action: `account.${column}_changed`, ip: req.ip });
    await notify(ctx, req.user!.id, {
      kind: 'security',
      title: channel === 'sms' ? 'Mobile number updated' : 'Email address updated',
      body: `Your sign-in ${channel === 'sms' ? 'mobile number' : 'email'} was changed. If this wasn't you, contact support immediately.`,
      link: '/app/security',
    });
    res.json({ user: await buildMe(ctx, req.user!.id) });
  });

  r.delete('/oauth/:provider', async (req, res) => {
    const provider = req.params.provider;
    if (provider !== 'google' && provider !== 'apple') throw badRequest('Unknown provider.');
    const u = await db.one(
      `SELECT phone_verified_at, email_verified_at, (password_hash IS NOT NULL AND phone IS NOT NULL) AS has_password, (SELECT count(*)::int FROM oauth_identities WHERE user_id = $1) AS n
         FROM users WHERE id = $1`,
      [req.user!.id],
    );
    const otherMethods = (u!.phone_verified_at ? 1 : 0) + (u!.email_verified_at ? 1 : 0) + (u!.phone_verified_at || !u!.has_password ? 0 : 1) + (u!.n - 1);
    if (otherMethods < 1) throw badRequest('Add a phone number or email before removing your only sign-in method.', 'last_method');
    await db.query('DELETE FROM oauth_identities WHERE user_id = $1 AND provider = $2', [req.user!.id, provider]);
    await audit(ctx, { actorId: req.user!.id, action: 'auth.oauth_unlinked', meta: { provider }, ip: req.ip });
    res.json({ user: await buildMe(ctx, req.user!.id) });
  });

  // Set a password (if the account has none) or change it (current password required).
  r.post('/password', async (req, res) => {
    if (!ctx.cfg.PASSWORD_SIGNIN) throw badRequest('Password sign-in is turned off for this site.', 'password_disabled');
    const body = parse(z.object({ currentPassword: z.string().max(128).optional(), newPassword: newPasswordSchema }), req.body);
    const u = await db.one('SELECT phone, password_hash FROM users WHERE id = $1', [req.user!.id]);
    if (!u!.phone) throw badRequest('Add a mobile number to your account before setting a password.', 'phone_required');
    if (u!.password_hash) {
      if (!body.currentPassword || !(await verifyPassword(body.currentPassword, u!.password_hash))) {
        await audit(ctx, { actorId: req.user!.id, action: 'auth.password_change_failed', ip: req.ip });
        throw badRequest('Your current password is incorrect.', 'invalid_credentials');
      }
    }
    await db.query(
      'UPDATE users SET password_hash = $2, password_updated_at = now(), failed_logins = 0, locked_until = NULL, updated_at = now() WHERE id = $1',
      [req.user!.id, await hashPassword(body.newPassword)],
    );
    // Sign out every other device; keep this one.
    await db.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL', [req.user!.id, req.sessionId]);
    const action = u!.password_hash ? 'auth.password_changed' : 'auth.password_set';
    await audit(ctx, { actorId: req.user!.id, action, ip: req.ip });
    await notify(ctx, req.user!.id, {
      kind: 'security',
      title: u!.password_hash ? 'Password changed' : 'Password set',
      body: 'Your AuraCash password was updated and other devices were signed out. If this wasn’t you, reset your password and contact support.',
      link: '/app/security',
    });
    res.json({ user: await buildMe(ctx, req.user!.id) });
  });

  r.post('/lender/enable', async (req, res) => {
    parse(z.object({ acknowledgeRisk: z.literal(true, 'Please confirm you understand the risks of lending.') }), req.body);
    await db.query('UPDATE users SET lender_enabled = true, updated_at = now() WHERE id = $1', [req.user!.id]);
    await audit(ctx, { actorId: req.user!.id, action: 'account.lender_enabled', ip: req.ip });
    res.json({ user: await buildMe(ctx, req.user!.id) });
  });

  return r;
}

export { nameSchema };
