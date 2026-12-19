import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { z } from 'zod';

const scrypt = (pw: string, salt: Buffer, len: number, opts: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scryptCb(pw, salt, len, opts, (err, key) => (err ? reject(err) : resolve(key))));

// scrypt with N=2^15, r=8, p=1 (≈32 MB, ~100 ms per hash). Parameters are stored with each
// hash so they can be raised later without invalidating existing passwords.
const LOG_N = 15;
const R = 8;
const P = 1;
const KEY_LEN = 32;
const maxmem = (logN: number, r: number) => 256 * 2 ** logN * r;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, KEY_LEN, { N: 2 ** LOG_N, r: R, p: P, maxmem: maxmem(LOG_N, R) });
  return ['scrypt', LOG_N, R, P, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, logN, r, p, salt, key] = stored.split('$');
  if (alg !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'), expected.length, {
    N: 2 ** Number(logN), r: Number(r), p: Number(p), maxmem: maxmem(Number(logN), Number(r)),
  });
  return timingSafeEqual(actual, expected);
}

let dummy: Promise<string> | undefined;
/** Spends the same time as a real check, so response timing doesn't reveal whether an account exists. */
export async function burnPasswordCheck(password: string) {
  dummy ??= hashPassword(randomBytes(12).toString('hex'));
  await verifyPassword(password, await dummy);
}

const COMMON = new Set([
  'password', 'password1', 'password12', 'password123', '12345678', '123456789', '1234567890', '11111111', '00000000',
  'qwerty123', 'qwertyuiop', 'iloveyou', 'abcd1234', 'abc12345', 'welcome1', 'admin123', 'letmein1', 'india123',
  'auracash', 'auracash1', 'auracash123', '87654321', 'asdfghjkl', 'passw0rd', '1q2w3e4r', 'sunshine', 'princess',
]);

/** NIST-style policy: length matters most; block the most common passwords. */
export const newPasswordSchema = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .max(128, 'Use at most 128 characters.')
  .refine((p) => !COMMON.has(p.toLowerCase()), 'That password is too common. Choose something harder to guess.')
  .refine((p) => new Set(p).size >= 4, 'That password is too easy to guess.');
