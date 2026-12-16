/* VICKS MARKET — schema.js
   1) Binding normalisation (DB for D1, vicks_storage for KV, optional MEDIA for R2) with clear diagnostics.
   2) Auto-migration: additive CREATE TABLE/INDEX IF NOT EXISTS, run once per isolate, versioned in vm_schema_meta.
      Never drops, renames or rewrites existing data. Missing nullable columns are added; nothing else is altered.
   3) Optional demo seed — ONLY when the store has no merchants and no publications. Set SEED_DEMO_DATA=false to disable.
   Set AUTO_MIGRATE=false to turn the automatic migration off. */

export const SCHEMA_VERSION = 4; // bump when you add or change a table below
export const DEMO_EMAIL = 'demo@seed.invalid';
const KV_MAX_BYTES = 25 * 1024 * 1024 - 1; // Workers KV value limit (25 MiB)

/* ---------------------------------------------------------------- bindings */
const DB_NAMES = ['DB', 'db', 'D1', 'vicks_market', 'VICKS_DB', 'vicks_db'];
const KV_NAMES = ['vicks_storage', 'VICKS_STORAGE', 'Vicks_Storage', 'KV', 'STORAGE'];
const isD1 = (x) => !!x && typeof x.prepare === 'function' && typeof x.batch === 'function';
const isKV = (x) => !!x && typeof x.get === 'function' && typeof x.put === 'function' && typeof x.getWithMetadata === 'function' && typeof x.prepare !== 'function';

function pick(env, names, test) {
  for (const n of names) if (test(env[n])) return [n, env[n]];
  return [null, null];
}
function foundByShape(env, test, exclude) {
  const hits = Object.keys(env).filter((k) => !exclude.includes(k) && test(env[k]));
  return hits.length === 1 ? [hits[0], env[hits[0]]] : [null, null];
}

/* R2-compatible adapter on top of a KV namespace so the existing media code keeps working unchanged. */
export function kvMedia(kv) {
  const k = (key) => 'media:' + key;
  return {
    kind: 'KV',
    maxBytes: KV_MAX_BYTES,
    async put(key, bytes, opts) {
      const size = bytes.byteLength ?? bytes.length ?? 0;
      if (size > KV_MAX_BYTES) throw new Error('KV_VALUE_TOO_LARGE');
      await kv.put(k(key), bytes, { metadata: { contentType: opts?.httpMetadata?.contentType || 'application/octet-stream', size } });
    },
    async get(key, opts) {
      const { value, metadata } = await kv.getWithMetadata(k(key), { type: 'arrayBuffer' });
      if (!value) return null;
      let body = value;
      const r = opts?.range;
      if (r && Number.isFinite(r.offset) && Number.isFinite(r.length)) body = value.slice(r.offset, r.offset + r.length);
      return { body, size: value.byteLength, httpMetadata: { contentType: metadata?.contentType || 'application/octet-stream' } };
    },
    async delete(key) { await kv.delete(k(key)); },
  };
}

/* Returns an env where DB / vicks_storage / MEDIA exist whenever a matching binding is present (even under another name). */
export function normalizeEnv(env) {
  if (!env || env.__vmNormalized) return env;
  let out = env, changed = false;
  if (!isD1(env.DB)) {
    let [, db] = pick(env, DB_NAMES, isD1);
    if (!db) [, db] = foundByShape(env, isD1, ['DB']);
    if (db) { out = { ...out, DB: db }; changed = true; }
  }
  let kv = isKV(env.vicks_storage) ? env.vicks_storage : null;
  if (!kv) {
    let [, found] = pick(env, KV_NAMES, isKV);
    if (!found) [, found] = foundByShape(env, isKV, ['vicks_storage']);
    if (found) { kv = found; out = { ...out, vicks_storage: found }; changed = true; }
  }
  if (!(out.MEDIA?.put && out.MEDIA?.get) && kv) { out = { ...out, MEDIA: kvMedia(kv) }; changed = true; }
  if (changed) { try { Object.defineProperty(out, '__vmNormalized', { value: true }); } catch { /* ignore */ } }
  return out;
}

