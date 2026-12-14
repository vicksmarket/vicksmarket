import { DatabaseSync } from 'node:sqlite';
import { ensureSchema, resetSchemaCache, normalizeEnv, bindingStatus, kvMedia, TABLE_NAMES, SCHEMA_VERSION, DEMO_EMAIL, DB_MISSING_MESSAGE } from './schema.js';
import worker, { handleApi } from './worker.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra); } };

function d1(db) {
  const prep = (sql) => {
    let args = [];
    const o = {
      bind(...a) { args = a; return o; },
      async first() { return db.prepare(sql).get(...args) ?? null; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      async run() { db.prepare(sql).run(...args); return { success: true }; },
      _run() { const st = db.prepare(sql); return /^\s*(SELECT|PRAGMA)/i.test(sql) ? st.all(...args) : st.run(...args); },
    };
    return o;
  };
  return { prepare: prep, async batch(list) { db.exec('BEGIN'); try { for (const s of list) s._run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } return []; } };
}
function kv() {
  const m = new Map();
  const buf = (v) => typeof v === 'string' ? new TextEncoder().encode(v).buffer : (v instanceof ArrayBuffer ? v : v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
  return {
    m,
    async put(k, v, o) { m.set(k, { v: buf(v), meta: o?.metadata }); },
    async get(k, t) { const e = m.get(k); if (!e) return null; return (!t || t === 'text') ? new TextDecoder().decode(e.v) : e.v; },
    async getWithMetadata(k, t) { const e = m.get(k); return e ? { value: e.v, metadata: e.meta } : { value: null, metadata: null }; },
    async delete(k) { m.delete(k); },
    async list() { return { keys: [...m.keys()].map((name) => ({ name })) }; },
  };
}
const fresh = () => { const sql = new DatabaseSync(':memory:'); return { sql, DB: d1(sql) }; };
const count = (sql, t) => sql.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
const tables = (sql) => sql.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);

// 1) empty DB -> full schema, version row, demo seed
{
  const { sql, DB } = fresh(); resetSchemaCache();
  await ensureSchema({ DB });
  const have = tables(sql);
  ok('all required tables created', TABLE_NAMES.every((t) => have.includes(t)), JSON.stringify(TABLE_NAMES.filter((t) => !have.includes(t))));
  ok('schema version recorded', sql.prepare("SELECT value FROM vm_schema_meta WHERE key='schema_version'").get().value === String(SCHEMA_VERSION));
  ok('owner bootstrap NOT auto-armed', count(sql, 'vm_owner_bootstrap') === 0);
  ok('no owner account created', count(sql, "vm_accounts WHERE role='owner'") === 0);
  ok('demo products seeded when empty', count(sql, 'vm_publications') === 6);
  ok('demo account cannot log in', sql.prepare('SELECT password_hash h FROM vm_accounts WHERE email=?').get(DEMO_EMAIL).h === '!seed-only');
  ok('demo products carry demo flag', JSON.parse(sql.prepare('SELECT data FROM vm_publications LIMIT 1').get().data).demo === true);

  // 2) idempotent + data preserved
  sql.prepare("INSERT INTO vm_rate_limits(key,hits,reset_at) VALUES('k',1,9)").run();
  resetSchemaCache(); await ensureSchema({ DB });
  ok('re-run keeps data', count(sql, 'vm_rate_limits') === 1);
  ok('re-run does not duplicate demo', count(sql, 'vm_publications') === 6);

  // catalog works end-to-end on a brand-new database
  const env = { DB, PUBLIC_PUBLISHING_ENABLED: 'true', ASSETS: { fetch: () => new Response('x') } };
  resetSchemaCache();
  const r = await handleApi(new Request('https://x.test/api/catalog?kind=product'), env);
  const body = await r.json();
  ok('catalog serves demo products', r.status === 200 && body.items?.length === 6, JSON.stringify(body).slice(0, 160));
  ok('demo product shape (price/discount)', body.items.some((p) => p.discountPercent === 20 && p.price === 360 && p.originalPrice === 450));

  // 5) demo disappears once a real merchant publishes
  sql.prepare("INSERT INTO vm_accounts(id,email,password_hash,password_salt,role,store_name,created_at) VALUES('a1','real@x.io','h','s','merchant','Real',1)").run();
  sql.prepare("INSERT INTO vm_publications(id,account_id,kind,mall_id,data,created_at,updated_at) VALUES('p1','a1','product','deals-shelf','{}',1,1)").run();
  resetSchemaCache(); await ensureSchema({ DB });
  ok('demo removed after real publication', count(sql, 'vm_publications') === 1 && count(sql, `vm_accounts WHERE email='${DEMO_EMAIL}'`) === 0);
  ok('real data untouched', count(sql, "vm_accounts WHERE id='a1'") === 1);
  resetSchemaCache(); await ensureSchema({ DB });
  ok('demo is not re-seeded afterwards', count(sql, 'vm_publications') === 1);
}

// 3) legacy DB: existing merchant -> no seed; missing nullable columns repaired; existing rows kept
{
  const { sql, DB } = fresh(); resetSchemaCache();
  sql.exec("CREATE TABLE vm_accounts(id TEXT PRIMARY KEY,email TEXT,password_hash TEXT,password_salt TEXT,role TEXT)");
  sql.prepare("INSERT INTO vm_accounts VALUES('m1','m@x.io','h','s','merchant')").run();
  await ensureSchema({ DB });
  const cols = sql.prepare('PRAGMA table_info(vm_accounts)').all().map((c) => c.name);
  ok('legacy columns repaired', ['store_name', 'phone', 'country', 'points', 'created_at', 'pin_hash'].every((c) => cols.includes(c)), cols.join());
  ok('legacy rows preserved', count(sql, 'vm_accounts') === 1);
  ok('no demo seed when merchants exist', count(sql, 'vm_publications') === 0);
}

// 6) switches
{
  const { sql, DB } = fresh(); resetSchemaCache();
  await ensureSchema({ DB, SEED_DEMO_DATA: 'false' });
  ok('SEED_DEMO_DATA=false disables seed', count(sql, 'vm_publications') === 0);
  const f2 = fresh(); resetSchemaCache();
  const r = await ensureSchema({ DB: f2.DB, AUTO_MIGRATE: 'false' });
  ok('AUTO_MIGRATE=false does nothing', r.disabled === true && !tables(f2.sql).includes('vm_accounts'));
}

// 7) clear errors when bindings are missing
{
  resetSchemaCache();
  const r = await worker.fetch(new Request('https://x.test/api/catalog?kind=product'), { PUBLIC_PUBLISHING_ENABLED: 'true' }, {});
  const b = await r.json();
  ok('missing DB -> specific 503 message', r.status === 503 && b.error === DB_MISSING_MESSAGE && /DB/.test(b.error) && /vicks_market/.test(b.error), JSON.stringify(b));
  const s = await handleApi(new Request('https://x.test/api/system/status'), {});
  const sb = await s.json();
  ok('status reports DB_MISSING + KV_MISSING', s.status === 503 && sb.bindings.DB.code === 'DB_MISSING' && sb.bindings.vicks_storage.code === 'KV_MISSING' && /vicks_storage/.test(sb.bindings.vicks_storage.message), JSON.stringify(sb).slice(0, 200));
  const { DB } = fresh(); resetSchemaCache();
  const s2 = await handleApi(new Request('https://x.test/api/system/status'), { DB });
  const b2 = await s2.json();
  ok('DB ok but KV missing -> 503 with KV hint', s2.status === 503 && b2.bindings.DB.ok === true && b2.bindings.vicks_storage.code === 'KV_MISSING' && b2.mediaStorage === null);
  ok('status never leaks secrets', !/(SECRET|TOKEN|KEY)=|sk_|Bearer/i.test(JSON.stringify(b2)));
}

// 8) name mismatches are tolerated + KV acts as media storage
{
  const { DB } = fresh(); const K = kv(); resetSchemaCache();
  const e = normalizeEnv({ vicks_market: DB, VICKS_STORAGE: K });
  ok('D1 under another name aliased to DB', e.DB === DB);
  ok('KV under another name aliased to vicks_storage', e.vicks_storage === K);
  ok('KV exposed as MEDIA fallback', typeof e.MEDIA?.put === 'function' && e.MEDIA.kind === 'KV');

  const env = { DB, vicks_storage: K, PUBLIC_PUBLISHING_ENABLED: 'true' };
  const s = await handleApi(new Request('https://x.test/api/system/status?deep=1'), env);
  const sb = await s.json();
  ok('full status ok with D1 + KV', s.status === 200 && sb.ok === true && sb.bindings.vicks_storage.readWrite === true && sb.mediaStorage === 'KV (vicks_storage)', JSON.stringify(sb).slice(0, 300));

  const cfg = await (await handleApi(new Request('https://x.test/api/publishing/config'), env)).json();
  ok('publishing ready via KV, limits clamped to 25 MiB', cfg.enabled === true && cfg.mediaReady === true && cfg.limits.video < 40 * 1024 * 1024 && cfg.limits.image === 8 * 1024 * 1024, JSON.stringify(cfg).slice(0, 200));

  const media = kvMedia(K);
  await media.put('a/b.png', new Uint8Array([1, 2, 3, 4, 5]), { httpMetadata: { contentType: 'image/png' } });
  const g = await media.get('a/b.png');
  ok('KV media put/get roundtrip', new Uint8Array(g.body).join() === '1,2,3,4,5' && g.httpMetadata.contentType === 'image/png');
  const part = await media.get('a/b.png', { range: { offset: 1, length: 2 } });
  ok('KV media range read', new Uint8Array(part.body).join() === '2,3');
  ok('KV media missing key -> null', (await media.get('nope')) === null);
  await media.delete('a/b.png');
  ok('KV media delete', (await media.get('a/b.png')) === null);
  let big = false; try { await media.put('big', { byteLength: 30 * 1024 * 1024 }); } catch { big = true; }
  ok('KV media rejects values over 25 MiB', big);

  // a real R2 binding always wins over the KV fallback
  const r2 = { put() {}, get() {}, delete() {}, head() {}, list() {} };
  ok('R2 (MEDIA) takes priority over KV', normalizeEnv({ DB, vicks_storage: K, MEDIA: r2 }).MEDIA === r2);
}

// 9) status hint when the KV name differs and cannot be guessed
{
  const { DB } = fresh(); resetSchemaCache();
  const k1 = kv(), k2 = kv();
  const s = await bindingStatus(normalizeEnv({ DB, cache_kv: k1, other_kv: k2 }), false);
  ok('ambiguous KV names -> hint with the wrong names', s.bindings.vicks_storage.code === 'KV_MISSING' && s.hints.some((h) => /cache_kv/.test(h) && /vicks_storage/.test(h)), JSON.stringify(s.hints));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
