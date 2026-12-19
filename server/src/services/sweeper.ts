import type { AppContext } from '../context.js';
import { notify } from './platform.js';
import { REQUEST_TTL_HOURS } from '../routes/cash.js';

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

  // Cash requests the giver never answered.
  const stale = await ctx.db.tx(async (c) => {
    const rows = await ctx.db.query(
      `UPDATE cash_exchanges SET status = 'expired', updated_at = now()
        WHERE status = 'requested' AND created_at < now() - make_interval(hours => $1) RETURNING id, reference, customer_id, giver_id`,
      [REQUEST_TTL_HOURS], c,
    );
    for (const x of rows) {
      await notify(ctx, x.customer_id, {
        kind: 'cash_expired', title: 'Cash request expired',
        body: x.giver_id
          ? `${x.reference} wasn't answered within ${REQUEST_TTL_HOURS} hours. Try another cash point.`
          : `${x.reference}: no cash giver accepted within ${REQUEST_TTL_HOURS} hours. You can post it again or pick a cash point.`, link: `/app/cash/exchanges/${x.id}`,
      }, c);
    }
    return rows.length;
  });
  if (stale) ctx.log('info', 'Expired cash requests', { count: stale });
  // Video KYC: drop abandoned queue entries and the connection set-up messages of finished calls.
  await ctx.db.query(`UPDATE video_kyc_sessions SET status = 'missed', ended_at = now() WHERE status = 'waiting' AND customer_seen_at < now() - interval '2 minutes'`);
  await ctx.db.query(`DELETE FROM video_kyc_signals s USING video_kyc_sessions v WHERE v.id = s.session_id AND v.status NOT IN ('waiting', 'live') AND s.created_at < now() - interval '1 hour'`);
  await ctx.db.query(`DELETE FROM otp_challenges WHERE created_at < now() - interval '7 days'`);
  await ctx.db.query(`DELETE FROM sessions WHERE expires_at < now() - interval '7 days' OR revoked_at < now() - interval '30 days'`);
}
