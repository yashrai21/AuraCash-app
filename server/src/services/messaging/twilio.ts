import type { Config } from '../../config.js';
import { DeliveryError, type SmsSender } from './index.js';

/** Twilio Programmable Messaging (https://www.twilio.com/docs/messaging/api/message-resource). */
export function createTwilioSender(cfg: Config): SmsSender {
  const auth = Buffer.from(`${cfg.TWILIO_ACCOUNT_SID}:${cfg.TWILIO_AUTH_TOKEN}`).toString('base64');
  return {
    async sendOtp(to, code, ttlMinutes) {
      const form = new URLSearchParams({
        To: to,
        Body: `${code} is your AuraCash verification code. It expires in ${ttlMinutes} minutes. Never share this code with anyone.`,
      });
      if (cfg.TWILIO_MESSAGING_SERVICE_SID) form.set('MessagingServiceSid', cfg.TWILIO_MESSAGING_SERVICE_SID);
      else form.set('From', cfg.TWILIO_FROM_NUMBER!);
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${cfg.TWILIO_ACCOUNT_SID}/Messages.json`, {
        method: 'POST',
        headers: { authorization: `Basic ${auth}`, 'content-type': 'application/x-www-form-urlencoded' },
        body: form,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        throw new DeliveryError(`Twilio rejected the message (${res.status}): ${body.message ?? 'unknown error'}`);
      }
    },
  };
}
