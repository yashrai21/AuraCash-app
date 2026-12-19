import { Router, type Request } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import type { Queryable } from '../db/index.js';
import { parse, isUuid } from '../lib/validate.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { audit, inr, nextReference, notify } from '../services/platform.js';
import { displayName } from '../services/lending.js';
import { buildMe } from '../services/users.js';
import { requireAuth, requireVerifiedKyc } from '../middleware/session.js';
import type { Config } from '../config.js';

/**
 * Cash exchange between verified members and verified cash givers.
 *
 *   cash_out  the customer pays the giver online and receives physical cash.
 *   cash_in   the customer hands the giver physical cash and receives online money.
 *
 * In both directions the person who pays online is the person who receives the cash, so every
 * exchange has an "online payer" (who also confirms the cash) and an "online payee" (who hands
 * over the cash and confirms the online payment). An exchange completes only when both have
 * confirmed. AuraCash never holds either side of the money.
 */

export const MAX_OPEN_EXCHANGES = 2;
const OPEN = ['requested', 'accepted', 'disputed'];
const REVEALED = ['accepted', 'disputed'];
export const REQUEST_TTL_HOURS = 24;

export function cashPolicy(cfg: Config) {
  return {
    minAmount: cfg.CASH_MIN_INR,
    maxAmount: cfg.CASH_MAX_INR,
    maxFeePercent: cfg.CASH_MAX_FEE_PERCENT,
    maxOpenExchanges: MAX_OPEN_EXCHANGES,
    requestTtlHours: REQUEST_TTL_HOURS,
  };
}

const upiSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9.\-_]{2,256}@[a-z][a-z0-9]{1,63}$/, 'Enter a valid UPI ID, e.g. name@okaxis.');
const text = (max: number, msg = 'Too long.') => z.string().trim().max(max, msg);
const reasonSchema = z.object({ reason: z.string().trim().min(3, 'Add a short reason.').max(300) });

export const feeFor = (cashPaise: number, feeBps: number) => Math.round((cashPaise * feeBps) / 10_000);

function pointDTO(p: any, own = false) {
  return {
    id: p.id,
    displayName: p.display_name,
    city: p.city,
    area: p.area,
    pincode: p.pincode,
    hours: p.hours,
    offersCashOut: p.offers_cash_out,
    offersCashIn: p.offers_cash_in,
    minPaise: p.min_paise,
    maxPaise: p.max_paise,
    feeRate: p.fee_bps / 100,
    isActive: p.is_active,
    giver: { name: displayName(p.giver_name), memberSince: p.giver_since, kycVerified: p.giver_kyc === 'verified' },
    completedExchanges: p.completed ?? 0,
    // Private details are only for the owner here; members see them once a request is accepted.
    ...(own ? { meetingPoint: p.meeting_point, upiId: p.upi_id } : {}),
  };
}

const POINT_SELECT = `
  SELECT p.*, u.full_name AS giver_name, u.created_at AS giver_since, COALESCE(k.status, 'not_started') AS giver_kyc,
         (SELECT count(*)::int FROM cash_exchanges x WHERE x.point_id = p.id AND x.status = 'completed') AS completed
    FROM cash_points p JOIN users u ON u.id = p.giver_id LEFT JOIN kyc_profiles k ON k.user_id = p.giver_id`;

const EXCHANGE_SELECT = `
  SELECT x.*, p.display_name, p.city, p.area, p.pincode, p.hours, p.meeting_point, p.upi_id AS giver_upi_id,
         g.full_name AS giver_name, g.phone AS giver_phone, c.full_name AS customer_name, c.phone AS customer_phone
    FROM cash_exchanges x
    LEFT JOIN cash_points p ON p.id = x.point_id
    LEFT JOIN users g ON g.id = x.giver_id
    JOIN users c ON c.id = x.customer_id`;

const onlinePayerOf = (x: any) => (x.direction === 'cash_out' ? x.customer_id : x.giver_id);
const onlinePayeeOf = (x: any) => (x.direction === 'cash_out' ? x.giver_id : x.customer_id);

