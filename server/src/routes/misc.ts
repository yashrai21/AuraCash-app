import { Router } from 'express';
import type { AppContext } from '../context.js';
import { isUuid } from '../lib/validate.js';
import { requireAuth } from '../middleware/session.js';
import { lendingPolicy } from '../services/lending.js';
import { cashPolicy, REQUEST_TTL_HOURS } from './cash.js';
import { integrationStatus } from '../config.js';

export function miscRoutes(ctx: AppContext) {
  const r = Router();
  const { db, cfg } = ctx;

  r.get('/config', (_req, res) => {
    const s = integrationStatus(cfg);
    res.json({
      policy: lendingPolicy(cfg),
      cashPolicy: cashPolicy(cfg),
      authMethods: { password: cfg.PASSWORD_SIGNIN, phone: s.sms, email: s.email, google: s.google, apple: s.apple, adminSignup: (cfg.ADMIN_SIGNUP_KEY?.length ?? 0) >= 12 },
      supportEmail: cfg.SUPPORT_EMAIL ?? null,
    });
  });

  r.get('/dashboard/borrower', requireAuth, async (req, res) => {
    const id = req.user!.id;
    const row = await db.one(
      `SELECT
        (SELECT count(*)::int FROM cash_requests WHERE borrower_id = $1 AND status IN ('draft','submitted','under_review','approved','offer_accepted')) AS open_requests,
        (SELECT count(*)::int FROM loan_offers o JOIN cash_requests c ON c.id = o.request_id
           WHERE c.borrower_id = $1 AND c.status = 'approved' AND o.status = 'pending') AS pending_offers,
        (SELECT count(*)::int FROM loan_agreements WHERE borrower_id = $1 AND status = 'active') AS active_loans,
        (SELECT count(*)::int FROM loan_agreements WHERE borrower_id = $1 AND status = 'completed') AS repaid_loans,
        (SELECT COALESCE(sum(i.amount_paise),0) FROM repayment_installments i JOIN loan_agreements a ON a.id = i.agreement_id
           WHERE a.borrower_id = $1 AND a.status = 'active' AND i.status <> 'paid') AS outstanding,
        (SELECT COALESCE(sum(amount_paise),0) FROM transactions WHERE payee_id = $1 AND type = 'disbursement' AND status = 'confirmed') AS borrowed,
        (SELECT COALESCE(sum(amount_paise),0) FROM transactions WHERE payer_id = $1 AND type = 'repayment' AND status = 'confirmed') AS repaid,
        (SELECT count(*)::int FROM transactions WHERE payee_id = $1 AND status = 'pending_confirmation') AS awaiting_confirmation`,
      [id],
    );
    const next = await db.one(
      `SELECT i.seq, i.due_date, i.amount_paise, i.status, a.id AS agreement_id, a.reference
         FROM repayment_installments i JOIN loan_agreements a ON a.id = i.agreement_id
        WHERE a.borrower_id = $1 AND a.status = 'active' AND i.status <> 'paid'
        ORDER BY i.due_date, i.seq LIMIT 1`,
      [id],
    );
    res.json({
      openRequests: row!.open_requests,
      pendingOffers: row!.pending_offers,
      activeLoans: row!.active_loans,
      repaidLoans: row!.repaid_loans,
      outstandingPaise: row!.outstanding,
      totalBorrowedPaise: row!.borrowed,
      totalRepaidPaise: row!.repaid,
      awaitingMyConfirmation: row!.awaiting_confirmation,
      nextInstallment: next
        ? { agreementId: next.agreement_id, reference: next.reference, seq: next.seq, dueDate: next.due_date, amountPaise: next.amount_paise,
            status: next.status, overdue: next.status === 'scheduled' && next.due_date < new Date().toISOString().slice(0, 10) }
        : null,
    });
  });

  r.get('/dashboard/lender', requireAuth, async (req, res) => {
    const id = req.user!.id;
    const row = await db.one(
      `SELECT
        (SELECT count(*)::int FROM loan_offers WHERE lender_id = $1 AND status = 'pending') AS pending_offers,
        (SELECT COALESCE(sum(amount_paise),0) FROM loan_offers WHERE lender_id = $1 AND status = 'pending') AS pending_offer_amount,
        (SELECT count(*)::int FROM loan_agreements WHERE lender_id = $1 AND status = 'active') AS active_agreements,
        (SELECT count(*)::int FROM loan_agreements WHERE lender_id = $1 AND status = 'awaiting_disbursement') AS awaiting_disbursement,
        (SELECT count(*)::int FROM loan_agreements WHERE lender_id = $1 AND status = 'completed') AS completed_agreements,
        (SELECT COALESCE(sum(amount_paise),0) FROM transactions WHERE payer_id = $1 AND type = 'disbursement' AND status = 'confirmed') AS deployed,
        (SELECT COALESCE(sum(amount_paise),0) FROM transactions WHERE payee_id = $1 AND type = 'repayment' AND status = 'confirmed') AS received,
        (SELECT COALESCE(sum(i.principal_paise),0) FROM repayment_installments i JOIN loan_agreements a ON a.id = i.agreement_id
           WHERE a.lender_id = $1 AND a.status = 'active' AND i.status <> 'paid') AS outstanding_principal,
        (SELECT COALESCE(sum(i.interest_paise),0) FROM repayment_installments i JOIN loan_agreements a ON a.id = i.agreement_id
           WHERE a.lender_id = $1 AND i.status = 'paid') AS interest_earned,
        (SELECT count(*)::int FROM repayment_installments i JOIN loan_agreements a ON a.id = i.agreement_id
           WHERE a.lender_id = $1 AND a.status = 'active' AND i.status = 'scheduled' AND i.due_date < current_date) AS overdue_installments,
        (SELECT count(*)::int FROM transactions WHERE payee_id = $1 AND status = 'pending_confirmation') AS awaiting_confirmation`,
      [id],
    );
    // Expected repayments for the next 6 calendar months (from the real schedule).
    const months = await db.query(
      `SELECT to_char(m, 'YYYY-MM') AS month,
              COALESCE((SELECT sum(i.amount_paise) FROM repayment_installments i JOIN loan_agreements a ON a.id = i.agreement_id
                 WHERE a.lender_id = $1 AND a.status IN ('active','completed') AND date_trunc('month', i.due_date) = m), 0) AS expected,
              COALESCE((SELECT sum(i.amount_paise) FROM repayment_installments i JOIN loan_agreements a ON a.id = i.agreement_id
                 WHERE a.lender_id = $1 AND i.status = 'paid' AND date_trunc('month', i.due_date) = m), 0) AS received
         FROM generate_series(date_trunc('month', current_date), date_trunc('month', current_date) + interval '5 months', interval '1 month') m
        ORDER BY m`,
      [id],
    );
    res.json({
      pendingOffers: row!.pending_offers,
      pendingOfferAmountPaise: row!.pending_offer_amount,
      activeAgreements: row!.active_agreements,
      awaitingDisbursement: row!.awaiting_disbursement,
      completedAgreements: row!.completed_agreements,
      deployedPaise: row!.deployed,
      receivedPaise: row!.received,
      outstandingPrincipalPaise: row!.outstanding_principal,
      interestEarnedPaise: row!.interest_earned,
      overdueInstallments: row!.overdue_installments,
      awaitingMyConfirmation: row!.awaiting_confirmation,
      // AuraCash does not custody funds, so there is no verified wallet balance to show.
      availableBalance: { status: 'not_linked' as const, amountPaise: null },
      repaymentsByMonth: months.map((m) => ({ month: m.month, expectedPaise: m.expected, receivedPaise: m.received })),
    });
  });

  r.get('/dashboard/cash', requireAuth, async (req, res) => {
    const id = req.user!.id;
    const row = await db.one(
      `SELECT
        (SELECT count(*)::int FROM cash_exchanges WHERE customer_id = $1 AND status IN ('requested','accepted','disputed')) AS my_open,
        (SELECT count(*)::int FROM cash_exchanges WHERE customer_id = $1 AND status = 'completed') AS my_completed,
        (SELECT count(*)::int FROM cash_exchanges WHERE giver_id = $1 AND status = 'requested') AS incoming,
        (SELECT count(*)::int FROM cash_exchanges WHERE giver_id = $1 AND status IN ('accepted','disputed')) AS giver_active,
        (SELECT count(*)::int FROM cash_exchanges WHERE giver_id = $1 AND status = 'completed') AS giver_completed,
        (SELECT COALESCE(sum(cash_paise),0) FROM cash_exchanges WHERE giver_id = $1 AND status = 'completed' AND direction = 'cash_out') AS cash_handed,
        (SELECT COALESCE(sum(cash_paise),0) FROM cash_exchanges WHERE giver_id = $1 AND status = 'completed' AND direction = 'cash_in') AS cash_taken,
        (SELECT COALESCE(sum(fee_paise),0) FROM cash_exchanges WHERE giver_id = $1 AND status = 'completed') AS fees_earned,
        (SELECT count(*)::int FROM cash_exchanges x WHERE x.status = 'accepted' AND (
           (x.online_reported_at IS NOT NULL AND x.online_confirmed_at IS NULL
              AND (CASE WHEN x.direction = 'cash_out' THEN x.giver_id ELSE x.customer_id END) = $1)
           OR (x.cash_confirmed_at IS NULL AND (CASE WHEN x.direction = 'cash_out' THEN x.customer_id ELSE x.giver_id END) = $1))) AS needs_me,
        (SELECT count(*)::int FROM cash_exchanges x JOIN cash_points p ON p.giver_id = $1 AND p.is_active
          JOIN users u ON u.id = $1 AND u.cash_giver_enabled
          WHERE x.giver_id IS NULL AND x.status = 'requested' AND x.customer_id <> $1
            AND x.created_at > now() - make_interval(hours => $2) AND left(x.req_pincode, 3) = left(p.pincode, 3)
            AND x.cash_paise BETWEEN p.min_paise AND p.max_paise
            AND ((x.direction = 'cash_out' AND p.offers_cash_out) OR (x.direction = 'cash_in' AND p.offers_cash_in))) AS open_nearby`,
      [id, REQUEST_TTL_HOURS],
    );
    res.json({
      myOpenExchanges: row!.my_open,
      myCompletedExchanges: row!.my_completed,
      incomingRequests: row!.incoming,
      giverActiveExchanges: row!.giver_active,
      giverCompletedExchanges: row!.giver_completed,
      cashHandedOutPaise: row!.cash_handed,
      cashTakenInPaise: row!.cash_taken,
      feesEarnedPaise: row!.fees_earned,
      needsMyAction: row!.needs_me,
      openRequestsNearby: row!.open_nearby,
    });
  });

  // ── Notifications ──
  r.get('/notifications', requireAuth, async (req, res) => {
    const [rows, unread] = await Promise.all([
      db.query('SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [req.user!.id]),
      db.one<{ n: number }>('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.user!.id]),
    ]);
    res.json({
      unreadCount: unread!.n,
      notifications: rows.map((n) => ({
        id: n.id, kind: n.kind, title: n.title, body: n.body, link: n.link, read: Boolean(n.read_at), createdAt: n.created_at,
      })),
    });
  });

  r.post('/notifications/read-all', requireAuth, async (req, res) => {
    await db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user!.id]);
    res.json({ ok: true });
  });

  r.post('/notifications/:id/read', requireAuth, async (req, res) => {
    if (isUuid(String(req.params.id))) {
      await db.query('UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND user_id = $2', [req.params.id, req.user!.id]);
    }
    res.json({ ok: true });
  });

  return r;
}
