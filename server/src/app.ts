import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppContext } from './context.js';
import { loadSession } from './middleware/session.js';
import { csrfGuard, errorHandler } from './middleware/security.js';
import { notFound } from './lib/errors.js';
import { authRoutes } from './routes/auth.js';
import { meRoutes } from './routes/me.js';
import { videoKycRoutes, adminVideoKycRoutes } from './routes/videoKyc.js';
import { kycRoutes } from './routes/kyc.js';
import { borrowerRoutes } from './routes/borrower.js';
import { lenderRoutes } from './routes/lender.js';
import { agreementRoutes } from './routes/agreements.js';
import { miscRoutes } from './routes/misc.js';
import { adminRoutes } from './routes/admin.js';
import { cashRoutes } from './routes/cash.js';

export function createApp(ctx: AppContext) {
  const app = express();
  app.disable('x-powered-by');
  if (ctx.cfg.TRUST_PROXY) app.set('trust proxy', 1);

  // One public address. Requests to any other host (the onrender.com URL, www.) are sent to
  // APP_ORIGIN, so sign-in never fails the Origin check. Health checks are left alone.
  if (ctx.cfg.NODE_ENV === 'production') {
    const canonicalHost = new URL(ctx.cfg.APP_ORIGIN).host;
    app.use((req, res, next) => {
      const host = req.get('host');
      if (!host || host === canonicalHost || req.path === '/healthz') return next();
      if (req.method === 'GET' || req.method === 'HEAD') return res.redirect(301, ctx.cfg.APP_ORIGIN + req.originalUrl);
      return res.status(421).json({ error: { code: 'wrong_host', message: `Please use ${ctx.cfg.APP_ORIGIN}` } });
    });
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'wasm-unsafe-eval'"], // face check runs as WebAssembly
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: ctx.cfg.NODE_ENV === 'production' ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
      strictTransportSecurity: ctx.cfg.NODE_ENV === 'production',
    }),
  );

  app.get('/healthz', async (_req, res) => {
    await ctx.db.query('SELECT 1');
    res.json({ ok: true });
  });

  const api = express.Router();
  // Video KYC photos are the only large bodies.
  const smallJson = express.json({ limit: '32kb' });
  const photoJson = express.json({ limit: '600kb' });
  api.use((req, res, next) => (/^\/admin\/video-kyc\/[^/]+\/photo$/.test(req.path) ? photoJson : smallJson)(req, res, next));
  api.use(express.urlencoded({ extended: false, limit: '16kb' })); // Apple form_post callback
  api.use(cookieParser());
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(
    rateLimit({
      windowMs: 60_000,
      limit: ctx.cfg.NODE_ENV === 'test' ? 10_000 : 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      handler: (_req, res) => res.status(429).json({ error: { code: 'rate_limited', message: 'Too many requests. Slow down a little.' } }),
    }),
  );
  api.use(csrfGuard(ctx, ['/auth/oauth/apple/callback']));
  api.use(loadSession(ctx));

  api.use('/auth', authRoutes(ctx));
  api.use('/me', meRoutes(ctx));
  api.use('/kyc/video', videoKycRoutes(ctx));
  api.use('/kyc', kycRoutes(ctx));
  api.use('/requests', borrowerRoutes(ctx));
  api.use('/lender', lenderRoutes(ctx));
  api.use('/admin/video-kyc', adminVideoKycRoutes(ctx));
  api.use('/admin', adminRoutes(ctx));
  api.use('/cash', cashRoutes(ctx));
  api.use(agreementRoutes(ctx));
  api.use(miscRoutes(ctx));
  api.use(() => {
    throw notFound('Unknown API endpoint.');
  });
  api.use(errorHandler(ctx));
  app.use('/api', api);

  // In production the same process serves the built web app.
  const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist');
  if (ctx.cfg.NODE_ENV !== 'test' && existsSync(path.join(webDist, 'index.html'))) {
    app.use(express.static(webDist, { index: false, maxAge: '1y', immutable: true, setHeaders: (res, file) => {
      if (!file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'no-cache');
    } }));
    // A file that isn't there (e.g. from the previous version) must be a real 404, never the HTML page.
    app.use('/assets', (_req, res) => res.status(404).type('text/plain').send('Not found'));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  return app;
}
