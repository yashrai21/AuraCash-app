-- AuraCash core schema.
-- Money is stored as BIGINT paise (1 INR = 100 paise). Never use floating point for money.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

-- ───────────────────────────── Identity ─────────────────────────────

CREATE TABLE users (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name          TEXT,
  email              CITEXT UNIQUE,
  email_verified_at  TIMESTAMPTZ,
  phone              TEXT UNIQUE,              -- E.164, e.g. +919876543210
  phone_verified_at  TIMESTAMPTZ,
  is_admin           BOOLEAN NOT NULL DEFAULT FALSE,
  lender_enabled     BOOLEAN NOT NULL DEFAULT FALSE,
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  last_login_at      TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE oauth_identities (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider    TEXT NOT NULL CHECK (provider IN ('google', 'apple')),
  subject     TEXT NOT NULL,
  email       CITEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, subject),
  UNIQUE (user_id, provider)
);

-- Server-side sessions. Only a SHA-256 hash of the cookie token is stored.
CREATE TABLE sessions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    TEXT NOT NULL UNIQUE,
  ip            TEXT,
  user_agent    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL,
  revoked_at    TIMESTAMPTZ
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

-- One-time passcodes. Only an HMAC of the code is stored.
CREATE TABLE otp_challenges (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel       TEXT NOT NULL CHECK (channel IN ('sms', 'email')),
  destination   TEXT NOT NULL,
  purpose       TEXT NOT NULL CHECK (purpose IN ('login', 'link_contact')),
  user_id       UUID REFERENCES users(id) ON DELETE CASCADE,  -- set for link_contact
  code_hash     TEXT NOT NULL,
  attempts      INT NOT NULL DEFAULT 0,
  max_attempts  INT NOT NULL DEFAULT 5,
  ip            TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL,
  consumed_at   TIMESTAMPTZ,
  invalidated_at TIMESTAMPTZ
);
CREATE INDEX otp_destination_idx ON otp_challenges (destination, created_at DESC);
CREATE INDEX otp_ip_idx ON otp_challenges (ip, created_at DESC);

-- ───────────────────────────── KYC ─────────────────────────────

CREATE TABLE kyc_profiles (
  user_id               UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status                TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  legal_name            TEXT NOT NULL,
  date_of_birth         DATE NOT NULL,
  pan_encrypted         TEXT NOT NULL,            -- AES-256-GCM
  pan_last4             TEXT NOT NULL,
  address_line          TEXT NOT NULL,
  city                  TEXT NOT NULL,
  state                 TEXT NOT NULL,
  pincode               TEXT NOT NULL,
  occupation            TEXT NOT NULL,
  monthly_income_paise  BIGINT NOT NULL CHECK (monthly_income_paise >= 0),
  bank_account_holder   TEXT NOT NULL,
  bank_account_encrypted TEXT NOT NULL,           -- AES-256-GCM
  bank_account_last4    TEXT NOT NULL,
  bank_ifsc             TEXT NOT NULL,
  submitted_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at           TIMESTAMPTZ,
  reviewed_by           UUID REFERENCES users(id),
  rejection_reason      TEXT
);
CREATE INDEX kyc_status_idx ON kyc_profiles (status, submitted_at);

-- ───────────────────────────── Lending ─────────────────────────────

CREATE SEQUENCE reference_seq START 100001;

