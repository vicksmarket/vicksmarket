// Cloudflare Worker + existing env.DB (D1). No database/API secrets in browser code.
const COOKIE = '__Host-vm_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 256 * 1024;
const encoder = new TextEncoder();

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra },
  });
}
function hex(bytes) { return [...bytes].map(x => x.toString(16).padStart(2, '0')).join(''); }
function randomHex(size = 32) { return hex(crypto.getRandomValues(new Uint8Array(size))); }
export async function digest(text) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))));
}
export async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: 100000 }, key, 256)));
}
function equal(a, b) {
  const aa = encoder.encode(a || ''); const bb = encoder.encode(b || '');
  let diff = aa.length ^ bb.length;
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}
function text(value, name, max, min = 0) {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max || /[<>\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) {
    throw new HttpError(400, `قيمة غير صالحة: ${name}`);
  }
  return value.trim();
}
function emailValue(value) {
  const email = text(value, 'email', 254, 3).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'بريد إلكتروني غير صالح');
  return email;
}
function passwordValue(value, minimum) {
  if (typeof value !== 'string' || value.length < minimum || value.length > 200) throw new HttpError(400, 'كلمة مرور غير صالحة');
  return value;
}
async function body(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'JSON مطلوب');
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) throw new HttpError(413, 'الطلب أكبر من الحد المسموح');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'طلب فارغ');
  const chunks = []; let size = 0;
  while (true) {
    const { value, done } = await reader.read(); if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) { await reader.cancel(); throw new HttpError(413, 'الطلب أكبر من الحد المسموح'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch { throw new HttpError(400, 'JSON غير صالح'); }
}
function checkOrigin(request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) throw new HttpError(403, 'مصدر الطلب غير مسموح');
  if (request.headers.get('sec-fetch-site') === 'cross-site') throw new HttpError(403, 'مصدر الطلب غير مسموح');
}
function requireDatabase(env) {
  if (!env.DB || typeof env.DB.prepare !== 'function') throw new HttpError(503, 'ربط قاعدة البيانات DB غير متاح');
}
async function limit(request, env, scope, max, windowMs) {
  const key = await digest(`${scope}:${request.headers.get('cf-connecting-ip') || 'unknown'}`);
  const now = Date.now();
  const row = await env.DB.prepare(`INSERT INTO vm_rate_limits(key,hits,reset_at) VALUES(?,1,?)
    ON CONFLICT(key) DO UPDATE SET
      hits=CASE WHEN reset_at<=? THEN 1 ELSE hits+1 END,
      reset_at=CASE WHEN reset_at<=? THEN excluded.reset_at ELSE reset_at END
    RETURNING hits,reset_at`).bind(key, now + windowMs, now, now).first();
  if (!row || row.hits > max) throw new HttpError(429, 'محاولات كثيرة، حاول لاحقاً');
}
function publicAccount(row) {
  return { id: row.id, email: row.email, storeName: row.store_name, phone: row.phone, country: row.country, role: row.role };
}
async function session(request, env) {
  const token = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-vm_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!token) throw new HttpError(401, 'سجّل الدخول أولاً');
  const user = await env.DB.prepare(`SELECT a.* FROM vm_sessions s JOIN vm_accounts a ON a.id=s.account_id
    WHERE s.token_hash=? AND s.expires_at>?`).bind(await digest(token), Date.now()).first();
  if (!user) throw new HttpError(401, 'انتهت جلسة الدخول، سجّل الدخول مجدداً');
  return user;
}
function sessionCookie(token) { return `${COOKIE}=${token}; Path=/; Max-Age=${SESSION_MS / 1000}; HttpOnly; Secure; SameSite=Strict`; }
async function createSession(user, request, env) {
  const token = randomHex();
  const oldToken = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-vm_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  const statements = [
    env.DB.prepare('DELETE FROM vm_sessions WHERE expires_at<=?').bind(Date.now()),
    env.DB.prepare('DELETE FROM vm_rate_limits WHERE reset_at<=?').bind(Date.now()),
    env.DB.prepare('INSERT INTO vm_sessions(token_hash,account_id,expires_at) VALUES(?,?,?)').bind(await digest(token), user.id, Date.now() + SESSION_MS),
  ];
  if (oldToken) statements.push(env.DB.prepare('DELETE FROM vm_sessions WHERE token_hash=?').bind(await digest(oldToken)));
  await env.DB.batch(statements);
  return json({ ok: true, account: publicAccount(user), email: user.email, roleLabel: user.role === 'owner' ? 'مالك الموقع والأدمن' : 'تاجر' }, 200, { 'Set-Cookie': sessionCookie(token) });
}
async function readState(user, env) {
  const stored = await env.DB.prepare('SELECT data FROM vm_merchant_state WHERE account_id=?').bind(user.id).first();
  const data = stored ? JSON.parse(stored.data) : {};
  // Only these public, editable profile fields can come from the snapshot.
  const profile = {};
  for (const name of ['telegram', 'bio', 'avatar']) if (typeof data.profile?.[name] === 'string') profile[name] = data.profile[name];
  return { ...data, profile: { ...profile, ...publicAccount(user), points: user.points, walletBalance: 0, tier: 'عادي', vipState: {
    verificationBadge: 'gold', verificationMonths: 0, verificationStartedAt: '', verificationExpiresAt: '', productQuota: 0, storyQuota: 0, activeMallSubscriptions: [], mallPublishQuotas: {},
  } } };
}
export async function handleApi(request, env, ctx = {}) {
  const { pathname, searchParams } = new URL(request.url);
  if (pathname === '/api/health' && request.method === 'GET') {
    requireDatabase(env);
    await env.DB.prepare('SELECT 1 AS ok').first();
    const tables = await env.DB.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('vm_accounts','vm_sessions','vm_merchant_state','vm_rate_limits')").first();
    const ready = tables?.n === 4;
    return json({ ok: ready, database: 'D1', schemaReady: ready }, ready ? 200 : 503);
  }
  if (request.method === 'POST') checkOrigin(request);
  if (pathname === '/api/pattern-alert') {
    return json({ ok: false, error: 'تم إيقاف إرسال نمط الدخول. لا تُرسل بيانات التحقق إلى Telegram.' }, 410);
  }
  requireDatabase(env);
  if (pathname === '/api/auth/signup' && request.method === 'POST') {
    await limit(request, env, 'signup', 5, 3600000);
    const data = await body(request);
    const email = emailValue(data.email); const password = passwordValue(data.password, 8);
    const storeName = text(data.storeName, 'storeName', 100, 2);
    const phone = text(data.phone || '', 'phone', 30);
    const country = text(data.country || '', 'country', 80);
    const id = String(1000000000n + BigInt('0x' + randomHex(8)) % 9000000000n);
    const salt = randomHex(16); const hash = await passwordHash(password, salt);
    const user = { id, email, store_name: storeName, phone, country, points: 0, role: 'merchant' };
    try {
      await env.DB.batch([
        env.DB.prepare('INSERT INTO vm_accounts(id,email,password_hash,password_salt,store_name,phone,country,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(id, email, hash, salt, storeName, phone, country, Date.now()),
        env.DB.prepare('INSERT INTO vm_merchant_state(account_id,data,updated_at) VALUES(?,?,?)').bind(id, '{}', Date.now()),
      ]);
    } catch (error) {
      if (/unique constraint/i.test(String(error))) throw new HttpError(409, 'تعذر إنشاء الحساب؛ جرّب تسجيل الدخول إن كان البريد مسجلاً');
      throw error;
    }
    return createSession(user, request, env);
  }
  if ((pathname === '/api/auth/login' || pathname === '/api/owner/login') && request.method === 'POST') {
    const owner = pathname === '/api/owner/login';
    await limit(request, env, owner ? 'owner-login' : 'login', owner ? 3 : 10, owner ? 10800000 : 900000);
    const data = await body(request); const email = emailValue(data.email); const password = passwordValue(data.password, 1);
    const user = await env.DB.prepare('SELECT * FROM vm_accounts WHERE email=?').bind(email).first();
    // Use the same PBKDF2 work for a missing account; no demo credentials accepted.
    const hash = await passwordHash(password, user?.password_salt || '00000000000000000000000000000000');
    let valid = !!user && equal(hash, user.password_hash) && (owner || user.role !== 'owner');
    if (owner) {
      const pin = typeof data.pin === 'string' && data.pin.length <= 200 ? data.pin : '';
      const pinHash = await passwordHash(pin, user?.pin_salt || '00000000000000000000000000000000');
      valid = valid && user.role === 'owner' && !!user.pin_hash && equal(pinHash, user.pin_hash) && data.sevenSelected === true;
    }
    if (!valid) throw new HttpError(401, 'بيانات الدخول غير صحيحة');
    const rateKey = await digest(`${owner ? 'owner-login' : 'login'}:${request.headers.get('cf-connecting-ip') || 'unknown'}`);
    await env.DB.prepare('DELETE FROM vm_rate_limits WHERE key=?').bind(rateKey).run();
    return createSession(user, request, env);
  }
  if (pathname === '/api/owner/status' && request.method === 'GET') {
    const key = await digest(`owner-login:${request.headers.get('cf-connecting-ip') || 'unknown'}`);
    const row = await env.DB.prepare('SELECT hits,reset_at FROM vm_rate_limits WHERE key=?').bind(key).first();
    const locked = !!row && row.hits >= 3 && row.reset_at > Date.now();
    return json({ locked, retryAfterSeconds: locked ? Math.ceil((row.reset_at - Date.now()) / 1000) : 0 });
  }
  if (pathname === '/api/auth/session' && request.method === 'GET') return json({ ok: true, account: publicAccount(await session(request, env)) });
  if (pathname === '/api/auth/logout' && request.method === 'POST') {
    const token = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-vm_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    if (token) await env.DB.prepare('DELETE FROM vm_sessions WHERE token_hash=?').bind(await digest(token)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` });
  }
  if (pathname === '/api/merchant/state') {
    if (!['GET', 'POST'].includes(request.method)) return json({ ok: false, error: 'طريقة غير مسموحة' }, 405, { Allow: 'GET, POST' });
    const user = await session(request, env);
    if (searchParams.has('merchantId') && searchParams.get('merchantId') !== user.id) throw new HttpError(403, 'غير مصرح بالوصول لحساب آخر');
    if (request.method === 'GET') return json({ ok: true, data: await readState(user, env) });
    const data = await body(request);
    if (data.profile?.id && data.profile.id !== user.id) throw new HttpError(403, 'غير مصرح بتعديل حساب آخر');
    const current = await readState(user, env);
    const profile = { ...current.profile };
    for (const [key, max] of Object.entries({ storeName: 100, phone: 30, country: 80, telegram: 100, bio: 2000, avatar: 200000 })) {
      if (data.profile?.[key] !== undefined) profile[key] = text(data.profile[key], key, max, key === 'storeName' ? 2 : 0);
    }
    if (profile.avatar && !/^(https:\/\/|data:image\/(?:png|jpeg|webp|gif);base64,)/i.test(profile.avatar)) throw new HttpError(400, 'رابط الصورة غير صالح');
    const settings = { ...(current.settings || {}) };
    for (const key of ['shelfDeals','shelfMall','shelfVicks','chatbotBtn']) {
      if (data.settings?.[key] !== undefined) {
        if (typeof data.settings[key] !== 'boolean') throw new HttpError(400, 'إعداد غير صالح');
        settings[key] = data.settings[key];
      }
    }
    if (data.settings?.footerText !== undefined) settings.footerText = text(data.settings.footerText, 'footerText', 300);
    // Inventory, balances, roles, VIP and complaints are NOT writable via a client snapshot.
    const snapshot = { profile: { telegram: profile.telegram || '', bio: profile.bio || '', avatar: profile.avatar || '' }, settings };
    await env.DB.batch([
      env.DB.prepare('UPDATE vm_accounts SET store_name=?,phone=?,country=? WHERE id=?').bind(profile.storeName, profile.phone, profile.country, user.id),
      env.DB.prepare('INSERT INTO vm_merchant_state(account_id,data,updated_at) VALUES(?,?,?) ON CONFLICT(account_id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at').bind(user.id, JSON.stringify(snapshot), Date.now()),
    ]);
    return json({ ok: true, data: await readState({ ...user, store_name: profile.storeName, phone: profile.phone, country: profile.country }, env) });
  }
  if (pathname === '/api/secure/action' || pathname.startsWith('/api/payments/')) {
    await session(request, env);
    return json({ ok: false, verified: false, error: 'الأسعار والدفع ومنح المزايا لم تُضبط على الخادم بعد؛ لم يتم خصم أو إضافة أي رصيد.' }, 503);
  }
  if (pathname === '/api/ai/chat' && request.method === 'POST') {
    await session(request, env); await limit(request, env, 'ai', 20, 3600000);
    if (!env.AI?.run) throw new HttpError(503, 'خدمة AI غير مربوطة');
    const data = await body(request);
    if (data.image) throw new HttpError(501, 'تحليل الصور غير مهيأ');
    const prompt = text(data.prompt, 'prompt', 2000, 1);
    const result = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', { messages: [{ role: 'user', content: prompt }], max_tokens: 400 });
    if (typeof result?.response !== 'string') throw new HttpError(502, 'تعذر الحصول على رد من AI');
    return json({ ok: true, text: result.response });
  }
  if (pathname === '/api/search/visual') return json({ ok: false, error: 'البحث بالصور غير مهيأ' }, 501);
  if (pathname.startsWith('/api/auth/recovery') || pathname.startsWith('/api/auth/social')) return json({ ok: false, error: 'خدمة البريد أو تسجيل الدخول الاجتماعي غير مهيأة؛ لم يتم تنفيذ العملية.' }, 501);
  return json({ ok: false, error: 'المسار غير موجود' }, 404);
}
export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path === '/api' || path.startsWith('/api/')) {
      try { return await handleApi(request, env, ctx); }
      catch (error) {
        if (error instanceof HttpError) return json({ ok: false, error: error.message, message: error.message }, error.status);
        // No SQL, secrets, password hashes or provider responses in client errors/logs.
        console.error('Vicks API failed; check D1 binding and migration status.');
        return json({ ok: false, error: 'تعذر تنفيذ الطلب. تحقق من ربط DB وتطبيق ملفات الجداول.' }, 503);
      }
    }
    // Defense in depth in addition to .assetsignore: never publish server/config/test source.
    if (/(?:^|\/)(?:worker\.js|wrangler\.[^/]+|server-reference\.js|package[^/]*\.json|[^/]*\.sql|[^/]*\.md|\.[^/]+)$/.test(path) || /^\/(?:migrations|tests|tools)\//.test(path)) return new Response('Not found', { status: 404 });
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
  },
};
