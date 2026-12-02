CREATE TABLE IF NOT EXISTS vm_owner_bootstrap (
  id INTEGER PRIMARY KEY CHECK(id=1),
  status TEXT NOT NULL DEFAULT 'disabled'
    CHECK(status IN ('disabled','armed','sending','ready','failed')),
  expires_at INTEGER NOT NULL DEFAULT 0,
  event_id TEXT,
  owner_id TEXT REFERENCES vm_accounts(id),
  slot_hash TEXT,
  slots_json TEXT
    CHECK(slots_json IS NULL OR json_valid(slots_json)),
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO vm_owner_bootstrap
  (id,status,expires_at,updated_at)
VALUES (
  1,
  'disabled',
  0,
  CAST(strftime('%s','now') AS INTEGER)*1000
);
