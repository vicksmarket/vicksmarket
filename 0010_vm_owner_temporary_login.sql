-- Additive only: does not create/reset an owner or change permanent credentials.
-- Feature remains OFF until OWNER_TEMP_LOGIN_ENABLED=true in the server environment.
CREATE TABLE IF NOT EXISTS vm_owner_temporary_logins (
  request_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  slot_hash TEXT NOT NULL,
  slots_json TEXT NOT NULL CHECK(json_valid(slots_json)),
  status TEXT NOT NULL CHECK(status IN ('sending','active','used','failed','superseded')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL DEFAULT 0,
  claim_id TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS vm_owner_temporary_one_active
  ON vm_owner_temporary_logins(owner_id) WHERE status='active';
CREATE INDEX IF NOT EXISTS vm_owner_temporary_expiry ON vm_owner_temporary_logins(expires_at);
CREATE TABLE IF NOT EXISTS vm_owner_temporary_gate (
  id INTEGER PRIMARY KEY CHECK(id=1),
  request_id TEXT NOT NULL DEFAULT '',
  busy_until INTEGER NOT NULL DEFAULT 0,
  last_requested_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO vm_owner_temporary_gate(id) VALUES(1);
