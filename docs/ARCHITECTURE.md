# Architecture

## What changed from the original project

The upload was a front-end-only prototype for an in-person "cash on demand" handover service. Every screen ran on
`localStorage` and `src/data/mockData.ts`: demo users, fake providers, hard-coded OTP `4821`, simulated escrow and
a demo control bar. Because you asked for a borrower/lender lending platform built on real data, the following were
**removed**: `src/data/mockData.ts`, `src/context/AppContext.tsx`, the demo control bar, auth modal, matching radar,
handover tracking, SOS, location-share, call/chat and roadmap screens, plus the committed `dist/` build. The project
structure (Vite + React + Tailwind), the AuraCash name, the indigo brand palette and the Help and disclosure content were
kept and rebuilt.

## Layout

```
server/
  migrations/001_init.sql     schema (money in BIGINT paise)
  src/
    config.ts                 env parsing + integration status
    app.ts / index.ts         Express app, security middleware, static hosting, start-up
    middleware/               sessions, RBAC guards, CSRF guard, error handler
    services/                 otp, users, lending DTOs, notifications/audit, sweeper
      messaging/              msg91, twilio, smtp
      oauth/                  google, apple
    routes/                   auth, me, kyc, borrower (/requests), lender, agreements+transactions, misc, admin
    scripts/                  migrate, admin
  test/                       integration tests (node:test + supertest, real PostgreSQL)
src/                          React app
  ui/                         design-system components, chart, toast, OTP input
  layout/                     app shell (sidebar, Borrow/Lend switch, mobile nav), public layout
  pages/public                landing, login, onboarding, disclosures, help
  pages/app                   borrow/, lend/, admin/, agreements, transactions, notifications, profile, KYC, security
```

## One account, two roles

Every user can borrow. Lending is enabled on the same account after the user accepts the risk disclosure
(`users.lender_enabled`). Both require verified KYC before money-related actions. Admin is a separate flag granted
via CLI. Guards: `requireAuth`, `requireVerifiedKyc`, `requireLender`, `requireAdmin`; ownership checks on every
resource (other users' requests and agreements return 404). Users cannot offer on their own requests.

## Cash request lifecycle

```
draft ─submit─▶ submitted ─▶ under_review ─approve─▶ approved (listed, receiving offers) ─accept─▶ offer_accepted
   │                │               └─reject─▶ rejected                │                                │
   └──cancel────────┴──────────────────────────────────────────────────┴─▶ cancelled     expired ◀─(listing window)
offer_accepted ─disbursement confirmed─▶ active ─all instalments confirmed─▶ repaid
```

- Drafts can be saved without KYC; submitting requires verified KYC. At most 3 open requests per borrower.
- An admin moves requests to review and approves or rejects them (a rejection needs a reason the borrower sees).
- Approved requests are listed for `LISTING_DAYS`; lenders can filter by amount, tenure and purpose.
- Offers: one pending offer per lender per request; rate ≤ platform cap and ≤ the borrower's maximum. Lenders may withdraw.
- Accepting an offer, in a single transaction with row locks: creates the agreement, accepts that offer, rejects the
  others, notifies every lender.

## Money movement

AuraCash **does not hold funds**, so there is no wallet balance (the lender dashboard says so rather than inventing one).
Transfers happen bank-to-bank:

1. The lender sees the borrower's verified payout account, transfers the principal and records the UTR.
2. The borrower confirms receipt (or marks it not received, with a reason). Confirmation activates the loan and
   generates the EMI schedule (reducing balance, rounded to the paisa, last instalment absorbs rounding).
3. For each instalment, in order, the borrower records the payment and the lender confirms or disputes it.
4. When every instalment is confirmed the agreement completes and the request becomes *repaid*.

Every step writes a `transactions` row, a notification for the counterparty and an `audit_log` entry. Either party can
cancel an agreement before any disbursement has been recorded.

**To integrate a payment gateway or escrow** (e.g. Razorpay Route or a bank escrow, which the RBI P2P directions
require for a regulated NBFC-P2P): replace the "record payment" endpoints with gateway-initiated transfers and mark
transactions confirmed from verified webhooks. The ledger, schedule and state machine stay unchanged.

## KYC

Members submit legal name, DOB, PAN, address, occupation, income and a bank account. PAN and account number are
encrypted (AES-256-GCM, `DATA_ENCRYPTION_KEY`); duplicate PANs across accounts are refused. Admins review manually
in the KYC queue, and every time an admin opens a submission it is written to the audit log. **Automated verification**
(PAN verification API, DigiLocker/Aadhaar offline e-KYC, penny-drop bank verification) is not built. It needs a
KYC provider contract (e.g. Digio, Signzy, IDfy); add it in `routes/kyc.ts` by setting status from the provider result.

## Security model

- **OTP:** 6 digits from a CSPRNG; only an HMAC-SHA256 (keyed with `OTP_SECRET`, bound to the challenge id) is stored.
  10-minute expiry, single use (atomic consume), 5 attempts per code, 60 s resend cooldown, 5 codes per contact
  per hour, 20 per IP per hour, constant-time comparison. Older codes are invalidated when a new one is issued.
- **Sessions:** 256-bit random token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` and `__Host-` prefix in production);
  only its SHA-256 is stored. 30-day absolute and 7-day idle expiry. Users can list and revoke sessions, or sign out everywhere.
- **CSRF:** state-changing requests need the `X-Requested-With: AuraCash` header, and any `Origin` must equal `APP_ORIGIN`.
- **Passwords:** none. Authentication is passwordless (OTP or OAuth), so there is no password store to protect.
- **Recovery:** any verified contact (phone, email, Google, Apple) signs in to the same account. Contacts are changed only
  after an OTP to the new contact; the change triggers a security notification; the last remaining sign-in method can't be removed.
- **Headers:** Helmet with a strict CSP, `frame-ancestors 'none'` and HSTS in production. Request bodies are capped at 32 KB.
  Every input is validated with Zod. SQL is fully parameterised.

## Compliance (not legal advice)

Facilitating loans between individuals in India is regulated (RBI Master Directions for NBFC–Peer to Peer Lending
Platforms), including registration, escrow-routed funds, exposure caps and disclosures. The default limits are
configurable, and the disclosures page tells users that the operator is responsible for registration. Get legal review
and add Terms of Service and a Privacy Policy before public launch. Those documents are not included.

## Known gaps / next steps

- Real-provider testing of SMS, Google and Apple sign-in (needs credentials).
- Payment gateway / escrow integration and automated KYC (see above).
- Email or SMS delivery of in-app notifications (only in-app is implemented).
- Partial funding by multiple lenders (each loan is currently funded in full by one lender).
- Overdue handling beyond flagging (reminders, late fees, collections policy).
