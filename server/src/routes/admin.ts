import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parse, isUuid } from '../lib/validate.js';
import { conflict, notFound } from '../lib/errors.js';
import { audit, inr, notify } from '../services/platform.js';
import { requestDTO } from '../services/lending.js';
import { requireAdmin } from '../middleware/session.js';
import { exchangeDTO } from './cash.js';

export function adminRoutes(ctx: AppContext) {
  const r = Router();
  const { db, cfg, cipher } = ctx;
  r.use(requireAdmin);

  r.get('/overview', async (_req, res) => {
    const row = await db.one(`SELECT
      (SELECT count(*)::int FROM users) AS users,
      (SELECT count(*)::int FROM kyc_profiles WHERE status = 'pending') AS kyc_pending,
      (SELECT count(*)::int FROM kyc_profiles WHERE status = 'verified') AS kyc_verified,
      (SELECT count(*)::int FROM cash_requests WHERE status IN ('submitted','under_review')) AS requests_to_review,
      (SELECT count(*)::int FROM cash_requests WHERE status = 'approved' AND listed_until > now()) AS live_listings,
      (SELECT count(*)::int FROM loan_agreements WHERE status = 'active') AS active_loans,
      (SELECT COALESCE(sum(amount_paise),0) FROM transactions WHERE type = 'disbursement' AND status = 'confirmed') AS disbursed,
      (SELECT COALESCE(sum(amount_paise),0) FROM transactions WHERE type = 'repayment' AND status = 'confirmed') AS repaid,
      (SELECT count(*)::int FROM repayment_installments i JOIN loan_agreements a ON a.id = i.agreement_id
         WHERE a.status = 'active' AND i.status = 'scheduled' AND i.due_date < current_date) AS overdue,
      (SELECT count(*)::int FROM cash_points WHERE is_active) AS cash_points,
      (SELECT count(*)::int FROM cash_exchanges WHERE status = 'disputed') AS cash_disputes,
      (SELECT count(*)::int FROM cash_exchanges WHERE status = 'completed') AS cash_completed,
      (SELECT COALESCE(sum(cash_paise),0) FROM cash_exchanges WHERE status = 'completed') AS cash_volume`);
    res.json({
      users: row!.users, kycPending: row!.kyc_pending, kycVerified: row!.kyc_verified, requestsToReview: row!.requests_to_review,
      liveListings: row!.live_listings, activeLoans: row!.active_loans, disbursedPaise: row!.disbursed, repaidPaise: row!.repaid,
      overdueInstallments: row!.overdue, cashPoints: row!.cash_points, cashDisputes: row!.cash_disputes,
      cashCompleted: row!.cash_completed, cashVolumePaise: row!.cash_volume,
    });
  });

  // ── KYC review ──
  r.get('/kyc', async (req, res) => {
    const status = ['pending', 'verified', 'rejected'].includes(String(req.query.status)) ? String(req.query.status) : 'pending';
    const rows = await db.query(
      `SELECT k.user_id, k.legal_name, k.city, k.state, k.occupation, k.status, k.submitted_at, k.reviewed_at, u.phone, u.email
         FROM kyc_profiles k JOIN users u ON u.id = k.user_id WHERE k.status = $1 ORDER BY k.submitted_at ASC LIMIT 200`,
      [status],
    );
    res.json({
      items: rows.map((k) => ({
        userId: k.user_id, legalName: k.legal_name, city: k.city, state: k.state, occupation: k.occupation, status: k.status,
        submittedAt: k.submitted_at, reviewedAt: k.reviewed_at, phone: k.phone, email: k.email,
      })),
    });
  });

  r.get('/kyc/:userId', async (req, res) => {
    if (!isUuid(String(req.params.userId))) throw notFound();
    const k = await db.one(
      `SELECT k.*, u.full_name, u.phone, u.email, u.created_at AS user_since FROM kyc_profiles k JOIN users u ON u.id = k.user_id WHERE k.user_id = $1`,
      [req.params.userId],
    );
    if (!k) throw notFound('KYC submission not found.');
    // Viewing full identifiers is logged.
    await audit(ctx, { actorId: req.user!.id, action: 'admin.kyc_viewed', entity: 'user', entityId: k.user_id, ip: req.ip });
    res.json({
      kyc: {
        userId: k.user_id, status: k.status, accountName: k.full_name, phone: k.phone, email: k.email, userSince: k.user_since,
        legalName: k.legal_name, dateOfBirth: k.date_of_birth, pan: cipher.decrypt(k.pan_encrypted), addressLine: k.address_line,
        city: k.city, state: k.state, pincode: k.pincode, occupation: k.occupation, monthlyIncomePaise: k.monthly_income_paise,
        bankAccountHolder: k.bank_account_holder, bankAccountNumber: cipher.decrypt(k.bank_account_encrypted), bankIfsc: k.bank_ifsc,
        submittedAt: k.submitted_at, reviewedAt: k.reviewed_at, rejectionReason: k.rejection_reason,
      },
    });
  });

  r.post('/kyc/:userId/decision', async (req, res) => {
    if (!isUuid(String(req.params.userId))) throw notFound();
    const body = parse(
      z.discriminatedUnion('decision', [
        z.object({ decision: z.literal('verify') }),
        z.object({ decision: z.literal('reject'), reason: z.string().trim().min(5, 'Give the applicant a reason.').max(300) }),
      ]),
      req.body,
    );
    const row = await db.one(
      `UPDATE kyc_profiles SET status = $2, reviewed_at = now(), reviewed_by = $3, rejection_reason = $4
        WHERE user_id = $1 AND status = 'pending' RETURNING user_id`,
      [req.params.userId, body.decision === 'verify' ? 'verified' : 'rejected', req.user!.id, body.decision === 'reject' ? body.reason : null],
    );
    if (!row) throw conflict('This KYC submission is not pending review.');
    await notify(ctx, row.user_id, body.decision === 'verify'
      ? { kind: 'kyc_verified', title: 'KYC verified', body: 'Your identity is verified. You can now request cash and lend on AuraCash.', link: '/app/kyc' }
      : { kind: 'kyc_rejected', title: 'KYC needs attention', body: `We couldn't verify your details: ${body.reason}`, link: '/app/kyc' });
    await audit(ctx, { actorId: req.user!.id, action: `admin.kyc_${body.decision}`, entity: 'user', entityId: row.user_id, ip: req.ip });
    res.json({ ok: true });
  });

  // ── Cash request review ──
  r.get('/requests', async (req, res) => {
    const statuses = req.query.status === 'all'
      ? ['submitted', 'under_review', 'approved', 'rejected', 'offer_accepted', 'active', 'repaid', 'cancelled', 'expired']
      : ['submitted', 'under_review'];
    const rows = await db.query(
      `SELECT c.*, u.full_name AS borrower_name, k.monthly_income_paise, k.occupation, k.city,
              (SELECT count(*)::int FROM loan_agreements a WHERE a.borrower_id = c.borrower_id AND a.status = 'active') AS active_loans,
              (SELECT count(*)::int FROM loan_agreements a WHERE a.borrower_id = c.borrower_id AND a.status = 'completed') AS repaid_loans
         FROM cash_requests c JOIN users u ON u.id = c.borrower_id LEFT JOIN kyc_profiles k ON k.user_id = c.borrower_id
        WHERE c.status = ANY($1) ORDER BY c.submitted_at ASC NULLS LAST LIMIT 200`,
      [statuses],
    );
    res.json({
      items: rows.map((c) => ({
        ...requestDTO(c),
        borrower: { id: c.borrower_id, name: c.borrower_name, monthlyIncomePaise: c.monthly_income_paise, occupation: c.occupation,
          city: c.city, activeLoans: c.active_loans, repaidLoans: c.repaid_loans },
      })),
    });
  });

  r.post('/requests/:id/start-review', async (req, res) => {
    if (!isUuid(String(req.params.id))) throw notFound();
    const row = await db.one(
      `UPDATE cash_requests SET status = 'under_review', reviewed_by = $2, updated_at = now() WHERE id = $1 AND status = 'submitted' RETURNING *`,
      [req.params.id, req.user!.id],
    );
    if (!row) throw conflict('Only submitted requests can be moved to review.');
    await notify(ctx, row.borrower_id, {
      kind: 'request_under_review', title: 'Request under review', body: `Our team is reviewing ${row.reference}.`, link: `/app/borrow/requests/${row.id}`,
    });
    res.json({ request: requestDTO(row) });
  });

  r.post('/requests/:id/decision', async (req, res) => {
    if (!isUuid(String(req.params.id))) throw notFound();
    const body = parse(
      z.discriminatedUnion('decision', [
        z.object({ decision: z.literal('approve'), note: z.string().trim().max(300).optional() }),
        z.object({ decision: z.literal('reject'), note: z.string().trim().min(5, 'Give the borrower a reason.').max(300) }),
      ]),
      req.body,
    );
    const row = await db.one(
      `UPDATE cash_requests
          SET status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now(), updated_at = now(),
              listed_until = CASE WHEN $2 = 'approved' THEN now() + make_interval(days => $5) END
        WHERE id = $1 AND status IN ('submitted', 'under_review') RETURNING *`,
      [req.params.id, body.decision === 'approve' ? 'approved' : 'rejected', body.note ?? null, req.user!.id, cfg.LISTING_DAYS],
    );
    if (!row) throw conflict('This request is not awaiting review.');
    await notify(ctx, row.borrower_id, body.decision === 'approve'
      ? { kind: 'request_approved', title: 'Request approved', body: `${row.reference} for ${inr(row.amount_paise)} is now visible to verified lenders for ${cfg.LISTING_DAYS} days.`, link: `/app/borrow/requests/${row.id}` }
      : { kind: 'request_rejected', title: 'Request not approved', body: `${row.reference}: ${body.note}`, link: `/app/borrow/requests/${row.id}` });
    await audit(ctx, { actorId: req.user!.id, action: `admin.request_${body.decision}`, entity: 'cash_request', entityId: row.id, ip: req.ip });
    res.json({ request: requestDTO(row) });
  });

  r.get('/users', async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const rows = await db.query(
      `SELECT u.id, u.full_name, u.phone, u.email, u.is_admin, u.lender_enabled, u.status, u.created_at, u.last_login_at,
              COALESCE(k.status, 'not_started') AS kyc_status
         FROM users u LEFT JOIN kyc_profiles k ON k.user_id = u.id
        WHERE $1 = '' OR u.full_name ILIKE '%' || $1 || '%' OR u.email ILIKE '%' || $1 || '%' OR u.phone LIKE '%' || $1 || '%'
        ORDER BY u.created_at DESC LIMIT 100`,
      [q],
    );
    res.json({
      users: rows.map((u) => ({
        id: u.id, fullName: u.full_name, phone: u.phone, email: u.email, isAdmin: u.is_admin, lenderEnabled: u.lender_enabled,
        status: u.status, kycStatus: u.kyc_status, createdAt: u.created_at, lastLoginAt: u.last_login_at,
      })),
    });
  });

  // ── Cash exchanges ──
  const CX_SELECT = `
    SELECT x.*, p.display_name, p.city, p.area, p.pincode, p.hours, p.meeting_point, p.upi_id AS giver_upi_id,
           g.full_name AS giver_name, g.phone AS giver_phone, c.full_name AS customer_name, c.phone AS customer_phone
      FROM cash_exchanges x JOIN cash_points p ON p.id = x.point_id JOIN users g ON g.id = x.giver_id JOIN users c ON c.id = x.customer_id`;

  r.get('/cash/exchanges', async (req, res) => {
    const status = ['disputed', 'requested', 'accepted', 'completed', 'cancelled', 'declined', 'expired'].includes(String(req.query.status))
      ? String(req.query.status) : 'disputed';
    const rows = await db.query(`${CX_SELECT} WHERE x.status = $1 ORDER BY x.updated_at DESC LIMIT 200`, [status]);
    res.json({ exchanges: rows.map((x) => exchangeDTO(x, req.user!.id, true)) });
  });

  r.post('/cash/exchanges/:id/resolve', async (req, res) => {
    if (!isUuid(String(req.params.id))) throw notFound('Exchange not found.');
    const body = parse(
      z.object({ outcome: z.enum(['completed', 'cancelled']), note: z.string().trim().min(5, 'Explain the decision.').max(500) }),
      req.body,
    );
    const x = await db.tx(async (c) => {
      const x = await db.one('SELECT * FROM cash_exchanges WHERE id = $1 FOR UPDATE', [req.params.id], c);
      if (!x) throw notFound('Exchange not found.');
      if (x.status !== 'disputed') throw conflict('Only disputed exchanges can be resolved.');
      await db.query(
        `UPDATE cash_exchanges SET status = $2, resolution_note = $3, resolved_by = $4, updated_at = now(),
                completed_at = CASE WHEN $2 = 'completed' THEN now() ELSE completed_at END WHERE id = $1`,
        [x.id, body.outcome, body.note, req.user!.id], c,
      );
      for (const [uid, q] of [[x.customer_id, ''], [x.giver_id, '?as=giver']] as const) {
        await notify(ctx, uid, {
          kind: 'cash_resolved', title: 'Dispute resolved',
          body: `${x.reference} was marked ${body.outcome} by AuraCash support: “${body.note}”`, link: `/app/cash/exchanges/${x.id}${q}`,
        }, c);
      }
      return x;
    });
    await audit(ctx, { actorId: req.user!.id, action: 'cash_exchange.resolved', entity: 'cash_exchange', entityId: x.id, meta: { outcome: body.outcome }, ip: req.ip });
    res.json({ ok: true });
  });

  return r;
}
