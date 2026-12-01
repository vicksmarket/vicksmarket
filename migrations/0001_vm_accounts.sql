-- Apply to a PREVIEW D1 database first.
-- Does not import existing accounts or alter old tables.

CREATE TABLE IF NOT EXISTS vm_accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  pin_hash TEXT,
  pin_salt TEXT,
  role TEXT NOT NULL DEFAULT 'merchant'
    CHECK(role IN ('merchant','owner')),
  store_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL DEFAULT 0 CHECK(points >= 0),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS vm_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL
    REFERENCES vm_accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS vm_sessions_account
  ON vm_sessions(account_id);

CREATE INDEX IF NOT EXISTS vm_sessions_expiry
  ON vm_sessions(expires_at);

CREATE TABLE IF NOT EXISTS vm_merchant_state (
  account_id TEXT PRIMARY KEY
    REFERENCES vm_accounts(id) ON DELETE CASCADE,
  data TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(data)),
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS vm_rate_limits (
  key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS vm_rate_limits_expiry
  ON vm_rate_limits(reset_at);
