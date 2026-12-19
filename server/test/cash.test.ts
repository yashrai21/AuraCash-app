import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, signIn, validKyc, makeAdmin, type Harness } from './helpers.js';
import { feeFor } from '../src/routes/cash.js';
import { sweepExpired } from '../src/services/sweeper.js';

let h: Harness;
let admin: Awaited<ReturnType<typeof signIn>>;
let giver: Awaited<ReturnType<typeof signIn>>;
let member: Awaited<ReturnType<typeof signIn>>;
let pointId: string;

const POINT = {
  displayName: 'Sharma General Store', city: 'Mathura', area: 'Krishna Nagar', pincode: '281004',
  meetingPoint: 'Counter inside Sharma General Store, opposite the post office', hours: 'Mon–Sat, 10am–8pm',
  offersCashOut: true, offersCashIn: true, minAmount: 500, maxAmount: 5000, feePercent: 1.5, upiId: 'sharmastore@okaxis', isActive: true,
};

async function verifyKyc(u: typeof giver, pan: string, acct: string, name: string) {
  assert.equal((await u.post('/api/kyc', validKyc({ pan, bankAccountNumber: acct, legalName: name }))).status, 201);
  assert.equal((await admin.post(`/api/admin/kyc/${u.user.id}/decision`, { decision: 'verify' })).status, 200);
}

before(async () => {
  h = await setup();
  admin = await signIn(h, 'ops@auracash.in', 'Ops Reviewer');
  await makeAdmin(h, admin.user.id);
  giver = await signIn(h, '9822222222', 'Deepak Sharma');
  member = await signIn(h, '9833333333', 'Nisha Gupta');
});
after(async () => { await h.db.close(); });

test('cash exchange minimum is ₹100', async () => {
  assert.equal((await member.get('/api/config')).body.cashPolicy.minAmount, 100);
});

test('fee maths rounds to the nearest paisa', () => {
  assert.equal(feeFor(2000_00, 150), 30_00);
  assert.equal(feeFor(333_33, 125), 4_17);
});

test('becoming a cash giver needs verified KYC and an acknowledgement', async () => {
  assert.equal((await giver.post('/api/cash/giver/enable', { acknowledgeRisk: true })).body.error.code, 'kyc_required');
  await verifyKyc(giver, 'GIVER1234G', '111122223333', 'Deepak Sharma');
  await verifyKyc(member, 'MEMBR5678M', '444455556666', 'Nisha Gupta');
  assert.equal((await giver.post('/api/cash/giver/enable', {})).status, 400);
  assert.equal((await member.put('/api/cash/my-point', POINT)).body.error.code, 'cash_giver_not_enabled');
  assert.equal((await giver.post('/api/cash/giver/enable', { acknowledgeRisk: true })).status, 200);
  assert.equal((await giver.get('/api/me')).body.user.cashGiverEnabled, true);
});

test('cash point validation and publishing', async () => {
  const bad = await giver.put('/api/cash/my-point', { ...POINT, feePercent: 9, upiId: 'not-a-upi', pincode: '0123' });
  assert.equal(bad.status, 400);
  const neither = await giver.put('/api/cash/my-point', { ...POINT, offersCashOut: false, offersCashIn: false });
  assert.equal(neither.status, 400);
  const tooBig = await giver.put('/api/cash/my-point', { ...POINT, maxAmount: 50_000 });
  assert.equal(tooBig.status, 400);
  const tooSmall = await giver.put('/api/cash/my-point', { ...POINT, minAmount: 99 });
  assert.equal(tooSmall.status, 400);
  assert.equal(tooSmall.body.error.message, 'The minimum is ₹100.');
  const ok = await giver.put('/api/cash/my-point', POINT);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.point.upiId, 'sharmastore@okaxis');
  pointId = ok.body.point.id;
});

test('search hides private details and the giver’s own point; filters work', async () => {
  const byPin = await member.get('/api/cash/points?q=281004&direction=cash_out&amount=2000');
  assert.equal(byPin.body.points.length, 1);
  const p = byPin.body.points[0];
  assert.equal(p.giver.name, 'Deepak S.');
  assert.equal(p.meetingPoint, undefined);
  assert.equal(p.upiId, undefined);
  assert.equal((await member.get('/api/cash/points?q=krishna')).body.points.length, 1);
  assert.equal((await member.get('/api/cash/points?amount=9000')).body.points.length, 0);
  assert.equal((await member.get('/api/cash/points?q=Delhi')).body.points.length, 0);
  assert.equal((await giver.get('/api/cash/points')).body.points.length, 0);
});

