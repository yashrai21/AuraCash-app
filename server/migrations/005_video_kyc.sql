-- Live video KYC: a customer waits in a queue, an admin joins a two-way video call
-- (WebRTC, peer to peer), checks identity on camera and records the decision.
-- Only a still photo the admin captures is stored (encrypted); the call itself is not recorded.

CREATE TABLE video_kyc_sessions (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status                 TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'live', 'completed', 'cancelled', 'missed')),
  admin_id               UUID REFERENCES users(id),
  spoken_code            TEXT NOT NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  customer_seen_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  admin_seen_at          TIMESTAMPTZ,
  started_at             TIMESTAMPTZ,
  ended_at               TIMESTAMPTZ,
  outcome                TEXT CHECK (outcome IN ('verified', 'rejected', 'incomplete')),
  outcome_reason         TEXT,
  checklist              JSONB,
  notes                  TEXT,
  face_stats             JSONB,
  photo_encrypted        TEXT,
  photo_taken_at         TIMESTAMPTZ,
  CHECK (status <> 'live' OR admin_id IS NOT NULL),
  CHECK (status <> 'completed' OR outcome IS NOT NULL)
);
CREATE UNIQUE INDEX video_kyc_one_active ON video_kyc_sessions (user_id) WHERE status IN ('waiting', 'live');
CREATE INDEX video_kyc_queue_idx ON video_kyc_sessions (status, created_at);
CREATE INDEX video_kyc_user_idx ON video_kyc_sessions (user_id, created_at DESC);

-- WebRTC signalling messages (offer / answer / ICE candidates), deleted when the call ends.
CREATE TABLE video_kyc_signals (
  id          BIGSERIAL PRIMARY KEY,
  session_id  UUID NOT NULL REFERENCES video_kyc_sessions(id) ON DELETE CASCADE,
  sender      TEXT NOT NULL CHECK (sender IN ('customer', 'admin')),
  kind        TEXT NOT NULL CHECK (kind IN ('ready', 'offer', 'answer', 'ice', 'bye')),
  payload     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX video_kyc_signals_idx ON video_kyc_signals (session_id, id);
