import type { NextFunction, Request, Response } from 'express';
import type { AppContext } from '../context.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { forbidden, unauthorized } from '../lib/errors.js';

export interface SessionUser {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  is_admin: boolean;
  lender_enabled: boolean;
  cash_giver_enabled: boolean;
  status: string;
  kyc_status: 'not_started' | 'pending' | 'verified' | 'rejected';
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
      sessionId?: string;
    }
  }
}

export const sessionCookieName = (ctx: AppContext) =>
  ctx.cfg.NODE_ENV === 'production' ? '__Host-ac_session' : 'ac_session';

const DAY = 86_400_000;

export async function createSession(ctx: AppContext, req: Request, res: Response, userId: string) {
  const token = randomToken(32);
  const expires = new Date(Date.now() + ctx.cfg.SESSION_TTL_DAYS * DAY);
  await ctx.db.query(
    `INSERT INTO sessions (user_id, token_hash, ip, user_agent, expires_at) VALUES ($1, $2, $3, $4, $5)`,
    [userId, sha256(token), req.ip ?? null, (req.get('user-agent') ?? '').slice(0, 300), expires],
  );
  await ctx.db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [userId]);
  res.cookie(sessionCookieName(ctx), token, {
    httpOnly: true,
    secure: ctx.cfg.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires,
  });
}

export function clearSessionCookie(ctx: AppContext, res: Response) {
  res.clearCookie(sessionCookieName(ctx), { path: '/', httpOnly: true, sameSite: 'lax', secure: ctx.cfg.NODE_ENV === 'production' });
}

/** Resolves the session cookie (if any) into req.user. Never throws for anonymous requests. */
export function loadSession(ctx: AppContext) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const token = req.cookies?.[sessionCookieName(ctx)];
    if (typeof token !== 'string' || token.length < 20) return next();
    const row = await ctx.db.one(
      `SELECT s.id AS session_id, s.last_seen_at, u.id, u.full_name, u.email, u.phone, u.is_admin, u.lender_enabled, u.cash_giver_enabled, u.status,
              COALESCE(k.status, 'not_started') AS kyc_status
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN kyc_profiles k ON k.user_id = u.id
        WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
          AND s.last_seen_at > now() - make_interval(days => $2)`,
      [sha256(token), ctx.cfg.SESSION_IDLE_DAYS],
    );
    if (row && row.status === 'active') {
      const { session_id, last_seen_at, ...user } = row;
      req.user = user as SessionUser;
      req.sessionId = session_id;
      if (Date.now() - new Date(last_seen_at).getTime() > 5 * 60_000) {
        await ctx.db.query('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [session_id]);
      }
    }
    next();
  };
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  if (!req.user.is_admin) return next(forbidden());
  next();
}

export function requireVerifiedKyc(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  if (req.user.kyc_status !== 'verified') {
    return next(forbidden('Complete KYC verification to continue.', 'kyc_required'));
  }
  next();
}

export function requireLender(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  if (!req.user.lender_enabled) return next(forbidden('Activate lending on your account first.', 'lender_not_enabled'));
  if (req.user.kyc_status !== 'verified') return next(forbidden('Complete KYC verification to lend.', 'kyc_required'));
  next();
}