test('get cash: member pays online, giver hands cash; completes only after both confirmations', async () => {
  const req = await member.post('/api/cash/exchanges', { pointId, direction: 'cash_out', amount: 2000, preferredTime: 'Today 6pm', note: '' });
  assert.equal(req.status, 201);
  const x = req.body.exchange;
  assert.equal(x.status, 'requested');
  assert.equal(x.cashPaise, 2000_00);
  assert.equal(x.feePaise, 30_00);
  assert.equal(x.onlinePaise, 2030_00); // member pays cash + fee online
  assert.equal(x.meetingPoint, null);
  assert.equal(x.payTo, null);
  assert.equal(x.counterparty.phone, null);

  // Nothing can move before the giver accepts.
  assert.equal((await member.post(`/api/cash/exchanges/${x.id}/online-sent`, { method: 'upi', externalRef: 'UPI123456789' })).status, 409);
  assert.equal((await member.post(`/api/cash/exchanges/${x.id}/accept`)).status, 409);
  const acc = await giver.post(`/api/cash/exchanges/${x.id}/accept`);
  assert.equal(acc.status, 200);
  assert.equal(acc.body.exchange.counterparty.phone, '+919833333333');

  const view = (await member.get(`/api/cash/exchanges/${x.id}`)).body.exchange;
  assert.equal(view.payTo, 'sharmastore@okaxis');
  assert.match(view.meetingPoint, /Sharma General Store/);
  assert.equal(view.counterparty.phone, '+919822222222');
  assert.equal(view.can.reportOnline, true);
  assert.equal(view.can.confirmCash, true);

  // Only the payer reports, only the payee confirms the online leg.
  assert.equal((await giver.post(`/api/cash/exchanges/${x.id}/online-sent`, { method: 'upi', externalRef: 'UPI123456789' })).status, 409);
  assert.equal((await member.post(`/api/cash/exchanges/${x.id}/online-sent`, { method: 'upi', externalRef: 'ab' })).status, 400);
  assert.equal((await member.post(`/api/cash/exchanges/${x.id}/online-sent`, { method: 'upi', externalRef: 'upi123456789' })).status, 200);
  assert.equal((await member.post(`/api/cash/exchanges/${x.id}/online-confirm`)).status, 409);
  // Once money moved, no one-sided cancel.
  assert.equal((await giver.post(`/api/cash/exchanges/${x.id}/cancel`, {})).status, 409);

  // Payee says it didn't arrive → payer records again.
  assert.equal((await giver.post(`/api/cash/exchanges/${x.id}/online-reject`, { reason: 'Not in my account yet' })).status, 200);
  assert.equal((await member.post(`/api/cash/exchanges/${x.id}/online-sent`, { method: 'upi', externalRef: 'UPI987654321' })).status, 200);
  const c1 = await giver.post(`/api/cash/exchanges/${x.id}/online-confirm`);
  assert.equal(c1.body.exchange.status, 'accepted');
  assert.equal((await giver.post(`/api/cash/exchanges/${x.id}/cash-confirm`)).status, 409); // giver didn't receive cash
  const c2 = await member.post(`/api/cash/exchanges/${x.id}/cash-confirm`);
  assert.equal(c2.body.exchange.status, 'completed');
  assert.equal(c2.body.exchange.online.ref, 'UPI987654321');
  // Contact details are no longer shared once it's done.
  assert.equal(c2.body.exchange.counterparty.phone, null);

  const dash = (await giver.get('/api/dashboard/cash')).body;
  assert.equal(dash.giverCompletedExchanges, 1);
  assert.equal(dash.cashHandedOutPaise, 2000_00);
  assert.equal(dash.feesEarnedPaise, 30_00);
  const notes = (await member.get('/api/notifications')).body.notifications.map((n: any) => n.title);
  assert.ok(notes.includes('Cash request accepted'));
  assert.ok(notes.includes('Cash exchange completed') || notes.includes('Online payment confirmed'));
});

test('deposit cash: member hands cash, giver pays online (amount minus fee) to the member’s UPI', async () => {
  const noUpi = await member.post('/api/cash/exchanges', { pointId, direction: 'cash_in', amount: 1000, preferredTime: '', note: '' });
  assert.equal(noUpi.status, 400);
  const req = await member.post('/api/cash/exchanges', { pointId, direction: 'cash_in', amount: 1000, customerUpiId: 'nisha@oksbi', preferredTime: '', note: '' });
  assert.equal(req.status, 201);
  const x = req.body.exchange;
  assert.equal(x.onlinePaise, 985_00);
  await giver.post(`/api/cash/exchanges/${x.id}/accept`);
  const g = (await giver.get(`/api/cash/exchanges/${x.id}`)).body.exchange;
  assert.equal(g.payTo, 'nisha@oksbi');
  assert.equal(g.can.reportOnline, true);
  assert.equal(g.can.confirmCash, true);
  assert.equal((await giver.post(`/api/cash/exchanges/${x.id}/cash-confirm`)).status, 200);
  assert.equal((await giver.post(`/api/cash/exchanges/${x.id}/online-sent`, { method: 'imps', externalRef: '412345678901' })).status, 200);
  const done = await member.post(`/api/cash/exchanges/${x.id}/online-confirm`);
  assert.equal(done.body.exchange.status, 'completed');
});

