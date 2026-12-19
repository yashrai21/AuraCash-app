import { Router, type Request } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import type { Config } from '../config.js';
import { parse, isUuid } from '../lib/validate.js';
import { badRequest, conflict, forbidden, notFound, tooMany } from '../lib/errors.js';
import { numericCode } from '../lib/crypto.js';
import { audit, notify } from '../services/platform.js';
import { requireAdmin, requireAuth } from '../middleware/session.js';

/**
 * Live video KYC.
 *
 * The customer joins a queue; an admin joins the call; the two browsers connect
 * directly with WebRTC. This server only relays the connection set-up messages
 * (offer, answer, network candidates) and records the outcome. The call is not
 * recorded: the only media kept is one still photo the admin captures, encrypted.
 */

/** A participant counts as present if their page polled within this many seconds. */
export const PRESENCE_SECONDS = 30;
export const VIDEO_KYC_CHECKLIST = ['face_live', 'pan_matches', 'details_confirmed', 'code_spoken', 'no_coaching'] as const;
const MAX_PHOTO_BYTES = 400_000;
const DAILY_LIMIT = 10;

type Role = 'customer' | 'admin';

export function iceServers(cfg: Config) {
  const list = (v?: string) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const stun = list(cfg.STUN_URLS);
  const servers: { urls: string[]; username?: string; credential?: string }[] = [
    { urls: stun.length ? stun : ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ];
  const turn = list(cfg.TURN_URLS);
  if (turn.length && cfg.TURN_USERNAME && cfg.TURN_CREDENTIAL) {
    servers.push({ urls: turn, username: cfg.TURN_USERNAME, credential: cfg.TURN_CREDENTIAL });
  }
  return servers;
}

const firstName = (n?: string | null) => (n ?? '').trim().split(/\s+/)[0] || null;

async function queuePosition(ctx: AppContext, s: any) {
  const row = await ctx.db.one<{ n: number }>(
    `SELECT count(*)::int AS n FROM video_kyc_sessions
      WHERE status = 'waiting' AND created_at < $1 AND customer_seen_at > now() - make_interval(secs => $2)`,
    [s.created_at, PRESENCE_SECONDS],
  );
  return row!.n + 1;
}

/** Marks queue entries whose customer left the page as missed. Cheap; runs on reads. */
async function expireAbandoned(ctx: AppContext, userId?: string) {
  await ctx.db.query(
    `UPDATE video_kyc_sessions SET status = 'missed', ended_at = now()
      WHERE status = 'waiting' AND customer_seen_at < now() - interval '2 minutes' ${userId ? 'AND user_id = $1' : ''}`,
    userId ? [userId] : [],
  );
  await ctx.db.query(
    `UPDATE video_kyc_sessions SET status = 'cancelled', ended_at = now(), outcome_reason = 'Connection lost'
      WHERE status = 'live' AND customer_seen_at < now() - interval '5 minutes'
        AND (admin_seen_at IS NULL OR admin_seen_at < now() - interval '5 minutes') ${userId ? 'AND user_id = $1' : ''}`,
    userId ? [userId] : [],
  );
}

const signalBody = z.object({
  kind: z.enum(['ready', 'offer', 'answer', 'ice', 'bye']),
  payload: z.unknown().optional(),
});

/** Shared signalling endpoints; `owns` decides whether the caller is this session's customer or admin. */
function signalling(ctx: AppContext, r: Router, role: Role) {
  const load = async (req: Request) => {
    const id = String(req.params.id);
    if (!isUuid(id)) throw notFound();
    const s = await ctx.db.one(`SELECT * FROM video_kyc_sessions WHERE id = $1`, [id]);
    if (!s) throw notFound('Video KYC session not found.');
    if (role === 'customer' ? s.user_id !== req.user!.id : s.admin_id !== req.user!.id) throw notFound('Video KYC session not found.');
    return s;
  };
  const other: Role = role === 'customer' ? 'admin' : 'customer';
  const seenCol = role === 'customer' ? 'customer_seen_at' : 'admin_seen_at';

  r.get('/:id/signals', async (req, res) => {
    const s = await load(req);
    if (s.status === 'waiting' || s.status === 'live') {
      await ctx.db.query(`UPDATE video_kyc_sessions SET ${seenCol} = now() WHERE id = $1`, [s.id]);
    }
    const after = Number(req.query.after ?? 0);
    if (after < 0) {
      // Start from now: earlier messages belong to an older connection attempt.
      const row = await ctx.db.one<{ max: string | null }>(`SELECT max(id)::text AS max FROM video_kyc_signals WHERE session_id = $1`, [s.id]);
      return res.json({ status: s.status, signals: [], cursor: Number(row?.max ?? 0) });
    }
    const signals = await ctx.db.query(
      `SELECT id::text, kind, payload FROM video_kyc_signals WHERE session_id = $1 AND sender = $2 AND id > $3 ORDER BY id LIMIT 200`,
      [s.id, other, Number.isFinite(after) ? after : 0],
    );
    const ids = signals.map((x) => Number(x.id));
    res.json({
      status: s.status,
      signals: signals.map((x) => ({ id: Number(x.id), kind: x.kind, payload: x.payload })),
      cursor: ids.length ? Math.max(...ids) : after,
    });
  });

  r.post('/:id/signals', async (req, res) => {
    const s = await load(req);
    const b = parse(signalBody, req.body);
    if (JSON.stringify(b.payload ?? null).length > 24_000) throw badRequest('Signal too large.');
    if (s.status !== 'live') throw conflict('This call is not active.', 'not_live');
    await ctx.db.query(`INSERT INTO video_kyc_signals (session_id, sender, kind, payload) VALUES ($1, $2, $3, $4)`, [
      s.id, role, b.kind, b.payload === undefined ? null : JSON.stringify(b.payload),
    ]);
    await ctx.db.query(`UPDATE video_kyc_sessions SET ${seenCol} = now() WHERE id = $1`, [s.id]);
    res.status(201).json({ ok: true });
  });
}

// ───────────────────────────── Customer ─────────────────────────────

export function videoKycRoutes(ctx: AppContext) {
  const r = Router();
  const { db } = ctx;
  r.use(requireAuth);

  const customerDTO = async (s: any) => {
    const active = s.status === 'waiting' || s.status === 'live';
    const admin = s.admin_id ? await db.one(`SELECT full_name FROM users WHERE id = $1`, [s.admin_id]) : null;
    return {
      id: s.id,
      status: s.status,
      spokenCode: active ? s.spoken_code : null,
      position: s.status === 'waiting' ? await queuePosition(ctx, s) : null,
      officerName: firstName(admin?.full_name),
      outcome: s.outcome,
      outcomeReason: s.outcome === 'verified' ? null : s.outcome_reason,
      createdAt: s.created_at,
      startedAt: s.started_at,
      endedAt: s.ended_at,
    };
  };

  r.get('/', async (req, res) => {
    await expireAbandoned(ctx, req.user!.id);
    const k = await db.one<{ status: string }>(`SELECT status FROM kyc_profiles WHERE user_id = $1`, [req.user!.id]);
    const s = await db.one(`SELECT * FROM video_kyc_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`, [req.user!.id]);
    res.json({ kycStatus: k?.status ?? 'not_started', session: s ? await customerDTO(s) : null, iceServers: iceServers(ctx.cfg) });
  });

  r.post('/', async (req, res) => {
    const k = await db.one<{ status: string }>(`SELECT status FROM kyc_profiles WHERE user_id = $1`, [req.user!.id]);
    if (!k) throw conflict('Submit your KYC details first, then join video KYC.', 'kyc_missing');
    if (k.status === 'verified') throw conflict('Your KYC is already verified.', 'kyc_verified');
    if (k.status === 'rejected') throw conflict('Update and resubmit your KYC details first.', 'kyc_rejected');
    await expireAbandoned(ctx, req.user!.id);
    const existing = await db.one(`SELECT * FROM video_kyc_sessions WHERE user_id = $1 AND status IN ('waiting', 'live')`, [req.user!.id]);
    if (existing) {
      await db.query(`UPDATE video_kyc_sessions SET customer_seen_at = now() WHERE id = $1`, [existing.id]);
      return res.json({ session: await customerDTO(existing) });
    }
    const today = await db.one<{ n: number }>(
      `SELECT count(*)::int AS n FROM video_kyc_sessions WHERE user_id = $1 AND created_at > now() - interval '1 day'`, [req.user!.id],
    );
    if (today!.n >= DAILY_LIMIT) throw tooMany('You have joined video KYC many times today. Please try again tomorrow.');
    const s = await db.one(
      `INSERT INTO video_kyc_sessions (user_id, spoken_code) VALUES ($1, $2) RETURNING *`, [req.user!.id, numericCode(4)],
    );
    const admins = await db.query<{ id: string }>(`SELECT id FROM users WHERE is_admin AND status = 'active' AND id <> $1`, [req.user!.id]);
    for (const a of admins) {
      await notify(ctx, a.id, {
        kind: 'video_kyc_waiting', title: 'Customer waiting for video KYC',
        body: `${req.user!.full_name ?? 'A customer'} is in the video KYC queue.`, link: '/app/admin/video-kyc',
      });
    }
    await audit(ctx, { actorId: req.user!.id, action: 'video_kyc.joined', entity: 'video_kyc', entityId: s!.id, ip: req.ip });
    res.status(201).json({ session: await customerDTO(s) });
  });

  r.post('/:id/leave', async (req, res) => {
    const id = String(req.params.id);
    if (!isUuid(id)) throw notFound();
    const s = await db.one(
      `UPDATE video_kyc_sessions SET status = 'cancelled', ended_at = now(), outcome_reason = 'Left by customer'
        WHERE id = $1 AND user_id = $2 AND status IN ('waiting', 'live') RETURNING *`,
      [id, req.user!.id],
    );
    if (!s) throw conflict('This call has already ended.');
    if (s.admin_id) await db.query(`INSERT INTO video_kyc_signals (session_id, sender, kind) VALUES ($1, 'customer', 'bye')`, [s.id]);
    await audit(ctx, { actorId: req.user!.id, action: 'video_kyc.left', entity: 'video_kyc', entityId: s.id, ip: req.ip });
    res.json({ ok: true });
  });

  signalling(ctx, r, 'customer');
  return r;
}

// ───────────────────────────── Admin ─────────────────────────────

const completeBody = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('verified'),
    checklist: z.record(z.string(), z.boolean()),
    notes: z.string().trim().max(1000).optional(),
    faceStats: z.record(z.string(), z.number()).optional(),
  }),
  z.object({
    outcome: z.enum(['rejected', 'incomplete']),
    reason: z.string().trim().min(5, 'Give the applicant a reason.').max(300),
    checklist: z.record(z.string(), z.boolean()).optional(),
    notes: z.string().trim().max(1000).optional(),
    faceStats: z.record(z.string(), z.number()).optional(),
  }),
]);

