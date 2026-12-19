import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parse, isUuid } from '../lib/validate.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { monthlyInstallment } from '../lib/money.js';
import { audit, inr, notify } from '../services/platform.js';
import { displayName, offerDTO, percentToBps, PURPOSES, requestDTO } from '../services/lending.js';
import { requireAuth, requireLender } from '../middleware/session.js';

const BORROWER_PROFILE_SQL = `
  u.full_name AS borrower_name, u.created_at AS borrower_since, k.city AS borrower_city, k.state AS borrower_state,
  k.occupation AS borrower_occupation, k.monthly_income_paise AS borrower_income,
  (SELECT count(*)::int FROM loan_agreements a WHERE a.borrower_id = c.borrower_id AND a.status = 'completed') AS borrower_repaid,
  (SELECT count(*)::int FROM loan_agreements a WHERE a.borrower_id = c.borrower_id AND a.status = 'active') AS borrower_active`;

function listingDTO(row: any) {
  return {
    ...requestDTO(row),
    borrower: {
      name: displayName(row.borrower_name),
      city: row.borrower_city,
      state: row.borrower_state,
      occupation: row.borrower_occupation,
      monthlyIncomePaise: row.borrower_income,
      memberSince: row.borrower_since,
      loansRepaid: row.borrower_repaid,
      activeLoans: row.borrower_active,
      kycVerified: true,
    },
    myOffer: row.my_offer_id
      ? { id: row.my_offer_id, status: row.my_offer_status, interestRate: row.my_offer_bps / 100, amountPaise: row.my_offer_amount }
      : null,
    pendingOfferCount: row.pending_offers,
  };
}

