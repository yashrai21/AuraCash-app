import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, signIn, validKyc, makeAdmin, type Harness } from './helpers.js';
import { buildSchedule, scheduleTotal } from '../src/lib/money.js';

let h: Harness;
before(async () => { h = await setup(); });
after(async () => { await h.db.close(); });

test('loan maths: schedule sums exactly and principal is fully repaid', () => {
  const s = buildSchedule(25_000_00, 1800, 6, '2026-01-31');
  assert.equal(s.length, 6);
  assert.equal(s.reduce((a, l) => a + l.principal, 0), 25_000_00);
  assert.equal(s[0].dueDate, '2026-02-28'); // month-end clamping
  assert.ok(scheduleTotal(s) > 25_000_00);
  const zero = buildSchedule(10_000_00, 0, 3, '2026-01-01');
  assert.equal(scheduleTotal(zero), 10_000_00);
});

test('full lifecycle: one account borrows, another lends, repaid in full', async () => {
  const admin = await signIn(h, 'ops@auracash.in', 'Ops Reviewer');
  await makeAdmin(h, admin.user.id);
  const borrower = await signIn(h, '9811111111', 'Asha Verma');
  const lender = await signIn(h, 'lender@example.in', 'Kiran Rao');

  // Borrower can draft without KYC but cannot submit.
  const draft = await borrower.post('/api/requests', { amount: 12000, purpose: 'medical', purposeDetails: 'Surgery follow-up', tenureMonths: 3 });
  assert.equal(draft.status, 201);
  assert.equal(draft.body.request.status, 'draft');
  const noKyc = await borrower.post(`/api/requests/${draft.body.request.id}/submit`);
  assert.equal(noKyc.status, 403);
  assert.equal(noKyc.body.error.code, 'kyc_required');

  // Validation
  const tooBig = await borrower.post('/api/requests', { amount: 10_000_000, purpose: 'medical', tenureMonths: 3 });
  assert.equal(tooBig.status, 400);
  const badTenure = await borrower.post('/api/requests', { amount: 5000, purpose: 'medical', tenureMonths: 5 });
  assert.equal(badTenure.status, 400);

  // KYC: submit, sensitive fields encrypted at rest, admin verifies.
  assert.equal((await borrower.post('/api/kyc', validKyc({ legalName: 'Asha Verma' }))).status, 201);
  const stored = await h.db.one('SELECT pan_encrypted, bank_account_encrypted FROM kyc_profiles WHERE user_id = $1', [borrower.user.id]);
  assert.ok(!stored.pan_encrypted.includes('ABCDE1234F'));
  assert.ok(!stored.bank_account_encrypted.includes('123456789012'));
  const mine = await borrower.get('/api/kyc');
  assert.equal(mine.body.kyc.panMasked, '••••••234F');
  // Same PAN on another account is refused.
  const dupe = await lender.post('/api/kyc', validKyc());
  assert.equal(dupe.status, 409);
  assert.equal((await lender.post('/api/kyc', validKyc({ pan: 'PQRST6789K', legalName: 'Kiran Rao', bankAccountNumber: '998877665544' }))).status, 201);

  // Non-admins can't reach admin endpoints.
  assert.equal((await borrower.get('/api/admin/kyc')).status, 403);
  const queue = await admin.get('/api/admin/kyc');
  assert.equal(queue.body.items.length, 2);
  const detail = await admin.get(`/api/admin/kyc/${borrower.user.id}`);
  assert.equal(detail.body.kyc.pan, 'ABCDE1234F');
  for (const u of [borrower, lender]) {
    assert.equal((await admin.post(`/api/admin/kyc/${u.user.id}/decision`, { decision: 'verify' })).status, 200);
  }

  // Submit → review → approve.
  const submitted = await borrower.post(`/api/requests/${draft.body.request.id}/submit`);
  assert.equal(submitted.body.request.status, 'submitted');
  const reqId = draft.body.request.id;
  assert.equal((await admin.post(`/api/admin/requests/${reqId}/start-review`)).body.request.status, 'under_review');

  // Lender cannot see the marketplace before activating lending.
  const notLender = await lender.get('/api/lender/marketplace');
  assert.equal(notLender.body.error.code, 'lender_not_enabled');
  assert.equal((await lender.post('/api/me/lender/enable', { acknowledgeRisk: true })).status, 200);
  assert.equal((await lender.get('/api/lender/marketplace')).body.listings.length, 0); // not approved yet

  const approved = await admin.post(`/api/admin/requests/${reqId}/decision`, { decision: 'approve' });
  assert.equal(approved.body.request.status, 'approved');

  // Marketplace + filters
  const market = await lender.get('/api/lender/marketplace?minAmount=10000&tenure=3');
  assert.equal(market.body.listings.length, 1);
  assert.equal(market.body.listings[0].borrower.name, 'Asha V.');
  assert.equal((await lender.get('/api/lender/marketplace?minAmount=20000')).body.listings.length, 0);

  // The borrower (same person in lender mode) cannot lend to themselves.
  await borrower.post('/api/me/lender/enable', { acknowledgeRisk: true });
  const self = await borrower.post(`/api/lender/marketplace/${reqId}/offers`, { interestRate: 12 });
  assert.equal(self.status, 403);
  assert.equal((await borrower.get('/api/lender/marketplace')).body.listings.length, 0);

  // Offer, duplicate prevention, cap.
  assert.equal((await lender.post(`/api/lender/marketplace/${reqId}/offers`, { interestRate: 99 })).status, 400);
  const offer = await lender.post(`/api/lender/marketplace/${reqId}/offers`, { interestRate: 18, message: 'Happy to help.' });
  assert.equal(offer.status, 201);
  assert.equal((await lender.post(`/api/lender/marketplace/${reqId}/offers`, { interestRate: 17 })).status, 409);

  const view = await borrower.get(`/api/requests/${reqId}`);
  assert.equal(view.body.offers.length, 1);
  assert.equal(view.body.offers[0].lender.name, 'Kiran R.');
  assert.ok(view.body.offers[0].estimatedInstallmentPaise > 400000);

  // Accept → agreement awaiting disbursement.
  const acc = await borrower.post(`/api/requests/${reqId}/offers/${offer.body.offer.id}/accept`);
  assert.equal(acc.status, 201);
  const agreementId = acc.body.agreement.id;
  assert.equal(acc.body.agreement.status, 'awaiting_disbursement');
  assert.equal(acc.body.agreement.principalPaise, 1_200_000);

  // An outsider can't see it.
  const outsider = await signIn(h, 'nosy@example.in', 'Nosy Parker');
  assert.equal((await outsider.get(`/api/agreements/${agreementId}`)).status, 404);

  // Lender sees borrower payout details while disbursement is due.
  const lview = await lender.get(`/api/agreements/${agreementId}`);
  assert.equal(lview.body.counterparty.payoutAccount.accountNumber, '123456789012');
  assert.equal(lview.body.projectedSchedule.length, 3);

  // Borrower cannot record the disbursement; lender can.
  assert.equal((await borrower.post(`/api/agreements/${agreementId}/disbursement`, { method: 'imps', externalRef: 'UTR123456' })).status, 403);
  assert.equal((await lender.post(`/api/agreements/${agreementId}/disbursement`, { method: 'imps', externalRef: 'UTR123456' })).status, 201);

  // Borrower confirms receipt → schedule created.
  const txs = await borrower.get('/api/transactions');
  const pending = txs.body.transactions.find((t: any) => t.awaitingMyConfirmation);
  assert.equal(pending.type, 'disbursement');
  assert.equal((await lender.post(`/api/transactions/${pending.id}/confirm`)).status, 403);
  assert.equal((await borrower.post(`/api/transactions/${pending.id}/confirm`)).status, 200);

  let ag = await borrower.get(`/api/agreements/${agreementId}`);
  assert.equal(ag.body.agreement.status, 'active');
  assert.equal(ag.body.installments.length, 3);
  assert.equal(ag.body.request.status, 'active');
  const total = ag.body.installments.reduce((s: number, i: any) => s + i.amountPaise, 0);
  assert.equal(total, ag.body.agreement.totalRepayablePaise);

  // Out-of-order payment refused.
  assert.equal((await borrower.post(`/api/agreements/${agreementId}/installments/2/payment`, { method: 'upi', externalRef: 'UPI0000001' })).status, 400);

  // Pay #1, lender rejects (not received) → back to scheduled.
  await borrower.post(`/api/agreements/${agreementId}/installments/1/payment`, { method: 'upi', externalRef: 'UPI0000001' });
  let lt = (await lender.get('/api/transactions')).body.transactions.find((t: any) => t.awaitingMyConfirmation);
  assert.equal((await lender.post(`/api/transactions/${lt.id}/reject`, { reason: 'Not in my account yet' })).status, 200);
  ag = await borrower.get(`/api/agreements/${agreementId}`);
  assert.equal(ag.body.installments[0].status, 'scheduled');

  // Pay all three for real.
  for (const seq of [1, 2, 3]) {
    assert.equal((await borrower.post(`/api/agreements/${agreementId}/installments/${seq}/payment`, { method: 'upi', externalRef: `UPI00000${seq}9` })).status, 201);
    lt = (await lender.get('/api/transactions')).body.transactions.find((t: any) => t.awaitingMyConfirmation);
    assert.equal((await lender.post(`/api/transactions/${lt.id}/confirm`)).status, 200);
  }
  ag = await borrower.get(`/api/agreements/${agreementId}`);
  assert.equal(ag.body.agreement.status, 'completed');
  assert.equal(ag.body.request.status, 'repaid');
  assert.equal(ag.body.counterparty.payoutAccount, null); // no longer shared once nothing is due

  // Dashboards reflect only the real ledger.
  const bd = (await borrower.get('/api/dashboard/borrower')).body;
  assert.equal(bd.totalBorrowedPaise, 1_200_000);
  assert.equal(bd.totalRepaidPaise, total);
  assert.equal(bd.outstandingPaise, 0);
  assert.equal(bd.repaidLoans, 1);
  const ld = (await lender.get('/api/dashboard/lender')).body;
  assert.equal(ld.deployedPaise, 1_200_000);
  assert.equal(ld.receivedPaise, total);
  assert.equal(ld.interestEarnedPaise, total - 1_200_000);
  assert.equal(ld.availableBalance.status, 'not_linked');
  assert.equal(ld.repaymentsByMonth.length, 6);

  // Notifications were generated from real events.
  const notes = (await borrower.get('/api/notifications')).body;
  assert.ok(notes.notifications.some((n: any) => n.kind === 'offer_received'));
  assert.ok(notes.notifications.some((n: any) => n.title.includes('fully repaid')));
  await borrower.post('/api/notifications/read-all');
  assert.equal((await borrower.get('/api/notifications')).body.unreadCount, 0);

  // Audit trail exists.
  const audits = await h.db.query(`SELECT action FROM audit_log WHERE action LIKE 'admin.%'`);
  assert.ok(audits.length >= 4);
});

