-- Reports + blocks for user-generated content (Google Play UGC policy). Safe to run more than once.
-- The Worker also creates these automatically on first start (schema.js, SCHEMA_VERSION 4).
CREATE TABLE IF NOT EXISTS vm_reports (id TEXT PRIMARY KEY, reporter_key TEXT NOT NULL, reporter_id TEXT REFERENCES vm_accounts(id) ON DELETE SET NULL, target_type TEXT NOT NULL CHECK(target_type IN ('product','story','community','seller')), target_id TEXT NOT NULL, seller_id TEXT, reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed','dismissed','actioned')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(reporter_key, target_type, target_id));
CREATE INDEX IF NOT EXISTS vm_reports_status ON vm_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS vm_reports_target ON vm_reports(target_type, target_id, status);
CREATE TABLE IF NOT EXISTS vm_blocks (blocker_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE, blocked_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, PRIMARY KEY(blocker_id, blocked_id), CHECK(blocker_id <> blocked_id));