const FIX = {
  DB: 'ربط قاعدة البيانات مفقود: لا يوجد Binding من نوع D1 باسم DB. افتح Cloudflare ← Workers & Pages ← vicksmarket ← Settings ← Bindings ← Add ← D1 database، واكتب Variable name = DB واختر قاعدة vicks_market، أو تأكد أن d1_databases في wrangler.jsonc يحتوي binding "DB"، ثم أعد النشر.',
  KV: 'ربط مساحة التخزين مفقود: لا يوجد KV Namespace باسم vicks_storage. افتح Cloudflare ← Workers & Pages ← vicksmarket ← Settings ← Bindings ← Add ← KV namespace واكتب Variable name = vicks_storage، أو فك التعليق عن kv_namespaces في wrangler.jsonc وضع الـ ID الخاص بالمساحة، ثم أعد النشر.',
};
export const DB_MISSING_MESSAGE = FIX.DB;
export const STORAGE_MISSING_MESSAGE = 'لا توجد مساحة لتخزين الملفات: اربط KV باسم vicks_storage (أو R2 باسم MEDIA) من Settings ← Bindings ثم أعد النشر؛ لم يتم رفع الملف.';

/* ---------------------------------------------------------------- schema */
// [table, [[column, definition], ...], [extra table constraints]]
const BASE = [
  ['vm_accounts', [['id', 'TEXT PRIMARY KEY'], ['email', 'TEXT'], ['password_hash', 'TEXT'], ['password_salt', 'TEXT'], ['pin_hash', 'TEXT'], ['pin_salt', 'TEXT'], ['role', "TEXT DEFAULT 'merchant'"], ['store_name', 'TEXT'], ['phone', 'TEXT'], ['country', 'TEXT'], ['points', 'INTEGER DEFAULT 0'], ['created_at', 'INTEGER']]],
  ['vm_sessions', [['token_hash', 'TEXT PRIMARY KEY'], ['account_id', 'TEXT'], ['expires_at', 'INTEGER']]],
  ['vm_rate_limits', [['key', 'TEXT PRIMARY KEY'], ['hits', 'INTEGER'], ['reset_at', 'INTEGER']]],
  ['vm_merchant_state', [['account_id', 'TEXT PRIMARY KEY'], ['data', "TEXT DEFAULT '{}'"], ['updated_at', 'INTEGER']]],
  ['vm_email_challenges', [['account_id', 'TEXT PRIMARY KEY'], ['challenge_id', 'TEXT'], ['code_hash', 'TEXT'], ['status', 'TEXT'], ['attempts', 'INTEGER DEFAULT 0'], ['expires_at', 'INTEGER'], ['updated_at', 'INTEGER'], ['claim_id', 'TEXT'], ['provider', 'TEXT']]],
  ['vm_email_verified', [['account_id', 'TEXT PRIMARY KEY'], ['verified_at', 'INTEGER']]],
  ['vm_owner_bootstrap', [['id', 'INTEGER PRIMARY KEY'], ['status', 'TEXT'], ['expires_at', 'INTEGER'], ['event_id', 'TEXT'], ['owner_id', 'TEXT'], ['slot_hash', 'TEXT'], ['slots_json', 'TEXT'], ['updated_at', 'INTEGER']]],
  ['vm_referral_codes', [['account_id', 'TEXT PRIMARY KEY'], ['code', 'TEXT UNIQUE'], ['created_at', 'INTEGER']]],
  ['vm_referral_links', [['invitee_id', 'TEXT PRIMARY KEY'], ['referrer_id', 'TEXT'], ['code', 'TEXT'], ['created_at', 'INTEGER']]],
  ['vm_referral_rewards', [['invitee_id', 'TEXT PRIMARY KEY'], ['beneficiary_id', 'TEXT'], ['points', 'INTEGER DEFAULT 25'], ['applied', 'INTEGER DEFAULT 0'], ['created_at', 'INTEGER']]],
  ['vm_community_entries', [['id', 'TEXT PRIMARY KEY'], ['account_id', 'TEXT'], ['kind', 'TEXT'], ['visibility', 'TEXT'], ['details', 'TEXT'], ['category', 'TEXT'], ['reference_note', 'TEXT'], ['status', "TEXT DEFAULT 'review'"], ['admin_reply', 'TEXT'], ['created_at', 'INTEGER'], ['updated_at', 'INTEGER'], ['request_id', 'TEXT']], ['UNIQUE(account_id, request_id)']],
  ['vm_community_replies', [['id', 'TEXT PRIMARY KEY'], ['entry_id', 'TEXT'], ['account_id', 'TEXT'], ['details', 'TEXT'], ['created_at', 'INTEGER'], ['request_id', 'TEXT']], ['UNIQUE(account_id, request_id)']],
  ['vm_community_reply_votes', [['reply_id', 'TEXT'], ['account_id', 'TEXT']], ['PRIMARY KEY(reply_id, account_id)']],
  ['vm_community_votes', [['entry_id', 'TEXT'], ['account_id', 'TEXT'], ['value', 'INTEGER']], ['PRIMARY KEY(entry_id, account_id)']],
  ['vm_community_media', [['id', 'TEXT PRIMARY KEY'], ['account_id', 'TEXT'], ['entry_id', 'TEXT'], ['object_key', 'TEXT'], ['content_type', 'TEXT'], ['bytes', 'INTEGER'], ['created_at', 'INTEGER']]],
  ['vm_community_media_jobs', [['object_key', 'TEXT PRIMARY KEY'], ['created_at', 'INTEGER'], ['attempts', 'INTEGER DEFAULT 0'], ['last_attempt_at', 'INTEGER']]],
];

