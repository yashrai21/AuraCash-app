import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, signIn, validKyc, makeAdmin, type Harness } from './helpers.js';

let h: Harness;
let admin: Awaited<ReturnType<typeof signIn>>;
let admin2: Awaited<ReturnType<typeof signIn>>;
let customer: Awaited<ReturnType<typeof signIn>>;

const ALL_CHECKS = { face_live: true, pan_matches: true, details_confirmed: true, code_spoken: true, no_coaching: true };
// A tiny valid JPEG header is enough: the server checks the format, not the picture.
const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

before(async () => {
  h = await setup();
  admin = await signIn(h, 'ops@auracash.in', 'Ravi Officer');
  await makeAdmin(h, admin.user.id);
  admin2 = await signIn(h, 'ops2@auracash.in', 'Second Officer');
  await makeAdmin(h, admin2.user.id);
  customer = await signIn(h, '9855555555', 'Amiya Kumar Rai');
});
after(async () => { await h.db.close(); });

test('video KYC: queue, live call signalling, photo, approval', async () => {
  // Needs submitted KYC details first.
  assert.equal((await customer.post('/api/kyc/video')).body.error.code, 'kyc_missing');
  assert.equal((await customer.post('/api/kyc', validKyc({ legalName: 'Amiya Kumar Rai' }))).status, 201);

  const joined = await customer.post('/api/kyc/video');
  assert.equal(joined.status, 201);
  const s = joined.body.session;
  assert.equal(s.status, 'waiting');
  assert.equal(s.position, 1);
  assert.match(s.spokenCode, /^\d{4}$/);
  // Joining again returns the same session.
  assert.equal((await customer.post('/api/kyc/video')).body.session.id, s.id);
  assert.ok((await customer.get('/api/kyc/video')).body.iceServers[0].urls.length);

  // Admins see the waiting customer and get notified.
  const q = await admin.get('/api/admin/video-kyc');
  assert.equal(q.status, 200);
  assert.deepEqual(q.body.queue.map((x: any) => x.id), [s.id]);
  const notes = await h.db.query(`SELECT user_id FROM notifications WHERE kind = 'video_kyc_waiting'`);
  assert.deepEqual(notes.map((n) => n.user_id).sort(), [admin.user.id, admin2.user.id].sort());
  // Customers can't reach admin endpoints; no signals before the call is live.
  assert.equal((await customer.get('/api/admin/video-kyc')).status, 403);
  assert.equal((await customer.post(`/api/kyc/video/${s.id}/signals`, { kind: 'ready' })).status, 409);

  // First admin joins; second can't take the same call or see it.
  assert.equal((await admin.post(`/api/admin/video-kyc/${s.id}/join`)).status, 200);
  assert.equal((await admin2.post(`/api/admin/video-kyc/${s.id}/join`)).body.error.code, 'already_taken');
  assert.equal((await admin2.get(`/api/admin/video-kyc/${s.id}`)).status, 403);
  const detail = await admin.get(`/api/admin/video-kyc/${s.id}`);
  assert.equal(detail.body.applicant.pan, 'ABCDE1234F');
  assert.equal(detail.body.session.spokenCode, s.spokenCode);
  const live = (await customer.get('/api/kyc/video')).body.session;
  assert.equal(live.status, 'live');
  assert.equal(live.officerName, 'Ravi');

  // Signalling: each side only receives the other side's messages, after its cursor.
  const start = (await customer.get(`/api/kyc/video/${s.id}/signals?after=-1`)).body.cursor;
  assert.equal((await admin.post(`/api/admin/video-kyc/${s.id}/signals`, { kind: 'offer', payload: { type: 'offer', sdp: 'v=0' } })).status, 201);
  assert.equal((await customer.post(`/api/kyc/video/${s.id}/signals`, { kind: 'answer', payload: { type: 'answer', sdp: 'v=0' } })).status, 201);
  const got = await customer.get(`/api/kyc/video/${s.id}/signals?after=${start}`);
  assert.deepEqual(got.body.signals.map((x: any) => x.kind), ['offer']);
  assert.equal(got.body.signals[0].payload.sdp, 'v=0');
  const adminGot = await admin.get(`/api/admin/video-kyc/${s.id}/signals?after=0`);
  assert.deepEqual(adminGot.body.signals.map((x: any) => x.kind), ['answer']);
  // Someone else's session is invisible.
  const stranger = await signIn(h, '9866666666', 'Stranger');
  assert.equal((await stranger.get(`/api/kyc/video/${s.id}/signals?after=0`)).status, 404);

  // Approval needs every check and a photo.
  const noPhoto = await admin.post(`/api/admin/video-kyc/${s.id}/complete`, { outcome: 'verified', checklist: ALL_CHECKS });
  assert.equal(noPhoto.body.error.code, 'photo_missing');
  assert.equal((await admin.post(`/api/admin/video-kyc/${s.id}/photo`, { image: 'data:image/png;base64,AAAA' })).status, 400);
  assert.equal((await admin.post(`/api/admin/video-kyc/${s.id}/photo`, { image: PHOTO })).status, 201);
  const partial = await admin.post(`/api/admin/video-kyc/${s.id}/complete`, { outcome: 'verified', checklist: { ...ALL_CHECKS, code_spoken: false } });
  assert.equal(partial.body.error.code, 'checklist_incomplete');
  const ok = await admin.post(`/api/admin/video-kyc/${s.id}/complete`, { outcome: 'verified', checklist: ALL_CHECKS, notes: 'Clear video', faceStats: { oneFacePct: 96 } });
  assert.equal(ok.status, 200);

  assert.equal((await customer.get('/api/me')).body.user.kycStatus, 'verified');
  const done = (await customer.get('/api/kyc/video')).body.session;
  assert.equal(done.status, 'completed');
  assert.equal(done.outcome, 'verified');
  assert.equal(done.spokenCode, null);
  const bye = await customer.get(`/api/kyc/video/${s.id}/signals?after=${start}`);
  assert.ok(bye.body.signals.some((x: any) => x.kind === 'bye'));

  // History and the encrypted photo are available to admins.
  const hist = await admin2.get(`/api/admin/video-kyc/history/${customer.user.id}`);
  assert.equal(hist.body.sessions[0].outcome, 'verified');
  assert.equal(hist.body.sessions[0].hasPhoto, true);
  assert.equal((await admin2.get(`/api/admin/video-kyc/${s.id}/photo`)).body.image, PHOTO);
  const stored = await h.db.one('SELECT photo_encrypted FROM video_kyc_sessions WHERE id = $1', [s.id]);
  assert.ok(!stored!.photo_encrypted.includes('base64'));

  // Verified customers can't join again.
  assert.equal((await customer.post('/api/kyc/video')).body.error.code, 'kyc_verified');
});

