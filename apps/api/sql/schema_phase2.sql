-- Extra tables for statement / settle parity
CREATE TABLE IF NOT EXISTS wallet_transactions (
  id              BIGSERIAL PRIMARY KEY,
  user_id         BIGINT NOT NULL REFERENCES users(id),
  txn_type        VARCHAR(32) NOT NULL DEFAULT 'adjustment',
  amount          NUMERIC(18,2) NOT NULL DEFAULT 0,
  balance_before  NUMERIC(18,2),
  balance_after   NUMERIC(18,2),
  remark          TEXT DEFAULT '',
  status          VARCHAR(16) NOT NULL DEFAULT 'approved',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_user_time
  ON wallet_transactions (user_id, created_at DESC);

ALTER TABLE bets ADD COLUMN IF NOT EXISTS settle_remark VARCHAR(500) DEFAULT '';
ALTER TABLE bets ADD COLUMN IF NOT EXISTS result_nat VARCHAR(300) DEFAULT '';
