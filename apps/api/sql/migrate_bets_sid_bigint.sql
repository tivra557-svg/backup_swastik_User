-- Horse racing CBTF selection ids exceed PostgreSQL int4 (max 2147483647).
-- Example: gmid 917752379 runner sids 5175163101, 5175163102, ...
-- Without this, placebet INSERT fails → SPA shows "Bet Not Confirm."
ALTER TABLE bets
  ALTER COLUMN sid TYPE BIGINT USING sid::bigint;
