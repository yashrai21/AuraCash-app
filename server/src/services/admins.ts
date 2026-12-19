import type { AppContext } from '../context.js';
import { normalizePhone } from '../lib/contact.js';
import { audit } from './platform.js';

/**
 * Grants admin to the existing accounts whose mobile numbers are listed in ADMIN_PHONES.
 * Runs only at startup and only for accounts that already exist, so registering a listed
 * number later never makes anyone an admin: sign up first, then set the variable (saving
 * it on Render restarts the service). Removing a number does not revoke admin.
 */
export async function grantConfiguredAdmins(ctx: AppContext) {
  const raw = ctx.cfg.ADMIN_PHONES;
  if (!raw) return;
  const phones: string[] = [];
  for (const p of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    try {
      phones.push(normalizePhone(p));
    } catch {
      ctx.log('warn', 'ADMIN_PHONES: ignoring an invalid mobile number');
    }
  }
  if (!phones.length) return;
  const rows = await ctx.db.query(
    `UPDATE users SET is_admin = true, updated_at = now() WHERE phone = ANY($1) AND NOT is_admin RETURNING id, phone`,
    [phones],
  );
  for (const r of rows) {
    await audit(ctx, { action: 'admin.granted', entity: 'user', entityId: r.id, meta: { via: 'ADMIN_PHONES' } });
    ctx.log('info', 'Admin granted from ADMIN_PHONES', { phone: `${r.phone.slice(0, 3)}•••••${r.phone.slice(-4)}` });
  }
  const found = await ctx.db.query('SELECT phone FROM users WHERE phone = ANY($1)', [phones]);
  const missing = phones.length - found.length;
  if (missing) ctx.log('warn', `ADMIN_PHONES: ${missing} number(s) have no account yet. Sign up first, then restart the service.`);
}
