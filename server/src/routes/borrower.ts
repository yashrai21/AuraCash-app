import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parse, isUuid } from '../lib/validate.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { buildSchedule, monthlyInstallment, scheduleTotal } from '../lib/money.js';
import { audit, inr, nextReference, notify } from '../services/platform.js';
import {
  agreementDTO, displayName, MAX_OPEN_REQUESTS, OPEN_REQUEST_STATUSES, offerDTO, percentToBps, PURPOSES, requestDTO,
} from '../services/lending.js';
import { requireAuth } from '../middleware/session.js';

export function borrowerRoutes(ctx: AppContext) {
  const r = Router();
  const { db, cfg } = ctx;
  r.use(requireAuth);

  const requestSchema = z.object({
    amount: z
      .number('Enter an amount.')
      .int('Enter a whole rupee amount.')
      .min(cfg.MIN_REQUEST_INR, `Minimum request is ₹${cfg.MIN_REQUEST_INR.toLocaleString('en-IN')}.`)
      .max(cfg.MAX_REQUEST_INR, `Maximum request is ₹${cfg.MAX_REQUEST_INR.toLocaleString('en-IN')}.`),
    purpose: z.enum(Object.keys(PURPOSES) as [string, ...string[]], 'Select a purpose.'),
    purposeDetails: z.string().trim().max(500, 'Keep the description under 500 characters.').default(''),
    tenureMonths: z.number().int().refine((n) => cfg.TENURE_OPTIONS_MONTHS.includes(n), 'Select a repayment period.'),
    maxInterestRate: z.number().min(0).max(cfg.MAX_INTEREST_RATE_PERCENT, `Rate cannot exceed ${cfg.MAX_INTEREST_RATE_PERCENT}%.`).nullable().optional(),
  });

  const loadOwn = async (id: string, userId: string, lock = false, client?: any) => {
    if (!isUuid(id)) throw notFound('Request not found.');
    const row = await db.one(`SELECT * FROM cash_requests WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id], client);
    if (!row || row.borrower_id !== userId) throw notFound('Request not found.');
    return row;
  };

  const ensureKyc = (status: string) => {
    if (status !== 'verified') throw forbidden('Complete KYC verification before submitting a cash request.', 'kyc_required');
  };

  r.get('/', async (req, res) => {
    const rows = await db.query(
      `SELECT c.*, (SELECT count(*)::int FROM loan_offers o WHERE o.request_id = c.id AND o.status = 'pending') AS offer_count,
              (SELECT a.id FROM loan_agreements a WHERE a.request_id = c.id) AS agreement_id
         FROM cash_requests c WHERE c.borrower_id = $1 ORDER BY c.created_at DESC`,
      [req.user!.id],
    );
    res.json({ requests: rows.map(requestDTO) });
  });

  r.post('/', async (req, res) => {
    const body = parse(requestSchema.extend({ submit: z.boolean().default(false) }), req.body);
    if (body.submit) ensureKyc(req.user!.kyc_status);
    const open = await db.one<{ n: number }>(
      `SELECT count(*)::int AS n FROM cash_requests WHERE borrower_id = $1 AND status = ANY($2)`,
      [req.user!.id, OPEN_REQUEST_STATUSES],
    );
    if (open!.n >= MAX_OPEN_REQUESTS) {
      throw conflict(`You can have at most ${MAX_OPEN_REQUESTS} open requests. Cancel or complete one first.`, 'too_many_open');
    }
    const row = await db.tx(async (c) => {
      const reference = await nextReference(ctx, 'REQ', c);
      return db.one(
        `INSERT INTO cash_requests (reference, borrower_id, amount_paise, purpose, purpose_details, tenure_months, max_interest_bps, status, submitted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $8 = 'submitted' THEN now() END) RETURNING *`,
        [
          reference, req.user!.id, body.amount * 100, body.purpose, body.purposeDetails, body.tenureMonths,
          body.maxInterestRate == null ? null : percentToBps(body.maxInterestRate), body.submit ? 'submitted' : 'draft',
        ],
        c,
      );
    });
    await audit(ctx, { actorId: req.user!.id, action: body.submit ? 'request.submitted' : 'request.drafted', entity: 'cash_request', entityId: row!.id, ip: req.ip });
    res.status(201).json({ request: requestDTO(row) });
  });

  r.get('/:id', async (req, res) => {
    const row = await loadOwn(String(req.params.id), req.user!.id);
    const offers = await db.query(
      `SELECT o.*, u.full_name AS lender_name, u.created_at AS lender_since,
              (SELECT count(*)::int FROM loan_agreements a WHERE a.lender_id = o.lender_id AND a.status IN ('active','completed')) AS lender_deals
         FROM loan_offers o JOIN users u ON u.id = o.lender_id
        WHERE o.request_id = $1 ORDER BY (o.status = 'pending') DESC, o.interest_bps ASC, o.created_at ASC`,
      [row.id],
    );
    const agreement = await db.one('SELECT * FROM loan_agreements WHERE request_id = $1', [row.id]);
    res.json({
      request: requestDTO(row),
      offers: offers.map((o) => {
        const emi = monthlyInstallment(o.amount_paise, o.interest_bps, row.tenure_months);
        return {
          ...offerDTO(o),
          lender: { name: displayName(o.lender_name), memberSince: o.lender_since, completedDeals: o.lender_deals },
          estimatedInstallmentPaise: emi,
          estimatedTotalPaise: scheduleTotal(buildSchedule(o.amount_paise, o.interest_bps, row.tenure_months, new Date().toISOString().slice(0, 10))),
        };
      }),
      agreement: agreement ? agreementDTO(agreement) : null,
    });
  });

  r.patch('/:id', async (req, res) => {
    const row = await loadOwn(String(req.params.id), req.user!.id);
    if (row.status !== 'draft') throw conflict('Only drafts can be edited.');
    const body = parse(requestSchema, req.body);
    const updated = await db.one(
      `UPDATE cash_requests SET amount_paise = $2, purpose = $3, purpose_details = $4, tenure_months = $5, max_interest_bps = $6, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [row.id, body.amount * 100, body.purpose, body.purposeDetails, body.tenureMonths, body.maxInterestRate == null ? null : percentToBps(body.maxInterestRate)],
    );
    res.json({ request: requestDTO(updated) });
  });

  r.post('/:id/submit', async (req, res) => {
    ensureKyc(req.user!.kyc_status);
    const row = await loadOwn(String(req.params.id), req.user!.id);
    if (row.status !== 'draft') throw conflict('This request has already been submitted.');
    const updated = await db.one(
      `UPDATE cash_requests SET status = 'submitted', submitted_at = now(), updated_at = now() WHERE id = $1 AND status = 'draft' RETURNING *`,
      [row.id],
    );
    if (!updated) throw conflict('This request has already been submitted.');
    await audit(ctx, { actorId: req.user!.id, action: 'request.submitted', entity: 'cash_request', entityId: row.id, ip: req.ip });
    res.json({ request: requestDTO(updated) });
  });

  r.post('/:id/cancel', async (req, res) => {
    const result = await db.tx(async (c) => {
      const row = await loadOwn(String(req.params.id), req.user!.id, true, c);
      if (!['draft', 'submitted', 'under_review', 'approved'].includes(row.status)) {
        throw conflict('This request can no longer be cancelled.');
      }
      const updated = await db.one(`UPDATE cash_requests SET status = 'cancelled', updated_at = now() WHERE id = $1 RETURNING *`, [row.id], c);
      const offers = await db.query(
        `UPDATE loan_offers SET status = 'rejected', responded_at = now() WHERE request_id = $1 AND status = 'pending' RETURNING lender_id`,
        [row.id], c,
      );
      for (const o of offers) {
        await notify(ctx, o.lender_id, {
          kind: 'offer_closed', title: 'Request withdrawn',
          body: `The borrower cancelled request ${row.reference}. Your offer is closed.`, link: '/app/lend/offers',
        }, c);
      }
      return updated;
    });
    await audit(ctx, { actorId: req.user!.id, action: 'request.cancelled', entity: 'cash_request', entityId: result!.id, ip: req.ip });
    res.json({ request: requestDTO(result) });
  });

  r.post('/:id/offers/:offerId/accept', async (req, res) => {
    ensureKyc(req.user!.kyc_status);
    if (!isUuid(String(req.params.offerId))) throw notFound('Offer not found.');
    const agreement = await db.tx(async (c) => {
      const row = await loadOwn(String(req.params.id), req.user!.id, true, c);
      if (row.status !== 'approved' || new Date(row.listed_until) < new Date()) {
        throw conflict('This request is no longer accepting offers.');
      }
      const offer = await db.one(
        `SELECT o.*, u.status AS lender_status, u.lender_enabled, k.status AS lender_kyc
           FROM loan_offers o JOIN users u ON u.id = o.lender_id LEFT JOIN kyc_profiles k ON k.user_id = o.lender_id
          WHERE o.id = $1 AND o.request_id = $2 FOR UPDATE OF o`,
        [req.params.offerId, row.id], c,
      );
      if (!offer) throw notFound('Offer not found.');
      if (offer.status !== 'pending') throw conflict('This offer is no longer available.');
      if (offer.lender_status !== 'active' || !offer.lender_enabled || offer.lender_kyc !== 'verified') {
        throw conflict('This lender is not currently eligible. Choose another offer.');
      }
      const schedule = buildSchedule(offer.amount_paise, offer.interest_bps, row.tenure_months, new Date().toISOString().slice(0, 10));
      const reference = await nextReference(ctx, 'LN', c);
      const a = await db.one(
        `INSERT INTO loan_agreements (reference, request_id, offer_id, borrower_id, lender_id, principal_paise, interest_bps,
                                      tenure_months, installment_paise, total_repayable_paise, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'awaiting_disbursement') RETURNING *`,
        [
          reference, row.id, offer.id, row.borrower_id, offer.lender_id, offer.amount_paise, offer.interest_bps,
          row.tenure_months, monthlyInstallment(offer.amount_paise, offer.interest_bps, row.tenure_months), scheduleTotal(schedule),
        ], c,
      );
      await db.query(`UPDATE loan_offers SET status = 'accepted', responded_at = now() WHERE id = $1`, [offer.id], c);
      const others = await db.query(
        `UPDATE loan_offers SET status = 'rejected', responded_at = now() WHERE request_id = $1 AND status = 'pending' RETURNING lender_id`,
        [row.id], c,
      );
      await db.query(`UPDATE cash_requests SET status = 'offer_accepted', updated_at = now() WHERE id = $1`, [row.id], c);
      await notify(ctx, offer.lender_id, {
        kind: 'offer_accepted', title: 'Your offer was accepted',
        body: `Agreement ${reference}: please transfer ${inr(offer.amount_paise)} to the borrower and record the transfer.`,
        link: `/app/agreements/${a!.id}`,
      }, c);
      for (const o of others) {
        await notify(ctx, o.lender_id, {
          kind: 'offer_declined', title: 'Offer not selected',
          body: `The borrower chose another offer for ${row.reference}.`, link: '/app/lend/offers',
        }, c);
      }
      return a;
    });
    await audit(ctx, { actorId: req.user!.id, action: 'offer.accepted', entity: 'loan_agreement', entityId: agreement!.id, ip: req.ip });
    res.status(201).json({ agreement: agreementDTO(agreement) });
  });

  r.post('/:id/offers/:offerId/reject', async (req, res) => {
    if (!isUuid(String(req.params.offerId))) throw notFound('Offer not found.');
    const row = await loadOwn(String(req.params.id), req.user!.id);
    const offer = await db.one(
      `UPDATE loan_offers SET status = 'rejected', responded_at = now() WHERE id = $1 AND request_id = $2 AND status = 'pending' RETURNING *`,
      [req.params.offerId, row.id],
    );
    if (!offer) throw badRequest('This offer is no longer pending.');
    await notify(ctx, offer.lender_id, {
      kind: 'offer_declined', title: 'Offer declined', body: `The borrower declined your offer on ${row.reference}.`, link: '/app/lend/offers',
    });
    res.json({ offer: offerDTO(offer) });
  });

  return r;
}