export function exchangeDTO(x: any, viewerId: string, isAdmin = false) {
  const role = x.giver_id === viewerId ? 'giver' : x.customer_id === viewerId ? 'customer' : 'admin';
  const revealed = REVEALED.includes(x.status) || (isAdmin && role === 'admin');
  const payer = onlinePayerOf(x);
  const payee = onlinePayeeOf(x);
  const iPayOnline = payer === viewerId;
  const iReceiveOnline = payee === viewerId;
  const live = x.status === 'accepted';
  // An open request has no cash giver yet: anyone nearby may accept it.
  const isOpen = !x.giver_id;
  const other = role === 'giver'
    ? { name: displayName(x.customer_name), phone: revealed ? x.customer_phone : null }
    : isOpen
      ? { name: 'Any nearby cash giver', phone: null }
      : { name: displayName(x.giver_name), phone: revealed ? x.giver_phone : null };
  return {
    id: x.id,
    reference: x.reference,
    direction: x.direction as 'cash_out' | 'cash_in',
    role,
    status: x.status,
    cashPaise: x.cash_paise,
    feePaise: x.fee_paise,
    feeRate: x.fee_bps / 100,
    onlinePaise: x.online_paise,
    note: x.note,
    preferredTime: x.preferred_time,
    isOpenRequest: isOpen,
    point: isOpen
      ? { id: null, displayName: 'Open request', city: x.req_city ?? '', area: x.req_area ?? '', pincode: x.req_pincode ?? '', hours: '' }
      : { id: x.point_id, displayName: x.display_name, city: x.city, area: x.area, pincode: x.pincode, hours: x.hours },
    counterparty: other,
    ...(isAdmin && role === 'admin'
      ? { parties: { giver: { name: x.giver_name ?? '—', phone: x.giver_phone ?? '' }, customer: { name: x.customer_name, phone: x.customer_phone } } }
      : {}),
    meetingPoint: revealed ? x.meeting_point : null,
    // Where the online payer sends the money.
    payTo: revealed ? (x.direction === 'cash_out' ? x.giver_upi_id : x.customer_upi_id) : null,
    online: { method: x.online_method, ref: x.online_ref, reportedAt: x.online_reported_at, confirmedAt: x.online_confirmed_at },
    cashConfirmedAt: x.cash_confirmed_at,
    closeReason: x.close_reason,
    resolutionNote: x.resolution_note,
    disputedByMe: x.disputed_by === viewerId,
    createdAt: x.created_at,
    acceptedAt: x.accepted_at,
    completedAt: x.completed_at,
    iPayOnline,
    can: {
      accept: role === 'giver' && x.status === 'requested',
      decline: role === 'giver' && x.status === 'requested',
      cancel:
        (role === 'customer' && x.status === 'requested') ||
        (live && (role === 'giver' || role === 'customer') && !x.online_reported_at && !x.cash_confirmed_at),
      reportOnline: live && iPayOnline && !x.online_reported_at,
      confirmOnline: live && iReceiveOnline && !!x.online_reported_at && !x.online_confirmed_at,
      rejectOnline: live && iReceiveOnline && !!x.online_reported_at && !x.online_confirmed_at,
      confirmCash: live && iPayOnline && !x.cash_confirmed_at,
      dispute: live && (role === 'giver' || role === 'customer'),
    },
  };
}

