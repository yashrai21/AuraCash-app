import type { AppContext } from '../context.js';
import { notify } from './platform.js';

/** Expires listings whose window has closed and closes their pending offers. Idempotent. */
export async function sweepExpired(ctx: AppContext) {
  const expired = await ctx.db.tx(async (c) => {
    const rows = await ctx.db.query(
      `UPDATE cash_requests SET status = 'expired', updated_at = now()
        WHERE status = 'approved' AND listed_until < now() RETURNING id, reference, borrower_id`,
      [], c,
    );
    for (const r of rows) {
      const offers = await ctx.db.query(
        `UPDATE loan_offers SET status = 'expired', responded_at = now() WHERE request_id = $1 AND status = 'pending' RETURNING lender_id`,
        [r.id], c,
      );
      await notify(ctx, r.borrower_id, {
        kind: 'request_expired', title: 'Request expired',
        body: `${r.reference} closed without an accepted offer. You can submit a new request any time.`, link: `/app/borrow/requests/${r.id}`,
      }, c);
      for (const o of offers) {
        await notify(ctx, o.lender_id, { kind: 'offer_closed', title: 'Listing expired', body: `${r.reference} expired; your offer was closed.`, link: '/app/lend/offers' }, c);
      }
    }
    return rows.length;
  });
  if (expired) ctx.log('info', 'Expired listings', { count: expired });
  await ctx.db.query(`DELETE FROM otp_challenges WHERE created_at < now() - interval '7 days'`);
  await ctx.db.query(`DELETE FROM sessions WHERE expires_at < now() - interval '7 days' OR revoked_at < now() - interval '30 days'`);
}