const BASE_INDEXES = [
  'CREATE UNIQUE INDEX IF NOT EXISTS vm_accounts_email ON vm_accounts(email)',
  'CREATE INDEX IF NOT EXISTS vm_accounts_role ON vm_accounts(role)',
  'CREATE INDEX IF NOT EXISTS vm_sessions_account ON vm_sessions(account_id)',
  'CREATE INDEX IF NOT EXISTS vm_sessions_expiry ON vm_sessions(expires_at)',
  'CREATE INDEX IF NOT EXISTS vm_rate_limits_reset ON vm_rate_limits(reset_at)',
  'CREATE INDEX IF NOT EXISTS vm_referral_links_referrer ON vm_referral_links(referrer_id)',
  'CREATE INDEX IF NOT EXISTS vm_community_entries_feed ON vm_community_entries(kind, visibility, created_at)',
  'CREATE INDEX IF NOT EXISTS vm_community_entries_account ON vm_community_entries(account_id, created_at)',
  'CREATE INDEX IF NOT EXISTS vm_community_replies_entry ON vm_community_replies(entry_id, created_at)',
  'CREATE INDEX IF NOT EXISTS vm_community_media_entry ON vm_community_media(entry_id)',
  'CREATE INDEX IF NOT EXISTS vm_community_media_account ON vm_community_media(account_id)',
];