test('limits: amount range, self-exchange, open-exchange cap, decline and cancel', async () => {
  assert.equal((await member.post('/api/cash/exchanges', { pointId, direction: 'cash_out', amount: 100, preferredTime: '', note: '' })).body.error.code, 'amount_out_of_range');
  assert.equal((await giver.post('/api/cash/exchanges', { pointId, direction: 'cash_out', amount: 1000, preferredTime: '', note: '' })).status, 400);
  const a = (await member.post('/api/cash/exchanges', { pointId, direction: 'cash_out', amount: 600, preferredTime: '', note: '' })).body.exchange;
  const b = (await member.post('/api/cash/exchanges', { pointId, direction: 'cash_out', amount: 700, preferredTime: '', note: '' })).body.exchange;
  const c = await member.post('/api/cash/exchanges', { pointId, direction: 'cash_out', amount: 800, preferredTime: '', note: '' });
  assert.equal(c.status, 409);
  assert.equal(c.body.error.code, 'too_many_open');
  assert.equal((await giver.post(`/api/cash/exchanges/${a.id}/decline`, { reason: 'Shop closed today' })).body.exchange.status, 'declined');
  assert.equal((await member.post(`/api/cash/exchanges/${b.id}/cancel`, { reason: 'Found an ATM' })).body.exchange.status, 'cancelled');
  // Outsiders can't see or touch it.
  const stranger = await signIn(h, '9844444444', 'Stranger Danger');
  assert.equal((await stranger.get(`/api/cash/exchanges/${a.id}`)).status, 404);
  assert.equal((await stranger.get('/api/cash/points')).body.error.code, 'kyc_required');
});

test('disputes go to admins, who resolve them', async () => {
  const x = (await member.post('/api/cash/exchanges', { pointId, direction: 'cash_out', amount: 1500, preferredTime: '', note: '' })).body.exchange;
  await giver.post(`/api/cash/exchanges/${x.id}/accept`);
  await member.post(`/api/cash/exchanges/${x.id}/online-sent`, { method: 'upi', externalRef: 'UPI555666777' });
  const d = await member.post(`/api/cash/exchanges/${x.id}/dispute`, { reason: 'Paid but no cash was handed over' });
  assert.equal(d.body.exchange.status, 'disputed');
  assert.equal((await member.post(`/api/cash/exchanges/${x.id}/cash-confirm`)).status, 409);
  assert.equal((await member.get('/api/admin/cash/exchanges')).status, 403);
  const q = (await admin.get('/api/admin/cash/exchanges?status=disputed')).body.exchanges;
  assert.equal(q.length, 1);
  assert.equal(q[0].parties.customer.phone, '+919833333333');
  assert.equal((await admin.post(`/api/admin/cash/exchanges/${x.id}/resolve`, { outcome: 'completed', note: 'CCTV shows cash handed over' })).status, 200);
  const after = (await member.get(`/api/cash/exchanges/${x.id}`)).body.exchange;
  assert.equal(after.status, 'completed');
  assert.equal(after.resolutionNote, 'CCTV shows cash handed over');
  assert.equal((await admin.get('/api/admin/overview')).body.cashDisputes, 0);
});

test('unanswered requests expire after 24 hours; paused points disappear from search', async () => {
  const x = (await member.post('/api/cash/exchanges', { pointId, direction: 'cash_out', amount: 900, preferredTime: '', note: '' })).body.exchange;
  await h.db.query(`UPDATE cash_exchanges SET created_at = now() - interval '25 hours' WHERE id = $1`, [x.id]);
  await sweepExpired(h.ctx);
  assert.equal((await member.get(`/api/cash/exchanges/${x.id}`)).body.exchange.status, 'expired');
  await giver.put('/api/cash/my-point', { ...POINT, isActive: false });
  assert.equal((await member.get('/api/cash/points')).body.points.length, 0);
  assert.equal((await member.post('/api/cash/exchanges', { pointId, direction: 'cash_out', amount: 900, preferredTime: '', note: '' })).status, 404);
});
