-- Cash exchange: verified "cash givers" swap physical cash for online money (UPI / bank transfer)
-- with verified members, in both directions. AuraCash never holds either side of the money:
-- the online payment is reported by its payer and confirmed by its payee, and the person who
-- receives the physical cash confirms it in the app. Money is BIGINT paise.

ALTER TABLE users ADD COLUMN cash_giver_enabled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE cash_points (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  giver_id         UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  display_name     TEXT NOT NULL,
  city             TEXT NOT NULL,
  area             TEXT NOT NULL,
  pincode          TEXT NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  meeting_point    TEXT NOT NULL,             -- shared only after a request is accepted
  hours            TEXT NOT NULL DEFAULT '',
  offers_cash_out  BOOLEAN NOT NULL,          -- giver hands cash, receives online money
  offers_cash_in   BOOLEAN NOT NULL,          -- giver takes cash, sends online money
  min_paise        BIGINT NOT NULL CHECK (min_paise > 0),
  max_paise        BIGINT NOT NULL CHECK (max_paise >= min_paise),
  fee_bps          INT NOT NULL CHECK (fee_bps >= 0),
  upi_id           TEXT NOT NULL,             -- where members pay the giver; shared only after acceptance
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (offers_cash_out OR offers_cash_in)
);
CREATE INDEX cash_points_search_idx ON cash_points (is_active, pincode);
CREATE INDEX cash_points_city_idx ON cash_points (lower(city));

CREATE TABLE cash_exchanges (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference            TEXT NOT NULL UNIQUE,
  point_id             UUID NOT NULL REFERENCES cash_points(id),
  giver_id             UUID NOT NULL REFERENCES users(id),
  customer_id          UUID NOT NULL REFERENCES users(id),
  -- cash_out: customer pays online and receives cash.  cash_in: customer hands cash and receives online money.
  direction            TEXT NOT NULL CHECK (direction IN ('cash_out', 'cash_in')),
  cash_paise           BIGINT NOT NULL CHECK (cash_paise > 0),
  fee_bps              INT NOT NULL CHECK (fee_bps >= 0),
  fee_paise            BIGINT NOT NULL CHECK (fee_paise >= 0),
  online_paise         BIGINT NOT NULL CHECK (online_paise > 0),
  customer_upi_id      TEXT,                  -- where the giver pays the customer (cash_in)
  note                 TEXT NOT NULL DEFAULT '',
  preferred_time       TEXT NOT NULL DEFAULT '',
  status               TEXT NOT NULL CHECK (status IN ('requested', 'accepted', 'declined', 'cancelled', 'completed', 'disputed', 'expired')),
  online_method        TEXT CHECK (online_method IN ('upi', 'imps', 'neft')),
  online_ref           TEXT,
  online_reported_at   TIMESTAMPTZ,
  online_confirmed_at  TIMESTAMPTZ,
  cash_confirmed_at    TIMESTAMPTZ,
  close_reason         TEXT,                  -- decline / cancel / reject / dispute reason
  disputed_by          UUID REFERENCES users(id),
  resolution_note      TEXT,
  resolved_by          UUID REFERENCES users(id),
  accepted_at          TIMESTAMPTZ,
  completed_at         TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (giver_id <> customer_id)
);
CREATE INDEX cash_exchanges_customer_idx ON cash_exchanges (customer_id, created_at DESC);
CREATE INDEX cash_exchanges_giver_idx ON cash_exchanges (giver_id, created_at DESC);
CREATE INDEX cash_exchanges_status_idx ON cash_exchanges (status, created_at);
