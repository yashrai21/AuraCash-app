import { Router } from 'express';
import { z } from 'zod';
import type { PoolClient } from 'pg';
import type { AppContext } from '../context.js';
import { parse, isUuid } from '../lib/validate.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { buildSchedule } from '../lib/money.js';
import { audit, inr, nextReference, notify } from '../services/platform.js';
import { agreementDTO, displayName, installmentDTO, requestDTO, transactionDTO } from '../services/lending.js';
import { requireAuth } from '../middleware/session.js';

const paymentSchema = z.object({
  method: z.enum(['upi', 'imps', 'neft', 'rtgs'], 'Select how you paid.'),
  externalRef: z
    .string()
    .trim()
    .min(6, 'Enter the UTR / UPI reference number (at least 6 characters).')
    .max(40, 'Reference is too long.')
    .regex(/^[A-Za-z0-9-]+$/, 'Use letters and numbers only.'),
});

export const TX_SELECT = `
  SELECT t.*, a.reference AS agreement_reference, i.seq AS installment_seq,
         payer.full_name AS payer_name, payee.full_name AS payee_name
    FROM transactions t
    JOIN loan_agreements a ON a.id = t.agreement_id
    LEFT JOIN repayment_installments i ON i.id = t.installment_id
    JOIN users payer ON payer.id = t.payer_id
    JOIN users payee ON payee.id = t.payee_id`;