test('video KYC: an incomplete call keeps KYC pending; reject records the reason; admins cannot take their own call', async () => {
  const c = await signIn(h, '9877777777', 'Nisha Gupta');
  assert.equal((await c.post('/api/kyc', validKyc({ pan: 'NISHA1234N', bankAccountNumber: '555566667777', legalName: 'Nisha Gupta' }))).status, 201);
  const s1 = (await c.post('/api/kyc/video')).body.session;
  await admin.post(`/api/admin/video-kyc/${s1.id}/join`);
  assert.equal((await admin.post(`/api/admin/video-kyc/${s1.id}/complete`, { outcome: 'incomplete', reason: 'Video kept freezing.' })).status, 200);
  assert.equal((await c.get('/api/me')).body.user.kycStatus, 'pending');

  // The customer can join again and leave the queue.
  const s2 = (await c.post('/api/kyc/video')).body.session;
  assert.notEqual(s2.id, s1.id);
  assert.equal((await c.post(`/api/kyc/video/${s2.id}/leave`)).status, 200);
  assert.equal((await admin.get('/api/admin/video-kyc')).body.queue.length, 0);

  const s3 = (await c.post('/api/kyc/video')).body.session;
  await admin2.post(`/api/admin/video-kyc/${s3.id}/join`);
  const rej = await admin2.post(`/api/admin/video-kyc/${s3.id}/complete`, { outcome: 'rejected', reason: 'PAN shown on camera does not match.' });
  assert.equal(rej.status, 200);
  const k = (await c.get('/api/kyc')).body.kyc;
  assert.equal(k.status, 'rejected');
  assert.equal(k.rejectionReason, 'PAN shown on camera does not match.');

  // An admin who is also a customer can't review themselves.
  assert.equal((await admin.post('/api/kyc', validKyc({ pan: 'ADMIN1234A', bankAccountNumber: '999988887777', legalName: 'Ravi Officer' }))).status, 201);
  const own = (await admin.post('/api/kyc/video')).body.session;
  assert.equal((await admin.post(`/api/admin/video-kyc/${own.id}/join`)).status, 403);

  // A customer who closes the page drops out of the queue.
  await h.db.query(`UPDATE video_kyc_sessions SET customer_seen_at = now() - interval '3 minutes' WHERE id = $1`, [own.id]);
  assert.equal((await admin2.get('/api/admin/video-kyc')).body.queue.length, 0);
  assert.equal((await h.db.one('SELECT status FROM video_kyc_sessions WHERE id = $1', [own.id]))!.status, 'missed');
});
