-- Winjet MERN core schema (PostgreSQL) — parity with Flask winjet247
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
  id                  BIGSERIAL PRIMARY KEY,
  uname               VARCHAR(64) NOT NULL,
  password_hash       VARCHAR(255) NOT NULL DEFAULT '',
  balance             NUMERIC(18,2) NOT NULL DEFAULT 0,
  exposure            NUMERIC(18,2) NOT NULL DEFAULT 0,
  is_demo_user        BOOLEAN NOT NULL DEFAULT FALSE,
  auth_level          SMALLINT NOT NULL DEFAULT 0,
  ipop                BOOLEAN NOT NULL DEFAULT TRUE,
  status              VARCHAR(16) NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active','suspended','closed')),
  currency_code       VARCHAR(8) NOT NULL DEFAULT 'INR',
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  rules_accepted      BOOLEAN NOT NULL DEFAULT TRUE,
  bet_locked          BOOLEAN NOT NULL DEFAULT FALSE,
  credit_reference    NUMERIC(18,2) NOT NULL DEFAULT 0,
  exposure_limit      NUMERIC(18,2) NOT NULL DEFAULT 0,
  agmno               VARCHAR(64) NOT NULL DEFAULT '',
  agmno1              VARCHAR(64) NOT NULL DEFAULT '',
  game_locks          JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_users_uname_lower ON users (lower(uname));

CREATE TABLE IF NOT EXISTS user_sessions (
  id              BIGSERIAL PRIMARY KEY,
  user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token           VARCHAR(512) NOT NULL,
  device_info     VARCHAR(512),
  ip_address      VARCHAR(64) DEFAULT '',
  expires_at      TIMESTAMPTZ,
  revoked_at      TIMESTAMPTZ,
  last_seen_at    TIMESTAMPTZ DEFAULT NOW(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_sessions_token ON user_sessions (token);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions (user_id);

CREATE TABLE IF NOT EXISTS bets (
  id              BIGSERIAL PRIMARY KEY,
  user_id         BIGINT NOT NULL REFERENCES users(id),
  gmid            VARCHAR(64) NOT NULL DEFAULT '',
  mid             BIGINT,
  -- CBTF Indian HR sids can exceed int32 (e.g. 5175163101); keep bigint.
  sid             BIGINT,
  etid            INT NOT NULL DEFAULT 4,
  nat             VARCHAR(300) DEFAULT '',
  mname           VARCHAR(100) DEFAULT '',
  market_type     VARCHAR(32) DEFAULT 'match',
  event_name      VARCHAR(300) DEFAULT '',
  otype           VARCHAR(8) NOT NULL DEFAULT 'back'
                  CHECK (otype IN ('back','lay')),
  oname           VARCHAR(64) DEFAULT '',
  odds            NUMERIC(12,4) NOT NULL DEFAULT 0,
  stake           NUMERIC(18,2) NOT NULL DEFAULT 0,
  liability       NUMERIC(18,2) NOT NULL DEFAULT 0,
  profit          NUMERIC(18,2) NOT NULL DEFAULT 0,
  status          VARCHAR(16) NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','matched','void','won','lost','cancelled')),
  client_ip       VARCHAR(64) DEFAULT '',
  placed_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bets_user_status ON bets (user_id, status);
CREATE INDEX IF NOT EXISTS idx_bets_gmid ON bets (gmid);
CREATE INDEX IF NOT EXISTS idx_bets_open ON bets (user_id) WHERE status IN ('pending','matched');

CREATE TABLE IF NOT EXISTS user_stake_buttons (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope       VARCHAR(16) NOT NULL DEFAULT 'game',
  btxt        VARCHAR(32) NOT NULL DEFAULT '',
  bval        NUMERIC(18,2) NOT NULL DEFAULT 0,
  sort_order  INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stake_user_scope ON user_stake_buttons (user_id, scope);

CREATE TABLE IF NOT EXISTS user_activity_log (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT REFERENCES users(id) ON DELETE SET NULL,
  activity    VARCHAR(64) NOT NULL DEFAULT '',
  detail      TEXT DEFAULT '',
  ip_address  VARCHAR(64) DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_user_time ON user_activity_log (user_id, created_at DESC);
