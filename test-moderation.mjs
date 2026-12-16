import { DatabaseSync } from 'node:sqlite';
import worker, { digest } from './worker.js';
import { resetSchemaCache } from './schema.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra); } };

function d1(db) {
  const prep = (sql) => {
    let args = [];
    const o = {
      bind(...a) { args = a; return o; },
      async first() { return db.prepare(sql).get(...args) ?? null; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes) } }; },
      _run() { const st = db.prepare(sql); return /^\s*(SELECT|PRAGMA)/i.test(sql) ? st.all(...args) : st.run(...args); },
    };
    return o;
  };
  return { prepare: prep, async batch(list) { db.exec('BEGIN'); try { for (const s of list) s._run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } return []; } };
}

const sql = new DatabaseSync(':memory:'); resetSchemaCache();
const env = { DB: d1(sql), SEED_DEMO_DATA: 'false', PUBLIC_PUBLISHING_ENABLED: 'true', ASSETS: { fetch: () => new Response('x') } };
await worker.fetch(new Request('https://x.test/api/health'), env, {}); // triggers auto-migration

const A = 'a'.repeat(32), B = 'b'.repeat(32), O = 'c'.repeat(32), P = 'd1'.repeat(16), S = 'd2'.repeat(16), E = 'e1'.repeat(16), F = 'e2'.repeat(16);
const acc = (id, email, role, name) => sql.prepare('INSERT INTO vm_accounts(id,email,password_hash,password_salt,role,store_name,created_at,points) VALUES(?,?,?,?,?,?,1,0)').run(id, email, 'h', 's', role, name);
acc(A, 'a@x.io', 'merchant', 'متجر أ'); acc(B, 'b@x.io', 'merchant', 'متجر ب'); acc(O, 'o@x.io', 'owner', 'المالك');
const pub = (id, kind, title) => sql.prepare("INSERT INTO vm_publications(id,account_id,kind,mall_id,data,created_at,updated_at) VALUES(?,?,?,?,?,1,1)").run(id, A, kind, 'deals-shelf', JSON.stringify({ title, caption: 'x', price: 10, currency: 'EGP', category: 'أخرى', imageIds: [], stock: 1 }));
pub(P, 'product', 'منتج مبلغ عنه'); pub(S, 'story', 'قصة');
const ent = (id, vis) => sql.prepare("INSERT INTO vm_community_entries(id,account_id,kind,visibility,details,status,created_at,updated_at,request_id) VALUES(?,?,?,?,?,'review',1,1,?)").run(id, A, 'complaint', vis, 'تفاصيل الشكوى هنا', id);
ent(E, 'public'); ent(F, 'private');
const tokB = 'ab'.repeat(32), tokO = 'cd'.repeat(32), tokA = 'ef'.repeat(32);
for (const [t, id] of [[tokB, B], [tokO, O], [tokA, A]]) sql.prepare('INSERT INTO vm_sessions VALUES(?,?,?)').run(await digest(t), id, 9999999999999);

let ipN = 0;
const call = async (method, path, { json, tok, ip } = {}) => {
  const headers = { 'cf-connecting-ip': ip || `10.0.${Math.floor(++ipN / 250)}.${ipN % 250}` };
  if (tok) headers.cookie = '__Host-vm_session=' + tok;
  if (json !== undefined) headers['content-type'] = 'application/json';
  const r = await worker.fetch(new Request('https://x.test' + path, { method, headers, body: json !== undefined ? JSON.stringify(json) : undefined }), env, {});
  let b = null; try { b = await r.json(); } catch { /* empty */ }
  return { s: r.status, b };
};
const count = (q, ...a) => sql.prepare(q).get(...a).n;