CREATE TABLE cash_requests (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference          TEXT NOT NULL UNIQUE,
  borrower_id        UUID NOT NULL REFERENCES users(id),
  amount_paise       BIGINT NOT NULL CHECK (amount_paise > 0),
  purpose            TEXT NOT NULL,
  purpose_details    TEXT NOT NULL DEFAULT '',
  tenure_months      INT NOT NULL CHECK (tenure_months > 0),
  max_interest_bps   INT,                          -- borrower's highest acceptable APR, optional
  status             TEXT NOT NULL CHECK (status IN (
                       'draft', 'submitted', 'under_review', 'approved', 'rejected',
                       'offer_accepted', 'active', 'repaid', 'cancelled', 'expired')),
  review_note        TEXT,
  reviewed_by        UUID REFERENCES users(id),
  submitted_at       TIMESTAMPTZ,
  reviewed_at        TIMESTAMPTZ,
  listed_until       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX cash_requests_borrower_idx ON cash_requests (borrower_id, created_at DESC);
CREATE INDEX cash_requests_status_idx ON cash_requests (status, listed_until);

CREATE TABLE loan_offers (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id         UUID NOT NULL REFERENCES cash_requests(id),
  lender_id          UUID NOT NULL REFERENCES users(id),
  amount_paise       BIGINT NOT NULL CHECK (amount_paise > 0),
  interest_bps       INT NOT NULL CHECK (interest_bps >= 0),
  message            TEXT NOT NULL DEFAULT '',
  status             TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn', 'expired')),
  responded_at       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX loan_offers_one_pending ON loan_offers (request_id, lender_id) WHERE status = 'pending';
CREATE INDEX loan_offers_lender_idx ON loan_offers (lender_id, created_at DESC);

CREATE TABLE loan_agreements (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference              TEXT NOT NULL UNIQUE,
  request_id             UUID NOT NULL UNIQUE REFERENCES cash_requests(id),
  offer_id               UUID NOT NULL UNIQUE REFERENCES loan_offers(id),
  borrower_id            UUID NOT NULL REFERENCES users(id),
  lender_id              UUID NOT NULL REFERENCES users(id),
  principal_paise        BIGINT NOT NULL,
  interest_bps           INT NOT NULL,
  tenure_months          INT NOT NULL,
  installment_paise      BIGINT NOT NULL,
  total_repayable_paise  BIGINT NOT NULL,
  status                 TEXT NOT NULL CHECK (status IN ('awaiting_disbursement', 'active', 'completed', 'cancelled')),
  disbursed_at           TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX loan_agreements_borrower_idx ON loan_agreements (borrower_id);
CREATE INDEX loan_agreements_lender_idx ON loan_agreements (lender_id);

CREATE TABLE repayment_installments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id     UUID NOT NULL REFERENCES loan_agreements(id) ON DELETE CASCADE,
  seq              INT NOT NULL,
  due_date         DATE NOT NULL,
  principal_paise  BIGINT NOT NULL,
  interest_paise   BIGINT NOT NULL,
  amount_paise     BIGINT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('scheduled', 'payment_reported', 'paid')),
  paid_at          TIMESTAMPTZ,
  UNIQUE (agreement_id, seq)
);

-- Ledger of money movements between members. Funds move outside AuraCash
-- (bank transfer / UPI); each entry is reported by the payer and confirmed by the payee.
CREATE TABLE transactions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference        TEXT NOT NULL UNIQUE,
  agreement_id     UUID NOT NULL REFERENCES loan_agreements(id),
  installment_id   UUID REFERENCES repayment_installments(id),
  type             TEXT NOT NULL CHECK (type IN ('disbursement', 'repayment')),
  amount_paise     BIGINT NOT NULL CHECK (amount_paise > 0),
  payer_id         UUID NOT NULL REFERENCES users(id),
  payee_id         UUID NOT NULL REFERENCES users(id),
  payment_method   TEXT NOT NULL CHECK (payment_method IN ('upi', 'imps', 'neft', 'rtgs')),
  external_ref     TEXT NOT NULL,                 -- UTR / UPI transaction id supplied by payer
  status           TEXT NOT NULL CHECK (status IN ('pending_confirmation', 'confirmed', 'rejected')),
  rejection_reason TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at      TIMESTAMPTZ
);
CREATE INDEX transactions_payer_idx ON transactions (payer_id, created_at DESC);
CREATE INDEX transactions_payee_idx ON transactions (payee_id, created_at DESC);
CREATE INDEX transactions_agreement_idx ON transactions (agreement_id);

-- ───────────────────────────── Platform ─────────────────────────────

CREATE TABLE notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  link        TEXT,
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

CREATE TABLE audit_log (
  id          BIGSERIAL PRIMARY KEY,
  actor_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  entity      TEXT,
  entity_id   TEXT,
  meta        JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip          TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_entity_idx ON audit_log (entity, entity_id);
