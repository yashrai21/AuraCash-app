import { z } from 'zod';

/**
 * All runtime configuration comes from environment variables (see .env.example).
 * Integrations whose credentials are missing are reported as "not configured";
 * the corresponding sign-in method is then unavailable. Nothing is ever simulated.
 */
const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().default(8080),
  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  TRUST_PROXY: bool,
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_SSL: bool,

  // 32+ random bytes, base64 or hex. Used to HMAC one-time passcodes.
  OTP_SECRET: z.string().min(32, 'OTP_SECRET must be at least 32 characters'),
  // 32 random bytes as base64 (44 chars). Encrypts PAN and bank account numbers at rest.
  DATA_ENCRYPTION_KEY: z.string().min(40, 'DATA_ENCRYPTION_KEY must be a base64-encoded 32-byte key'),

  // Mobile number + password sign-in. On by default; set to false to allow only OTP / OAuth.
  PASSWORD_SIGNIN: z
    .enum(['true', 'false', '1', '0', ''])
    .optional()
    .transform((v) => v === undefined || v === '' || v === 'true' || v === '1'),

  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  SESSION_IDLE_DAYS: z.coerce.number().int().positive().default(7),

  OTP_TTL_SECONDS: z.coerce.number().int().positive().default(600),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().positive().default(60),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  OTP_MAX_PER_DESTINATION_PER_HOUR: z.coerce.number().int().positive().default(5),
  OTP_MAX_PER_IP_PER_HOUR: z.coerce.number().int().positive().default(20),

  // SMS — choose one provider.
  // Video KYC calls: STUN finds a direct route; a TURN relay is needed on some mobile and office networks.
  STUN_URLS: optional,
  TURN_URLS: optional,
  TURN_USERNAME: optional,
  TURN_CREDENTIAL: optional,
  SMS_PROVIDER: z.enum(['msg91', 'twilio', '']).optional(),
  MSG91_AUTH_KEY: optional,
  MSG91_OTP_TEMPLATE_ID: optional,
  MSG91_OTP_VARIABLE: z.string().default('otp'),
  TWILIO_ACCOUNT_SID: optional,
  TWILIO_AUTH_TOKEN: optional,
  TWILIO_FROM_NUMBER: optional,
  TWILIO_MESSAGING_SERVICE_SID: optional,

  // Email (SMTP — works with Amazon SES, SendGrid, Postmark, Mailgun, Google Workspace, …)
  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: bool,
  SMTP_USER: optional,
  SMTP_PASSWORD: optional,
  EMAIL_FROM: optional,

  // Google OAuth 2.0 / OpenID Connect
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,

  // Sign in with Apple
  APPLE_SERVICES_ID: optional,
  APPLE_TEAM_ID: optional,
  APPLE_KEY_ID: optional,
  APPLE_PRIVATE_KEY: optional, // contents of the .p8 file; literal "\n" sequences are accepted

  // Lending policy
  MIN_REQUEST_INR: z.coerce.number().int().positive().default(100),
  MAX_REQUEST_INR: z.coerce.number().int().positive().default(50000),
  MAX_INTEREST_RATE_PERCENT: z.coerce.number().positive().max(100).default(36),
  LISTING_DAYS: z.coerce.number().int().positive().default(14),
  TENURE_OPTIONS_MONTHS: z
    .string()
    .default('1,3,6,9,12,18,24')
    .transform((s) => s.split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0)),

  // Cash exchange policy
  CASH_MIN_INR: z.coerce.number().int().positive().default(100),
  CASH_MAX_INR: z.coerce.number().int().positive().default(10000),
  CASH_MAX_FEE_PERCENT: z.coerce.number().min(0).max(20).default(3),

  SUPPORT_EMAIL: optional,

  // Mobile numbers whose EXISTING accounts are made admins when the server starts (comma-separated).
  ADMIN_PHONES: optional,
  // Secret key that unlocks the admin sign-up page (/admin/signup). Unset (or under 12 characters) = page off.
  ADMIN_SIGNUP_KEY: optional,
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // On Render, fall back to the service's own public URL when APP_ORIGIN is not set.
  const origin = env.APP_ORIGIN?.trim() || env.RENDER_EXTERNAL_URL?.trim();
  const parsed = schema.safeParse(origin ? { ...env, APP_ORIGIN: origin.replace(/\/+$/, '') } : env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  • ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${issues}`);
  }
  const cfg = parsed.data;
  if (cfg.MIN_REQUEST_INR >= cfg.MAX_REQUEST_INR) {
    throw new Error('Invalid configuration: MIN_REQUEST_INR must be below MAX_REQUEST_INR');
  }
  if (cfg.CASH_MIN_INR >= cfg.CASH_MAX_INR) {
    throw new Error('Invalid configuration: CASH_MIN_INR must be below CASH_MAX_INR');
  }
  if (cfg.NODE_ENV === 'production' && !cfg.APP_ORIGIN.startsWith('https://')) {
    throw new Error('Invalid configuration: APP_ORIGIN must use https in production');
  }
  return cfg;
}

export function integrationStatus(cfg: Config) {
  const sms =
    cfg.SMS_PROVIDER === 'msg91'
      ? Boolean(cfg.MSG91_AUTH_KEY && cfg.MSG91_OTP_TEMPLATE_ID)
      : cfg.SMS_PROVIDER === 'twilio'
        ? Boolean(cfg.TWILIO_ACCOUNT_SID && cfg.TWILIO_AUTH_TOKEN && (cfg.TWILIO_FROM_NUMBER || cfg.TWILIO_MESSAGING_SERVICE_SID))
        : false;
  return {
    sms,
    email: Boolean(cfg.SMTP_HOST && cfg.EMAIL_FROM),
    google: Boolean(cfg.GOOGLE_CLIENT_ID && cfg.GOOGLE_CLIENT_SECRET),
    apple: Boolean(cfg.APPLE_SERVICES_ID && cfg.APPLE_TEAM_ID && cfg.APPLE_KEY_ID && cfg.APPLE_PRIVATE_KEY),
  };
}