// ---- reporting
let r = await call('POST', '/api/reports', { json: { targetType: 'product', targetId: P, reason: 'fraud' }, ip: '1.1.1.1' });
ok('anonymous visitor can report a product', r.s === 200 && r.b.ok && r.b.duplicate === false, JSON.stringify(r));
ok('report stores seller + no reporter account', sql.prepare('SELECT seller_id s, reporter_id r, status st FROM vm_reports').get().s === A && sql.prepare('SELECT reporter_id r FROM vm_reports').get().r === null);
r = await call('POST', '/api/reports', { json: { targetType: 'product', targetId: P, reason: 'fraud' }, ip: '1.1.1.1' });
ok('same visitor reporting twice is a duplicate, not a new row', r.s === 200 && r.b.duplicate === true && count('SELECT COUNT(*) n FROM vm_reports') === 1, JSON.stringify(r));
r = await call('POST', '/api/reports', { json: { targetType: 'product', targetId: P, reason: 'nope' } });
ok('invalid reason -> 400', r.s === 400);
r = await call('POST', '/api/reports', { json: { targetType: 'video', targetId: P, reason: 'spam' } });
ok('invalid target type -> 400', r.s === 400);
r = await call('POST', '/api/reports', { json: { targetType: 'product', targetId: 'f'.repeat(32), reason: 'spam' } });
ok('unknown target -> 404', r.s === 404);
r = await call('POST', '/api/reports', { json: { targetType: 'product', targetId: P, reason: 'other', details: '' } });
ok('"other" needs details', r.s === 400);
r = await call('POST', '/api/reports', { json: { targetType: 'story', targetId: S, reason: 'inappropriate' }, tok: tokB });
ok('signed-in user reports a story', r.s === 200 && sql.prepare("SELECT reporter_id r FROM vm_reports WHERE target_type='story'").get().r === B, JSON.stringify(r));
r = await call('POST', '/api/reports', { json: { targetType: 'product', targetId: P, reason: 'spam' }, tok: tokA });
ok('seller cannot report own content', r.s === 400);
r = await call('POST', '/api/reports', { json: { targetType: 'community', targetId: F, reason: 'spam' }, tok: tokB });
ok('private community entry cannot be reported', r.s === 404);
r = await call('POST', '/api/reports', { json: { targetType: 'community', targetId: E, reason: 'spam', details: 'إعلان مزعج' }, tok: tokB });
ok('public community entry can be reported', r.s === 200);
r = await call('POST', '/api/reports', { json: { targetType: 'seller', targetId: A, reason: 'fraud' }, tok: tokB });
ok('seller account can be reported', r.s === 200);
r = await call('POST', '/api/reports', { json: { targetType: 'seller', targetId: O, reason: 'fraud' }, tok: tokB });
ok('owner account cannot be reported', r.s === 404);
let last; for (let i = 0; i < 9; i++) last = await call('POST', '/api/reports', { json: { targetType: 'product', targetId: P, reason: 'spam' }, ip: '2.2.2.2' });
ok('anonymous reporting is rate limited (429)', last.s === 429, JSON.stringify(last));

// ---- blocking
r = await call('GET', '/api/blocks');
ok('block list needs login', r.s === 401);
r = await call('POST', '/api/blocks', { json: { sellerId: A, blocked: true }, tok: tokB });
ok('user blocks a seller', r.s === 200 && count('SELECT COUNT(*) n FROM vm_blocks') === 1);
r = await call('GET', '/api/blocks', { tok: tokB });
ok('block list returns the seller with name', r.b.blocked.length === 1 && r.b.blocked[0].id === A && r.b.blocked[0].name === 'متجر أ', JSON.stringify(r));
r = await call('POST', '/api/blocks', { json: { sellerId: B, blocked: true }, tok: tokB });
ok('cannot block yourself', r.s === 400);
r = await call('POST', '/api/blocks', { json: { sellerId: O, blocked: true }, tok: tokB });
ok('cannot block the owner account', r.s === 404);
r = await call('POST', '/api/blocks', { json: { sellerId: A, blocked: false }, tok: tokB });
ok('unblock works', r.s === 200 && count('SELECT COUNT(*) n FROM vm_blocks') === 0);

// ---- owner queue
r = await call('GET', '/api/moderation/reports');
ok('queue needs login', r.s === 401);
r = await call('GET', '/api/moderation/reports', { tok: tokB });
ok('queue is owner-only', r.s === 403);
r = await call('GET', '/api/moderation/reports?status=open', { tok: tokO });
const prod = r.b.items.find((x) => x.type === 'product');
ok('owner sees open reports with summary + count', r.s === 200 && prod && prod.summary === 'منتج مبلغ عنه' && prod.openCount >= 1 && prod.sellerName === 'متجر أ', JSON.stringify(r).slice(0, 300));
r = await call('POST', `/api/moderation/reports/${prod.id}`, { json: { action: 'remove' }, tok: tokB });
ok('non-owner cannot act on reports', r.s === 403);
const comm = (await call('GET', '/api/moderation/reports?status=open', { tok: tokO })).b.items.find((x) => x.type === 'community');
r = await call('POST', `/api/moderation/reports/${comm.id}`, { json: { action: 'remove' }, tok: tokO });
ok('remove is not available for community entries', r.s === 400);
r = await call('POST', `/api/moderation/reports/${comm.id}`, { json: { action: 'dismiss' }, tok: tokO });
ok('owner can dismiss a report', r.s === 200 && sql.prepare('SELECT status s FROM vm_reports WHERE id=?').get(comm.id).s === 'dismissed');
const before = (await call('GET', '/api/catalog?kind=product')).b.items.length;
r = await call('POST', `/api/moderation/reports/${prod.id}`, { json: { action: 'remove' }, tok: tokO });
ok('owner removes reported product', r.s === 200 && sql.prepare('SELECT deleted d FROM vm_publications WHERE id=?').get(P).d === 1);
ok('all open reports on that product become actioned', count("SELECT COUNT(*) n FROM vm_reports WHERE target_id=? AND status='open'", P) === 0);
const after = (await call('GET', '/api/catalog?kind=product')).b.items.length;
ok('removed product disappears from the public catalog', before === 1 && after === 0, `${before}->${after}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
