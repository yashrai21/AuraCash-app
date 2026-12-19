import type { AppContext } from '../context.js';
import { audit } from './platform.js';

export async function buildMe(ctx: AppContext, userId: string) {
  const u = await ctx.db.one(
    `SELECT u.id, u.full_name, u.email, u.email_verified_at, u.phone, u.phone_verified_at, u.is_admin,
            u.lender_enabled, u.cash_giver_enabled, u.created_at, (u.password_hash IS NOT NULL) AS has_password, COALESCE(k.status, 'not_started') AS kyc_status, k.rejection_reason,
            COALESCE((SELECT array_agg(provider ORDER BY provider) FROM oauth_identities o WHERE o.user_id = u.id), '{}') AS providers
       FROM users u LEFT JOIN kyc_profiles k ON k.user_id = u.id
      WHERE u.id = $1`,
    [userId],
  );
  if (!u) return null;
  return {
    id: u.id,
    fullName: u.full_name as string | null,
    email: u.email as string | null,
    emailVerified: Boolean(u.email_verified_at),
    phone: u.phone as string | null,
    phoneVerified: Boolean(u.phone_verified_at),
    isAdmin: u.is_admin as boolean,
    lenderEnabled: u.lender_enabled as boolean,
    cashGiverEnabled: u.cash_giver_enabled as boolean,
    kycStatus: u.kyc_status as string,
    kycRejectionReason: u.rejection_reason as string | null,
    linkedProviders: u.providers as string[],
    hasPassword: u.has_password as boolean,
    memberSince: u.created_at,
    needsOnboarding: !u.full_name,
  };
}

/** Finds or creates the account that owns a verified phone/email. */
export async function findOrCreateByContact(ctx: AppContext, channel: 'sms' | 'email', destination: string) {
  const column = channel === 'sms' ? 'phone' : 'email';
  const verifiedCol = channel === 'sms' ? 'phone_verified_at' : 'email_verified_at';
  const existing = await ctx.db.one(`SELECT id, status FROM users WHERE ${column} = $1`, [destination]);
  if (existing) {
    await claimContact(ctx, existing.id, channel);
    await ctx.db.query(`UPDATE users SET ${verifiedCol} = COALESCE(${verifiedCol}, now()) WHERE id = $1`, [existing.id]);
    return { id: existing.id as string, status: existing.status as string, created: false };
  }
  const created = await ctx.db.one(
    `INSERT INTO users (${column}, ${verifiedCol}) VALUES ($1, now())
     ON CONFLICT (${column}) DO UPDATE SET updated_at = now()
     RETURNING id, status, (xmax = 0) AS inserted`,
    [destination],
  );
  return { id: created!.id as string, status: created!.status as string, created: Boolean(created!.inserted) };
}

/**
 * Called when someone proves they own a phone or email (OTP, or a verified OAuth email) that is
 * already on an account. If that contact was never verified on the account, the account was
 * created with a password by whoever typed it in, so the password and all its sessions are revoked
 * before the real owner gets in. Stops anyone pre-registering someone else's number and keeping access.
 */
export async function claimContact(ctx: AppContext, userId: string, channel: 'sms' | 'email') {
  const verifiedCol = channel === 'sms' ? 'phone_verified_at' : 'email_verified_at';
  const wiped = await ctx.db.one(
    `UPDATE users SET password_hash = NULL, password_updated_at = NULL, failed_logins = 0, locked_until = NULL
      WHERE id = $1 AND ${verifiedCol} IS NULL AND password_hash IS NOT NULL RETURNING id`,
    [userId],
  );
  if (!wiped) return;
  await ctx.db.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
  await audit(ctx, { actorId: userId, action: 'auth.unverified_password_revoked', entity: 'user', entityId: userId, meta: { channel } });
}