// Verbatim from 0010 / 0011 (already applied to production; kept so new environments get them too).
const MIGRATED = [
  `CREATE TABLE IF NOT EXISTS vm_publications (id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK(kind IN ('product','story')), mall_id TEXT, data TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(data)), revision INTEGER NOT NULL DEFAULT 1, deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS vm_media (id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE, object_key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, content_type TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes >= 0), created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS vm_publication_assets (publication_id TEXT NOT NULL REFERENCES vm_publications(id) ON DELETE CASCADE, media_id TEXT NOT NULL REFERENCES vm_media(id) ON DELETE CASCADE, PRIMARY KEY(publication_id, media_id))`,
  `CREATE TABLE IF NOT EXISTS vm_publish_operations (account_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE, request_id TEXT NOT NULL, publication_id TEXT NOT NULL, fingerprint TEXT NOT NULL, cost INTEGER NOT NULL DEFAULT 0, applied INTEGER NOT NULL DEFAULT 0 CHECK(applied IN (0,1)), created_at INTEGER NOT NULL, PRIMARY KEY(account_id, request_id))`,
  `CREATE TABLE IF NOT EXISTS vm_product_ratings (product_id TEXT NOT NULL REFERENCES vm_publications(id) ON DELETE CASCADE, account_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE, stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5), updated_at INTEGER NOT NULL, PRIMARY KEY(product_id, account_id))`,
  `CREATE TABLE IF NOT EXISTS vm_google_identities (subject TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS vm_google_oauth (state_hash TEXT PRIMARY KEY, nonce TEXT NOT NULL, verifier TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS vm_account_deletions (account_id TEXT PRIMARY KEY REFERENCES vm_accounts(id) ON DELETE CASCADE, request_id TEXT NOT NULL, requested_at INTEGER NOT NULL, due_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', policy_version TEXT NOT NULL, accepted_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS vm_deletion_reauth (session_hash TEXT NOT NULL, account_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS vm_deletion_media_jobs (object_key TEXT PRIMARY KEY, created_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, last_attempt_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS vm_deletion_maintenance (id INTEGER PRIMARY KEY CHECK(id = 1), last_success_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS vm_facebook_identities (subject TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS vm_facebook_oauth (state_hash TEXT PRIMARY KEY, nonce TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS vm_recovery_challenges (account_id TEXT PRIMARY KEY REFERENCES vm_accounts(id) ON DELETE CASCADE, code_hash TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS vm_owner_temporary_logins (request_id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, pin_hash TEXT NOT NULL, pin_salt TEXT NOT NULL, slot_hash TEXT NOT NULL, slots_json TEXT NOT NULL CHECK(json_valid(slots_json)), status TEXT NOT NULL CHECK(status IN ('sending','active','used','failed','superseded')), created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL DEFAULT 0, claim_id TEXT)`,
  `CREATE TABLE IF NOT EXISTS vm_owner_temporary_gate (id INTEGER PRIMARY KEY CHECK(id=1), request_id TEXT NOT NULL DEFAULT '', busy_until INTEGER NOT NULL DEFAULT 0, last_requested_at INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS vm_reports (id TEXT PRIMARY KEY, reporter_key TEXT NOT NULL, reporter_id TEXT REFERENCES vm_accounts(id) ON DELETE SET NULL, target_type TEXT NOT NULL CHECK(target_type IN ('product','story','community','seller')), target_id TEXT NOT NULL, seller_id TEXT, reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed','dismissed','actioned')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(reporter_key, target_type, target_id))`,
  `CREATE TABLE IF NOT EXISTS vm_blocks (blocker_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE, blocked_id TEXT NOT NULL REFERENCES vm_accounts(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, PRIMARY KEY(blocker_id, blocked_id), CHECK(blocker_id <> blocked_id))`,
];
const MIGRATED_INDEXES = [
  'CREATE INDEX IF NOT EXISTS vm_publications_account ON vm_publications(account_id, deleted, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS vm_publications_feed ON vm_publications(kind, deleted, expires_at, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS vm_media_account ON vm_media(account_id)',
  'CREATE INDEX IF NOT EXISTS vm_publication_assets_media ON vm_publication_assets(media_id)',
  'CREATE INDEX IF NOT EXISTS vm_google_identities_account ON vm_google_identities(account_id)',
  'CREATE INDEX IF NOT EXISTS vm_google_oauth_expiry ON vm_google_oauth(expires_at)',
  'CREATE INDEX IF NOT EXISTS vm_account_deletions_due ON vm_account_deletions(status, due_at)',
  'CREATE INDEX IF NOT EXISTS vm_deletion_reauth_lookup ON vm_deletion_reauth(session_hash, account_id, expires_at)',
  'CREATE INDEX IF NOT EXISTS vm_facebook_identities_account ON vm_facebook_identities(account_id)',
  'CREATE INDEX IF NOT EXISTS vm_facebook_oauth_expiry ON vm_facebook_oauth(expires_at)',
  'CREATE INDEX IF NOT EXISTS vm_recovery_challenges_expiry ON vm_recovery_challenges(expires_at)',
  `CREATE UNIQUE INDEX IF NOT EXISTS vm_owner_temporary_one_active ON vm_owner_temporary_logins(owner_id) WHERE status='active'`,
  'CREATE INDEX IF NOT EXISTS vm_owner_temporary_expiry ON vm_owner_temporary_logins(expires_at)',
  'CREATE INDEX IF NOT EXISTS vm_reports_status ON vm_reports(status, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS vm_reports_target ON vm_reports(target_type, target_id, status)',
];

