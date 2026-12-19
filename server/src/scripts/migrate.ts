import { loadConfig } from '../config.js';
import { Database } from '../db/index.js';
import { migrate } from '../db/migrate.js';

const cfg = loadConfig();
const db = new Database(cfg.DATABASE_URL, cfg.DATABASE_SSL);
migrate(db, console.log)
  .then(() => console.log('Database is up to date.'))
  .finally(() => db.close());
