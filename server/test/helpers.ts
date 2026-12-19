import request from 'supertest';
import { loadConfig } from '../src/config.js';
import { Database } from '../src/db/index.js';
import { migrate } from '../src/db/migrate.js';
import { FieldCipher } from '../src/lib/crypto.js';
import { createApp } from '../src/app.js';
import type { AppContext } from '../src/context.js';

export const TEST_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5432/auracash_test',
  APP_ORIGIN: 'http://localhost:5173',
  OTP_SECRET: 'test-otp-secret-test-otp-secret-0123456789',
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  OTP_RESEND_COOLDOWN_SECONDS: '60',
  TRUST_PROXY: 'true',
};

/** Test-only delivery capture: records what would have been sent so tests can read codes. */
export function captureMessaging() {
  const outbox: { channel: 'sms' | 'email'; to: string; code: string }[] = [];
  return {
    outbox,
    messaging: {
      sms: { sendOtp: async (to: string, code: string) => void outbox.push({ channel: 'sms', to, code }) },
      email: {
        send: async (m: { to: string; text: string }) =>
          void outbox.push({ channel: 'email', to: m.to, code: /\b(\d{6})\b/.exec(m.text)![1] }),
      },
    },
  };
}

export async function setup(envOverrides: Record<string, string> = {}, withMessaging = true) {
  const cfg = loadConfig({ ...TEST_ENV, ...envOverrides } as any);
  const db = new Database(cfg.DATABASE_URL);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(db);
  const cap = captureMessaging();
  const ctx: AppContext = {
    cfg, db, messaging: withMessaging ? cap.messaging : {}, cipher: new FieldCipher(cfg.DATA_ENCRYPTION_KEY),
    log: () => {},
  };
  const app = createApp(ctx);
  return { ctx, db, app, outbox: cap.outbox };
}

export type Harness = Awaited<ReturnType<typeof setup>>;

/** An HTTP agent that keeps cookies and sends the CSRF header. */
export function client(h: Harness) {
  const agent = request.agent(h.app);
  const H = { 'x-requested-with': 'AuraCash' };
  return {
    agent,
    get: (url: string) => agent.get(url),
    post: (url: string, body?: object) => agent.post(url).set(H).send(body ?? {}),
    patch: (url: string, body?: object) => agent.patch(url).set(H).send(body ?? {}),
    put: (url: string, body?: object) => agent.put(url).set(H).send(body ?? {}),
    del: (url: string) => agent.delete(url).set(H),
  };
}

let ipCounter = 0;
export async function signIn(h: Harness, contact: string, name?: string) {
  const c = client(h);
  // Each simulated person comes from a distinct IP so per-IP OTP limits don't interfere.
  const ip = `10.0.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;
  const channel = contact.includes('@') ? 'email' : 'sms';
  const start = await c.agent.post('/api/auth/otp/start').set({ 'x-requested-with': 'AuraCash', 'x-forwarded-for': ip })
    .send({ channel, destination: contact });
  if (start.status !== 201) throw new Error(`otp start failed ${start.status} ${JSON.stringify(start.body)}`);
  const code = h.outbox.at(-1)!.code;
  const verify = await c.post('/api/auth/otp/verify', { challengeId: start.body.challengeId, code });
  if (verify.status !== 200) throw new Error(`otp verify failed ${verify.status} ${JSON.stringify(verify.body)}`);
  if (name) await c.patch('/api/me', { fullName: name });
  return { ...c, user: verify.body.user };
}

export const validKyc = (overrides: Record<string, unknown> = {}) => ({
  legalName: 'Test Person',
  dateOfBirth: '1994-05-17',
  pan: 'ABCDE1234F',
  addressLine: '12 MG Road, Sector 4',
  city: 'Mathura',
  state: 'Uttar Pradesh',
  pincode: '281001',
  occupation: 'salaried',
  monthlyIncome: 65000,
  bankAccountHolder: 'Test Person',
  bankAccountNumber: '123456789012',
  bankIfsc: 'HDFC0001234',
  ...overrides,
});

export async function makeAdmin(h: Harness, userId: string) {
  await h.db.query('UPDATE users SET is_admin = true WHERE id = $1', [userId]);
}
