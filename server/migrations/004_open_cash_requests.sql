-- Open cash requests: a member posts "I need ₹800 cash near 281001" without choosing a cash point.
-- Any nearby cash giver can accept it; until then giver and point are empty.
ALTER TABLE cash_exchanges
  ALTER COLUMN point_id DROP NOT NULL,
  ALTER COLUMN giver_id DROP NOT NULL,
  ADD COLUMN req_city    TEXT,
  ADD COLUMN req_area    TEXT,
  ADD COLUMN req_pincode TEXT;

ALTER TABLE cash_exchanges
  ADD CONSTRAINT cash_exchanges_giver_point_together CHECK ((giver_id IS NULL) = (point_id IS NULL)),
  ADD CONSTRAINT cash_exchanges_open_only_while_requested CHECK (giver_id IS NOT NULL OR status IN ('requested', 'cancelled', 'expired')),
  ADD CONSTRAINT cash_exchanges_open_has_location CHECK (giver_id IS NOT NULL OR req_pincode IS NOT NULL);

CREATE INDEX cash_exchanges_open_idx ON cash_exchanges (created_at DESC) WHERE giver_id IS NULL AND status = 'requested';
