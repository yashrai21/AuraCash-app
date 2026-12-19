-- Mobile number + password sign-in.
-- password_hash holds an scrypt hash (see server/src/lib/password.ts); NULL means no password set.
ALTER TABLE users
  ADD COLUMN password_hash        TEXT,
  ADD COLUMN password_updated_at  TIMESTAMPTZ,
  ADD COLUMN failed_logins        INT NOT NULL DEFAULT 0,
  ADD COLUMN locked_until         TIMESTAMPTZ;

ALTER TABLE otp_challenges DROP CONSTRAINT otp_challenges_purpose_check;
ALTER TABLE otp_challenges ADD CONSTRAINT otp_challenges_purpose_check
  CHECK (purpose IN ('login', 'link_contact', 'password_reset'));