test('borrower picks one offer; the others are closed and notified', async () => {
  const admin = await signIn(h, 'ops2@auracash.in', 'Ops Two');
  await makeAdmin(h, admin.user.id);
  const b = await signIn(h, '9822222222', 'Ravi Kumar');
  const l1 = await signIn(h, '9833333333', 'Lender One');
  const l2 = await signIn(h, '9844444444', 'Lender Two');
  const pans = ['FGHIJ1111K', 'KLMNO2222P', 'UVWXY3333Z'];
  for (const [i, u] of [b, l1, l2].entries()) {
    await u.post('/api/kyc', validKyc({ pan: pans[i] }));
    await admin.post(`/api/admin/kyc/${u.user.id}/decision`, { decision: 'verify' });
  }
  for (const l of [l1, l2]) await l.post('/api/me/lender/enable', { acknowledgeRisk: true });

  const r = await b.post('/api/requests', { amount: 5000, purpose: 'rent', tenureMonths: 1, maxInterestRate: 20, submit: true });
  assert.equal(r.body.request.status, 'submitted');
  await admin.post(`/api/admin/requests/${r.body.request.id}/decision`, { decision: 'approve' });

  // Rate above the borrower's maximum is refused.
  assert.equal((await l1.post(`/api/lender/marketplace/${r.body.request.id}/offers`, { interestRate: 24 })).body.error.code, 'rate_above_borrower_max');
  const o1 = await l1.post(`/api/lender/marketplace/${r.body.request.id}/offers`, { interestRate: 15 });
  const o2 = await l2.post(`/api/lender/marketplace/${r.body.request.id}/offers`, { interestRate: 12 });
  assert.equal((await b.post(`/api/requests/${r.body.request.id}/offers/${o2.body.offer.id}/accept`)).status, 201);

  const l1Offers = (await l1.get('/api/lender/offers')).body.offers;
  assert.equal(l1Offers.find((o: any) => o.id === o1.body.offer.id).status, 'rejected');
  // Can't accept a second offer.
  assert.equal((await b.post(`/api/requests/${r.body.request.id}/offers/${o1.body.offer.id}/accept`)).status, 409);

  // Either party can cancel before disbursement.
  const agreements = (await b.get('/api/agreements?role=borrower')).body.agreements;
  assert.equal((await l2.post(`/api/agreements/${agreements[0].id}/cancel`)).status, 200);
  assert.equal((await b.get(`/api/requests/${r.body.request.id}`)).body.request.status, 'cancelled');
});

