import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, client, type Harness } from './helpers.js';

let h: Harness;
before(async () => { h = await setup(); });
after(async () => { await h.db.close(); });

let ip = 0;
const fresh = () => {
  const c = client(h);
  const addr = `10.9.0.${++ip}`;
  return { ...c, post: (url: string, body?: object) => c.agent.post(url).set({ 'x-requested-with': 'AuraCash', 'x-forwarded-for': addr }).send(body ?? {}) };
};

test('register with mobile + password, then sign in; the hash is never the password', async () => {
  const a = fresh();
  const reg = await a.post('/api/auth/password/register', { fullName: 'Meera Joshi', phone: '98765 43210', password: 'monsoon-tea-garden' });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.user.phone, '+919876543210');
  assert.equal(reg.body.user.phoneVerified, false); // not proven by SMS
  assert.equal(reg.body.user.hasPassword, true);
  assert.equal((await a.get('/api/me')).status, 200);

  const row = await h.db.one('SELECT password_hash FROM users WHERE phone = $1', ['+919876543210']);
  assert.match(row.password_hash, /^scrypt\$15\$8\$1\$/);
  assert.ok(!row.password_hash.includes('monsoon'));

  const b = fresh();
  const login = await b.post('/api/auth/password/login', { phone: '+91 9876543210', password: 'monsoon-tea-garden' });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.fullName, 'Meera Joshi');

  const dup = await fresh().post('/api/auth/password/register', { fullName: 'Someone Else', phone: '9876543210', password: 'another-long-secret' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'phone_taken');
});

test('weak passwords and bad input are refused', async () => {
  const c = fresh();
  for (const password of ['short', 'password123', 'aaaaaaaaaaaa', 'my9123456789pw']) {
    const r = await c.post('/api/auth/password/register', { fullName: 'Ravi Kumar', phone: '9123456789', password });
    assert.equal(r.status, 400, password);
  }
  const badPhone = await c.post('/api/auth/password/register', { fullName: 'Ravi Kumar', phone: '12345', password: 'river-stone-lamp' });
  assert.equal(badPhone.status, 400);
});

test('wrong password and unknown number give the same answer; repeated failures lock the account', async () => {
  const c = fresh();
  await c.post('/api/auth/password/register', { fullName: 'Lock Test', phone: '9000000001', password: 'correct-horse-battery' });
  const unknown = await fresh().post('/api/auth/password/login', { phone: '9000000099', password: 'whatever-it-is' });
  const wrong = await fresh().post('/api/auth/password/login', { phone: '9000000001', password: 'wrong-password-1' });
  assert.equal(unknown.status, 400);
  assert.deepEqual(unknown.body.error.message, wrong.body.error.message);

  for (let i = 0; i < 9; i++) await fresh().post('/api/auth/password/login', { phone: '9000000001', password: `wrong-${i}-guess` });
  const locked = await fresh().post('/api/auth/password/login', { phone: '9000000001', password: 'correct-horse-battery' });
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error.code, 'account_locked');
  await h.db.query(`UPDATE users SET locked_until = now() - interval '1 second' WHERE phone = '+919000000001'`);
  assert.equal((await fresh().post('/api/auth/password/login', { phone: '9000000001', password: 'correct-horse-battery' })).status, 200);
});

test('changing the password needs the current one and signs out other devices', async () => {
  const a = fresh();
  await a.post('/api/auth/password/register', { fullName: 'Change Test', phone: '9000000002', password: 'first-secret-phrase' });
  const other = fresh();
  await other.post('/api/auth/password/login', { phone: '9000000002', password: 'first-secret-phrase' });
  assert.equal((await other.get('/api/me')).status, 200);

  const bad = await a.post('/api/me/password', { currentPassword: 'nope-nope-nope', newPassword: 'second-secret-phrase' });
  assert.equal(bad.status, 400);
  const ok = await a.post('/api/me/password', { currentPassword: 'first-secret-phrase', newPassword: 'second-secret-phrase' });
  assert.equal(ok.status, 200);
  assert.equal((await a.get('/api/me')).status, 200);
  assert.equal((await other.get('/api/me')).status, 401);
  assert.equal((await fresh().post('/api/auth/password/login', { phone: '9000000002', password: 'second-secret-phrase' })).status, 200);
});

test('reset by SMS code replaces the password and revokes old sessions', async () => {
  const a = fresh();
  await a.post('/api/auth/password/register', { fullName: 'Reset Test', phone: '9000000003', password: 'forgotten-phrase-1' });
  const start = await fresh().post('/api/auth/password/reset/start', { phone: '9000000003' });
  assert.equal(start.status, 201);
  const code = h.outbox.at(-1)!.code;
  const r = fresh();
  const done = await r.post('/api/auth/password/reset/complete', { challengeId: start.body.challengeId, code, password: 'remembered-phrase-2' });
  assert.equal(done.status, 200);
  assert.equal(done.body.user.phoneVerified, true); // the SMS code proved the number
  assert.equal((await a.get('/api/me')).status, 401);
  assert.equal((await fresh().post('/api/auth/password/login', { phone: '9000000003', password: 'remembered-phrase-2' })).status, 200);

  // Unknown numbers get an identical-looking response and no SMS.
  const before = h.outbox.length;
  const ghost = await fresh().post('/api/auth/password/reset/start', { phone: '9000000077' });
  assert.equal(ghost.status, 201);
  assert.ok(ghost.body.challengeId);
  assert.equal(h.outbox.length, before);
});

test('the real owner proving the number by OTP evicts whoever registered it with a password', async () => {
  const squatter = fresh();
  await squatter.post('/api/auth/password/register', { fullName: 'Not Owner', phone: '9000000004', password: 'squatter-secret-1' });
  const owner = fresh();
  const start = await owner.post('/api/auth/otp/start', { channel: 'sms', destination: '9000000004' });
  const code = h.outbox.at(-1)!.code;
  const v = await owner.post('/api/auth/otp/verify', { challengeId: start.body.challengeId, code });
  assert.equal(v.status, 200);
  assert.equal(v.body.user.phoneVerified, true);
  assert.equal(v.body.user.hasPassword, false);
  assert.equal((await squatter.get('/api/me')).status, 401);
  assert.equal((await fresh().post('/api/auth/password/login', { phone: '9000000004', password: 'squatter-secret-1' })).status, 400);
});

test('password sign-in can be switched off', async () => {
  await h.db.close();
  const off = await setup({ PASSWORD_SIGNIN: 'false' });
  const c = client(off);
  assert.equal((await c.get('/api/auth/methods')).body.password, false);
  const r = await c.post('/api/auth/password/login', { phone: '9000000005', password: 'anything-at-all' });
  assert.equal(r.status, 503);
  await off.db.close();
  h = await setup(); // restore a clean schema for any later file
});
