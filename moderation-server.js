/* moderation-server.js — user-generated-content safety: report content, block sellers, owner review queue.
   Routes (all JSON):
     POST /api/reports                         report a product / story / public community entry / seller (login optional)
     GET  /api/blocks                          the signed-in user's blocked sellers
     POST /api/blocks                          { sellerId, blocked: true|false }
     GET  /api/moderation/reports?status=open  owner only
     POST /api/moderation/reports/:id          owner only: { action: 'review' | 'dismiss' | 'remove' } */
const TYPES = ['product', 'story', 'community', 'seller'];
const REASONS = ['inappropriate', 'fraud', 'copyright', 'spam', 'other'];
const hex32 = (x) => typeof x === 'string' && /^[a-f0-9]{32}$/.test(x);

export async function handleModeration(request, env, h) {
  const { HttpError: E, json, session, body, text, limit, digest, randomHex } = h;
  const db = env.DB, url = new URL(request.url), path = url.pathname, method = request.method, now = Date.now();
  const fail = (status, message) => { throw new E(status, message); };
  const safeUser = async () => { try { return await session(request, env); } catch (e) { if (e?.status === 401) return null; throw e; } };
  async function owner() { const u = await session(request, env); if (u.role !== 'owner') fail(403, 'هذه العملية للمالك فقط'); return u; }

  /* ---- report ---- */
  if (path === '/api/reports' && method === 'POST') {
    const u = await safeUser();
    if (u) await limit(request, env, 'report-user', 30, 3600000, u.id); else await limit(request, env, 'report-anon', 8, 3600000);
    const d = await body(request);
    if (!TYPES.includes(d.targetType)) fail(400, 'نوع البلاغ غير صالح');
    if (!hex32(d.targetId)) fail(400, 'معرّف غير صالح');
    if (!REASONS.includes(d.reason)) fail(400, 'اختر سببًا للبلاغ');
    const details = text(d.details || '', 'تفاصيل البلاغ', 500, d.reason === 'other' ? 3 : 0);

    let sellerId = null;
    if (d.targetType === 'product' || d.targetType === 'story') {
      const p = await db.prepare("SELECT account_id FROM vm_publications WHERE id=? AND kind=? AND deleted=0").bind(d.targetId, d.targetType).first();
      if (!p) fail(404, 'المحتوى غير موجود أو تم حذفه');
      sellerId = p.account_id;
    } else if (d.targetType === 'community') {
      const e = await db.prepare("SELECT account_id FROM vm_community_entries WHERE id=? AND visibility='public'").bind(d.targetId).first();
      if (!e) fail(404, 'السجل غير موجود أو غير عام');
      sellerId = e.account_id;
    } else {
      const a = await db.prepare("SELECT id FROM vm_accounts WHERE id=? AND role='merchant'").bind(d.targetId).first();
      if (!a) fail(404, 'الحساب غير موجود');
      sellerId = a.id;
    }
    if (u && sellerId === u.id) fail(400, 'لا يمكنك الإبلاغ عن محتواك أو حسابك');
    const reporterKey = u ? u.id : 'ip:' + await digest('report-ip:' + (request.headers.get('cf-connecting-ip') || 'unknown'));
    const res = await db.prepare('INSERT OR IGNORE INTO vm_reports(id,reporter_key,reporter_id,target_type,target_id,seller_id,reason,details,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,\'open\',?,?)')
      .bind(randomHex(16), reporterKey, u?.id || null, d.targetType, d.targetId, sellerId, d.reason, details, now, now).run();
    const created = (res?.meta?.changes ?? 1) > 0;
    return json({ ok: true, duplicate: !created });
  }

  /* ---- block ---- */
  if (path === '/api/blocks' && method === 'GET') {
    const u = await session(request, env);
    const rows = (await db.prepare('SELECT b.blocked_id AS id, a.store_name AS name FROM vm_blocks b LEFT JOIN vm_accounts a ON a.id=b.blocked_id WHERE b.blocker_id=? ORDER BY b.created_at DESC LIMIT 200').bind(u.id).all()).results || [];
    return json({ ok: true, blocked: rows.map((r) => ({ id: r.id, name: r.name || '' })) });
  }
  if (path === '/api/blocks' && method === 'POST') {
    const u = await session(request, env);
    await limit(request, env, 'block', 60, 3600000, u.id);
    const d = await body(request);
    if (!hex32(d.sellerId) || typeof d.blocked !== 'boolean') fail(400, 'طلب غير صالح');
    if (d.sellerId === u.id) fail(400, 'لا يمكنك حظر نفسك');
    if (d.blocked) {
      const a = await db.prepare("SELECT id FROM vm_accounts WHERE id=? AND role='merchant'").bind(d.sellerId).first();
      if (!a) fail(404, 'الحساب غير موجود');
      await db.prepare('INSERT OR IGNORE INTO vm_blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?)').bind(u.id, d.sellerId, now).run();
    } else {
      await db.prepare('DELETE FROM vm_blocks WHERE blocker_id=? AND blocked_id=?').bind(u.id, d.sellerId).run();
    }
    return json({ ok: true, blocked: d.blocked });
  }

  /* ---- owner review queue ---- */
  if (path === '/api/moderation/reports' && method === 'GET') {
    await owner();
    const status = ['open', 'reviewed', 'dismissed', 'actioned'].includes(url.searchParams.get('status')) ? url.searchParams.get('status') : 'open';
    const rows = (await db.prepare(`SELECT r.id, r.target_type, r.target_id, r.seller_id, r.reason, r.details, r.status, r.created_at,
        a.store_name AS seller_name,
        (SELECT COUNT(*) FROM vm_reports x WHERE x.target_type=r.target_type AND x.target_id=r.target_id AND x.status='open') AS open_count,
        (SELECT json_extract(p.data,'$.title') FROM vm_publications p WHERE p.id=r.target_id) AS pub_title,
        (SELECT substr(e.details,1,160) FROM vm_community_entries e WHERE e.id=r.target_id) AS entry_text
      FROM vm_reports r LEFT JOIN vm_accounts a ON a.id=r.seller_id WHERE r.status=? ORDER BY r.created_at DESC LIMIT 100`).bind(status).all()).results || [];
    return json({ ok: true, items: rows.map((r) => ({ id: r.id, type: r.target_type, targetId: r.target_id, sellerId: r.seller_id, sellerName: r.seller_name || '', reason: r.reason, details: r.details, status: r.status, createdAt: r.created_at, openCount: r.open_count, summary: r.pub_title || r.entry_text || r.seller_name || '' })) });
  }
  const act = path.match(/^\/api\/moderation\/reports\/([a-f0-9]{32})$/);
  if (act && method === 'POST') {
    await owner();
    const d = await body(request);
    if (!['review', 'dismiss', 'remove'].includes(d.action)) fail(400, 'إجراء غير صالح');
    const r = await db.prepare('SELECT * FROM vm_reports WHERE id=?').bind(act[1]).first();
    if (!r) fail(404, 'البلاغ غير موجود');
    if (d.action === 'remove') {
      if (!['product', 'story'].includes(r.target_type)) fail(400, 'الحذف متاح للمنتجات والقصص فقط');
      await db.batch([
        db.prepare('UPDATE vm_publications SET deleted=1, updated_at=? WHERE id=? AND deleted=0').bind(now, r.target_id),
        db.prepare("UPDATE vm_reports SET status='actioned', updated_at=? WHERE target_type=? AND target_id=? AND status='open'").bind(now, r.target_type, r.target_id),
      ]);
    } else {
      const status = d.action === 'dismiss' ? 'dismissed' : 'reviewed';
      await db.prepare('UPDATE vm_reports SET status=?, updated_at=? WHERE id=?').bind(status, now, r.id).run();
    }
    return json({ ok: true });
  }
  fail(404, 'المسار غير موجود');
}