test('expired listings close automatically', async () => {
  const { sweepExpired } = await import('../src/services/sweeper.js');
  const admin = await signIn(h, 'ops3@auracash.in', 'Ops Three');
  await makeAdmin(h, admin.user.id);
  const b = await signIn(h, '9855555555', 'Meera Das');
  await b.post('/api/kyc', validKyc({ pan: 'ZZZZZ9999Z' }));
  await admin.post(`/api/admin/kyc/${b.user.id}/decision`, { decision: 'verify' });
  const r = await b.post('/api/requests', { amount: 3000, purpose: 'travel', tenureMonths: 1, submit: true });
  await admin.post(`/api/admin/requests/${r.body.request.id}/decision`, { decision: 'approve' });
  await h.db.query(`UPDATE cash_requests SET listed_until = now() - interval '1 minute' WHERE id = $1`, [r.body.request.id]);
  await sweepExpired(h.ctx);
  assert.equal((await b.get(`/api/requests/${r.body.request.id}`)).body.request.status, 'expired');
});

test('open request limit', async () => {
  const b = await signIn(h, 'busy@borrower.in', 'Busy Borrower');
  for (let i = 0; i < 3; i++) assert.equal((await b.post('/api/requests', { amount: 2000, purpose: 'other', tenureMonths: 1 })).status, 201);
  assert.equal((await b.post('/api/requests', { amount: 2000, purpose: 'other', tenureMonths: 1 })).body.error.code, 'too_many_open');
});

test('minimum request is ₹100', async () => {
  const u = await signIn(h, '9877777777', 'Small Amount');
  assert.equal((await u.post('/api/requests', { amount: 99, purpose: 'emergency', tenureMonths: 1 })).status, 400);
  const ok = await u.post('/api/requests', { amount: 100, purpose: 'emergency', tenureMonths: 1 });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.request.amountPaise, 100_00);
  assert.equal((await u.get('/api/config')).body.policy.minAmount, 100);
});