export function cashRoutes(ctx: AppContext) {
  const r = Router();
  const { db, cfg } = ctx;
  r.use(requireAuth);

  const loadExchange = async (id: string, userId: string, c?: Queryable, lock = false) => {
    if (!isUuid(id)) throw notFound('Exchange not found.');
    const x = lock
      ? await db.one('SELECT * FROM cash_exchanges WHERE id = $1 FOR UPDATE', [id], c)
      : await db.one(`${EXCHANGE_SELECT} WHERE x.id = $1`, [id], c);
    if (!x || (x.giver_id !== userId && x.customer_id !== userId)) throw notFound('Exchange not found.');
    return x;
  };
  const fresh = async (id: string, req: Request) => exchangeDTO(await loadExchange(id, req.user!.id), req.user!.id);
  const otherParty = (x: any, me: string) => (x.giver_id === me ? x.customer_id : x.giver_id);
  const link = (x: any, userId: string) => `/app/cash/exchanges/${x.id}${x.giver_id === userId ? '?as=giver' : ''}`;

  // ── Becoming a cash giver ──
  r.post('/giver/enable', requireVerifiedKyc, async (req, res) => {
    parse(z.object({ acknowledgeRisk: z.literal(true, 'Please confirm you understand the responsibilities of a cash giver.') }), req.body);
    await db.query('UPDATE users SET cash_giver_enabled = true, updated_at = now() WHERE id = $1', [req.user!.id]);
    await audit(ctx, { actorId: req.user!.id, action: 'account.cash_giver_enabled', ip: req.ip });
    res.json({ user: await buildMe(ctx, req.user!.id) });
  });

  const requireGiver = (req: Request) => {
    if (!req.user!.cash_giver_enabled) throw forbidden('Turn on cash giving for your account first.', 'cash_giver_not_enabled');
    if (req.user!.kyc_status !== 'verified') throw forbidden('Complete KYC verification to give cash.', 'kyc_required');
  };

  r.get('/my-point', async (req, res) => {
    const p = await db.one(`${POINT_SELECT} WHERE p.giver_id = $1`, [req.user!.id]);
    res.json({ point: p ? pointDTO(p, true) : null });
  });

  r.put('/my-point', async (req, res) => {
    requireGiver(req);
    const body = parse(
      z
        .object({
          displayName: z.string().trim().min(3, 'Give your cash point a name.').max(60),
          city: z.string().trim().min(2, 'Enter the city.').max(60),
          area: z.string().trim().min(2, 'Enter the area or locality.').max(80),
          pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit pincode.'),
          meetingPoint: z.string().trim().min(5, 'Describe where members should meet you.').max(200),
          hours: text(100),
          offersCashOut: z.boolean(),
          offersCashIn: z.boolean(),
          minAmount: z.number().int(),
          maxAmount: z.number().int(),
          feePercent: z.number().min(0).max(cfg.CASH_MAX_FEE_PERCENT, `The fee can be at most ${cfg.CASH_MAX_FEE_PERCENT}%.`),
          upiId: upiSchema,
          isActive: z.boolean(),
        })
        .refine((b) => b.offersCashOut || b.offersCashIn, { message: 'Choose at least one service.', path: ['offersCashOut'] })
        .refine((b) => b.minAmount >= cfg.CASH_MIN_INR, { message: `The minimum is ₹${cfg.CASH_MIN_INR}.`, path: ['minAmount'] })
        .refine((b) => b.maxAmount <= cfg.CASH_MAX_INR, { message: `The maximum is ₹${cfg.CASH_MAX_INR.toLocaleString('en-IN')}.`, path: ['maxAmount'] })
        .refine((b) => b.maxAmount >= b.minAmount, { message: 'The maximum must be at least the minimum.', path: ['maxAmount'] }),
      req.body,
    );
    const row = await db.one(
      `INSERT INTO cash_points (giver_id, display_name, city, area, pincode, meeting_point, hours, offers_cash_out, offers_cash_in,
                                min_paise, max_paise, fee_bps, upi_id, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (giver_id) DO UPDATE SET display_name = EXCLUDED.display_name, city = EXCLUDED.city, area = EXCLUDED.area,
         pincode = EXCLUDED.pincode, meeting_point = EXCLUDED.meeting_point, hours = EXCLUDED.hours,
         offers_cash_out = EXCLUDED.offers_cash_out, offers_cash_in = EXCLUDED.offers_cash_in, min_paise = EXCLUDED.min_paise,
         max_paise = EXCLUDED.max_paise, fee_bps = EXCLUDED.fee_bps, upi_id = EXCLUDED.upi_id, is_active = EXCLUDED.is_active,
         updated_at = now()
       RETURNING id, (xmax = 0) AS inserted`,
      [
        req.user!.id, body.displayName, body.city, body.area, body.pincode, body.meetingPoint, body.hours, body.offersCashOut,
        body.offersCashIn, body.minAmount * 100, body.maxAmount * 100, Math.round(body.feePercent * 100), body.upiId, body.isActive,
      ],
    );
    await audit(ctx, { actorId: req.user!.id, action: row!.inserted ? 'cash_point.created' : 'cash_point.updated', entity: 'cash_point', entityId: row!.id, ip: req.ip });
    const p = await db.one(`${POINT_SELECT} WHERE p.id = $1`, [row!.id]);
    res.json({ point: pointDTO(p, true) });
  });

  // ── Finding a cash point ──
  r.get('/points', requireVerifiedKyc, async (req, res) => {
    const q = parse(
      z.object({
        q: z.string().trim().max(60).optional(),
        direction: z.enum(['cash_out', 'cash_in']).optional(),
        amount: z.coerce.number().int().positive().optional(),
      }),
      req.query,
    );
    const where = ['p.is_active', `COALESCE(k.status, '') = 'verified'`, 'u.cash_giver_enabled', `u.status = 'active'`, 'p.giver_id <> $1'];
    const params: unknown[] = [req.user!.id];
    let order = 'completed DESC, p.updated_at DESC';
    if (q.q) {
      if (/^\d{6}$/.test(q.q)) {
        // Same pincode first, then the same postal region (first 3 digits).
        params.push(q.q, q.q.slice(0, 3));
        where.push(`left(p.pincode, 3) = $${params.length}`);
        order = `(p.pincode = $${params.length - 1}) DESC, ${order}`;
      } else {
        params.push(`%${q.q.replace(/[%_\\]/g, '\\$&')}%`);
        where.push(`(p.city ILIKE $${params.length} OR p.area ILIKE $${params.length})`);
      }
    }
    if (q.direction) where.push(q.direction === 'cash_out' ? 'p.offers_cash_out' : 'p.offers_cash_in');
    if (q.amount) {
      params.push(q.amount * 100);
      where.push(`p.min_paise <= $${params.length} AND p.max_paise >= $${params.length}`);
    }
    const rows = await db.query(`${POINT_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 50`, params);
    res.json({ points: rows.map((p) => pointDTO(p)) });
  });

  r.get('/points/:id', requireVerifiedKyc, async (req, res) => {
    if (!isUuid(String(req.params.id))) throw notFound('Cash point not found.');
    const p = await db.one(`${POINT_SELECT} WHERE p.id = $1 AND p.is_active`, [req.params.id]);
    if (!p) throw notFound('Cash point not found.');
    res.json({ point: pointDTO(p, p.giver_id === req.user!.id) });
  });

  // ── Exchanges ──
  r.post('/exchanges', requireVerifiedKyc, async (req, res) => {
    const body = parse(
      z.object({
        // Leave out pointId to post an open request that any nearby cash giver can accept.
        pointId: z.string().refine(isUuid, 'Choose a cash point.').optional(),
        city: z.string().trim().min(2, 'Enter your city.').max(60).optional(),
        area: text(80).optional(),
        pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit pincode.').optional(),
        direction: z.enum(['cash_out', 'cash_in']),
        amount: z.number().int('Enter a whole rupee amount.').positive('Enter an amount.'),
        customerUpiId: upiSchema.optional(),
        preferredTime: text(100),
        note: text(300),
      }),
      req.body,
    );
    if (body.direction === 'cash_in' && !body.customerUpiId) {
      throw badRequest('Enter the UPI ID where you want to receive the money.', 'validation_failed', { fields: { customerUpiId: 'Enter your UPI ID.' } });
    }
    if (body.amount < cfg.CASH_MIN_INR || body.amount > cfg.CASH_MAX_INR) {
      throw badRequest(`Cash exchanges range from ${inr(cfg.CASH_MIN_INR * 100)} to ${inr(cfg.CASH_MAX_INR * 100)}.`, 'amount_out_of_range', {
        fields: { amount: `Enter between ₹${cfg.CASH_MIN_INR} and ₹${cfg.CASH_MAX_INR.toLocaleString('en-IN')}.` },
      });
    }
    const checkOpenLimit = async (c: Queryable) => {
      // Serialise per customer so the open-exchange limit can't be raced.
      await db.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.user!.id], c);
      const open = await db.one<{ n: number }>(
        `SELECT count(*)::int AS n FROM cash_exchanges WHERE customer_id = $1 AND status = ANY($2)`, [req.user!.id, OPEN], c,
      );
      if (open!.n >= MAX_OPEN_EXCHANGES) {
        throw conflict(`You can have at most ${MAX_OPEN_EXCHANGES} open cash exchanges. Finish or cancel one first.`, 'too_many_open');
      }
    };

    if (!body.pointId) {
      const missing: Record<string, string> = {};
      if (!body.pincode) missing.pincode = 'Enter your pincode.';
      if (!body.city) missing.city = 'Enter your city.';
      if (Object.keys(missing).length) throw badRequest('Tell cash givers where you are.', 'validation_failed', { fields: missing });
      const cash = body.amount * 100;
      const x = await db.tx(async (c) => {
        await checkOpenLimit(c);
        // The fee is set by whichever cash giver accepts (at most CASH_MAX_FEE_PERCENT); until then it is 0.
        const row = await db.one(
          `INSERT INTO cash_exchanges (reference, customer_id, direction, cash_paise, fee_bps, fee_paise, online_paise,
                                       customer_upi_id, note, preferred_time, status, req_city, req_area, req_pincode)
           VALUES ($1,$2,$3,$4,0,0,$4,$5,$6,$7,'requested',$8,$9,$10) RETURNING *`,
          [
            await nextReference(ctx, 'CX', c), req.user!.id, body.direction, cash,
            body.direction === 'cash_in' ? body.customerUpiId : null, body.note, body.preferredTime,
            body.city, body.area ?? '', body.pincode,
          ], c,
        );
        const givers = await db.query(
          `SELECT p.giver_id FROM cash_points p JOIN users u ON u.id = p.giver_id JOIN kyc_profiles k ON k.user_id = p.giver_id
            WHERE p.is_active AND u.cash_giver_enabled AND u.status = 'active' AND k.status = 'verified' AND p.giver_id <> $1
              AND left(p.pincode, 3) = left($2, 3) AND p.min_paise <= $3 AND p.max_paise >= $3
              AND ${body.direction === 'cash_out' ? 'p.offers_cash_out' : 'p.offers_cash_in'}
            LIMIT 50`,
          [req.user!.id, body.pincode, cash], c,
        );
        for (const g of givers) {
          await notify(ctx, g.giver_id, {
            kind: 'cash_open_request',
            title: body.direction === 'cash_out' ? 'Someone nearby needs cash' : 'Someone nearby wants to deposit cash',
            body: `${row!.reference}: ${inr(cash)} near ${body.area ? `${body.area}, ` : ''}${body.city} ${body.pincode}. First cash giver to accept gets it.`,
            link: '/app/cash/exchanges?as=giver',
          }, c);
        }
        return row!;
      });
      await audit(ctx, { actorId: req.user!.id, action: 'cash_exchange.open_requested', entity: 'cash_exchange', entityId: x.id, meta: { direction: x.direction, cash: x.cash_paise }, ip: req.ip });
      res.status(201).json({ exchange: await fresh(x.id, req) });
      return;
    }

    const x = await db.tx(async (c) => {
      const p = await db.one(
        `SELECT p.*, u.cash_giver_enabled, u.status AS giver_status, k.status AS giver_kyc
           FROM cash_points p JOIN users u ON u.id = p.giver_id LEFT JOIN kyc_profiles k ON k.user_id = p.giver_id
          WHERE p.id = $1 FOR UPDATE OF p`,
        [body.pointId], c,
      );
      if (!p || !p.is_active || !p.cash_giver_enabled || p.giver_status !== 'active' || p.giver_kyc !== 'verified') {
        throw notFound('This cash point is not available right now.');
      }
      if (p.giver_id === req.user!.id) throw badRequest('You can’t request cash from your own cash point.', 'self_exchange');
      if (body.direction === 'cash_out' && !p.offers_cash_out) throw badRequest('This cash point doesn’t hand out cash.', 'service_unavailable');
      if (body.direction === 'cash_in' && !p.offers_cash_in) throw badRequest('This cash point doesn’t accept cash deposits.', 'service_unavailable');
      const cash = body.amount * 100;
      if (cash < p.min_paise || cash > p.max_paise) {
        throw badRequest(`This cash point handles ${inr(p.min_paise)} to ${inr(p.max_paise)}.`, 'amount_out_of_range');
      }
      await checkOpenLimit(c);
      const fee = feeFor(cash, p.fee_bps);
      const online = body.direction === 'cash_out' ? cash + fee : cash - fee;
      if (online <= 0) throw badRequest('That amount is too small after the fee.', 'amount_out_of_range');
      const row = await db.one(
        `INSERT INTO cash_exchanges (reference, point_id, giver_id, customer_id, direction, cash_paise, fee_bps, fee_paise, online_paise,
                                     customer_upi_id, note, preferred_time, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'requested') RETURNING *`,
        [
          await nextReference(ctx, 'CX', c), p.id, p.giver_id, req.user!.id, body.direction, cash, p.fee_bps, fee, online,
          body.direction === 'cash_in' ? body.customerUpiId : null, body.note, body.preferredTime,
        ], c,
      );
      await notify(ctx, p.giver_id, {
        kind: 'cash_requested',
        title: body.direction === 'cash_out' ? 'New cash request' : 'New cash deposit request',
        body: `${row!.reference}: ${body.direction === 'cash_out' ? 'a member wants' : 'a member wants to deposit'} ${inr(cash)} at ${p.display_name}. Respond within ${REQUEST_TTL_HOURS} hours.`,
        link: `/app/cash/exchanges/${row!.id}?as=giver`,
      }, c);
      return row!;
    });
    await audit(ctx, { actorId: req.user!.id, action: 'cash_exchange.requested', entity: 'cash_exchange', entityId: x.id, meta: { direction: x.direction, cash: x.cash_paise }, ip: req.ip });
    res.status(201).json({ exchange: await fresh(x.id, req) });
  });

  r.get('/exchanges', async (req, res) => {
    const role = req.query.role === 'giver' ? 'giver' : 'customer';
    const rows = await db.query(
      `${EXCHANGE_SELECT} WHERE x.${role === 'giver' ? 'giver_id' : 'customer_id'} = $1 ORDER BY x.created_at DESC LIMIT 200`,
      [req.user!.id],
    );
    res.json({ exchanges: rows.map((x) => exchangeDTO(x, req.user!.id)) });
  });

  // ── Open requests near a cash giver ──
  const myActivePoint = async (req: Request, c?: Queryable) => {
    requireGiver(req);
    const p = await db.one('SELECT * FROM cash_points WHERE giver_id = $1', [req.user!.id], c);
    if (!p) throw badRequest('Set up your cash point first.', 'no_cash_point');
    if (!p.is_active) throw badRequest('Your cash point is paused. Resume it to accept requests.', 'cash_point_paused');
    return p;
  };
  const openRequestDTO = (x: any, p: any) => {
    const fee = feeFor(Number(x.cash_paise), p.fee_bps);
    const online = x.direction === 'cash_out' ? Number(x.cash_paise) + fee : Number(x.cash_paise) - fee;
    return {
      id: x.id,
      reference: x.reference,
      direction: x.direction,
      cashPaise: Number(x.cash_paise),
      feePaise: fee,
      feeRate: p.fee_bps / 100,
      onlinePaise: online,
      location: { city: x.req_city, area: x.req_area, pincode: x.req_pincode },
      samePincode: x.req_pincode === p.pincode,
      preferredTime: x.preferred_time,
      note: x.note,
      member: displayName(x.customer_name),
      createdAt: x.created_at,
      expiresAt: new Date(new Date(x.created_at).getTime() + REQUEST_TTL_HOURS * 3_600_000).toISOString(),
    };
  };

  r.get('/open-requests', async (req, res) => {
    if (!req.user!.cash_giver_enabled || req.user!.kyc_status !== 'verified') return void res.json({ requests: [], reason: 'not_giver' });
    const p = await db.one('SELECT * FROM cash_points WHERE giver_id = $1', [req.user!.id]);
    if (!p) return void res.json({ requests: [], reason: 'no_point' });
    if (!p.is_active) return void res.json({ requests: [], reason: 'paused' });
    const rows = await db.query(
      `SELECT x.*, c.full_name AS customer_name FROM cash_exchanges x JOIN users c ON c.id = x.customer_id
        WHERE x.giver_id IS NULL AND x.status = 'requested' AND x.customer_id <> $1
          AND x.created_at > now() - make_interval(hours => $2)
          AND left(x.req_pincode, 3) = left($3, 3)
          AND x.cash_paise BETWEEN $4 AND $5
          AND ((x.direction = 'cash_out' AND $6::boolean) OR (x.direction = 'cash_in' AND $7::boolean))
        ORDER BY (x.req_pincode = $3) DESC, x.created_at DESC LIMIT 50`,
      [req.user!.id, REQUEST_TTL_HOURS, p.pincode, p.min_paise, p.max_paise, p.offers_cash_out, p.offers_cash_in],
    );
    res.json({ requests: rows.map((x) => openRequestDTO(x, p)), reason: null });
  });

  r.post('/open-requests/:id/accept', async (req, res) => {
    if (!isUuid(String(req.params.id))) throw notFound('Request not found.');
    const me = req.user!.id;
    const x = await db.tx(async (c) => {
      const p = await myActivePoint(req, c);
      const x = await db.one('SELECT * FROM cash_exchanges WHERE id = $1 FOR UPDATE', [req.params.id], c);
      if (!x || x.giver_id || x.status !== 'requested') throw conflict('Another cash giver already took this request, or it was cancelled.', 'already_taken');
      if (x.customer_id === me) throw badRequest('You can’t accept your own request.', 'self_exchange');
      if (new Date(x.created_at).getTime() < Date.now() - REQUEST_TTL_HOURS * 3_600_000) throw conflict('This request has expired.', 'expired');
      if (x.direction === 'cash_out' && !p.offers_cash_out) throw badRequest('Your cash point doesn’t hand out cash. Turn on “Give cash” first.', 'service_unavailable');
      if (x.direction === 'cash_in' && !p.offers_cash_in) throw badRequest('Your cash point doesn’t take deposits. Turn on “Take cash deposits” first.', 'service_unavailable');
      const cash = Number(x.cash_paise);
      if (cash < Number(p.min_paise) || cash > Number(p.max_paise)) throw badRequest(`This amount is outside your limits (${inr(p.min_paise)} – ${inr(p.max_paise)}).`, 'amount_out_of_range');
      const fee = feeFor(cash, p.fee_bps);
      const online = x.direction === 'cash_out' ? cash + fee : cash - fee;
      if (online <= 0) throw badRequest('That amount is too small after your fee.', 'amount_out_of_range');
      await db.query(
        `UPDATE cash_exchanges SET giver_id = $2, point_id = $3, fee_bps = $4, fee_paise = $5, online_paise = $6,
                status = 'accepted', accepted_at = now(), updated_at = now() WHERE id = $1`,
        [x.id, me, p.id, p.fee_bps, fee, online], c,
      );
      await notify(ctx, x.customer_id, {
        kind: 'cash_accepted', title: 'A cash giver accepted your request',
        body: `${x.reference}: ${p.display_name} will ${x.direction === 'cash_out' ? `give you ${inr(cash)} in cash` : `take your ${inr(cash)} cash deposit`}. Open it to see the meeting point and amounts.`,
        link: `/app/cash/exchanges/${x.id}`,
      }, c);
      return x;
    });
    await audit(ctx, { actorId: me, action: 'cash_exchange.accepted', entity: 'cash_exchange', entityId: x.id, meta: { open: true }, ip: req.ip });
    res.json({ exchange: await fresh(x.id, req) });
  });

  r.get('/exchanges/:id', async (req, res) => {
    res.json({ exchange: await fresh(String(req.params.id), req) });
  });

  /** Runs one state transition under a row lock, then notifies the other party and audits it. */
  const transition = (
    path: string,
    schema: z.ZodType | null,
    step: (x: any, me: string, body: any, c: Queryable) => Promise<{ title: string; body: string; action: string } | null>,
  ) =>
    r.post(`/exchanges/:id/${path}`, async (req, res) => {
      const body = schema ? parse(schema, req.body) : {};
      const me = req.user!.id;
      const out = await db.tx(async (c) => {
        const x = await loadExchange(String(req.params.id), me, c, true);
        const msg = await step(x, me, body, c);
        const to = otherParty(x, me);
        if (msg && to) {
          await notify(ctx, to, { kind: `cash_${path.replace(/-/g, '_')}`, title: msg.title, body: `${x.reference}: ${msg.body}`, link: link(x, to) }, c);
        }
        return { x, msg };
      });
      if (out.msg) await audit(ctx, { actorId: me, action: `cash_exchange.${out.msg.action}`, entity: 'cash_exchange', entityId: out.x.id, ip: req.ip });
      res.json({ exchange: await fresh(out.x.id, req) });
    });

  const deny = (msg: string) => {
    throw conflict(msg, 'invalid_state');
  };
  const set = (c: Queryable, id: string, sql: string, params: unknown[] = []) =>
    db.query(`UPDATE cash_exchanges SET ${sql}, updated_at = now() WHERE id = $1`, [id, ...params], c);

  transition('accept', null, async (x, me, _b, c) => {
    if (!exchangeDTO(x, me).can.accept) deny('This request can no longer be accepted.');
    const giver = await db.one(
      `SELECT u.cash_giver_enabled, k.status AS kyc FROM users u LEFT JOIN kyc_profiles k ON k.user_id = u.id WHERE u.id = $1`, [me], c,
    );
    if (!giver?.cash_giver_enabled || giver.kyc !== 'verified') throw forbidden('Your cash giver profile is not active.', 'cash_giver_not_enabled');
    await set(c, x.id, `status = 'accepted', accepted_at = now()`);
    return {
      action: 'accepted', title: 'Cash request accepted',
      body: `the cash giver accepted. Open the exchange to see the meeting point and ${x.direction === 'cash_out' ? 'where to pay' : 'their contact'}.`,
    };
  });

  transition('decline', reasonSchema, async (x, me, b, c) => {
    if (!exchangeDTO(x, me).can.decline) deny('This request can no longer be declined.');
    await set(c, x.id, `status = 'declined', close_reason = $2`, [b.reason]);
    return { action: 'declined', title: 'Cash request declined', body: `the cash giver declined: “${b.reason}”.` };
  });

  transition('cancel', z.object({ reason: text(300).optional() }), async (x, me, b, c) => {
    if (!exchangeDTO(x, me).can.cancel) deny('This exchange can’t be cancelled now. If something went wrong, raise a dispute.');
    await set(c, x.id, `status = 'cancelled', close_reason = $2`, [b.reason || null]);
    return { action: 'cancelled', title: 'Cash exchange cancelled', body: `the other member cancelled${b.reason ? `: “${b.reason}”` : '.'}` };
  });

  transition(
    'online-sent',
    z.object({ method: z.enum(['upi', 'imps', 'neft']), externalRef: z.string().trim().regex(/^[A-Za-z0-9]{6,35}$/, 'Enter the UTR / UPI reference (6–35 letters or digits).') }),
    async (x, me, b, c) => {
      if (!exchangeDTO(x, me).can.reportOnline) deny('The online payment can’t be recorded now.');
      await set(c, x.id, `online_method = $2, online_ref = $3, online_reported_at = now()`, [b.method, b.externalRef.toUpperCase()]);
      return {
        action: 'online_reported', title: 'Confirm the online payment',
        body: `${inr(x.online_paise)} was reported as sent (ref ${b.externalRef.toUpperCase()}). Confirm once it reaches your account.`,
      };
    },
  );

  const maybeComplete = async (c: Queryable, id: string) => {
    const done = await db.one(
      `UPDATE cash_exchanges SET status = 'completed', completed_at = now(), updated_at = now()
        WHERE id = $1 AND status = 'accepted' AND online_confirmed_at IS NOT NULL AND cash_confirmed_at IS NOT NULL RETURNING id`,
      [id], c,
    );
    return Boolean(done);
  };

  transition('online-confirm', null, async (x, me, _b, c) => {
    if (!exchangeDTO(x, me).can.confirmOnline) deny('There is no online payment waiting for your confirmation.');
    await set(c, x.id, 'online_confirmed_at = now()');
    const done = await maybeComplete(c, x.id);
    return {
      action: 'online_confirmed', title: done ? 'Cash exchange completed' : 'Online payment confirmed',
      body: done ? 'both sides confirmed. The exchange is complete.' : `the other member confirmed receiving ${inr(x.online_paise)}.`,
    };
  });

  transition('online-reject', reasonSchema, async (x, me, b, c) => {
    if (!exchangeDTO(x, me).can.rejectOnline) deny('There is no online payment waiting for your confirmation.');
    await set(c, x.id, 'online_method = NULL, online_ref = NULL, online_reported_at = NULL');
    return { action: 'online_rejected', title: 'Online payment not received', body: `the other member says the payment hasn’t arrived: “${b.reason}”. Check and record it again.` };
  });

  transition('cash-confirm', null, async (x, me, _b, c) => {
    if (!exchangeDTO(x, me).can.confirmCash) deny('There is no cash waiting for your confirmation.');
    await set(c, x.id, 'cash_confirmed_at = now()');
    const done = await maybeComplete(c, x.id);
    return {
      action: 'cash_confirmed', title: done ? 'Cash exchange completed' : 'Cash handover confirmed',
      body: done ? 'both sides confirmed. The exchange is complete.' : `the other member confirmed receiving ${inr(x.cash_paise)} in cash.`,
    };
  });

  transition('dispute', reasonSchema, async (x, me, b, c) => {
    if (!exchangeDTO(x, me).can.dispute) deny('Only an exchange in progress can be disputed.');
    await set(c, x.id, `status = 'disputed', disputed_by = $2, close_reason = $3`, [me, b.reason]);
    const admins = await db.query(`SELECT id FROM users WHERE is_admin AND status = 'active'`, [], c);
    for (const a of admins) {
      await notify(ctx, a.id, { kind: 'cash_disputed', title: 'Cash exchange disputed', body: `${x.reference}: “${b.reason}”`, link: '/app/admin/cash' }, c);
    }
    return { action: 'disputed', title: 'Cash exchange disputed', body: `the other member raised a dispute: “${b.reason}”. AuraCash support will review it.` };
  });

  return r;
}
