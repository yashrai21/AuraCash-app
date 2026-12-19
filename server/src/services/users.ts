import type { AppContext } from '../context.js';

export async function buildMe(ctx: AppContext, userId: string) {
  const u = await ctx.db.one(
    `SELECT u.id, u.full_name, u.email, u.email_verified_at, u.phone, u.phone_verified_at, u.is_admin,
            u.lender_enabled, u.created_at, COALESCE(k.status, 'not_started') AS kyc_status, k.rejection_reason,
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
    kycStatus: u.kyc_status as string,
    kycRejectionReason: u.rejection_reason as string | null,
    linkedProviders: u.providers as string[],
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
