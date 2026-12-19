import type { Config } from './config.js';
import type { Database } from './db/index.js';
import type { FieldCipher } from './lib/crypto.js';
import type { Messaging } from './services/messaging/index.js';

export interface AppContext {
  cfg: Config;
  db: Database;
  messaging: Messaging;
  cipher: FieldCipher;
  log: (level: 'info' | 'warn' | 'error', msg: string, meta?: Record<string, unknown>) => void;
}