const baseCreate = ([name, cols, extra = []]) => `CREATE TABLE IF NOT EXISTS ${name} (${cols.map(([c, d]) => `${c} ${d}`).concat(extra).join(', ')})`;
export const TABLE_NAMES = [...BASE.map((t) => t[0]), 'vm_schema_meta', ...MIGRATED.map((s) => s.match(/EXISTS (\w+)/)[1])];

/* ---------------------------------------------------------------- state + runner */
let running = null;
const state = { version: null, applied: false, error: null, skipped: [], repaired: [], seeded: null, demoRemoved: false };
export function schemaState() { return { ...state, target: SCHEMA_VERSION }; }

async function repairColumns(env) {
  for (const [name, cols] of BASE) {
    const have = new Set(((await env.DB.prepare(`PRAGMA table_info(${name})`).all()).results || []).map((r) => r.name));
    if (!have.size) continue;
    for (const [col, def] of cols) {
      if (have.has(col)) continue;
      if (/PRIMARY KEY|UNIQUE|NOT NULL(?!.*DEFAULT)/i.test(def)) { state.skipped.push(`${name}.${col}`); continue; }
      try { await env.DB.prepare(`ALTER TABLE ${name} ADD COLUMN ${col} ${def}`).run(); state.repaired.push(`${name}.${col}`); }
      catch { state.skipped.push(`${name}.${col}`); }
    }
  }
}

