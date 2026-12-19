import { randomUUID } from 'node:crypto';
import type { AppContext } from '../context.js';
import { hmac, numericCode, safeEqual } from '../lib/crypto.js';
import { badRequest, HttpError, tooMany, unavailable } from '../lib/errors.js';
import { maskEmail, maskPhone } from '../lib/contact.js';
import { otpEmail } from './messaging/smtp.js';

export type OtpChannel = 'sms' | 'email';
export type OtpPurpose = 'login' | 'link_contact' | 'password_reset';

export async function startOtp(
  ctx: AppContext,
  p: { channel: OtpChannel; destination: string; purpose: OtpPurpose; ip?: string; userId?: string },
) {
  const { cfg, db, messaging } = ctx;
  const sender = p.channel === 'sms' ? messaging.sms : messaging.email;
  if (!sender) {
    throw unavailable(
      p.channel === 'sms' ? 'Phone sign-in is not available right now.' : 'Email sign-in is not available right now.',
      'channel_unavailable',
    );
  }

  // Resend cooldown per destination.
  const last = await db.one<{ created_at: Date }>(
    `SELECT created_at FROM otp_challenges WHERE destination = $1 AND purpose = $2 ORDER BY created_at DESC LIMIT 1`,
    [p.destination, p.purpose],
  );
  if (last) {
    const wait = Math.ceil((new Date(last.created_at).getTime() + cfg.OTP_RESEND_COOLDOWN_SECONDS * 1000 - Date.now()) / 1000);
    if (wait > 0) throw tooMany(`Please wait ${wait}s before requesting another code.`, wait);
  }

  // Hourly volume limits per destination and per IP.
  const counts = await db.one<{ dest: number; ip: number }>(
    `SELECT
       (SELECT count(*) FROM otp_challenges WHERE destination = $1 AND created_at > now() - interval '1 hour')::int AS dest,
       (SELECT count(*) FROM otp_challenges WHERE ip = $2 AND created_at > now() - interval '1 hour')::int AS ip`,
    [p.destination, p.ip ?? ''],
  );
  if (counts!.dest >= cfg.OTP_MAX_PER_DESTINATION_PER_HOUR) {
    throw tooMany('Too many codes requested for this contact. Try again in an hour.', 3600);
  }
  if (p.ip && counts!.ip >= cfg.OTP_MAX_PER_IP_PER_HOUR) {
    throw tooMany('Too many codes requested from this network. Try again later.', 3600);
  }

  const id = randomUUID();
  const code = numericCode(6);
  const expiresAt = new Date(Date.now() + cfg.OTP_TTL_SECONDS * 1000);

  await db.tx(async (c) => {
    await c.query(
      `UPDATE otp_challenges SET invalidated_at = now()
        WHERE destination = $1 AND purpose = $2 AND consumed_at IS NULL AND invalidated_at IS NULL`,
      [p.destination, p.purpose],
    );
    await c.query(
      `INSERT INTO otp_challenges (id, channel, destination, purpose, user_id, code_hash, max_attempts, ip, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, p.channel, p.destination, p.purpose, p.userId ?? null, hmac(cfg.OTP_SECRET, `${id}:${code}`), cfg.OTP_MAX_ATTEMPTS, p.ip ?? null, expiresAt],
    );
  });

  const ttlMinutes = Math.round(cfg.OTP_TTL_SECONDS / 60);
  try {
    if (p.channel === 'sms') await messaging.sms!.sendOtp(p.destination, code, ttlMinutes);
    else await messaging.email!.send({ to: p.destination, ...otpEmail(code, ttlMinutes) });
  } catch (err) {
    await db.query('UPDATE otp_challenges SET invalidated_at = now() WHERE id = $1', [id]);
    ctx.log('error', 'OTP delivery failed', { channel: p.channel, error: (err as Error).message });
    throw new HttpError(502, 'delivery_failed', "We couldn't deliver your code. Please try again shortly.");
  }

  return {
    challengeId: id,
    channel: p.channel,
    maskedDestination: p.channel === 'sms' ? maskPhone(p.destination) : maskEmail(p.destination),
    expiresAt: expiresAt.toISOString(),
    resendAvailableAt: new Date(Date.now() + cfg.OTP_RESEND_COOLDOWN_SECONDS * 1000).toISOString(),
  };
}

/** Verifies a code. Single use, attempt-limited, constant-time comparison. */
export async function verifyOtp(ctx: AppContext, p: { challengeId: string; code: string; purpose: OtpPurpose; userId?: string }) {
  const row = await ctx.db.one(
    `UPDATE otp_challenges SET attempts = attempts + 1
      WHERE id = $1 AND purpose = $2 AND consumed_at IS NULL AND invalidated_at IS NULL
        AND expires_at > now() AND attempts < max_attempts
      RETURNING id, channel, destination, user_id, code_hash, attempts, max_attempts`,
    [p.challengeId, p.purpose],
  );
  if (!row) throw badRequest('This code has expired or is no longer valid. Request a new code.', 'otp_expired');
  if (p.purpose === 'link_contact' && row.user_id !== p.userId) {
    throw badRequest('This code has expired or is no longer valid. Request a new code.', 'otp_expired');
  }
  if (!safeEqual(hmac(ctx.cfg.OTP_SECRET, `${row.id}:${p.code}`), row.code_hash)) {
    const remaining = row.max_attempts - row.attempts;
    if (remaining <= 0) {
      throw badRequest('Too many incorrect attempts. Request a new code.', 'otp_locked');
    }
    throw badRequest(`Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} left.`, 'otp_invalid', {
      attemptsRemaining: remaining,
    });
  }
  const consumed = await ctx.db.one(
    'UPDATE otp_challenges SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL RETURNING id',
    [row.id],
  );
  if (!consumed) throw badRequest('This code has already been used.', 'otp_expired');
  return { channel: row.channel as OtpChannel, destination: row.destination as string };
}
