import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, signIn, validKyc, makeAdmin, type Harness } from './helpers.js';
import { sweepExpired } from '../src/services/sweeper.js';

let h: Harness;
let admin: Awaited<ReturnType<typeof signIn>>;
let giver: Awaited<ReturnType<typeof signIn>>;
let farGiver: Awaited<ReturnType<typeof signIn>>;
let member: Awaited<ReturnType<typeof signIn>>;

const POINT = {
  displayName: 'Sharma General Store', city: 'Mathura', area: 'Krishna Nagar', pincode: '281004',
  meetingPoint: 'Counter inside Sharma General Store', hours: '', offersCashOut: true, offersCashIn: false,
  minAmount: 100, maxAmount: 5000, feePercent: 2, upiId: 'sharmastore@okaxis', isActive: true,
};

async function verified(u: typeof giver, pan: string, acct: string, name: string) {
  assert.equal((await u.post('/api/kyc', validKyc({ pan, bankAccountNumber: acct, legalName: name }))).status, 201);
  assert.equal((await admin.post(`/api/admin/kyc/${u.user.id}/decision`, { decision: 'verify' })).status, 200);
}

before(async () => {
  h = await setup();
  admin = await signIn(h, 'ops@auracash.in', 'Ops Reviewer');
  await makeAdmin(h, admin.user.id);
  giver = await signIn(h, '9822222222', 'Deepak Sharma');
  farGiver = await signIn(h, '9844444444', 'Far Away');
  member = await signIn(h, '9833333333', 'Nisha Gupta');
  await verified(giver, 'GIVER1234G', '111122223333', 'Deepak Sharma');
  await verified(farGiver, 'FARGV1234F', '777788889999', 'Far Away');
  await verified(member, 'MEMBR5678M', '444455556666', 'Nisha Gupta');
  for (const [g, pin] of [[giver, '281004'], [farGiver, '110001']] as const) {
    assert.equal((await g.post('/api/cash/giver/enable', { acknowledgeRisk: true })).status, 200);
    assert.equal((await g.put('/api/cash/my-point', { ...POINT, pincode: pin })).status, 200);
  }
});
after(async () => { await h.db.close(); });

test('a member posts an open request; it shows as pending with no cash giver', async () => {
  const missing = await member.post('/api/cash/exchanges', { direction: 'cash_out', amount: 800, preferredTime: '', note: '' });
  assert.equal(missing.status, 400);
  assert.ok(missing.body.error.details.fields.pincode);
  const tooSmall = await member.post('/api/cash/exchanges', { direction: 'cash_out', amount: 99, city: 'Mathura', pincode: '281001', preferredTime: '', note: '' });
  assert.equal(tooSmall.status, 400);

  const res = await member.post('/api/cash/exchanges', {
    direction: 'cash_out', amount: 800, city: 'Mathura', area: 'Civil Lines', pincode: '281001', preferredTime: 'Today after 6 pm', note: '',
  });
  assert.equal(res.status, 201);
  const x = res.body.exchange;
  assert.equal(x.isOpenRequest, true);
  assert.equal(x.status, 'requested');
  assert.equal(x.cashPaise, 800_00);
  assert.equal(x.point.pincode, '281001');
  assert.equal(x.counterparty.phone, null);
  assert.equal(x.can.cancel, true);
  assert.equal(x.can.accept, false);

  const mine = (await member.get('/api/cash/exchanges')).body.exchanges;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].id, x.id);
  assert.equal((await member.get('/api/dashboard/cash')).body.myOpenExchanges, 1);

  // Only the cash giver in the same postal region is notified and sees it.
  const notes = (await giver.get('/api/notifications')).body;
  assert.ok(JSON.stringify(notes).includes('needs cash'));
  const near = (await giver.get('/api/cash/open-requests')).body.requests;
  assert.equal(near.length, 1);
  assert.equal(near[0].feePaise, 16_00);
  assert.equal(near[0].onlinePaise, 816_00);
  assert.equal(near[0].member, 'Nisha G.');
  assert.equal((await giver.get('/api/dashboard/cash')).body.openRequestsNearby, 1);
  assert.equal((await farGiver.get('/api/cash/open-requests')).body.requests.length, 0);
  assert.equal((await member.get('/api/cash/open-requests')).body.reason, 'not_giver');
  // Nobody else can open it until it's theirs.
  assert.equal((await farGiver.get(`/api/cash/exchanges/${x.id}`)).status, 404);
});

test('the first cash giver to accept gets it; the exchange then runs as usual and completes', async () => {
  const x = (await member.get('/api/cash/exchanges')).body.exchanges[0];
  const ok = await giver.post(`/api/cash/open-requests/${x.id}/accept`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.exchange.status, 'accepted');
  assert.equal(ok.body.exchange.isOpenRequest, false);
  const again = await farGiver.post(`/api/cash/open-requests/${x.id}/accept`);
  assert.equal(again.status, 409);

  const seen = (await member.get(`/api/cash/exchanges/${x.id}`)).body.exchange;
  assert.equal(seen.counterparty.name, 'Deepak S.');
  assert.equal(seen.onlinePaise, 816_00);
  assert.equal(seen.payTo, 'sharmastore@okaxis');
  assert.ok(seen.meetingPoint);

  assert.equal((await member.post(`/api/cash/exchanges/${x.id}/online-sent`, { method: 'upi', externalRef: '123456789012' })).status, 200);
  assert.equal((await giver.post(`/api/cash/exchanges/${x.id}/online-confirm`)).status, 200);
  const done = await member.post(`/api/cash/exchanges/${x.id}/cash-confirm`);
  assert.equal(done.body.exchange.status, 'completed');
  assert.equal((await member.get('/api/dashboard/cash')).body.myCompletedExchanges, 1);
});

test('open requests can be cancelled, are refused outside the giver’s services, and expire', async () => {
  const dep = (await member.post('/api/cash/exchanges', {
    direction: 'cash_in', amount: 500, city: 'Mathura', pincode: '281004', customerUpiId: 'nisha@okicici', preferredTime: '', note: '',
  })).body.exchange;
  assert.equal((await giver.get('/api/cash/open-requests')).body.requests.length, 0); // giver doesn't take deposits
  assert.equal((await giver.post(`/api/cash/open-requests/${dep.id}/accept`)).body.error.code, 'service_unavailable');
  const cancelled = await member.post(`/api/cash/exchanges/${dep.id}/cancel`, {});
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.exchange.status, 'cancelled');

  const old = (await member.post('/api/cash/exchanges', { direction: 'cash_out', amount: 300, city: 'Mathura', pincode: '281004', preferredTime: '', note: '' })).body.exchange;
  await h.db.query(`UPDATE cash_exchanges SET created_at = now() - interval '25 hours' WHERE id = $1`, [old.id]);
  await sweepExpired(h.ctx);
  assert.equal((await member.get(`/api/cash/exchanges/${old.id}`)).body.exchange.status, 'expired');
  assert.equal((await giver.post(`/api/cash/open-requests/${old.id}/accept`)).status, 409);
});