export function agreementRoutes(ctx: AppContext) {
  const r = Router();
  const { db, cipher } = ctx;
  // Mounted at the API root, so the guard must be scoped to this router's own paths.
  r.use(['/agreements', '/transactions'], requireAuth);

  const loadParty = async (id: string, userId: string, client?: PoolClient, lock = false) => {
    if (!isUuid(id)) throw notFound('Agreement not found.');
    const a = await db.one(`SELECT * FROM loan_agreements WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id], client);
    if (!a || (a.borrower_id !== userId && a.lender_id !== userId)) throw notFound('Agreement not found.');
    return a;
  };

  r.get('/agreements', async (req, res) => {
    const role = req.query.role === 'lender' ? 'lender' : req.query.role === 'borrower' ? 'borrower' : null;
    const rows = await db.query(
      `SELECT a.*, c.purpose, b.full_name AS borrower_name, l.full_name AS lender_name,
              (SELECT count(*)::int FROM repayment_installments i WHERE i.agreement_id = a.id AND i.status = 'paid') AS paid_count,
              (SELECT COALESCE(sum(amount_paise), 0) FROM repayment_installments i WHERE i.agreement_id = a.id AND i.status = 'paid') AS repaid_paise,
              (SELECT row_to_json(n) FROM (SELECT seq, due_date, amount_paise, status FROM repayment_installments i
                 WHERE i.agreement_id = a.id AND i.status <> 'paid' ORDER BY seq LIMIT 1) n) AS next_installment
         FROM loan_agreements a
         JOIN cash_requests c ON c.id = a.request_id
         JOIN users b ON b.id = a.borrower_id
         JOIN users l ON l.id = a.lender_id
        WHERE ${role === 'lender' ? 'a.lender_id = $1' : role === 'borrower' ? 'a.borrower_id = $1' : '(a.lender_id = $1 OR a.borrower_id = $1)'}
        ORDER BY a.created_at DESC`,
      [req.user!.id],
    );
    const today = new Date().toISOString().slice(0, 10);
    res.json({
      agreements: rows.map((a) => ({
        ...agreementDTO(a),
        purpose: a.purpose,
        role: a.lender_id === req.user!.id ? 'lender' : 'borrower',
        counterpartyName: displayName(a.lender_id === req.user!.id ? a.borrower_name : a.lender_name),
        paidInstallments: a.paid_count,
        repaidPaise: a.repaid_paise,
        nextInstallment: a.next_installment
          ? { seq: a.next_installment.seq, dueDate: a.next_installment.due_date, amountPaise: a.next_installment.amount_paise,
              status: a.next_installment.status, overdue: a.next_installment.status === 'scheduled' && a.next_installment.due_date < today }
          : null,
      })),
    });
  });

  r.get('/agreements/:id', async (req, res) => {
    const a = await loadParty(String(req.params.id), req.user!.id);
    const isLender = a.lender_id === req.user!.id;
    const [request, installments, txs, counterparty] = await Promise.all([
      db.one('SELECT * FROM cash_requests WHERE id = $1', [a.request_id]),
      db.query('SELECT * FROM repayment_installments WHERE agreement_id = $1 ORDER BY seq', [a.id]),
      db.query(`${TX_SELECT} WHERE t.agreement_id = $1 ORDER BY t.created_at DESC`, [a.id]),
      db.one(
        `SELECT u.full_name, u.phone, u.email, k.bank_account_holder, k.bank_account_encrypted, k.bank_ifsc
           FROM users u LEFT JOIN kyc_profiles k ON k.user_id = u.id WHERE u.id = $1`,
        [isLender ? a.borrower_id : a.lender_id],
      ),
    ]);
    // The payee's bank details are shared only with the counterparty, and only while a payment is due to them.
    const needsPayeeDetails = (isLender && a.status === 'awaiting_disbursement') || (!isLender && a.status === 'active');
    res.json({
      agreement: agreementDTO(a),
      role: isLender ? 'lender' : 'borrower',
      request: requestDTO(request),
      counterparty: {
        name: counterparty!.full_name,
        phone: a.status === 'cancelled' ? null : counterparty!.phone,
        email: a.status === 'cancelled' ? null : counterparty!.email,
        payoutAccount:
          needsPayeeDetails && counterparty!.bank_account_encrypted
            ? { holder: counterparty!.bank_account_holder, accountNumber: cipher.decrypt(counterparty!.bank_account_encrypted), ifsc: counterparty!.bank_ifsc }
            : null,
      },
      installments: installments.map((i) => installmentDTO(i)),
      projectedSchedule:
        installments.length === 0
          ? buildSchedule(a.principal_paise, a.interest_bps, a.tenure_months, new Date().toISOString().slice(0, 10)).map((l) => ({
              seq: l.seq, principalPaise: l.principal, interestPaise: l.interest, amountPaise: l.amount,
            }))
          : null,
      transactions: txs.map((t) => transactionDTO(t, req.user!.id)),
    });
  });

  // Lender records the transfer of principal to the borrower.
  r.post('/agreements/:id/disbursement', async (req, res) => {
    const body = parse(paymentSchema, req.body);
    const tx = await db.tx(async (c) => {
      const a = await loadParty(String(req.params.id), req.user!.id, c, true);
      if (a.lender_id !== req.user!.id) throw forbidden('Only the lender can record the disbursement.');
      if (a.status !== 'awaiting_disbursement') throw conflict('This loan has already been disbursed or closed.');
      const pending = await db.one(`SELECT 1 FROM transactions WHERE agreement_id = $1 AND type = 'disbursement' AND status = 'pending_confirmation'`, [a.id], c);
      if (pending) throw conflict('A disbursement is already awaiting the borrower’s confirmation.');
      const t = await db.one(
        `INSERT INTO transactions (reference, agreement_id, type, amount_paise, payer_id, payee_id, payment_method, external_ref, status)
         VALUES ($1, $2, 'disbursement', $3, $4, $5, $6, $7, 'pending_confirmation') RETURNING *`,
        [await nextReference(ctx, 'TXN', c), a.id, a.principal_paise, a.lender_id, a.borrower_id, body.method, body.externalRef], c,
      );
      await notify(ctx, a.borrower_id, {
        kind: 'disbursement_reported', title: 'Confirm you received the funds',
        body: `Your lender reports sending ${inr(a.principal_paise)} (ref ${body.externalRef}). Confirm once it reaches your account.`,
        link: `/app/agreements/${a.id}`,
      }, c);
      return t;
    });
    await audit(ctx, { actorId: req.user!.id, action: 'transaction.reported', entity: 'transaction', entityId: tx!.id, ip: req.ip });
    res.status(201).json({ ok: true });
  });

  // Borrower records a repayment for a specific instalment.
  r.post('/agreements/:id/installments/:seq/payment', async (req, res) => {
    const body = parse(paymentSchema, req.body);
    const seq = Number(req.params.seq);
    if (!Number.isInteger(seq) || seq < 1) throw notFound('Instalment not found.');
    const tx = await db.tx(async (c) => {
      const a = await loadParty(String(req.params.id), req.user!.id, c, true);
      if (a.borrower_id !== req.user!.id) throw forbidden('Only the borrower can record repayments.');
      if (a.status !== 'active') throw conflict('Repayments can only be recorded on an active loan.');
      const inst = await db.one('SELECT * FROM repayment_installments WHERE agreement_id = $1 AND seq = $2 FOR UPDATE', [a.id, seq], c);
      if (!inst) throw notFound('Instalment not found.');
      if (inst.status !== 'scheduled') throw conflict('This instalment is already paid or awaiting confirmation.');
      const earlier = await db.one(`SELECT 1 FROM repayment_installments WHERE agreement_id = $1 AND seq < $2 AND status = 'scheduled'`, [a.id, seq], c);
      if (earlier) throw badRequest('Please pay earlier instalments first.', 'out_of_order');
      await db.query(`UPDATE repayment_installments SET status = 'payment_reported' WHERE id = $1`, [inst.id], c);
      const t = await db.one(
        `INSERT INTO transactions (reference, agreement_id, installment_id, type, amount_paise, payer_id, payee_id, payment_method, external_ref, status)
         VALUES ($1, $2, $3, 'repayment', $4, $5, $6, $7, $8, 'pending_confirmation') RETURNING *`,
        [await nextReference(ctx, 'TXN', c), a.id, inst.id, inst.amount_paise, a.borrower_id, a.lender_id, body.method, body.externalRef], c,
      );
      await notify(ctx, a.lender_id, {
        kind: 'repayment_reported', title: 'Repayment reported',
        body: `Instalment ${seq} of ${a.reference}: ${inr(inst.amount_paise)} (ref ${body.externalRef}). Confirm once received.`,
        link: `/app/agreements/${a.id}`,
      }, c);
      return t;
    });
    await audit(ctx, { actorId: req.user!.id, action: 'transaction.reported', entity: 'transaction', entityId: tx!.id, ip: req.ip });
    res.status(201).json({ ok: true });
  });

  // Either party may cancel before any money has moved.
  r.post('/agreements/:id/cancel', async (req, res) => {
    const a = await db.tx(async (c) => {
      const a = await loadParty(String(req.params.id), req.user!.id, c, true);
      if (a.status !== 'awaiting_disbursement') throw conflict('Only agreements awaiting disbursement can be cancelled.');
      const tx = await db.one(`SELECT 1 FROM transactions WHERE agreement_id = $1 AND status IN ('pending_confirmation','confirmed')`, [a.id], c);
      if (tx) throw conflict('A disbursement has been recorded. Reject it first if the money was not received.');
      await db.query(`UPDATE loan_agreements SET status = 'cancelled', updated_at = now() WHERE id = $1`, [a.id], c);
      await db.query(`UPDATE cash_requests SET status = 'cancelled', updated_at = now() WHERE id = $1`, [a.request_id], c);
      const other = a.lender_id === req.user!.id ? a.borrower_id : a.lender_id;
      await notify(ctx, other, {
        kind: 'agreement_cancelled', title: 'Agreement cancelled',
        body: `Agreement ${a.reference} was cancelled before disbursement.`, link: `/app/agreements/${a.id}`,
      }, c);
      return a;
    });
    await audit(ctx, { actorId: req.user!.id, action: 'agreement.cancelled', entity: 'loan_agreement', entityId: a.id, ip: req.ip });
    res.json({ ok: true });
  });

  // ── Ledger ──
  r.get('/transactions', async (req, res) => {
    const role = req.query.role;
    const filter =
      role === 'lender' ? 'a.lender_id = $1' : role === 'borrower' ? 'a.borrower_id = $1' : '(t.payer_id = $1 OR t.payee_id = $1)';
    const rows = await db.query(`${TX_SELECT} WHERE ${filter} ORDER BY t.created_at DESC LIMIT 500`, [req.user!.id]);
    res.json({ transactions: rows.map((t) => transactionDTO(t, req.user!.id)) });
  });

  const resolveTx = (decision: 'confirm' | 'reject') => async (req: import('express').Request, res: import('express').Response) => {
    if (!isUuid(String(req.params.id))) throw notFound('Transaction not found.');
    const body = decision === 'reject'
      ? parse(z.object({ reason: z.string().trim().min(5, 'Tell the other party what went wrong.').max(300) }), req.body)
      : null;
    await db.tx(async (c) => {
      const t = await db.one('SELECT * FROM transactions WHERE id = $1 FOR UPDATE', [req.params.id], c);
      if (!t || (t.payee_id !== req.user!.id && t.payer_id !== req.user!.id)) throw notFound('Transaction not found.');
      if (t.payee_id !== req.user!.id) throw forbidden('Only the recipient can confirm or reject a payment.');
      if (t.status !== 'pending_confirmation') throw conflict('This payment has already been resolved.');
      const a = await db.one('SELECT * FROM loan_agreements WHERE id = $1 FOR UPDATE', [t.agreement_id], c);

      if (decision === 'reject') {
        await db.query(`UPDATE transactions SET status = 'rejected', rejection_reason = $2, resolved_at = now() WHERE id = $1`, [t.id, body!.reason], c);
        if (t.installment_id) await db.query(`UPDATE repayment_installments SET status = 'scheduled' WHERE id = $1`, [t.installment_id], c);
        await notify(ctx, t.payer_id, {
          kind: 'payment_rejected', title: 'Payment not confirmed',
          body: `${a!.reference}: ${inr(t.amount_paise)} (ref ${t.external_ref}) was marked as not received — “${body!.reason}”.`,
          link: `/app/agreements/${a!.id}`,
        }, c);
        return;
      }

      await db.query(`UPDATE transactions SET status = 'confirmed', resolved_at = now() WHERE id = $1`, [t.id], c);
      if (t.type === 'disbursement') {
        const start = new Date().toISOString().slice(0, 10);
        const schedule = buildSchedule(a!.principal_paise, a!.interest_bps, a!.tenure_months, start);
        for (const l of schedule) {
          await db.query(
            `INSERT INTO repayment_installments (agreement_id, seq, due_date, principal_paise, interest_paise, amount_paise, status)
             VALUES ($1, $2, $3, $4, $5, $6, 'scheduled')`,
            [a!.id, l.seq, l.dueDate, l.principal, l.interest, l.amount], c,
          );
        }
        await db.query(`UPDATE loan_agreements SET status = 'active', disbursed_at = now(), updated_at = now() WHERE id = $1`, [a!.id], c);
        await db.query(`UPDATE cash_requests SET status = 'active', updated_at = now() WHERE id = $1`, [a!.request_id], c);
        await notify(ctx, a!.lender_id, {
          kind: 'disbursement_confirmed', title: 'Disbursement confirmed',
          body: `The borrower confirmed receiving ${inr(a!.principal_paise)}. ${a!.reference} is now active; first instalment is due ${schedule[0].dueDate}.`,
          link: `/app/agreements/${a!.id}`,
        }, c);
      } else {
        await db.query(`UPDATE repayment_installments SET status = 'paid', paid_at = now() WHERE id = $1`, [t.installment_id], c);
        const left = await db.one(`SELECT count(*)::int AS n FROM repayment_installments WHERE agreement_id = $1 AND status <> 'paid'`, [a!.id], c);
        if (left!.n === 0) {
          await db.query(`UPDATE loan_agreements SET status = 'completed', updated_at = now() WHERE id = $1`, [a!.id], c);
          await db.query(`UPDATE cash_requests SET status = 'repaid', updated_at = now() WHERE id = $1`, [a!.request_id], c);
        }
        await notify(ctx, a!.borrower_id, {
          kind: 'repayment_confirmed', title: left!.n === 0 ? 'Loan fully repaid 🎉' : 'Repayment confirmed',
          body: left!.n === 0
            ? `${a!.reference} is fully repaid and closed. Thank you for repaying on AuraCash.`
            : `Your lender confirmed ${inr(t.amount_paise)} for ${a!.reference}. ${left!.n} instalment${left!.n === 1 ? '' : 's'} remaining.`,
          link: `/app/agreements/${a!.id}`,
        }, c);
      }
    });
    await audit(ctx, { actorId: req.user!.id, action: `transaction.${decision}ed`, entity: 'transaction', entityId: String(req.params.id), ip: req.ip });
    res.json({ ok: true });
  };
  r.post('/transactions/:id/confirm', resolveTx('confirm'));
  r.post('/transactions/:id/reject', resolveTx('reject'));

  return r;
}
