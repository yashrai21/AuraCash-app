import type { NextFunction, Request, Response } from 'express';
import type { AppContext } from '../context.js';
import { forbidden, HttpError } from '../lib/errors.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated JSON APIs:
 *  1. Every state-changing request must carry `X-Requested-With: AuraCash`. Browsers will not
 *     attach custom headers cross-origin without a CORS pre-flight, which this API never grants.
 *  2. If the browser sends an Origin header it must match APP_ORIGIN.
 * Session cookies are additionally SameSite=Lax. The Apple form_post callback is exempt and is
 * protected by its own single-use state value.
 */
export function csrfGuard(ctx: AppContext, exemptPaths: string[] = []) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (SAFE.has(req.method) || exemptPaths.includes(req.path)) return next();
    const origin = req.get('origin');
    if (origin && origin !== ctx.cfg.APP_ORIGIN) return next(forbidden('Cross-origin request blocked.', 'csrf'));
    if (req.get('x-requested-with') !== 'AuraCash') return next(forbidden('Missing request header.', 'csrf'));
    next();
  };
}

export function errorHandler(ctx: AppContext) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      if (err.status === 429 && (err.details as any)?.retryAfterSeconds) {
        res.set('Retry-After', String((err.details as any).retryAfterSeconds));
      }
      return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if ((err as any)?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'invalid_json', message: 'Malformed JSON body.' } });
    }
    if ((err as any)?.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'too_large', message: 'Request body too large.' } });
    }
    ctx.log('error', 'Unhandled error', { path: req.path, method: req.method, error: (err as Error)?.stack ?? String(err) });
    res.status(500).json({ error: { code: 'internal', message: 'Something went wrong on our side. Please try again.' } });
  };
}
