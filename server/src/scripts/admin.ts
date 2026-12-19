/**
 * Grants or revokes the admin role.
 *   npm run admin -- grant user@example.com
 *   npm run admin -- grant +919876543210
 *   npm run admin -- revoke user@example.com
 * The person must have signed in at least once.
 */
import { loadConfig } from '../config.js';
import { Database } from '../db/index.js';
import { normalizeEmail, normalizePhone } from '../lib/contact.js';

async function main() {
  const [action, contact] = process.argv.slice(2);
  if (!['grant', 'revoke'].includes(action) || !contact) {
    console.error('Usage: npm run admin -- <grant|revoke> <email|phone>');
    process.exit(2);
  }
  const cfg = loadConfig();
  const db = new Database(cfg.DATABASE_URL, cfg.DATABASE_SSL);
  const isEmail = contact.includes('@');
  const value = isEmail ? normalizeEmail(contact) : normalizePhone(contact);
  const row = await db.one(
    `UPDATE users SET is_admin = $1, updated_at = now() WHERE ${isEmail ? 'email' : 'phone'} = $2 RETURNING id, full_name`,
    [action === 'grant', value],
  );
  if (!row) {
    console.error(`No account found for ${value}. The person must sign in once first.`);
    process.exitCode = 1;
  } else {
    await db.query(`INSERT INTO audit_log (action, entity, entity_id, meta) VALUES ($1, 'user', $2, '{"via":"cli"}')`, [
      `admin.role_${action}ed`, row.id,
    ]);
    console.log(`${action === 'grant' ? 'Granted' : 'Revoked'} admin for ${row.full_name ?? value}`);
  }
  await db.close();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
