import { loadConfig } from './config.js';
import { Database } from './db/index.js';
import { migrate } from './db/migrate.js';
import { FieldCipher } from './lib/crypto.js';
import { createMessaging } from './services/messaging/index.js';
import { integrationStatus } from './config.js';
import { createApp } from './app.js';
import { sweepExpired } from './services/sweeper.js';
import { grantConfiguredAdmins } from './services/admins.js';
import type { AppContext } from './context.js';

const log: AppContext['log'] = (level, msg, meta) =>
  console[level === 'info' ? 'log' : level](JSON.stringify({ t: new Date().toISOString(), level, msg, ...meta }));

async function main() {
  const cfg = loadConfig();
  const db = new Database(cfg.DATABASE_URL, cfg.DATABASE_SSL);
  await migrate(db, (m) => log('info', m));
  const ctx: AppContext = { cfg, db, messaging: createMessaging(cfg), cipher: new FieldCipher(cfg.DATA_ENCRYPTION_KEY), log };

  await grantConfiguredAdmins(ctx);

  const status = integrationStatus(cfg);
  for (const [name, ok] of Object.entries(status)) {
    if (!ok) log('warn', `Integration not configured: ${name} sign-in is disabled until its credentials are set (see docs/CONFIGURATION.md)`);
  }

  const app = createApp(ctx);
  const server = app.listen(cfg.PORT, () => log('info', `AuraCash API listening on :${cfg.PORT}`));

  const sweep = () => sweepExpired(ctx).catch((e) => log('error', 'Sweep failed', { error: String(e) }));
  sweep();
  const timer = setInterval(sweep, 10 * 60_000);

  const shutdown = () => {
    clearInterval(timer);
    server.close(() => db.close().then(() => process.exit(0)));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
