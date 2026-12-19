import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { setup, client, signIn, type Harness } from './helpers.js';

let h: Harness;
before(async () => { h = await setup(); });
after(async () => { await h.db.close(); });

test('reports configured sign-in methods only', async () => {
  const res = await request(h.app).get('/api/auth/methods');
  assert.equal(res.status, 200);
  // Test config sets no real provider credentials, so every method reports unconfigured.
  assert.deepEqual(res.body, { password: true, phone: false, email: false, google: false, apple: false, adminSignup: false });
});

test('public config is reachable without a session; private endpoints are not', async () => {
  const cfg = await request(h.app).get('/api/config');
  assert.equal(cfg.status, 200);
  assert.equal(cfg.body.policy.maxInterestRate, 36);
  for (const url of ['/api/me', '/api/agreements', '/api/transactions', '/api/dashboard/borrower', '/api/notifications', '/api/requests']) {
    assert.equal((await request(h.app).get(url)).status, 401, url);
  }
});

test('rejects state-changing requests without the CSRF header or from a foreign origin', async () => {
  const noHeader = await request(h.app).post('/api/auth/otp/start').send({ channel: 'sms', destination: '9876543210' });
  assert.equal(noHeader.status, 403);
  const foreign = await request(h.app).post('/api/auth/otp/start').set({ 'x-requested-with': 'AuraCash', origin: 'https://evil.example' })
    .send({ channel: 'sms', destination: '9876543210' });
  assert.equal(foreign.status, 403);
});

