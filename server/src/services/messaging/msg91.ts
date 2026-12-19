import type { Config } from '../../config.js';
import { DeliveryError, type SmsSender } from './index.js';

/**
 * MSG91 Flow API (https://docs.msg91.com). Indian SMS requires a DLT-registered
 * template; create a Flow whose template contains the variable named by
 * MSG91_OTP_VARIABLE (default "otp") and set MSG91_OTP_TEMPLATE_ID to its id.
 */
export function createMsg91Sender(cfg: Config): SmsSender {
  return {
    async sendOtp(to, code) {
      const res = await fetch('https://control.msg91.com/api/v5/flow', {
        method: 'POST',
        headers: { authkey: cfg.MSG91_AUTH_KEY!, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          template_id: cfg.MSG91_OTP_TEMPLATE_ID,
          short_url: '0',
          recipients: [{ mobiles: to.replace(/^\+/, ''), [cfg.MSG91_OTP_VARIABLE]: code }],
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json().catch(() => ({}))) as { type?: string; message?: string };
      if (!res.ok || body.type === 'error') {
        throw new DeliveryError(`MSG91 rejected the message (${res.status}): ${body.message ?? 'unknown error'}`);
      }
    },
  };
}