async function migrate(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS vm_schema_meta (key TEXT PRIMARY KEY, value TEXT)').run();
  const row = await env.DB.prepare("SELECT value FROM vm_schema_meta WHERE key='schema_version'").first();
  const current = Number(row?.value || 0);
  state.version = current;
  if (current < SCHEMA_VERSION) {
    // Tables first (accounts before everything that references it), then indexes one by one: an index that cannot be
    // built on legacy data is skipped and reported instead of blocking start-up.
    await env.DB.batch([...BASE.map(baseCreate), ...MIGRATED].map((s) => env.DB.prepare(s)));
    await env.DB.prepare('INSERT OR IGNORE INTO vm_owner_temporary_gate(id) VALUES(1)').run();
    await repairColumns(env);
    for (const sql of [...BASE_INDEXES, ...MIGRATED_INDEXES]) {
      try { await env.DB.prepare(sql).run(); } catch { state.skipped.push(sql.match(/INDEX IF NOT EXISTS (\w+)/)[1]); }
    }
    await env.DB.prepare("INSERT INTO vm_schema_meta(key,value) VALUES('schema_version',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(String(SCHEMA_VERSION)).run();
    state.version = SCHEMA_VERSION; state.applied = true;
  }
  await seedDemo(env);
  await removeDemoIfRealContent(env);
}

/* Idempotent and memoised per isolate. Throws a plain Error (code in .code) when D1 is unusable. */
export function ensureSchema(env) {
  if (env.AUTO_MIGRATE === 'false') return Promise.resolve({ ok: true, disabled: true });
  if (!env.DB || typeof env.DB.prepare !== 'function') { const e = new Error(DB_MISSING_MESSAGE); e.code = 'DB_MISSING'; return Promise.reject(e); }
  if (!running) {
    running = migrate(env).then(() => { state.error = null; return { ok: true, ...schemaState() }; })
      .catch((err) => { running = null; state.error = String(err?.message || err).slice(0, 200); err.code = err.code || 'SCHEMA_INIT_FAILED'; throw err; });
  }
  return running;
}
export function resetSchemaCache() { running = null; Object.assign(state, { version: null, applied: false, error: null, skipped: [], repaired: [], seeded: null, demoRemoved: false }); }

/* ---------------------------------------------------------------- demo data (only when the store is empty) */
const DEMO_ACCOUNT = 'de' + '0'.repeat(28) + '01';
const DEMO_PRODUCTS = [
  ['سماعة بلوتوث لاسلكية (عينة تجريبية)', 'إلكترونيات', 'deals-shelf', 450, 20, 'new', 'صوت نقي وبطارية تدوم طويلًا. هذا منتج تجريبي يظهر فقط حتى يضيف التجار منتجاتهم.'],
  ['ساعة ذكية رياضية (عينة تجريبية)', 'إلكترونيات', 'mall-of-egypt', 1800, 0, 'new', 'تتبّع النشاط ومعدل النبض. منتج تجريبي.'],
  ['عطر رجالي فاخر (عينة تجريبية)', 'عطور وتجميل', 'cfc', 950, 15, 'new', 'رائحة منعشة تدوم. منتج تجريبي.'],
  ['طقم أواني طهي (عينة تجريبية)', 'منزل ومطبخ', 'city-stars', 1200, 10, 'new', 'ستانلس ستيل مقاوم للالتصاق. منتج تجريبي.'],
  ['شنطة ظهر عملية (عينة تجريبية)', 'ملابس وأزياء', 'mall-of-arabia', 320, 0, 'new', 'خفيفة ومتينة وبجيوب متعددة. منتج تجريبي.'],
  ['كاميرا مستعملة بحالة جيدة (عينة تجريبية)', 'إلكترونيات', 'used-shelf', 2600, 0, 'used', 'مستعملة بحالة ممتازة. منتج تجريبي.'],
];
const demoId = (n) => 'de' + '0'.repeat(28) + n.toString(16).padStart(2, '0');

export async function seedDemo(env) {
  if (env.SEED_DEMO_DATA === 'false') return (state.seeded = { seeded: false, reason: 'disabled' });
  const pubs = await env.DB.prepare('SELECT COUNT(*) AS n FROM vm_publications').first();
  const merchants = await env.DB.prepare("SELECT COUNT(*) AS n FROM vm_accounts WHERE role='merchant'").first();
  if (Number(pubs?.n) > 0 || Number(merchants?.n) > 0) return (state.seeded = { seeded: false, reason: 'not-empty' });
  const now = Date.now(), db = env.DB;
  const stmts = [
    // password_hash is not a valid hash, so nobody can ever log in to this account.
    db.prepare("INSERT OR IGNORE INTO vm_accounts(id,email,password_hash,password_salt,role,store_name,phone,country,points,created_at) VALUES(?,?,'!seed-only','','merchant','متجر تجريبي','', 'EG',0,?)").bind(DEMO_ACCOUNT, DEMO_EMAIL, now),
    db.prepare("INSERT OR IGNORE INTO vm_merchant_state(account_id,data,updated_at) VALUES(?,?,?)").bind(DEMO_ACCOUNT, JSON.stringify({ profile: { city: 'القاهرة' } }), now),
  ];
  DEMO_PRODUCTS.forEach(([title, category, mall, original, discount, condition, caption], i) => {
    const price = Math.max(1, Math.round(original * (100 - discount))) / 100;
    const data = { caption, title, discountPercent: discount, originalPrice: original, price: discount ? price : original, currency: 'EGP', category, imageIds: [], brand: '', material: '', color: '', size: '', sku: '', delivery: '', city: 'القاهرة', condition, stock: 5, demo: true };
    stmts.push(db.prepare("INSERT OR IGNORE INTO vm_publications(id,account_id,kind,mall_id,data,created_at,updated_at,expires_at) VALUES(?,?,'product',?,?,?,?,NULL)").bind(demoId(i + 1), DEMO_ACCOUNT, mall, JSON.stringify(data), now - i * 60000, now - i * 60000));
  });
  await db.batch(stmts);
  return (state.seeded = { seeded: true, products: DEMO_PRODUCTS.length });
}

/* The sample products disappear automatically as soon as a real merchant publishes something. */
export async function removeDemoIfRealContent(env) {
  const demo = await env.DB.prepare('SELECT id FROM vm_accounts WHERE email=?').bind(DEMO_EMAIL).first();
  if (!demo) return;
  const real = await env.DB.prepare('SELECT COUNT(*) AS n FROM vm_publications WHERE account_id<>?').bind(DEMO_ACCOUNT).first();
  if (!(Number(real?.n) > 0)) return;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM vm_publications WHERE account_id=?').bind(DEMO_ACCOUNT),
    env.DB.prepare('DELETE FROM vm_merchant_state WHERE account_id=?').bind(DEMO_ACCOUNT),
    env.DB.prepare('DELETE FROM vm_accounts WHERE id=? AND email=?').bind(DEMO_ACCOUNT, DEMO_EMAIL),
  ]);
  state.demoRemoved = true;
}

