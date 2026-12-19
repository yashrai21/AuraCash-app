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