export function adminVideoKycRoutes(ctx: AppContext) {
  const r = Router();
  const { db, cipher } = ctx;
  r.use(requireAdmin);

  const mine = async (req: Request) => {
    const id = String(req.params.id);
    if (!isUuid(id)) throw notFound();
    const s = await db.one(`SELECT * FROM video_kyc_sessions WHERE id = $1`, [id]);
    if (!s) throw notFound('Video KYC session not found.');
    if (s.admin_id !== req.user!.id) throw forbidden('Another admin is handling this call.');
    return s;
  };

  r.get('/', async (req, res) => {
    await expireAbandoned(ctx);
    const queue = await db.query(
      `SELECT s.id, s.created_at, u.full_name, u.phone, k.legal_name, k.city, k.state, k.status AS kyc_status
         FROM video_kyc_sessions s JOIN users u ON u.id = s.user_id LEFT JOIN kyc_profiles k ON k.user_id = s.user_id
        WHERE s.status = 'waiting' AND s.customer_seen_at > now() - make_interval(secs => $1)
        ORDER BY s.created_at ASC`,
      [PRESENCE_SECONDS],
    );
    const live = await db.query(
      `SELECT s.id, s.started_at, s.admin_id, a.full_name AS admin_name, k.legal_name, u.full_name
         FROM video_kyc_sessions s JOIN users u ON u.id = s.user_id JOIN users a ON a.id = s.admin_id
         LEFT JOIN kyc_profiles k ON k.user_id = s.user_id
        WHERE s.status = 'live' ORDER BY s.started_at`,
    );
    const recent = await db.query(
      `SELECT s.id, s.status, s.outcome, s.outcome_reason, s.ended_at, a.full_name AS admin_name, k.legal_name, u.full_name
         FROM video_kyc_sessions s JOIN users u ON u.id = s.user_id LEFT JOIN users a ON a.id = s.admin_id
         LEFT JOIN kyc_profiles k ON k.user_id = s.user_id
        WHERE s.status IN ('completed', 'cancelled') AND s.admin_id IS NOT NULL ORDER BY s.ended_at DESC LIMIT 20`,
    );
    res.json({
      queue: queue.map((q) => ({
        id: q.id, name: q.legal_name ?? q.full_name, phone: q.phone, city: q.city, state: q.state, kycStatus: q.kyc_status, waitingSince: q.created_at,
      })),
      live: live.map((l) => ({ id: l.id, name: l.legal_name ?? l.full_name, adminName: l.admin_name, mine: l.admin_id === req.user!.id, startedAt: l.started_at })),
      recent: recent.map((x) => ({
        id: x.id, name: x.legal_name ?? x.full_name, status: x.status, outcome: x.outcome, reason: x.outcome_reason, adminName: x.admin_name, endedAt: x.ended_at,
      })),
    });
  });

  r.post('/:id/join', async (req, res) => {
    const id = String(req.params.id);
    if (!isUuid(id)) throw notFound();
    const s = await db.one(
      `UPDATE video_kyc_sessions SET status = 'live', admin_id = $2, started_at = now(), admin_seen_at = now()
        WHERE id = $1 AND user_id <> $2 AND (status = 'waiting' OR (status = 'live' AND admin_id = $2)) RETURNING *`,
      [id, req.user!.id],
    );
    if (!s) {
      const cur = await db.one(`SELECT user_id, status FROM video_kyc_sessions WHERE id = $1`, [id]);
      if (!cur) throw notFound('Video KYC session not found.');
      if (cur.user_id === req.user!.id) throw forbidden('You can’t take your own video KYC.');
      throw conflict(cur.status === 'live' ? 'Another admin has already joined this call.' : 'This customer has left the queue.', 'already_taken');
    }
    await audit(ctx, { actorId: req.user!.id, action: 'video_kyc.admin_joined', entity: 'video_kyc', entityId: s.id, ip: req.ip });
    res.json({ ok: true });
  });

  r.get('/:id', async (req, res) => {
    const s = await mine(req);
    const k = await db.one(
      `SELECT k.*, u.full_name, u.phone, u.email, u.created_at AS user_since FROM users u LEFT JOIN kyc_profiles k ON k.user_id = u.id WHERE u.id = $1`,
      [s.user_id],
    );
    await audit(ctx, { actorId: req.user!.id, action: 'admin.kyc_viewed', entity: 'user', entityId: s.user_id, ip: req.ip });
    res.json({
      session: {
        id: s.id, status: s.status, spokenCode: s.spoken_code, startedAt: s.started_at, hasPhoto: !!s.photo_encrypted, outcome: s.outcome,
      },
      applicant: {
        userId: s.user_id, accountName: k!.full_name, phone: k!.phone, email: k!.email, userSince: k!.user_since,
        kycStatus: k!.status ?? 'not_started', legalName: k!.legal_name, dateOfBirth: k!.date_of_birth,
        pan: k!.pan_encrypted ? cipher.decrypt(k!.pan_encrypted) : null,
        address: k!.address_line ? `${k!.address_line}, ${k!.city}, ${k!.state} ${k!.pincode}` : null,
        occupation: k!.occupation, bankAccountHolder: k!.bank_account_holder,
      },
      iceServers: iceServers(ctx.cfg),
    });
  });

  r.post('/:id/photo', async (req, res) => {
    const s = await mine(req);
    if (s.status !== 'live') throw conflict('This call is not active.', 'not_live');
    const { image } = parse(z.object({ image: z.string().regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, 'Send a JPEG photo.') }), req.body);
    if (image.length > (MAX_PHOTO_BYTES * 4) / 3 + 64) throw badRequest('Photo is too large.');
    await db.query(`UPDATE video_kyc_sessions SET photo_encrypted = $2, photo_taken_at = now() WHERE id = $1`, [s.id, cipher.encrypt(image)]);
    await audit(ctx, { actorId: req.user!.id, action: 'video_kyc.photo_captured', entity: 'video_kyc', entityId: s.id, ip: req.ip });
    res.status(201).json({ ok: true });
  });

  r.post('/:id/complete', async (req, res) => {
    const b = parse(completeBody, req.body);
    const result = await db.tx(async (c) => {
      const id = String(req.params.id);
      if (!isUuid(id)) throw notFound();
      const s = await db.one(`SELECT * FROM video_kyc_sessions WHERE id = $1 FOR UPDATE`, [id], c);
      if (!s) throw notFound('Video KYC session not found.');
      if (s.admin_id !== req.user!.id) throw forbidden('Another admin is handling this call.');
      if (s.status !== 'live' && s.status !== 'cancelled') throw conflict('This call has already been completed.');
      if (s.status === 'cancelled' && s.outcome) throw conflict('This call has already been completed.');
      if (b.outcome === 'verified') {
        const missing = VIDEO_KYC_CHECKLIST.filter((key) => !b.checklist[key]);
        if (missing.length) throw badRequest('Tick every check before approving.', 'checklist_incomplete', { missing });
        if (!s.photo_encrypted) throw badRequest('Capture the applicant’s photo before approving.', 'photo_missing');
      }
      if (b.outcome !== 'incomplete') {
        const k = await db.one(
          `UPDATE kyc_profiles SET status = $2, reviewed_at = now(), reviewed_by = $3, rejection_reason = $4
            WHERE user_id = $1 AND status = 'pending' RETURNING user_id`,
          [s.user_id, b.outcome === 'verified' ? 'verified' : 'rejected', req.user!.id, b.outcome === 'rejected' ? b.reason : null],
          c,
        );
        if (!k) throw conflict('This applicant’s KYC is no longer pending review.');
      }
      await db.query(
        `UPDATE video_kyc_sessions SET status = 'completed', outcome = $2, outcome_reason = $3, checklist = $4, notes = $5, face_stats = $6,
                ended_at = COALESCE(ended_at, now()) WHERE id = $1`,
        [s.id, b.outcome, b.outcome === 'verified' ? null : b.reason, JSON.stringify(b.checklist ?? {}), b.notes || null,
          b.faceStats ? JSON.stringify(b.faceStats) : null],
        c,
      );
      await db.query(`INSERT INTO video_kyc_signals (session_id, sender, kind) VALUES ($1, 'admin', 'bye')`, [s.id], c);
      await notify(ctx, s.user_id,
        b.outcome === 'verified'
          ? { kind: 'kyc_verified', title: 'KYC verified', body: 'Your video KYC is complete and your identity is verified. You can now borrow, lend and exchange cash.', link: '/app/kyc' }
          : b.outcome === 'rejected'
            ? { kind: 'kyc_rejected', title: 'KYC needs attention', body: `We couldn't verify your identity on the video call: ${b.reason}`, link: '/app/kyc' }
            : { kind: 'video_kyc_incomplete', title: 'Video KYC not completed', body: `Your video KYC call ended before it was complete: ${b.reason} You can join again.`, link: '/app/kyc/video' },
        c);
      await audit(ctx, { actorId: req.user!.id, action: `video_kyc.${b.outcome}`, entity: 'user', entityId: s.user_id, meta: { session: s.id }, ip: req.ip }, c);
      return s;
    });
    res.json({ ok: true, userId: result.user_id });
  });

  /** Past calls for one applicant, shown on the KYC review screen. */
  r.get('/history/:userId', async (req, res) => {
    const userId = String(req.params.userId);
    if (!isUuid(userId)) throw notFound();
    const rows = await db.query(
      `SELECT s.id, s.status, s.outcome, s.outcome_reason, s.checklist, s.notes, s.face_stats, s.started_at, s.ended_at, s.created_at,
              s.photo_encrypted IS NOT NULL AS has_photo, a.full_name AS admin_name
         FROM video_kyc_sessions s LEFT JOIN users a ON a.id = s.admin_id
        WHERE s.user_id = $1 AND s.admin_id IS NOT NULL ORDER BY s.created_at DESC LIMIT 20`,
      [userId],
    );
    res.json({
      sessions: rows.map((x) => ({
        id: x.id, status: x.status, outcome: x.outcome, reason: x.outcome_reason, checklist: x.checklist, notes: x.notes, faceStats: x.face_stats,
        startedAt: x.started_at, endedAt: x.ended_at, hasPhoto: x.has_photo, adminName: x.admin_name,
      })),
    });
  });

  r.get('/:id/photo', async (req, res) => {
    const id = String(req.params.id);
    if (!isUuid(id)) throw notFound();
    const s = await db.one(`SELECT id, user_id, photo_encrypted FROM video_kyc_sessions WHERE id = $1`, [id]);
    if (!s?.photo_encrypted) throw notFound('No photo for this call.');
    await audit(ctx, { actorId: req.user!.id, action: 'video_kyc.photo_viewed', entity: 'user', entityId: s.user_id, ip: req.ip });
    res.json({ image: cipher.decrypt(s.photo_encrypted) });
  });

  signalling(ctx, r, 'admin');
  return r;
}