export function lenderRoutes(ctx: AppContext) {
  const r = Router();
  const { db, cfg } = ctx;

  // ── Marketplace of approved requests ──
  r.get('/marketplace', requireLender, async (req, res) => {
    const q = parse(
      z.object({
        minAmount: z.coerce.number().int().min(0).optional(),
        maxAmount: z.coerce.number().int().min(0).optional(),
        tenure: z.coerce.number().int().optional(),
        purpose: z.enum(Object.keys(PURPOSES) as [string, ...string[]]).optional(),
        sort: z.enum(['newest', 'amount_asc', 'amount_desc', 'ending_soon']).default('newest'),
        page: z.coerce.number().int().min(1).default(1),
      }),
      req.query,
    );
    const where = [`c.status = 'approved'`, `c.listed_until > now()`, `c.borrower_id <> $1`];
    const params: unknown[] = [req.user!.id];
    if (q.minAmount != null) { params.push(q.minAmount * 100); where.push(`c.amount_paise >= $${params.length}`); }
    if (q.maxAmount != null) { params.push(q.maxAmount * 100); where.push(`c.amount_paise <= $${params.length}`); }
    if (q.tenure != null) { params.push(q.tenure); where.push(`c.tenure_months = $${params.length}`); }
    if (q.purpose) { params.push(q.purpose); where.push(`c.purpose = $${params.length}`); }
    const order = {
      newest: 'c.reviewed_at DESC',
      amount_asc: 'c.amount_paise ASC',
      amount_desc: 'c.amount_paise DESC',
      ending_soon: 'c.listed_until ASC',
    }[q.sort];
    const pageSize = 20;
    params.push(pageSize + 1, (q.page - 1) * pageSize);
    const rows = await db.query(
      `SELECT c.*, ${BORROWER_PROFILE_SQL},
              mo.id AS my_offer_id, mo.status AS my_offer_status, mo.interest_bps AS my_offer_bps, mo.amount_paise AS my_offer_amount,
              (SELECT count(*)::int FROM loan_offers o WHERE o.request_id = c.id AND o.status = 'pending') AS pending_offers
         FROM cash_requests c
         JOIN users u ON u.id = c.borrower_id
         JOIN kyc_profiles k ON k.user_id = c.borrower_id AND k.status = 'verified'
         LEFT JOIN LATERAL (SELECT * FROM loan_offers o WHERE o.request_id = c.id AND o.lender_id = $1 ORDER BY o.created_at DESC LIMIT 1) mo ON true
        WHERE ${where.join(' AND ')}
        ORDER BY ${order}, c.id
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    res.json({ listings: rows.slice(0, pageSize).map(listingDTO), page: q.page, hasMore: rows.length > pageSize });
  });

  r.get('/marketplace/:id', requireLender, async (req, res) => {
    if (!isUuid(String(req.params.id))) throw notFound('Request not found.');
    const row = await db.one(
      `SELECT c.*, ${BORROWER_PROFILE_SQL},
              mo.id AS my_offer_id, mo.status AS my_offer_status, mo.interest_bps AS my_offer_bps, mo.amount_paise AS my_offer_amount,
              (SELECT count(*)::int FROM loan_offers o WHERE o.request_id = c.id AND o.status = 'pending') AS pending_offers
         FROM cash_requests c
         JOIN users u ON u.id = c.borrower_id
         JOIN kyc_profiles k ON k.user_id = c.borrower_id
         LEFT JOIN LATERAL (SELECT * FROM loan_offers o WHERE o.request_id = c.id AND o.lender_id = $2 ORDER BY o.created_at DESC LIMIT 1) mo ON true
        WHERE c.id = $1`,
      [req.params.id, req.user!.id],
    );
    // Lenders may view approved listings, or any request they have made an offer on.
    if (!row || row.borrower_id === req.user!.id || (row.status !== 'approved' && !row.my_offer_id)) throw notFound('Request not found.');
    res.json({ listing: listingDTO(row) });
  });

  r.post('/marketplace/:id/offers', requireLender, async (req, res) => {
    if (!isUuid(String(req.params.id))) throw notFound('Request not found.');
    const body = parse(
      z.object({
        interestRate: z
          .number('Enter an interest rate.')
          .min(0, 'Rate cannot be negative.')
          .max(cfg.MAX_INTEREST_RATE_PERCENT, `Rate cannot exceed ${cfg.MAX_INTEREST_RATE_PERCENT}% p.a.`)
          .refine((n) => Math.round(n * 100) === n * 100, 'Use at most two decimal places.'),
        message: z.string().trim().max(300, 'Keep your message under 300 characters.').default(''),
      }),
      req.body,
    );
    const offer = await db.tx(async (c) => {
      const row = await db.one('SELECT * FROM cash_requests WHERE id = $1 FOR UPDATE', [req.params.id], c);
      if (!row) throw notFound('Request not found.');
      if (row.borrower_id === req.user!.id) throw forbidden('You cannot lend to your own request.', 'self_lending');
      if (row.status !== 'approved' || new Date(row.listed_until) < new Date()) throw conflict('This request is no longer accepting offers.');
      const bps = percentToBps(body.interestRate);
      if (row.max_interest_bps != null && bps > row.max_interest_bps) {
        throw conflict(`The borrower accepts offers up to ${row.max_interest_bps / 100}% p.a.`, 'rate_above_borrower_max');
      }
      const existing = await db.one(`SELECT 1 FROM loan_offers WHERE request_id = $1 AND lender_id = $2 AND status = 'pending'`, [row.id, req.user!.id], c);
      if (existing) throw conflict('You already have a pending offer on this request. Withdraw it to make a new one.');
      const o = await db.one(
        `INSERT INTO loan_offers (request_id, lender_id, amount_paise, interest_bps, message, status)
         VALUES ($1, $2, $3, $4, $5, 'pending') RETURNING *`,
        [row.id, req.user!.id, row.amount_paise, bps, body.message], c,
      );
      const emi = monthlyInstallment(row.amount_paise, bps, row.tenure_months);
      await notify(ctx, row.borrower_id, {
        kind: 'offer_received', title: 'New lending offer',
        body: `${inr(row.amount_paise)} at ${body.interestRate}% p.a. — about ${inr(emi)}/month for ${row.tenure_months} month${row.tenure_months > 1 ? 's' : ''}.`,
        link: `/app/borrow/requests/${row.id}`,
      }, c);
      return o;
    });
    await audit(ctx, { actorId: req.user!.id, action: 'offer.created', entity: 'loan_offer', entityId: offer!.id, ip: req.ip });
    res.status(201).json({ offer: offerDTO(offer) });
  });

  // ── My offers (lender view) ──
  r.get('/offers', requireAuth, async (req, res) => {
    const rows = await db.query(
      `SELECT o.*, c.reference AS request_reference, c.purpose, c.tenure_months, c.status AS request_status,
              a.id AS agreement_id, u.full_name AS borrower_name
         FROM loan_offers o
         JOIN cash_requests c ON c.id = o.request_id
         JOIN users u ON u.id = c.borrower_id
         LEFT JOIN loan_agreements a ON a.offer_id = o.id
        WHERE o.lender_id = $1 ORDER BY o.created_at DESC LIMIT 200`,
      [req.user!.id],
    );
    res.json({
      offers: rows.map((o) => ({
        ...offerDTO(o),
        request: { reference: o.request_reference, purpose: o.purpose, tenureMonths: o.tenure_months, status: o.request_status },
        borrowerName: displayName(o.borrower_name),
        agreementId: o.agreement_id,
        estimatedInstallmentPaise: monthlyInstallment(o.amount_paise, o.interest_bps, o.tenure_months),
      })),
    });
  });

  r.post('/offers/:id/withdraw', requireAuth, async (req, res) => {
    if (!isUuid(String(req.params.id))) throw notFound('Offer not found.');
    const o = await db.one(
      `UPDATE loan_offers SET status = 'withdrawn', responded_at = now() WHERE id = $1 AND lender_id = $2 AND status = 'pending' RETURNING *`,
      [req.params.id, req.user!.id],
    );
    if (!o) throw conflict('This offer can no longer be withdrawn.');
    await audit(ctx, { actorId: req.user!.id, action: 'offer.withdrawn', entity: 'loan_offer', entityId: o.id, ip: req.ip });
    res.json({ offer: offerDTO(o) });
  });

  return r;
}