/* ---------------------------------------------------------------- diagnostics */
export async function bindingStatus(env, deep = false) {
  const hints = [];
  const names = Object.keys(env || {}).filter((k) => !k.startsWith('__'));
  const out = { ok: true, bindings: {}, hints };

  // D1 → DB
  if (!env.DB || typeof env.DB.prepare !== 'function') {
    out.ok = false;
    out.bindings.DB = { ok: false, code: 'DB_MISSING', message: DB_MISSING_MESSAGE };
    const other = names.filter((k) => isD1(env[k]));
    if (other.length) hints.push(`يوجد ربط D1 باسم "${other.join('، ')}" لكن الاسم المطلوب DB.`);
  } else {
    try {
      await env.DB.prepare('SELECT 1 AS ok').first();
      const present = new Set(((await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results || []).map((r) => r.name));
      const missing = TABLE_NAMES.filter((t) => !present.has(t));
      out.bindings.DB = { ok: true, tables: present.size, missingTables: missing, schema: schemaState() };
      if (missing.length) { out.ok = false; out.bindings.DB.message = 'بعض الجداول غير موجودة بعد؛ ستُنشأ تلقائيًا عند أول طلب API إذا كان AUTO_MIGRATE غير false.'; }
      if (state.error) { out.ok = false; out.bindings.DB.code = 'SCHEMA_INIT_FAILED'; out.bindings.DB.message = 'فشلت التهيئة التلقائية للجداول؛ راجع Logs في Cloudflare.'; }
    } catch (e) {
      out.ok = false;
      out.bindings.DB = { ok: false, code: 'DB_QUERY_FAILED', message: 'تم العثور على ربط DB لكن الاستعلام فشل؛ تأكد أن القاعدة المربوطة هي vicks_market وأن لديها صلاحية.' };
    }
  }

  // KV → vicks_storage
  if (!isKV(env.vicks_storage)) {
    out.bindings.vicks_storage = { ok: false, code: 'KV_MISSING', message: FIX.KV };
    const other = names.filter((k) => k !== 'vicks_storage' && isKV(env[k]));
    if (other.length) hints.push(`يوجد ربط KV باسم "${other.join('، ')}" لكن الاسم المطلوب vicks_storage.`);
  } else {
    const kvState = { ok: true };
    if (deep) {
      const key = '__health:' + Date.now();
      try { await env.vicks_storage.put(key, 'ok', { expirationTtl: 60 }); kvState.readWrite = (await env.vicks_storage.get(key)) === 'ok'; await env.vicks_storage.delete(key); if (!kvState.readWrite) { kvState.ok = false; kvState.code = 'KV_READ_FAILED'; } }
      catch { kvState.ok = false; kvState.code = 'KV_RW_FAILED'; kvState.message = 'ربط KV موجود لكن القراءة/الكتابة فشلت (قد يكون حد الاستخدام اليومي انتهى).'; }
    }
    out.bindings.vicks_storage = kvState;
  }

  // Media: R2 (MEDIA) or KV adapter
  const media = env.MEDIA;
  out.mediaStorage = media?.put && media?.get ? (media.kind === 'KV' ? 'KV (vicks_storage)' : 'R2 (MEDIA)') : null;
  out.bindings.MEDIA = media?.put && media?.get ? { ok: true, via: media.kind === 'KV' ? 'vicks_storage' : 'MEDIA', maxBytes: media.maxBytes || null } : { ok: false, code: 'MEDIA_MISSING', message: STORAGE_MISSING_MESSAGE.replace('؛ لم يتم رفع الملف.', '.') };
  if (!out.mediaStorage) out.ok = false;

  out.bindings.AI = env.AI?.run ? { ok: true } : { ok: false, code: 'AI_MISSING', message: 'ربط Workers AI باسم AI مفقود؛ المساعد الذكي لن يعمل حتى تضيفه من Settings ← Bindings ← Workers AI.' };
  return out;
}
