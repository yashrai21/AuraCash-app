import request from 'supertest';
const CSRF = { 'x-requested-with': 'AuraCash' };
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, signIn, type Harness } from './helpers.js';
import { grantConfiguredAdmins } from '../src/services/admins.js';

let h: Harness;
after(async () => { await h.db.close(); });

test('ADMIN_PHONES grants admin only to accounts that already exist', async () => {
  h = await setup({ ADMIN_PHONES: '98111 22222, not-a-number, +91 9811133333' });
  const owner = await signIn(h, '9811122222', 'Site Owner');
  const other = await signIn(h, '9811144444', 'Someone Else');
  await grantConfiguredAdmins(h.ctx);
  assert.equal((await owner.get('/api/me')).body.user.isAdmin, true);
  assert.equal((await other.get('/api/me')).body.user.isAdmin, false);
  // A listed number registered after startup does not become admin.
  const late = await signIn(h, '9811133333', 'Late Signup');
  assert.equal((await late.get('/api/me')).body.user.isAdmin, false);
  assert.equal((await owner.get('/api/admin/kyc')).status, 200);
});

test('admin sign-up needs the key; creates an admin or promotes an existing account with its password', async () => {
  const KEY = 'correct-horse-battery-staple';
  const off = await setup({});
  const offRes = await request(off.app).post('/api/auth/admin/signup').set(CSRF)
    .send({ fullName: 'A', phone: '9822200001', password: 'long enough pw', adminKey: 'x' });
  assert.equal(offRes.status, 503);
  assert.equal((await request(off.app).get('/api/auth/methods')).body.adminSignup, false);
  await off.db.close();

  h = await setup({ ADMIN_SIGNUP_KEY: KEY });
  assert.equal((await request(h.app).get('/api/auth/methods')).body.adminSignup, true);
  const send = (body: object) => request(h.app).post('/api/auth/admin/signup').set(CSRF).send(body);

  // Wrong key: refused, nothing created.
  const bad = await send({ fullName: 'Mallory', phone: '9822200002', password: 'long enough pw', adminKey: 'guess' });
  assert.equal(bad.status, 403);
  assert.equal((await h.db.query('SELECT 1 FROM users WHERE phone = $1', ['+919822200002'])).length, 0);

  // New number + right key: admin account with a working session.
  const ok = await send({ fullName: 'Site Owner', phone: '98222 00003', password: 'long enough pw', adminKey: KEY });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.user.isAdmin, true);
  const cookie = ok.headers['set-cookie'];
  assert.equal((await request(h.app).get('/api/admin/kyc').set('Cookie', cookie)).status, 200);

  // Existing account: wrong password refused, right password promotes it.
  const member = await request(h.app).post('/api/auth/password/register').set(CSRF)
    .send({ fullName: 'Existing Member', phone: '9822200004', password: 'member secret pw' });
  assert.equal(member.body.user.isAdmin, false);
  const wrong = await send({ fullName: 'Existing Member', phone: '9822200004', password: 'not it at all', adminKey: KEY });
  assert.equal(wrong.status, 400);
  const promoted = await send({ fullName: 'Existing Member', phone: '9822200004', password: 'member secret pw', adminKey: KEY });
  assert.equal(promoted.status, 200);
  assert.equal(promoted.body.user.isAdmin, true);
});