test('validates phone and email input', async () => {
  const c = client(h);
  const bad = await c.post('/api/auth/otp/start', { channel: 'sms', destination: '12345' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'invalid_phone');
  const badEmail = await c.post('/api/auth/otp/start', { channel: 'email', destination: 'nope' });
  assert.equal(badEmail.body.error.code, 'invalid_email');
});

test('phone OTP sign-in creates an account, session works, logout revokes it', async () => {
  const c = client(h);
  const start = await c.post('/api/auth/otp/start', { channel: 'sms', destination: '98765 43210' });
  assert.equal(start.status, 201);
  assert.match(start.body.maskedDestination, /3210$/);
  const sent = h.outbox.at(-1)!;
  assert.equal(sent.to, '+919876543210');
  assert.match(sent.code, /^\d{6}$/);

  // Code is stored hashed, never in plain text.
  const row = await h.db.one('SELECT code_hash FROM otp_challenges WHERE id = $1', [start.body.challengeId]);
  assert.notEqual(row.code_hash, sent.code);

  const verify = await c.post('/api/auth/otp/verify', { challengeId: start.body.challengeId, code: sent.code });
  assert.equal(verify.status, 200);
  assert.equal(verify.body.isNewUser, true);
  assert.equal(verify.body.user.phone, '+919876543210');
  assert.equal(verify.body.user.needsOnboarding, true);

  const me = await c.get('/api/me');
  assert.equal(me.status, 200);

  // The code is single-use.
  const replay = await c.post('/api/auth/otp/verify', { challengeId: start.body.challengeId, code: sent.code });
  assert.equal(replay.status, 400);

  await c.post('/api/auth/logout');
  assert.equal((await c.get('/api/me')).status, 401);
});

test('resend cooldown is enforced', async () => {
  const c = client(h);
  assert.equal((await c.post('/api/auth/otp/start', { channel: 'email', destination: 'cool@down.in' })).status, 201);
  const again = await c.post('/api/auth/otp/start', { channel: 'email', destination: 'cool@down.in' });
  assert.equal(again.status, 429);
  assert.ok(Number(again.headers['retry-after']) > 0);
});

test('wrong codes are limited and lock the challenge', async () => {
  const c = client(h);
  const start = await c.post('/api/auth/otp/start', { channel: 'email', destination: 'brute@force.in' });
  const real = h.outbox.at(-1)!.code;
  const wrong = real === '000000' ? '111111' : '000000';
  for (let i = 4; i >= 1; i--) {
    const r = await c.post('/api/auth/otp/verify', { challengeId: start.body.challengeId, code: wrong });
    assert.equal(r.body.error.code, 'otp_invalid');
    assert.equal(r.body.error.details.attemptsRemaining, i);
  }
  const fifth = await c.post('/api/auth/otp/verify', { challengeId: start.body.challengeId, code: wrong });
  assert.equal(fifth.body.error.code, 'otp_locked');
  // Even the correct code no longer works.
  const correct = await c.post('/api/auth/otp/verify', { challengeId: start.body.challengeId, code: real });
  assert.equal(correct.status, 400);
  assert.equal(correct.body.error.code, 'otp_expired');
});

test('expired codes are refused', async () => {
  const c = client(h);
  const start = await c.post('/api/auth/otp/start', { channel: 'email', destination: 'late@user.in' });
  await h.db.query(`UPDATE otp_challenges SET expires_at = now() - interval '1 second' WHERE id = $1`, [start.body.challengeId]);
  const r = await c.post('/api/auth/otp/verify', { challengeId: start.body.challengeId, code: h.outbox.at(-1)!.code });
  assert.equal(r.body.error.code, 'otp_expired');
});

test('hourly per-destination limit', async () => {
  const c = client(h);
  await h.db.query(
    `INSERT INTO otp_challenges (channel, destination, purpose, code_hash, expires_at, created_at)
     SELECT 'email', 'many@codes.in', 'login', 'x', now(), now() - interval '10 minutes' FROM generate_series(1,5)`,
  );
  const r = await c.post('/api/auth/otp/start', { channel: 'email', destination: 'many@codes.in' });
  assert.equal(r.status, 429);
});

test('email and phone sign-ins for the same person resolve to one account after linking', async () => {
  const u = await signIn(h, 'link@me.in', 'Link Me');
  const start = await u.post('/api/me/contact/start', { channel: 'sms', destination: '9123456780' });
  assert.equal(start.status, 201);
  const v = await u.post('/api/me/contact/verify', { challengeId: start.body.challengeId, code: h.outbox.at(-1)!.code });
  assert.equal(v.status, 200);
  assert.equal(v.body.user.phone, '+919123456780');
  // Signing in later with that phone reaches the same account (account recovery path).
  const again = await signIn(h, '9123456780');
  assert.equal(again.user.id, u.user.id);
  assert.equal(again.user.email, 'link@me.in');
});

test('a contact owned by another account cannot be linked', async () => {
  await signIn(h, 'owner@x.in');
  const other = await signIn(h, 'other@x.in');
  const r = await other.post('/api/me/contact/start', { channel: 'email', destination: 'owner@x.in' });
  assert.equal(r.status, 409);
});

test('unavailable channels are reported honestly, never simulated', async () => {
  const bare = await setup({}, false);
  const r = await request(bare.app).post('/api/auth/otp/start').set('x-requested-with', 'AuraCash').send({ channel: 'sms', destination: '9876543210' });
  assert.equal(r.status, 503);
  assert.equal(r.body.error.code, 'channel_unavailable');
  await bare.db.close();
  h = await setup();
});

test('OAuth start redirects back to login when the provider is not configured', async () => {
  const r = await request(h.app).get('/api/auth/oauth/google/start');
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, '/login?error=google_unavailable');
});

test('Google OAuth start uses PKCE, state and nonce when configured', async () => {
  const g = await setup({ GOOGLE_CLIENT_ID: 'cid.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'secret' });
  const r = await request(g.app).get('/api/auth/oauth/google/start');
  assert.equal(r.status, 303);
  const url = new URL(r.headers.location);
  assert.equal(url.host, 'accounts.google.com');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(url.searchParams.get('state'));
  assert.ok(url.searchParams.get('nonce'));
  assert.equal(url.searchParams.get('redirect_uri'), 'http://localhost:5173/api/auth/oauth/google/callback');
  // A callback with a forged state is refused.
  const cb = await request(g.app).get('/api/auth/oauth/google/callback?state=forged&code=abc');
  assert.equal(cb.headers.location, '/login?error=oauth_state');
  await g.db.close();
});
