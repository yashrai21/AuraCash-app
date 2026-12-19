import { z } from 'zod';
import { badRequest } from './errors.js';

/** Normalises an Indian mobile number (or any E.164 number) to E.164. */
export function normalizePhone(input: string): string {
  const raw = input.replace(/[\s\-().]/g, '');
  if (/^[6-9]\d{9}$/.test(raw)) return `+91${raw}`;
  if (/^0[6-9]\d{9}$/.test(raw)) return `+91${raw.slice(1)}`;
  if (/^91[6-9]\d{9}$/.test(raw)) return `+${raw}`;
  if (/^\+91[6-9]\d{9}$/.test(raw)) return raw;
  if (/^\+[1-9]\d{7,14}$/.test(raw) && !raw.startsWith('+91')) return raw;
  throw badRequest('Enter a valid mobile number.', 'invalid_phone');
}

export function normalizeEmail(input: string): string {
  const email = input.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw badRequest('Enter a valid email address.', 'invalid_email');
  }
  return email;
}

export const maskPhone = (p: string) => `${p.slice(0, 3)} ••••• ${p.slice(-4)}`;
export const maskEmail = (e: string) => {
  const [local, domain] = e.split('@');
  return `${local.slice(0, 2)}${'•'.repeat(Math.max(1, local.length - 2))}@${domain}`;
};

export const nameSchema = z
  .string()
  .trim()
  .min(2, 'Enter your full name.')
  .max(80, 'Name is too long.')
  .regex(/^[\p{L}][\p{L} .'-]*$/u, 'Use letters only.');
