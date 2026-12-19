# Configuration & integrations

Everything is configured with environment variables (`.env.example` lists them all). On start-up the API logs a
warning for each sign-in method that is not configured, and `/api/auth/methods` reports what is available; the login
page only shows configured methods. **Nothing is simulated:** a method without credentials is unavailable.

> **Status of this deployment:** the code for every integration is complete, but none has been tested against the real
> provider, because no credentials were available. Email OTP was verified end-to-end over SMTP to a local test inbox.
> Before launch, configure each provider and test a real sign-in with it.

## Required

| Variable | Notes |
|---|---|
| `DATABASE_URL` | PostgreSQL 14+. Needs `pgcrypto` and `citext` extensions (created by the first migration; the DB user needs permission, or create them beforehand). |
| `OTP_SECRET` | `openssl rand -hex 32`. Keys the HMAC of one-time codes and signs OAuth state. Rotating it invalidates outstanding codes and in-flight OAuth logins only. |
| `DATA_ENCRYPTION_KEY` | `openssl rand -base64 32`. AES-256-GCM key for PAN and bank account numbers. **Back it up.** Losing it makes those fields unrecoverable. |
| `APP_ORIGIN` | Public origin, e.g. `https://auracash.in`. Used for CSRF origin checks and OAuth redirect URIs. Must be `https` in production. On Render it defaults to the service's `RENDER_EXTERNAL_URL` when unset. |

## Phone OTP: SMS

Choose one provider with `SMS_PROVIDER`.

### MSG91 (recommended for India)
Indian SMS needs DLT registration (TRAI). In MSG91:
1. Register your entity, sender ID and an OTP template on the DLT portal, e.g.
   `##otp## is your AuraCash verification code. It expires in 10 minutes. Do not share it. - AuraCash`.
2. In MSG91 create a **Flow** using that template, with a variable named `otp` (or set `MSG91_OTP_VARIABLE`).
3. Set `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID` (the Flow/template id).

AuraCash generates and verifies the code itself; MSG91 only delivers it (Flow API `POST /api/v5/flow`).

### Twilio
Set `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and either `TWILIO_MESSAGING_SERVICE_SID`
(preferred) or `TWILIO_FROM_NUMBER`. For Indian numbers Twilio also requires DLT-registered templates.

## Email OTP: SMTP

Works with Amazon SES, SendGrid, Postmark, Mailgun, Google Workspace and other SMTP providers. Set `SMTP_HOST`, `SMTP_PORT`,
`SMTP_SECURE` (`true` for port 465), `SMTP_USER`, `SMTP_PASSWORD` and `EMAIL_FROM` (a verified sender on a domain
with SPF, DKIM and DMARC configured, otherwise codes will land in spam).

## Continue with Google

1. Google Cloud Console → APIs & Services → Credentials → **OAuth client ID** → *Web application*.
2. Authorised redirect URI: `https://auracash.in/api/auth/oauth/google/callback` (for local dev:
   `http://localhost:5173/api/auth/oauth/google/callback`).
3. Configure the OAuth consent screen (scopes: `openid`, `email`, `profile`) and publish it.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

The flow uses authorisation code + PKCE (S256), `state` in a signed short-lived cookie and a `nonce`. The ID token is
verified against Google's JWKS (issuer, audience, expiry, nonce). Accounts are matched by Google subject, then by verified email.

## Sign in with Apple

Apple requires HTTPS, so this cannot be tested on `http://localhost`. Use a tunnel or staging domain.
1. Apple Developer → Identifiers → create an **App ID** with *Sign in with Apple* enabled.
2. Create a **Services ID** (this is `APPLE_SERVICES_ID`), enable Sign in with Apple, add your domain and the return URL
   `https://auracash.in/api/auth/oauth/apple/callback`, and complete domain verification.
3. Keys → create a key with *Sign in with Apple*; download the `.p8` file (`APPLE_KEY_ID` is the key id).
4. Set `APPLE_TEAM_ID`, `APPLE_SERVICES_ID`, `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` (file contents; `\n` escapes are accepted).

Apple posts back to the callback (`response_mode=form_post`); the client secret is an ES256 JWT minted per request.
The ID token is verified against Apple's JWKS. Apple only sends the user's name on first authorisation.

## Lending policy

| Variable | Default | Meaning |
|---|---|---|
| `MIN_REQUEST_INR` / `MAX_REQUEST_INR` | 100 / 50,000 | Request size bounds |
| `MAX_INTEREST_RATE_PERCENT` | 36 | Cap on lender APR |
| `TENURE_OPTIONS_MONTHS` | 1,3,6,9,12,18,24 | Allowed repayment periods |
| `LISTING_DAYS` | 14 | How long an approved request accepts offers |

Set these to match your regulatory obligations (see *Compliance* in ARCHITECTURE.md).

## Operations

- **Health check:** `GET /healthz`
- **Rate limiting:** OTP limits are stored in PostgreSQL and hold across instances. The general per-IP API limiter is
  in-memory; for several instances put an edge rate limiter in front, or add a shared store for `express-rate-limit`.
- **Background sweep:** each API instance expires stale listings and purges old OTP or session rows every 10 minutes.
  The sweep is idempotent, so running several instances is safe.
- **Logs:** JSON lines on stdout/stderr. Codes, PANs and account numbers are never logged.


## Mobile number + password sign-in

On by default (`PASSWORD_SIGNIN=true`) and needs no provider. Passwords are hashed with scrypt; 10 wrong
attempts lock the account for 15 minutes. A number registered this way is **unverified** until it is proven
by SMS code. If the real owner later signs in with an SMS code, any password set by someone else is revoked
and their sessions are signed out. "Forgot password" uses an SMS code, so it appears only once an SMS
provider is configured; until then members recover access through support.

## Cash exchange

| Variable | Default | Meaning |
|---|---|---|
| `CASH_MIN_INR` | `100` | Smallest exchange a cash point may accept |
| `CASH_MAX_INR` | `10000` | Largest exchange a cash point may accept |
| `CASH_MAX_FEE_PERCENT` | `3` | Highest fee a cash giver may charge |

Both members must be KYC-verified. AuraCash never holds the cash or the online payment: the online payer
records the UTR, the payee confirms it, and the person receiving cash confirms it. Unanswered requests expire
after 24 hours. Disputes appear under Admin → Cash disputes.


## Making someone an admin

The easiest way: open `/admin/signup`, enter a name, mobile number, password and the value of
`ADMIN_SIGNUP_KEY` (Render generates it; reveal it on the service's Environment page). A new number
gets a new admin account; an existing number becomes admin if its password matches. Wrong keys are
audited and limited to 8 tries per 15 minutes per IP. Unset the key to turn the page off.

Other ways: Either run `npm run admin -- grant <mobile|email>` where you have a shell, or — on hosts without one,
such as Render's free plan — set `ADMIN_PHONES` (comma-separated mobile numbers) and restart. Admin is
granted at startup only, and only to accounts that already exist, so sign up first. Removing a number
from the list does not revoke admin; use `npm run admin -- revoke` or the database for that.
