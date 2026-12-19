import nodemailer from 'nodemailer';
import type { Config } from '../../config.js';
import { DeliveryError, type EmailSender } from './index.js';

export function createSmtpSender(cfg: Config): EmailSender {
  const transport = nodemailer.createTransport({
    host: cfg.SMTP_HOST,
    port: cfg.SMTP_PORT,
    secure: cfg.SMTP_SECURE,
    auth: cfg.SMTP_USER ? { user: cfg.SMTP_USER, pass: cfg.SMTP_PASSWORD } : undefined,
  });
  return {
    async send({ to, subject, text, html }) {
      try {
        await transport.sendMail({ from: cfg.EMAIL_FROM, to, subject, text, html });
      } catch (err) {
        throw new DeliveryError(`SMTP delivery failed: ${(err as Error).message}`);
      }
    },
  };
}

export function otpEmail(code: string, ttlMinutes: number) {
  const text = `Your AuraCash verification code is ${code}.\n\nIt expires in ${ttlMinutes} minutes. If you didn't request this code, you can ignore this email. AuraCash will never ask you for this code.`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f5f8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0b1220">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e6e8ef;border-radius:16px;padding:32px">
<tr><td style="font-size:18px;font-weight:700;letter-spacing:-0.01em">AuraCash</td></tr>
<tr><td style="padding-top:24px;font-size:15px;line-height:1.6;color:#3b4256">Use this code to sign in to AuraCash:</td></tr>
<tr><td style="padding:16px 0 8px;font-size:34px;font-weight:700;letter-spacing:0.3em;font-family:ui-monospace,Menlo,monospace">${code}</td></tr>
<tr><td style="font-size:13px;line-height:1.6;color:#6b7280">The code expires in ${ttlMinutes} minutes. If you didn't request it, you can safely ignore this email. AuraCash staff will never ask you for this code.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: `${code} is your AuraCash code`, text, html };
}
