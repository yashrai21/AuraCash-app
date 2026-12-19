import type { Config } from '../../config.js';
import { integrationStatus } from '../../config.js';
import { createMsg91Sender } from './msg91.js';
import { createTwilioSender } from './twilio.js';
import { createSmtpSender } from './smtp.js';

export interface SmsSender {
  sendOtp(toE164: string, code: string, ttlMinutes: number): Promise<void>;
}

export interface EmailSender {
  send(message: { to: string; subject: string; text: string; html: string }): Promise<void>;
}

export interface Messaging {
  sms?: SmsSender;
  email?: EmailSender;
}

/** Builds the real delivery providers from configuration. Missing credentials ⇒ channel unavailable. */
export function createMessaging(cfg: Config): Messaging {
  const status = integrationStatus(cfg);
  let sms: SmsSender | undefined;
  if (status.sms && cfg.SMS_PROVIDER === 'msg91') sms = createMsg91Sender(cfg);
  if (status.sms && cfg.SMS_PROVIDER === 'twilio') sms = createTwilioSender(cfg);
  const email = status.email ? createSmtpSender(cfg) : undefined;
  return { sms, email };
}

export class DeliveryError extends Error {}
