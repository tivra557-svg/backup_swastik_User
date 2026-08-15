-- Admin / Staff tables for winjet-mern (compatible with admin_db.ensure_admin_schema)
DO $$ BEGIN
  CREATE TYPE user_status AS ENUM ('active', 'suspended', 'closed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS admin_users (
  id              BIGSERIAL PRIMARY KEY,
  uname           VARCHAR(64) NOT NULL UNIQUE,
  password_hash   VARCHAR(255) NOT NULL,
  mpassword_hash  VARCHAR(255),
  display_name    VARCHAR(100),
  pcode           VARCHAR(800) NOT NULL DEFAULT 'dashboard,ma,ulist,uinsert,bank,raccst,rep',
  status          user_status NOT NULL DEFAULT 'active',
  last_login_ip   VARCHAR(45),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS mpassword_hash VARCHAR(255);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id          BIGSERIAL PRIMARY KEY,
  admin_id    BIGINT NOT NULL REFERENCES admin_users (id) ON DELETE CASCADE,
  token       VARCHAR(512) NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_admin ON admin_sessions (admin_id);

ALTER TABLE users ADD COLUMN IF NOT EXISTS parent_agent_id BIGINT REFERENCES users (id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name VARCHAR(100);
ALTER TABLE users ADD COLUMN IF NOT EXISTS city VARCHAR(64);
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_level SMALLINT NOT NULL DEFAULT 6;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile VARCHAR(32) DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(32) DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS remark TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS bet_lock BOOLEAN NOT NULL DEFAULT FALSE;

-- Seed ADMIN001 / admin@123 (txn mpass 654321) — same hashes as Flask pack
INSERT INTO admin_users (uname, password_hash, mpassword_hash, display_name, pcode, status)
VALUES (
  'ADMIN001',
  'pbkdf2:sha256:1000000$mpmVCjrTkPlAwHkQ$069f928929eaf21f82ddfd452fb65ba1d4f1e7bcccf0720b5b185246bc11833f',
  'pbkdf2:sha256:1000000$CNfiAb4YbQdo72qG$14d7f1c2ee639c235b6a7d7fdfca8f781eb6c19528df9b0b4f1ffe8f63b6503d',
  'ADMIN001',
  'dashboard,ma,ulist,uinsert,bank,raccst,rep,casinolist,events,searchanalysis,loginuc,withdraw,depo,creditref,uinfo,upass,ulock,block,reporttu,agassign,uregrpt,totpl,uwinloss,reportcb,reportpl,casinores,lcasinores,glock',
  'active'
)
ON CONFLICT (uname) DO UPDATE SET
  password_hash  = EXCLUDED.password_hash,
  mpassword_hash = EXCLUDED.mpassword_hash,
  display_name   = EXCLUDED.display_name,
  pcode          = EXCLUDED.pcode,
  status         = 'active',
  updated_at     = NOW();
