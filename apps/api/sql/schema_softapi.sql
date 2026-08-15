-- SoftAPI GGR international casino (Mama userpanel)
CREATE TABLE IF NOT EXISTS softapi_wallet_state (
  user_id BIGINT PRIMARY KEY,
  remainder NUMERIC(18,2) NOT NULL DEFAULT 0,
  last_credit NUMERIC(18,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS third_party_casino_bets (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL,
  provider_code VARCHAR(64) NOT NULL,
  external_bet_id VARCHAR(128) NOT NULL,
  game_name TEXT,
  stake NUMERIC(18,2) DEFAULT 0,
  profit NUMERIC(18,2),
  status VARCHAR(32) DEFAULT 'settled',
  bet_json JSONB,
  gmid TEXT,
  mid TEXT,
  placed_at TIMESTAMPTZ DEFAULT NOW(),
  settled_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_tp_casino_user_provider_ext
  ON third_party_casino_bets (user_id, provider_code, external_bet_id);
