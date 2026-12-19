import { ensureSchema, normalizeEnv, bindingStatus, DB_MISSING_MESSAGE } from './schema.js';
import { handleOwnerTemporary } from './owner-temporary-server.js';
import { handleModeration } from './moderation-server.js';
import { handleCommunity, communityReady, communityMaintenance } from './community-server.js';
import { deletionTableExists, accountDeletion, purgeAccount, runDeletionMaintenance, handleAccountDeletion } from './account-deletion-server.js';
import { handlePublishing } from './publishing-server.js';
// Cloudflare Worker + existing env.DB (D1). No database/API secrets in browser code.
export const LEGAL_VERSION = '2026-12-01.v3';
function legalConsent(data,method='password'){
  if(data.privacyAccepted!==true||data.legalVersion!==LEGAL_VERSION)throw new HttpError(428,'يلزم الموافقة على شروط الاستخدام والاطلاع على سياسة الخصوصية بالنسخة الحالية لإنشاء الحساب.');
  return {accepted:true,version:LEGAL_VERSION,acceptedAt:Date.now(),method};
}
const COOKIE = '__Host-vm_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 256 * 1024;
const encoder = new TextEncoder();

class HttpError extends Error {
  constructor(status, message, retryAfter) { super(message); this.status = status; if (retryAfter) this.retryAfter = retryAfter; }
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
  if (!env.DB || typeof env.DB.prepare !== 'function') throw new HttpError(503, DB_MISSING_MESSAGE);
}
const blockedKeys = new Map();
function tooMany(ms) { return new HttpError(429, 'محاولات كثيرة، حاول لاحقاً', Math.max(1, Math.ceil(ms / 1000))); }
async function limit(request, env, scope, max, windowMs, identity) {
  const key = await digest(`${scope}:${identity || request.headers.get('cf-connecting-ip') || 'unknown'}`);
  const now = Date.now();
  const until = blockedKeys.get(key);
  if (until && until > now) throw tooMany(until - now); // blocked keys never touch D1 again until the window ends
  if (blockedKeys.size > 5000) for (const [k, v] of blockedKeys) if (v <= now) blockedKeys.delete(k);
  const row = await env.DB.prepare(`INSERT INTO vm_rate_limits(key,hits,reset_at) VALUES(?,1,?)
    ON CONFLICT(key) DO UPDATE SET
      hits=CASE WHEN reset_at<=? THEN 1 ELSE hits+1 END,
      reset_at=CASE WHEN reset_at<=? THEN excluded.reset_at ELSE reset_at END
    RETURNING hits,reset_at`).bind(key, now + windowMs, now, now).first();
  if (!row || row.hits > max) {
    if (row) blockedKeys.set(key, row.reset_at);
    throw tooMany(row ? row.reset_at - now : windowMs);
  }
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
  if(user.role==='merchant'&&await deletionTableExists(env)&&await accountDeletion(env,user.id))throw new HttpError(401,'الحساب بانتظار الحذف؛ سجّل الدخول مجددًا قبل انتهاء السبعة أيام لإلغاء الطلب.');
  return user;
}
function sessionCookie(token) { return `${COOKIE}=${token}; Path=/; Max-Age=${SESSION_MS / 1000}; HttpOnly; Secure; SameSite=Strict`; }
async function createSession(user, request, env) {
  const token=randomHex(),tokenHash=await digest(token);
  const oldToken=request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-vm_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  const hasLifecycle=user.role==='merchant'&&await deletionTableExists(env);
  if(hasLifecycle){const pending=await accountDeletion(env,user.id);if(pending&&(pending.status==='purging'||pending.due_at<=Date.now())){try{await purgeAccount(env,user.id);}catch{console.error('Account cleanup deferred; expired account remains locked.');}throw new HttpError(410,'انتهت مهلة السبعة أيام؛ الحساب محذوف أو قيد التنظيف النهائي ولا يمكن استرجاعه بتسجيل الدخول.');}}
  const now=Date.now(),statements=[];
  let cancelIndex=-1;
  if(hasLifecycle){cancelIndex=statements.length;statements.push(env.DB.prepare("DELETE FROM vm_account_deletions WHERE account_id=? AND status='pending' AND due_at>? RETURNING account_id").bind(user.id,now));}
  statements.push(env.DB.prepare('DELETE FROM vm_sessions WHERE expires_at<=?').bind(now),env.DB.prepare('DELETE FROM vm_rate_limits WHERE reset_at<=?').bind(now));
  const sessionIndex=statements.length;
  const guard=hasLifecycle?' AND NOT EXISTS(SELECT 1 FROM vm_account_deletions WHERE account_id=?)':'';
  const values=[tokenHash,now+SESSION_MS,user.id];if(hasLifecycle)values.push(user.id);
  statements.push(env.DB.prepare('INSERT INTO vm_sessions(token_hash,account_id,expires_at) SELECT ?,id,? FROM vm_accounts WHERE id=?'+guard).bind(...values));
  if(oldToken)statements.push(env.DB.prepare('DELETE FROM vm_sessions WHERE token_hash=?').bind(await digest(oldToken)));
  if(hasLifecycle&&((user.password_hash==='!google-only'&&new URL(request.url).pathname===GOOGLE_CALLBACK)||(user.password_hash==='!facebook-only'&&new URL(request.url).pathname==='/api/auth/facebook/callback')))statements.push(env.DB.prepare('INSERT INTO vm_deletion_reauth(session_hash,account_id,expires_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM vm_sessions WHERE token_hash=?)').bind(tokenHash,user.id,now+10*60*1000,tokenHash));
  const result=await env.DB.batch(statements);
  if(!result[sessionIndex]?.meta?.changes)throw new HttpError(410,'الحساب غير متاح أو انتهت مهلة استرجاعه.');
  const deletionCancelled=cancelIndex>=0&&result[cancelIndex].results.length>0;
  return json({ok:true,account:publicAccount(user),email:user.email,roleLabel:user.role==='owner'?'مالك الموقع والأدمن':'تاجر',...(deletionCancelled?{deletionCancelled:true}:{})},200,{'Set-Cookie':sessionCookie(token)});
}
// Google authorization-code flow. No provider tokens or secrets reach browser storage.
const GOOGLE_COOKIE = '__Host-vm_google';
const GOOGLE_CALLBACK = '/api/auth/google/callback';
const GOOGLE_TTL_MS = 10 * 60 * 1000;
let googleKeyCache = { expires: 0, keys: [] };
function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64url(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid encoding');
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded + '='.repeat((4 - padded.length % 4) % 4)), c => c.charCodeAt(0));
}
function googleCookie(value = '') {
  return `${GOOGLE_COOKIE}=${value}; Path=/; Max-Age=${value ? 600 : 0}; HttpOnly; Secure; SameSite=Lax`;
}
function redirect(location, cookies = []) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
}
function googleConfig(request, env) {
  const clientId = env.GOOGLE_CLIENT_ID;
  const secret = env.GOOGLE_CLIENT_SECRET;
  const redirectUri = env.GOOGLE_REDIRECT_URI;
  if (typeof clientId !== 'string' || !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId) || typeof secret !== 'string' || !secret.trim() || typeof redirectUri !== 'string') {
    throw new HttpError(503, 'إعدادات Google غير مكتملة في مشروع الاختبار');
  }
  // An explicit origin prevents using an attacker-supplied Host or a different preview URL.
  if (redirectUri !== new URL(request.url).origin + GOOGLE_CALLBACK || !redirectUri.startsWith('https://')) {
    throw new HttpError(503, 'رابط رجوع Google لا يطابق عنوان هذا المشروع');
  }
  return { clientId, secret, redirectUri };
}
async function providerJson(url, options = {}) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Provider unavailable');
  return response.json();
}
async function verifyGoogleIdToken(token, config, expectedNonce) {
  if (typeof token !== 'string' || token.length > 20000) throw new Error('Invalid token');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Invalid token');
  const decode = value => JSON.parse(new TextDecoder().decode(fromBase64url(value)));
  const header = decode(parts[0]); const claims = decode(parts[1]);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new Error('Invalid algorithm');
  if (googleKeyCache.expires <= Date.now() || !googleKeyCache.keys.some(key => key.kid === header.kid)) {
    const jwks = await providerJson('https://www.googleapis.com/oauth2/v3/certs');
    if (!Array.isArray(jwks.keys) || jwks.keys.length > 20) throw new Error('Invalid keys');
    googleKeyCache = { keys: jwks.keys, expires: Date.now() + 3600000 };
  }
  const jwk = googleKeyCache.keys.find(key => key.kid === header.kid && key.kty === 'RSA' && (!key.use || key.use === 'sig') && (!key.alg || key.alg === 'RS256'));
  if (!jwk) throw new Error('Unknown key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromBase64url(parts[2]), encoder.encode(parts[0] + '.' + parts[1]))) throw new Error('Invalid signature');
  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) || !audiences.includes(config.clientId) ||
      ((audiences.length > 1 || claims.azp !== undefined) && claims.azp !== config.clientId) ||
      typeof claims.exp !== 'number' || claims.exp <= now || typeof claims.iat !== 'number' || claims.iat > now + 60 || claims.iat < now - 600 ||
      !equal(claims.nonce, expectedNonce) || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255 || claims.email_verified !== true) {
    throw new Error('Invalid claims');
  }
  return { sub: claims.sub, email: emailValue(claims.email) };
}
async function googleAccount(identity, env, acceptedLegal=false) {
  const linked = await env.DB.prepare(`SELECT a.* FROM vm_google_identities g JOIN vm_accounts a ON a.id=g.account_id WHERE g.subject=?`).bind(identity.sub).first();
  if (linked) {
    if (linked.role !== 'merchant') throw new HttpError(403, 'حساب المالك يتطلب طريقة دخوله الخاصة');
    return linked;
  }
  // Never auto-link by email: password accounts have not proved mailbox ownership.
  const existing = await env.DB.prepare('SELECT id FROM vm_accounts WHERE email=?').bind(identity.email).first();
  if (existing) throw new HttpError(409, 'البريد مسجل بالفعل؛ استخدم طريقة الدخول الأصلية. الربط التلقائي متوقف لحماية الحساب.');
  if(!acceptedLegal)throw new HttpError(428,'الموافقة على الشروط والسياسة مطلوبة لإنشاء حساب جديد');
  const consent=legalConsent({privacyAccepted:true,legalVersion:LEGAL_VERSION},'google');
  const user = { id: String(1000000000n + BigInt('0x' + randomHex(8)) % 9000000000n), email: identity.email, store_name: 'متجر فيكس ماركت', phone: '', country: '', role: 'merchant', points: 0 };
  try {
    await env.DB.batch([
      // Non-hex sentinel cannot match the password hash comparison; no default password exists.
      env.DB.prepare('INSERT INTO vm_accounts(id,email,password_hash,password_salt,store_name,created_at) VALUES(?,?,?,?,?,?)').bind(user.id, user.email, '!google-only', randomHex(16), user.store_name, Date.now()),
      env.DB.prepare('INSERT INTO vm_merchant_state(account_id,data,updated_at) VALUES(?,?,?)').bind(user.id, JSON.stringify({legalConsent:consent}), Date.now()),
      env.DB.prepare('INSERT INTO vm_google_identities(subject,account_id,created_at) VALUES(?,?,?)').bind(identity.sub, user.id, Date.now()),
    ]);
  } catch (error) {
    if (!/unique constraint/i.test(String(error))) throw error;
    const raced = await env.DB.prepare(`SELECT a.* FROM vm_google_identities g JOIN vm_accounts a ON a.id=g.account_id WHERE g.subject=?`).bind(identity.sub).first();
    if (!raced || raced.role !== 'merchant') throw new HttpError(409, 'تعذر إنشاء الحساب؛ استخدم طريقة الدخول الأصلية');
    return raced;
  }
  return user;
}
const FACEBOOK_COOKIE = "__Host-vm_facebook";
const FACEBOOK_CALLBACK = "/api/auth/facebook/callback";

function facebookCookie(value = "") {
  return `${FACEBOOK_COOKIE}=${value}; Path=/; Max-Age=${value ? 600 : 0}; HttpOnly; Secure; SameSite=Lax`;
}

function facebookConfig(request, env) {
  const appId = env.FACEBOOK_APP_ID;
  const secret = env.FACEBOOK_APP_SECRET;
  const redirectUri = env.FACEBOOK_REDIRECT_URI;
  if (typeof appId !== "string" || !/^\d{6,20}$/.test(appId) || typeof secret !== "string" || !secret.trim() || typeof redirectUri !== "string") {
    throw new HttpError(503, "إعدادات Facebook غير مكتملة");
  }
  if (redirectUri !== new URL(request.url).origin + FACEBOOK_CALLBACK || !redirectUri.startsWith("https://")) {
    throw new HttpError(503, "رابط رجوع Facebook لا يطابق عنوان هذا الموقع");
  }
  return { appId, secret, redirectUri };
}

async function facebookAccount(identity, env, acceptedLegal = false) {
  const linked = await env.DB.prepare(
    "SELECT a.* FROM vm_facebook_identities f JOIN vm_accounts a ON a.id=f.account_id WHERE f.subject=?"
  ).bind(identity.id).first();
  if (linked) {
    if (linked.role !== "merchant") throw new HttpError(403, "حساب المالك يتطلب طريقة دخوله الخاصة");
    return linked;
  }
  const existing = await env.DB.prepare("SELECT id FROM vm_accounts WHERE email=?").bind(identity.email).first();
  if (existing) throw new HttpError(409, "البريد مسجل بالفعل؛ استخدم طريقة الدخول الأصلية. الربط التلقائي متوقف لحماية الحساب.");
  if (!acceptedLegal) throw new HttpError(428, "الموافقة على الشروط والسياسة مطلوبة لإنشاء حساب جديد");
  const consent = legalConsent({ privacyAccepted: true, legalVersion: LEGAL_VERSION }, "facebook");
  const user = {
    id: String(1000000000n + BigInt("0x" + randomHex(8)) % 9000000000n),
    email: identity.email,
    store_name: "متجر فيكس ماركت",
    phone: "",
    country: "",
    role: "merchant",
    points: 0
  };
  try {
    await env.DB.batch([
      // قيمة ليست hex فلا يمكن أن تطابق أي كلمة مرور؛ الحساب بلا كلمة مرور.
      env.DB.prepare("INSERT INTO vm_accounts(id,email,password_hash,password_salt,store_name,created_at) VALUES(?,?,?,?,?,?)")
        .bind(user.id, user.email, "!facebook-only", randomHex(16), user.store_name, Date.now()),
      env.DB.prepare("INSERT INTO vm_merchant_state(account_id,data,updated_at) VALUES(?,?,?)")
        .bind(user.id, JSON.stringify({ legalConsent: consent }), Date.now()),
      env.DB.prepare("INSERT INTO vm_facebook_identities(subject,account_id,created_at) VALUES(?,?,?)")
        .bind(identity.id, user.id, Date.now())
    ]);
  } catch (error) {
    if (!/unique constraint/i.test(String(error))) throw error;
    const raced = await env.DB.prepare(
      "SELECT a.* FROM vm_facebook_identities f JOIN vm_accounts a ON a.id=f.account_id WHERE f.subject=?"
    ).bind(identity.id).first();
    if (!raced || raced.role !== "merchant") throw new HttpError(409, "تعذر إنشاء الحساب؛ استخدم طريقة الدخول الأصلية");
    return raced;
  }
  return user;
}

async function handleFacebook(request, env, ctx = {}) {
  const url2 = new URL(request.url);

  // ---- بداية الدخول: تحويل المستخدم لصفحة موافقة Facebook ----
  if (url2.pathname === "/api/auth/facebook/start") {
    checkOrigin(request);
    let config2;
    try { config2 = facebookConfig(request, env); } catch (error) { if (error instanceof HttpError && error.status === 503) return redirect("/?vm_google_error=facebook_not_configured", [facebookCookie()]); throw error; }
    await limit(request, env, "facebook-start", 10, 9e5);
    const state = randomHex();
    const accepted = url2.searchParams.get("privacyAccepted") === "1" && url2.searchParams.get("legalVersion") === LEGAL_VERSION;
    const nonce = randomHex() + (accepted ? ".legal-" + LEGAL_VERSION : "");
    await env.DB.batch([
      env.DB.prepare("DELETE FROM vm_facebook_oauth WHERE expires_at<=?").bind(Date.now()),
      env.DB.prepare("INSERT INTO vm_facebook_oauth(state_hash,nonce,expires_at) VALUES(?,?,?)")
        .bind(await digest(state), nonce, Date.now() + GOOGLE_TTL_MS)
    ]);
    const target = new URL("https://www.facebook.com/dialog/oauth");
    target.search = new URLSearchParams({
      client_id: config2.appId,
      redirect_uri: config2.redirectUri,
      response_type: "code",
      scope: "email",
      state
    }).toString();
    return redirect(target.toString(), [facebookCookie(state)]);
  }

  // ---- الرجوع من Facebook ----
  try {
    const config2 = facebookConfig(request, env);
    const state = url2.searchParams.get("state");
    const cookie = request.headers.get("cookie")?.match(/(?:^|;\s*)__Host-vm_facebook=([a-f0-9]{64})(?:;|$)/)?.[1];
    if (typeof state !== "string" || !/^[a-f0-9]{64}$/.test(state) || !cookie || !equal(state, cookie)) {
      throw new HttpError(400, "حالة Facebook غير صالحة");
    }
    const pending = await env.DB.prepare(
      "DELETE FROM vm_facebook_oauth WHERE state_hash=? AND expires_at>? RETURNING nonce"
    ).bind(await digest(state), Date.now()).first();
    if (!pending) throw new HttpError(400, "انتهت محاولة Facebook أو استُخدمت بالفعل");
    if (url2.searchParams.has("error")) return redirect("/?vm_google_error=cancelled", [facebookCookie()]);
    const code = url2.searchParams.get("code");
    if (!code || code.length > 4096) throw new HttpError(400, "رمز Facebook غير صالح");

    const tokens = await providerJson("https://graph.facebook.com/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config2.appId,
        client_secret: config2.secret,
        redirect_uri: config2.redirectUri,
        code
      }).toString()
    });
    if (typeof tokens.access_token !== "string" || tokens.access_token.length > 4096) throw new Error("Invalid token");

    const me = await providerJson("https://graph.facebook.com/me?fields=id,email", {
      headers: { Authorization: "Bearer " + tokens.access_token }
    });
    if (typeof me.id !== "string" || !/^\d{5,30}$/.test(me.id)) throw new Error("Invalid profile");
    if (typeof me.email !== "string") throw new Error("Email permission missing");
    const identity = { id: me.id, email: emailValue(me.email) };

    const user = await facebookAccount(identity, env, pending.nonce.endsWith(".legal-" + LEGAL_VERSION));
    const signedIn = await createSession(user, request, env);
    queueMerchantLoginNotice(user, request, env, ctx);
    const signedResult = await signedIn.clone().json();
    // نستخدم نفس علامات Google عشان الواجهة الحالية تتعرف عليها بدون تعديل
    return redirect(
      "/?vm_google=success" + (signedResult.deletionCancelled ? "&vm_restored=1" : ""),
      [signedIn.headers.get("Set-Cookie"), facebookCookie()]
    );
  } catch (error) {
    return redirect(
      "/?vm_google_error=" + (
        error instanceof HttpError && error.status === 409 ? "existing_account" :
        error instanceof HttpError && error.status === 428 ? "legal_required" :
        error instanceof HttpError && error.status === 410 ? "account_deleted" : "failed"
      ),
      [facebookCookie()]
    );
  }
}



function ownerTrigger(env, value) {
  const secret = env.OWNER_BOOTSTRAP_TRIGGER; // Secret, 8+ chars; never stored in the repo
  return typeof secret === 'string' && secret.length >= 8 && typeof value === 'string' && equal(value, secret);
}

// Owner login failure counter (KV binding vicks_storage). Key = CF-Connecting-IP, TTL 900 s.
// The 5th failed (or rate-blocked) owner login from one IP sends ONE e-mail alert; a successful login resets it.
// Best effort only: any KV/e-mail problem is swallowed so it can never block or break the login itself.
const OWNER_FAIL_PREFIX = 'owner-login-fail:', OWNER_FAIL_TTL_SECONDS = 900, OWNER_FAIL_ALERT_AT = 5;
function ownerFailKey(request) { return OWNER_FAIL_PREFIX + (request.headers.get('cf-connecting-ip') || 'unknown'); }
async function ownerLoginFailed(request, env, ctx) {
  try {
    const kv = env.vicks_storage;
    if (!kv?.get || !kv?.put) { console.warn('owner-fail-counter: KV vicks_storage is not bound'); return; }
    const key = ownerFailKey(request);
    const count = (parseInt(await kv.get(key), 10) || 0) + 1;
    await kv.put(key, String(count), { expirationTtl: OWNER_FAIL_TTL_SECONDS });
    if (count === OWNER_FAIL_ALERT_AT) {
      const task = sendOwnerFailAlert(env, request.headers.get('cf-connecting-ip') || 'unknown', count).catch(() => console.warn('owner-fail-alert: not sent'));
      if (ctx?.waitUntil) ctx.waitUntil(task); else await task;
    }
  } catch { console.warn('owner-fail-counter: failed'); }
}
async function ownerLoginReset(request, env) {
  try { if (env.vicks_storage?.delete) await env.vicks_storage.delete(ownerFailKey(request)); } catch { /* ignore */ }
}
function ownerAlertSender(env, provider) {
  if (provider === 'brevo') return String(env.BREVO_SENDER_EMAIL || '').trim();
  if (provider === 'resend') return (String(env.RESEND_FROM_EMAIL || '').match(/[^\s<>]+@[^\s<>]+/) || [''])[0];
  return '';
}
async function sendOwnerFailAlert(env, ip, count) {
  const providers = mailProviders(env);
  if (!providers.length) { console.warn('owner-fail-alert: no e-mail provider configured'); return; }
  // Recipient: PRIVACY_CONTACT_EMAIL, otherwise the address of the first enabled sender.
  let to = String(env.PRIVACY_CONTACT_EMAIL || '').trim();
  if (!to) for (const provider of providers) { to = ownerAlertSender(env, provider); if (to) break; }
  if (!to) { console.warn('owner-fail-alert: no recipient (set PRIVACY_CONTACT_EMAIL)'); return; }
  const now = new Date();
  const subject = 'تنبيه أمني: محاولات دخول مالك فاشلة في Vicks Market';
  const message = [
    'تم تسجيل ' + count + ' محاولات دخول مالك فاشلة من نفس العنوان خلال 15 دقيقة.',
    'عنوان IP: ' + ip,
    'الوقت (UTC): ' + now.toISOString(),
    'الوقت (القاهرة): ' + now.toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }),
    'إذا لم تكن أنت فلا إجراء مطلوب؛ الدخول ما زال محميًا بكلمة المرور وPIN والحد من المحاولات.',
  ].join('\n');
  for (const provider of providers) {
    let url, headers = { 'Content-Type': 'application/json' }, payload;
    if (provider === 'brevo') {
      url = 'https://api.brevo.com/v3/smtp/email'; headers['api-key'] = env.BREVO_API_KEY;
      payload = { sender: { email: env.BREVO_SENDER_EMAIL, name: 'Vicks Market' }, to: [{ email: to }], subject, textContent: message };
    } else if (provider === 'resend') {
      url = 'https://api.resend.com/emails'; headers.Authorization = 'Bearer ' + env.RESEND_API_KEY;
      payload = { from: env.RESEND_FROM_EMAIL, to: [to], subject, text: message };
    } else {
      url = 'https://api.emailjs.com/api/v1.0/email/send';
      payload = { service_id: env.EMAILJS_SERVICE_ID, template_id: env.EMAILJS_TEMPLATE_ID, user_id: env.EMAILJS_PUBLIC_KEY, accessToken: env.EMAILJS_PRIVATE_KEY, template_params: { to_email: to, to_name: 'Vicks Market', subject, message } };
    }
    try {
      const r = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers, body: JSON.stringify(payload) });
      if (r.body) await r.body.cancel();
      if (r.ok) return;
    } catch { /* try next provider */ }
  }
}
async function handleGoogle(request, env, ctx = {}) {
  const url = new URL(request.url);
  if (url.pathname === '/api/auth/google/start') {
    checkOrigin(request);
    let config;
    try { config = googleConfig(request, env); } catch (error) { if (error instanceof HttpError && error.status === 503) return redirect('/?vm_google_error=google_not_configured', [googleCookie()]); throw error; }
    await limit(request, env, 'google-start', 10, 900000);
    const state = randomHex(); const accepted=url.searchParams.get('privacyAccepted')==='1'&&url.searchParams.get('legalVersion')===LEGAL_VERSION; const nonce = randomHex()+(accepted?'.legal-'+LEGAL_VERSION:''); const verifier = randomHex();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM vm_google_oauth WHERE expires_at<=?').bind(Date.now()),
      env.DB.prepare('INSERT INTO vm_google_oauth(state_hash,nonce,verifier,expires_at) VALUES(?,?,?,?)').bind(await digest(state), nonce, verifier, Date.now() + GOOGLE_TTL_MS),
    ]);
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier))));
    const target = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    target.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code', scope: 'openid email', state, nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' }).toString();
    return redirect(target.toString(), [googleCookie(state)]);
  }
  try {
    const config = googleConfig(request, env);
    const state = url.searchParams.get('state');
    const cookie = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-vm_google=([a-f0-9]{64})(?:;|$)/)?.[1];
    if (typeof state !== 'string' || !/^[a-f0-9]{64}$/.test(state) || !cookie || !equal(state, cookie)) throw new HttpError(400, 'حالة Google غير صالحة');
    // Atomic consumption makes the state one-time even for parallel/replayed callbacks.
    const pending = await env.DB.prepare('DELETE FROM vm_google_oauth WHERE state_hash=? AND expires_at>? RETURNING nonce,verifier').bind(await digest(state), Date.now()).first();
    if (!pending) throw new HttpError(400, 'انتهت محاولة Google أو استُخدمت بالفعل');
    if (url.searchParams.has('error')) return redirect('/?vm_google_error=cancelled', [googleCookie()]);
    const code = url.searchParams.get('code');
    if (!code || code.length > 4096) throw new HttpError(400, 'رمز Google غير صالح');
    const tokens = await providerJson('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: config.clientId, client_secret: config.secret, redirect_uri: config.redirectUri, grant_type: 'authorization_code', code_verifier: pending.verifier }).toString() });
    const identity = await verifyGoogleIdToken(tokens.id_token, config, pending.nonce);
    const user = await googleAccount(identity, env,pending.nonce.endsWith('.legal-'+LEGAL_VERSION));
    const signedIn = await createSession(user, request, env);
    queueMerchantLoginNotice(user, request, env, ctx);
    const signedResult=await signedIn.clone().json();
    return redirect('/?vm_google=success'+(signedResult.deletionCancelled?'&vm_restored=1':''), [signedIn.headers.get('Set-Cookie'), googleCookie()]);
  } catch (error) {
    // Fixed codes only: never echo Google errors, authorization codes, SQL or secrets.
    return redirect('/?vm_google_error=' + (error instanceof HttpError && error.status === 409 ? 'existing_account' : error instanceof HttpError && error.status === 428 ? 'legal_required' : error instanceof HttpError && error.status===410 ? 'account_deleted' : 'failed'), [googleCookie()]);
  }
}
async function readState(user, env) {
  const stored = await env.DB.prepare('SELECT data FROM vm_merchant_state WHERE account_id=?').bind(user.id).first();
  const data = stored ? JSON.parse(stored.data) : {};
  // Only these public, editable profile fields can come from the snapshot.
  const profile = {};
  for (const name of ['telegram', 'bio', 'avatar', 'city']) if (typeof data.profile?.[name] === 'string') profile[name] = data.profile[name];
  return { ...data, profile: { city: '', bio:'', telegram:'', avatar:'', ...profile, ...publicAccount(user), points: user.points, walletBalance: 0, tier: 'عادي', vipState: {
    verificationBadge: 'gold', verificationMonths: 0, verificationStartedAt: '', verificationExpiresAt: '', productQuota: 0, storyQuota: 0, activeMallSubscriptions: [], mallPublishQuotas: {},
  } } };
}
// One-time owner bootstrap. The visible phrase/pattern is NOT an authorization factor.
function secureInteger(max) {
  const range = 0x100000000; const ceiling = range - range % max;
  let n; do { n = crypto.getRandomValues(new Uint32Array(1))[0]; } while (n >= ceiling);
  return n % max;
}
function telegramSettings(env) {
  if (typeof env.OWNER_TELEGRAM_BOT_TOKEN !== 'string' || !/^\d+:[A-Za-z0-9_-]{20,}$/.test(env.OWNER_TELEGRAM_BOT_TOKEN) ||
      typeof env.OWNER_TELEGRAM_CHAT_ID !== 'string' || !/^[1-9]\d{3,19}$/.test(env.OWNER_TELEGRAM_CHAT_ID)) {
    throw new HttpError(503, 'إعدادات بوت المالك غير مكتملة');
  }
}
async function telegramCall(env, method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${env.OWNER_TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error('Telegram unavailable');
  const data = await response.json();
  if (data.ok !== true) throw new Error('Telegram unavailable');
  return data.result;
}
async function privateOwnerChat(env) {
  telegramSettings(env);
  const chat = await telegramCall(env, 'getChat', { chat_id: env.OWNER_TELEGRAM_CHAT_ID });
  if (!chat || chat.type !== 'private' || String(chat.id) !== env.OWNER_TELEGRAM_CHAT_ID) throw new Error('Private owner chat required');
}
async function ownerTelegram(env, message) {
  return telegramCall(env, 'sendMessage', { chat_id: env.OWNER_TELEGRAM_CHAT_ID, text: message, protect_content: true, link_preview_options: { is_disabled: true } });
}
// Owner setup diagnostic: no sendMessage, no generated credentials, no account mutation.
async function ownerBootstrapDiagnostic(request,env){
  const report=(code,message,ok=false)=>json({ok,code,message});
  if(request.method!=='GET')return report('GET_REQUIRED','الفحص يستخدم GET فقط.');
  if(env.OWNER_BOOTSTRAP_ENABLED!=='true')return report('SETUP_DISABLED','متغير تفعيل تهيئة المالك ليس true في نسخة الخادم الحالية.');
  if(env.OWNER_BOOTSTRAP_ORIGIN!==new URL(request.url).origin||!String(env.OWNER_BOOTSTRAP_ORIGIN).startsWith('https://'))return report('ORIGIN_MISMATCH','أصل الموقع المضبوط لا يطابق أصل هذا الطلب حرفيًا.');
  try{telegramSettings(env);}catch{return report('BOT_SETTINGS_INVALID','صيغة إعداد البوت أو المحادثة غير مكتملة؛ لا ترسل القيم لأي شخص.');}
  const required={vm_accounts:['id','email','password_hash','password_salt','pin_hash','pin_salt','role','store_name','created_at'],vm_merchant_state:['account_id','data','updated_at'],vm_owner_bootstrap:['id','status','expires_at','event_id','owner_id','slot_hash','slots_json','updated_at']};
  for(const [table,columns]of Object.entries(required)){
    const actual=(await env.DB.prepare('PRAGMA table_info('+table+')').all()).results.map(x=>x.name);
    if(columns.some(c=>!actual.includes(c)))return report('SETUP_SCHEMA_INCOMPLETE','أحد جداول التهيئة لا يحتوي الأعمدة المطلوبة. لا تشغّل ترحيلات عشوائية.');
  }
  if((await env.DB.prepare("SELECT COUNT(*) AS n FROM vm_accounts WHERE role='owner'").first()).n!==0)return report('OWNER_EXISTS','يوجد حساب مالك؛ الفحص لن يعيد تهيئته أو يغيره.');
  const setup=await env.DB.prepare('SELECT status FROM vm_owner_bootstrap WHERE id=1').first();
  if(!setup||!['failed','armed'].includes(setup.status))return report('SETUP_STATE_BLOCKED','حالة التهيئة لا تسمح بهذا الفحص؛ لا تعد تسليحها تلقائيًا.');
  // Diagnostic counters only; never changes accounts, setup state, sessions or secrets.
  await limit(request,env,'owner-setup-read-diagnostic-ip',3,600000);
  await limit(request,env,'owner-setup-read-diagnostic-global',6,600000,'fixed-owner-chat');
  async function read(method,payload){
    try{
      const r=await fetch('https://api.telegram.org/bot'+env.OWNER_TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      let d;try{d=await r.json();}catch{return {failure:'TELEGRAM_BAD_RESPONSE'};}
      if(r.status===429||d.error_code===429)return {failure:'TELEGRAM_RATE_LIMIT'};
      if(r.status===401||r.status===404||d.error_code===401)return {failure:'BOT_TOKEN_REJECTED'};
      if(!r.ok||d.ok!==true)return {failure:method==='getChat'?'PRIVATE_CHAT_UNAVAILABLE':'BOT_CHECK_FAILED'};
      return {result:d.result};
    }catch{return {failure:'TELEGRAM_UNREACHABLE'};}
  }
  const messages={TELEGRAM_BAD_RESPONSE:'استجابة غير صالحة من مزود البوت.',TELEGRAM_RATE_LIMIT:'مزود البوت يطلب الانتظار؛ لا تكرر الفحص.',BOT_TOKEN_REJECTED:'مزود البوت رفض توكن البوت المضبوط في الخادم. لا ترسله هنا.',PRIVATE_CHAT_UNAVAILABLE:'البوت لا يستطيع قراءة المحادثة المحددة: تحقق من المحادثة الخاصة وبدء البوت وصحة Chat ID عندك.',BOT_CHECK_FAILED:'تعذر تأكيد هوية البوت؛ لم يتم إرسال رسالة.',TELEGRAM_UNREACHABLE:'تعذر الاتصال بمزود البوت أو انتهت مهلة الفحص.'};
  const bot=await read('getMe',{});if(bot.failure)return report(bot.failure,messages[bot.failure]);
  if(bot.result?.is_bot!==true)return report('BOT_IDENTITY_INVALID','استجابة المزود لا تؤكد أن الهوية بوت.');
  const chat=await read('getChat',{chat_id:env.OWNER_TELEGRAM_CHAT_ID});if(chat.failure)return report(chat.failure,messages[chat.failure]);
  if(chat.result?.type!=='private')return report('CHAT_NOT_PRIVATE','الوجهة المضبوطة ليست محادثة خاصة؛ لم يتم إرسال بيانات.');
  if(String(chat.result.id)!==env.OWNER_TELEGRAM_CHAT_ID)return report('CHAT_ID_MISMATCH','هوية المحادثة التي أعادها المزود لا تطابق إعداد الخادم.');
  return report('READ_CHECKS_PASSED','نجح فحص هوية البوت والمحادثة وأعمدة الجداول. هذا لا يثبت إرسال رسالة أو نجاح حفظ حساب؛ لا تعد محاولة التهيئة تلقائيًا.',true);
}

async function ownerSetupRoute(request, env) {
  const path = new URL(request.url).pathname;
  if (path === '/api/owner/bootstrap/status' && request.method === 'GET') {
    // Public choices contain no indication of which value is correct.
    const row = await env.DB.prepare("SELECT slots_json FROM vm_owner_bootstrap WHERE id=1 AND status='ready'").first();
    return json({ ok: true, slots: row ? JSON.parse(row.slots_json) : null });
  }
  if (path !== '/api/owner/bootstrap' || request.method !== 'POST') return json({ ok: false, error: 'طريقة غير مسموحة' }, 405);
  if (env.OWNER_BOOTSTRAP_ENABLED !== 'true' || env.OWNER_BOOTSTRAP_ORIGIN !== new URL(request.url).origin || !String(env.OWNER_BOOTSTRAP_ORIGIN).startsWith('https://')) {
    throw new HttpError(403, 'تهيئة المالك غير مفعّلة من إعدادات الخادم');
  }
  // Strict origin is required, in addition to the normal same-origin write checks.
  if (request.headers.get('origin') !== env.OWNER_BOOTSTRAP_ORIGIN) throw new HttpError(403, 'مصدر طلب التهيئة غير مسموح');
  const data = await body(request);
  if (!ownerTrigger(env, data.trigger) || data.patternComplete !== true) throw new HttpError(400, 'أكمل طلب التهيئة');
  telegramSettings(env);
  await limit(request, env, 'owner-bootstrap', 3, 3600000);
  const eventId = 'SETUP-' + randomHex(8);
  // Atomic one-time reservation; never resets, replaces or modifies an existing owner.
  const armed = await env.DB.prepare(`UPDATE vm_owner_bootstrap SET status='sending',event_id=?,updated_at=?
    WHERE id=1 AND status='armed' AND expires_at>?
    AND NOT EXISTS(SELECT 1 FROM vm_accounts WHERE role='owner') RETURNING id`).bind(eventId, Date.now(), Date.now()).first();
  if (!armed) throw new HttpError(409, 'التهيئة غير مسلحة أو انتهت أو سبق استخدامها أو يوجد مالك بالفعل؛ لم يتم تغيير أي حساب');
  let setupStage='SETUP_CHAT_CHECK_FAILED';
  try {
    await privateOwnerChat(env);
    const email = 'owner-' + randomHex(8) + '@owner.invalid';
    const password = randomHex(20);
    const pin = String(secureInteger(1000000)).padStart(6, '0');
    const salt = randomHex(16); const pinSalt = randomHex(16);
    const id = String(1000000000n + BigInt('0x' + randomHex(8)) % 9000000000n);
    const target = 10 + secureInteger(90); const slots = [target];
    while (slots.length < 7) { const value = 10 + secureInteger(90); if (!slots.includes(value)) slots.push(value); }
    for (let i=slots.length-1;i>0;i--) { const j=secureInteger(i+1); [slots[i],slots[j]]=[slots[j],slots[i]]; }
    const hash = await passwordHash(password, salt); const pinHash = await passwordHash(pin, pinSalt);
    const slotHash = await digest(String(target));
    setupStage='SETUP_SEND_FAILED';
    await ownerTelegram(env, [
      'تهيئة مالك Vicks Market — نسخة الاختبار', 'مرجع العملية: ' + eventId,
      'معرّف حساب المالك: ' + id, 'بريد الدخول: ' + email,
      'هذا معرّف دخول فقط وليس صندوق بريد فعليًا.', 'كلمة المرور: ' + password,
      'PIN (ستة أرقام، احتفظ بالأصفار): ' + pin, 'اختَر الخانة التي تحمل الرقم: ' + target,
      'هذه بيانات مولّدة من الخادم، وليست بيانات أي مستخدم.',
      'لا تستخدمها إلا بعد ظهور نجاح التهيئة بالموقع. احفظها بأمان ثم احذف هذه الرسالة.',
    ].join('\n'));
    setupStage='SETUP_SAVE_FAILED';
    await env.DB.batch([
      env.DB.prepare('INSERT INTO vm_accounts(id,email,password_hash,password_salt,pin_hash,pin_salt,role,store_name,created_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id,email,hash,salt,pinHash,pinSalt,'owner','مالك فيكس ماركت',Date.now()),
      env.DB.prepare('INSERT INTO vm_merchant_state(account_id,data,updated_at) VALUES(?,?,?)').bind(id,'{}',Date.now()),
      env.DB.prepare("UPDATE vm_owner_bootstrap SET status='ready',owner_id=?,slot_hash=?,slots_json=?,updated_at=? WHERE id=1 AND status='sending' AND event_id=?").bind(id,slotHash,JSON.stringify(slots),Date.now(),eventId),
    ]);
    return json({ ok: true, eventId, message: 'تمت تهيئة المالك وإرسال البيانات للمحادثة الخاصة؛ افتح الرسالة ثم استخدم بياناتها للدخول.' });
  } catch {
    // Never retry automatically: a timed-out delivery may still have arrived.
    await env.DB.prepare("UPDATE vm_owner_bootstrap SET status='failed',updated_at=? WHERE id=1 AND status='sending' AND event_id=?").bind(Date.now(),eventId).run();
    throw new HttpError(503, 'لم تكتمل التهيئة؛ لا تستخدم رسالة محتملة ولا تكرر الطلب. رمز التشخيص: '+setupStage);
  }
}
async function ownerSelectedValue(user, data, env) {
  let row;
  try { row = await env.DB.prepare("SELECT slot_hash FROM vm_owner_bootstrap WHERE id=1 AND status='ready' AND owner_id=?").bind(user.id).first(); }
  catch (error) {
    // Legacy deployments may not have the additive bootstrap table yet.
    if (!/no such table.*vm_owner_bootstrap/i.test(String(error))) throw error;
  }
  if (!row) return data.sevenSelected === true;
  return Number.isInteger(data.selectedNumber) && data.selectedNumber >= 10 && data.selectedNumber <= 99 && equal(await digest(String(data.selectedNumber)), row.slot_hash);
}
async function notifyOwnerLogin(user, env) {
  // A notification outage must not lock the owner out of an otherwise valid session.
  if (!env.OWNER_TELEGRAM_BOT_TOKEN || !env.OWNER_TELEGRAM_CHAT_ID) return;
  try {
    await privateOwnerChat(env);
    const reference = 'LOGIN-' + randomHex(8);
    await ownerTelegram(env, [ 'دخول ناجح إلى لوحة المالك', 'معرّف الحساب: ' + user.id,
      'مرجع الدخول (ليس رمز تحقق): ' + reference, 'الوقت UTC: ' + new Date().toISOString(),
      'تم التحقق على الخادم من كلمة المرور وPIN واختيار الخانة.',
      'لا تحتوي هذه الرسالة على كلمة مرور أو PIN أو رمز جلسة.',
    ].join('\n'));
  } catch { console.warn('Owner login notification could not be delivered.'); }
}


// Only authenticated successful logins reach this function. Never send credentials.
async function notifyMerchantLogin(user, request, env) {
  if (user.role !== 'merchant' || env.MERCHANT_TELEGRAM_NOTIFICATIONS_ENABLED !== 'true' ||
      !env.OWNER_TELEGRAM_BOT_TOKEN || !env.OWNER_TELEGRAM_CHAT_ID) return;
  try {
    // At most one attempt per merchant per five minutes; failures are not retried.
    await limit(request, env, 'merchant-telegram-notice', 1, 300000, user.id);
    await privateOwnerChat(env);
    // Fixed production origin, not an untrusted Host or forwarded header.
    const link = 'https://vicksmarket.vicksmarket.workers.dev/?merchant=' + encodeURIComponent(user.id);
    const name = String(user.store_name || 'متجر').replace(/[\r\n\u0000-\u001f\u007f]/g, ' ').slice(0,100);
    await ownerTelegram(env, ['دخول ناجح لتاجر — VICKS MARKET', 'اسم المتجر: ' + name,
      'معرّف التاجر: ' + user.id, 'صفحة المتجر العامة: ' + link,
      'الوقت UTC: ' + new Date().toISOString(),
      'إشعار فقط؛ الرابط لا يسجّل دخولك لحساب التاجر ولا يمنح صلاحياته.',
      'لا تتضمن الرسالة كلمة مرور أو رمز تحقق أو جلسة.'].join('\n'));
  } catch { console.warn('Merchant login notice not delivered or throttled.'); }
}
function queueMerchantLoginNotice(user, request, env, ctx) {
  const task = notifyMerchantLogin(user, request, env);
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(task);
  return task;
}

// Temporary private diagnostics: separate secret, no bootstrap/reset/credential generation.
function diagnosticPage() {
  const html = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>فحص تليجرام الخاص</title><style>body{font:18px system-ui;max-width:600px;margin:40px auto;padding:20px;line-height:1.8}input,button{box-sizing:border-box;width:100%;padding:14px;margin:8px 0;font:inherit}pre{white-space:pre-wrap;direction:ltr;text-align:left;background:#eee;padding:16px}</style><h1>فحص تليجرام الخاص</h1><p>لا ينشئ حسابًا ولا يغيّر حالة التهيئة. أدخل مفتاح الفحص الذي حفظته بنفسك في Cloudflare، وليس توكن البوت.</p><input id="key" type="password" autocomplete="off" placeholder="مفتاح الفحص الخاص"><button id="check">فحص الإعدادات والاتصال فقط</button><button id="send">إرسال رسالة فحص عادية إلى شاتي</button><pre id="out">التهيئة يجب أن تكون مقفولة false.</pre><script>let busy=false;async function run(action){if(busy)return;busy=true;const field=document.getElementById('key');const key=field.value;field.value='';document.querySelectorAll('button').forEach(b=>b.disabled=true);try{const r=await fetch('/api/owner/telegram-diagnostic',{method:'POST',headers:{'Content-Type':'application/json','X-Owner-Diagnostic-Key':key},body:JSON.stringify({action})});document.getElementById('out').textContent=JSON.stringify(await r.json(),null,2)}catch{document.getElementById('out').textContent='NETWORK_ERROR: لم يصل رد مؤكد. لا تكرر الإرسال تلقائيًا.'}finally{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false)}}document.getElementById('check').onclick=()=>run('check');document.getElementById('send').onclick=()=>run('send');</script></html>`;
  return new Response(html, {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}});
}
async function ownerTelegramDiagnostic(request, env) {
  if (request.method !== 'POST') return json({ok:false,code:'METHOD_NOT_ALLOWED'},405);
  const secret=env.OWNER_TELEGRAM_DIAGNOSTIC_KEY;
  if (typeof secret!=='string'||secret.length<32||secret.length>128) return json({ok:false,code:'DIAGNOSTIC_DISABLED'},403);
  await limit(request,env,'owner-telegram-diagnostic-auth',10,3600000);
  const supplied=request.headers.get('X-Owner-Diagnostic-Key')||'';
  if(supplied.length>128||!equal(supplied,secret))return json({ok:false,code:'DIAGNOSTIC_DENIED'},403);
  if(env.OWNER_BOOTSTRAP_ENABLED!=='false')return json({ok:false,code:'DISABLE_BOOTSTRAP_FIRST'},409);
  if(request.headers.get('origin')!==new URL(request.url).origin)return json({ok:false,code:'ORIGIN_REQUIRED'},403);
  const data=await body(request);
  if(!['check','send'].includes(data.action))return json({ok:false,code:'INVALID_ACTION'},400);
  const fail=(code,detail={})=>json({ok:false,code,...detail},502);
  if(typeof env.OWNER_TELEGRAM_BOT_TOKEN!=='string'||!/^\d+:[A-Za-z0-9_-]{20,}$/.test(env.OWNER_TELEGRAM_BOT_TOKEN))return fail('BOT_TOKEN_MISSING_OR_FORMAT');
  if(typeof env.OWNER_TELEGRAM_CHAT_ID!=='string'||!/^[1-9]\d{3,19}$/.test(env.OWNER_TELEGRAM_CHAT_ID))return fail('CHAT_ID_MISSING_OR_FORMAT');
  async function probe(method,payload){
    const started=Date.now();
    const detail={stage:method};
    try{
      const r=await fetch('https://api.telegram.org/bot'+env.OWNER_TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      detail.httpStatus=r.status;
      if(r.status===401||r.status===404)return {error:'BOT_TOKEN_REJECTED',detail};
      if(r.status===403)return {error:'TELEGRAM_FORBIDDEN_CHECK_BLOCK',detail};
      if(r.status===429)return {error:'TELEGRAM_RATE_LIMITED',detail};
      if(!r.ok)return {error:method==='getChat'?'CHAT_LOOKUP_REJECTED':'TELEGRAM_REQUEST_REJECTED',detail};
      let value;
      try{value=await r.json();}catch{return {error:'TELEGRAM_RESPONSE_NOT_JSON',detail};}
      return value.ok===true?{value:value.result}:{error:'TELEGRAM_REQUEST_REJECTED',detail};
    }catch(error){
      // Never return exception text/URLs: tokens can be present in transport errors.
      detail.errorType=['TimeoutError','AbortError','TypeError','SyntaxError'].includes(error?.name)?error.name:'OtherError';
      const message=String(error?.message||'').toLowerCase();
      detail.reason=/timed? ?out|timeout|aborted/.test(message)?'TIMEOUT_OR_ABORT':/dns|resolve|resolution/.test(message)?'DNS':/tls|ssl|certificate/.test(message)?'TLS':/redirect/.test(message)?'REDIRECT':/illegal invocation/.test(message)?'RUNTIME_INVOCATION':'UNCLASSIFIED';
      detail.elapsedMs=Date.now()-started;
      return {error:'NETWORK_OR_TIMEOUT_NO_DELIVERY_GUARANTEE',detail};
    }
  }
  const me=await probe('getMe',{});if(me.error)return fail(me.error,me.detail);
  if(me.value?.is_bot!==true)return fail('BOT_IDENTITY_INVALID');
  const chat=await probe('getChat',{chat_id:env.OWNER_TELEGRAM_CHAT_ID});if(chat.error)return fail(chat.error,chat.detail);
  if(chat.value?.type!=='private'||String(chat.value.id)!==env.OWNER_TELEGRAM_CHAT_ID)return fail('PRIVATE_CHAT_MISMATCH');
  const result={ok:true,code:'CONNECTION_OK',botUsername:typeof me.value.username==='string'?me.value.username:null,bootstrapChanged:false,accountCreated:false};
  if(data.action==='send'){
    await limit(request,env,'owner-telegram-diagnostic-send',3,3600000);
    const sent=await probe('sendMessage',{chat_id:env.OWNER_TELEGRAM_CHAT_ID,text:'فحص اتصال Vicks Market فقط. لا تحتوي هذه الرسالة على بيانات دخول، ولم يتم إنشاء حساب مالك.',protect_content:true});
    if(sent.error)return fail(sent.error,sent.detail);
    result.code='TEST_MESSAGE_ACCEPTED';
  }
  return json(result);
}

// Signup foundation is staged behind runtime flags; never grants email verification from a client boolean.
const EMAIL_TTL_MS = 10 * 60 * 1000;
function foundationOn(env) { return env.SIGNUP_FOUNDATION_ENABLED === 'true'; }
function verificationOn(env) { return foundationOn(env) && env.EMAIL_VERIFICATION_ENABLED === 'true'; }
function signupPublicConfig(request, env) {
  const turnstileEnabled = env.TURNSTILE_ENABLED === 'true';
  return { ok:true, foundationEnabled:foundationOn(env), verificationEnabled:verificationOn(env), emailSendingEnabled:verificationOn(env) && env.EMAIL_DELIVERY_ENABLED==='true', referralRewardPoints:25, turnstileEnabled, turnstileSiteKey:turnstileEnabled && typeof env.TURNSTILE_SITE_KEY==='string' ? env.TURNSTILE_SITE_KEY : '' };
}
async function checkAuthTurnstile(request, data, env, action = 'signup') {
  if(env.TURNSTILE_ENABLED!=='true')return;
  if(typeof env.TURNSTILE_SECRET_KEY!=='string'||!env.TURNSTILE_SECRET_KEY||typeof env.TURNSTILE_SITE_KEY!=='string'||!env.TURNSTILE_SITE_KEY)throw new HttpError(503,'التحقق البشري غير جاهز؛ لم يتم تنفيذ الطلب.');
  if(request.headers.get('origin')!==new URL(request.url).origin)throw new HttpError(403,'مصدر التسجيل غير مسموح');
  const token=data.turnstileToken;
  if(typeof token!=='string'||!token||token.length>2048)throw new HttpError(400,'أكمل التحقق البشري أولًا');
  let result;
  try {
    const r=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:env.TURNSTILE_SECRET_KEY,response:token,remoteip:request.headers.get('cf-connecting-ip')||undefined,idempotency_key:crypto.randomUUID()})});
    if(!r.ok)throw new Error();result=await r.json();
  }catch{throw new HttpError(503,'تعذر التحقق البشري؛ حاول لاحقًا.');}
  if(result.success!==true||result.action!==action||result.hostname!==new URL(request.url).hostname)throw new HttpError(400,'التحقق البشري غير صالح أو انتهت صلاحيته');
}
function makeReferralCode() { return 'VM'+randomHex(6).toUpperCase()+String(secureInteger(10)); }
function referralValue(value) {
  if(value===undefined||value==='')return '';
  if(typeof value!=='string'||value.length>40)throw new HttpError(400,'كود الدعوة غير صالح');
  const code=value.trim().toUpperCase();
  if(!/^[A-Z0-9]{6,24}$/.test(code))throw new HttpError(400,'كود الدعوة يجب أن يتكون من حروف إنجليزية وأرقام');
  return code;
}
async function signupReferral(data,env){
  const code=referralValue(data.referralCode);
  if(!foundationOn(env)){
    if(code)throw new HttpError(503,'نظام الدعوات لم يُفعّل بعد؛ يمكنك التسجيل بدون كود.');
    return null;
  }
  if(!code)return null;
  const row=await env.DB.prepare("SELECT c.account_id,c.code FROM vm_referral_codes c JOIN vm_accounts a ON a.id=c.account_id WHERE c.code=? COLLATE NOCASE AND a.role='merchant'").bind(code).first();
  if(!row||(await deletionTableExists(env)&&await accountDeletion(env,row.account_id)))throw new HttpError(400,'كود الدعوة غير متاح');
  return row;
}
async function ensureReferralCode(user,env){
  let row=await env.DB.prepare('SELECT code FROM vm_referral_codes WHERE account_id=?').bind(user.id).first();
  if(row)return row.code;
  for(let i=0;i<4;i++){
    const code=makeReferralCode();
    try{await env.DB.prepare('INSERT INTO vm_referral_codes(account_id,code,created_at) VALUES(?,?,?)').bind(user.id,code,Date.now()).run();return code;}
    catch(error){if(!/unique constraint/i.test(String(error)))throw error;row=await env.DB.prepare('SELECT code FROM vm_referral_codes WHERE account_id=?').bind(user.id).first();if(row)return row.code;}
  }
  throw new HttpError(503,'تعذر تخصيص كود الدعوة؛ حاول لاحقًا');
}
function mailProviders(env){
  const order=String(env.EMAIL_PROVIDER_ORDER||'brevo,resend,emailjs').split(',').map(x=>x.trim().toLowerCase());
  return [...new Set(order)].filter(name=>{
    if(name==='brevo')return !!(env.BREVO_API_KEY&&env.BREVO_SENDER_EMAIL);
    if(name==='resend')return !!(env.RESEND_API_KEY&&env.RESEND_FROM_EMAIL);
    // Private authorization and server-side requests must also be enabled in EmailJS dashboard.
    if(name==='emailjs')return !!(env.EMAILJS_SERVICE_ID&&env.EMAILJS_TEMPLATE_ID&&env.EMAILJS_PUBLIC_KEY&&env.EMAILJS_PRIVATE_KEY);
    return false;
  });
}
async function deliverVerificationEmail(user,code,challengeId,env,recovery=false){
  const subject=recovery?'رمز استعادة كلمة المرور في Vicks Market':'رمز تأكيد بريدك في Vicks Market';
  const message=(recovery?'رمز استعادة كلمة المرور: ':'رمز تأكيد بريدك: ')+code+'\nصالح لمدة 10 دقائق. لا تشاركه مع أي شخص. إذا لم تطلبه فتجاهل الرسالة.';
  const providers=mailProviders(env);
  for(const provider of providers){
    let url,headers={'Content-Type':'application/json'},payload;
    const idempotency='vm-email-'+challengeId;
    if(provider==='brevo'){
      url='https://api.brevo.com/v3/smtp/email';headers['api-key']=env.BREVO_API_KEY;
      payload={sender:{email:env.BREVO_SENDER_EMAIL,name:'Vicks Market'},to:[{email:user.email}],subject,textContent:message,headers:{IdempotencyKey:idempotency}};
    }else if(provider==='resend'){
      url='https://api.resend.com/emails';headers.Authorization='Bearer '+env.RESEND_API_KEY;headers['Idempotency-Key']=idempotency;
      payload={from:env.RESEND_FROM_EMAIL,to:[user.email],subject,text:message};
    }else{
      url='https://api.emailjs.com/api/v1.0/email/send';
      payload={service_id:env.EMAILJS_SERVICE_ID,template_id:env.EMAILJS_TEMPLATE_ID,user_id:env.EMAILJS_PUBLIC_KEY,accessToken:env.EMAILJS_PRIVATE_KEY,template_params:{to_email:user.email,to_name:user.store_name,verification_code:code,expires_minutes:10,subject,message}};
    }
    try{
      const r=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers,body:JSON.stringify(payload)});
      // Provider HTTP acceptance is not inbox delivery. Never echo provider response bodies.
      if(r.ok){if(r.body)await r.body.cancel();return {status:'sent',provider};}
      const definitive=[400,401,403,404,422,429].includes(r.status);
      if(r.body)await r.body.cancel();
      if(!definitive)return {status:'unknown',provider};
      // A definitive rejection can use the next configured service with the SAME OTP.
    }catch{return {status:'unknown',provider};}
  }
  return {status:'failed',provider:null};
}
async function emailCodeHash(env,challengeId,code){
  if(typeof env.EMAIL_VERIFICATION_PEPPER!=='string'||env.EMAIL_VERIFICATION_PEPPER.length<32)throw new HttpError(503,'تأكيد البريد غير جاهز بعد');
  const key=await crypto.subtle.importKey('raw',encoder.encode(env.EMAIL_VERIFICATION_PEPPER),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(challengeId+':'+code))));
}
// Read-only challenges foundation: never credits points for clicks, ads, or checkout.
async function accountChallenges(request,env){
 if(request.method!=='GET')throw new HttpError(405,'صفحة التحديات للعرض فقط؛ لا توجد مكافأة تُصرف من هذا الطلب.');
 const user=await session(request,env);if(user.role!=='merchant')throw new HttpError(403,'هذه الصفحة للحسابات المسجلة في السوق');
 const schema=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('vm_referral_codes','vm_referral_links','vm_referral_rewards','vm_email_verified','vm_publications','vm_publish_operations')").all();
 const tables=new Set(schema.results.map(x=>x.name)),now=Date.now();
 const referralReady=foundationOn(env)&&['vm_referral_codes','vm_referral_links','vm_referral_rewards','vm_email_verified'].every(n=>tables.has(n));
 const publishingReady=tables.has('vm_publications')&&tables.has('vm_publish_operations');
 const referrals={ready:referralReady,code:null,invitedCount:0,rewardedCount:0,pendingCount:0,earnedPoints:0,rewardPoints:25,rewardsEnabled:referralReady&&env.REFERRAL_REWARDS_ENABLED!=='false',verificationReady:false};
 let emailVerified=false;const activity=[];
 if(referralReady){
  referrals.code=await ensureReferralCode(user,env);
  const invited=await env.DB.prepare('SELECT COUNT(*) AS n FROM vm_referral_links WHERE referrer_id=?').bind(user.id).first();
  const earned=await env.DB.prepare('SELECT COUNT(*) AS n,COALESCE(SUM(points),0) AS points FROM vm_referral_rewards WHERE beneficiary_id=? AND applied=1').bind(user.id).first();
  emailVerified=!!(await env.DB.prepare('SELECT 1 AS yes FROM vm_email_verified WHERE account_id=?').bind(user.id).first());
  Object.assign(referrals,{invitedCount:invited.n,rewardedCount:earned.n,pendingCount:Math.max(0,invited.n-earned.n),earnedPoints:earned.points,verificationReady:verificationOn(env)&&env.EMAIL_DELIVERY_ENABLED==='true'&&typeof env.EMAIL_VERIFICATION_PEPPER==='string'&&env.EMAIL_VERIFICATION_PEPPER.length>=32&&mailProviders(env).length>0});
  const rewards=await env.DB.prepare('SELECT rowid AS event_id,points,created_at FROM vm_referral_rewards WHERE beneficiary_id=? AND applied=1 ORDER BY created_at DESC,invitee_id DESC LIMIT 40').bind(user.id).all();
  for(const r of rewards.results)activity.push({id:'invite-'+r.event_id,type:'referral_reward',label:'مكافأة دعوة مؤكدة',points:r.points,createdAt:r.created_at});
 }
 const publishing={ready:publishingReady,enabled:env.PUBLIC_PUBLISHING_ENABLED==='true'&&!!env.MEDIA?.put&&!!env.MEDIA?.get,activeProducts:0,activeStories:0};
 if(publishingReady){
  const counts=await env.DB.prepare("SELECT kind,COUNT(*) AS n FROM vm_publications WHERE account_id=? AND deleted=0 AND (expires_at IS NULL OR expires_at>?) GROUP BY kind").bind(user.id,now).all();
  for(const r of counts.results){if(r.kind==='product')publishing.activeProducts=r.n;if(r.kind==='story')publishing.activeStories=r.n;}
  const spent=await env.DB.prepare('SELECT request_id,cost,created_at FROM vm_publish_operations WHERE account_id=? AND applied=1 AND cost>0 ORDER BY created_at DESC,request_id DESC LIMIT 40').bind(user.id).all();
  for(const r of spent.results)activity.push({id:'publish-'+r.request_id,type:'publication_fee',label:'تكلفة نشر أو نقل منشور',points:-r.cost,createdAt:r.created_at});
 }
 activity.sort((a,b)=>b.createdAt-a.createdAt||a.id.localeCompare(b.id));
 const tasks=[
  {id:'invite',title:'ادعُ أصدقاءك',icon:'fa-user-plus',rewardPoints:25,rewardAvailable:referrals.rewardsEnabled&&referrals.verificationReady,status:!referralReady?'unavailable':!referrals.rewardsEnabled?'paused':!referrals.verificationReady?'pending_connection':'available',description:'25 نقطة لكل حساب جديد يسجل بكودك ثم يؤكد بريده فعليًا، مرة واحدة فقط. فتح الرابط أو التسجيل وحده لا يمنح نقاطًا.'},
  {id:'publish-product',title:'انشر منتجاتك',icon:'fa-box-open',rewardPoints:null,rewardAvailable:false,status:publishing.enabled&&publishing.ready?'no_reward':'pending_connection',description:'انشر منتجًا واضحًا بصور وتفاصيل كاملة. النشر ليس مهمة تمنح نقاطًا حاليًا، وقد تكون للمول تكلفة نقاط.'},
  {id:'publish-story',title:'عرّف الناس بعرضك',icon:'fa-photo-film',rewardPoints:null,rewardAvailable:false,status:publishing.enabled&&publishing.ready?'no_reward':'pending_connection',description:'جهّز ستوري بصورة أو فيديو. لا توجد مكافأة نقاط مقابل النشر في هذه المرحلة.'},
  {id:'share',title:'شارك دعوة الموقع',icon:'fa-share-nodes',rewardPoints:null,rewardAvailable:false,status:referralReady?'no_reward':'unavailable',description:'شارك رابط دعوتك. لا تُصرف نقاط مقابل الضغط على المشاركة أو النسخ؛ المكافأة مرتبطة بدعوة مؤكدة على الخادم فقط.'},
  {id:'watch-ad',title:'شاهد إعلانًا',icon:'fa-circle-play',rewardPoints:null,rewardAvailable:false,status:'coming_soon',description:'غير مفعّل. يلزم ربط مزود إعلانات وإثبات مشاهدة من الخادم قبل تحديد المكافأة.'},
  {id:'top-up',title:'مكافآت الشحن',icon:'fa-wallet',rewardPoints:null,rewardAvailable:false,status:'coming_soon',description:'غير مفعّل. لن تُمنح نقاط إلا بعد ربط الدفع والتحقق من نجاح العملية فعليًا. لم تُحدد مكافأة الشحن بعد.'}
 ];
 return json({ok:true,accountId:user.id,balance:user.points,updatedAt:now,foundationOnly:true,emailVerified,referrals,publishing,tasks,activity:activity.slice(0,40),activityLimit:40,historyComplete:false,historyNote:'هذا سجل آخر الحركات المتاحة من الدعوات المؤكدة ورسوم النشر فقط؛ قد يشمل الرصيد عمليات أقدم لا تظهر هنا، وليس كشف حساب شاملًا.'});
}

async function signupFoundationRoute(request,env,path){
  if(!foundationOn(env))throw new HttpError(503,'نظام تأكيد البريد والدعوات قيد التجهيز؛ لم يتم إرسال أي كود.');
  const user=await session(request,env);
  if(user.role!=='merchant')throw new HttpError(403,'هذه الخدمة لحسابات العملاء فقط');
  if(path==='/api/account/referrals'&&request.method==='GET'){
    const code=await ensureReferralCode(user,env);
    const verified=await env.DB.prepare('SELECT verified_at FROM vm_email_verified WHERE account_id=?').bind(user.id).first();
    const invited=await env.DB.prepare('SELECT COUNT(*) AS n FROM vm_referral_links WHERE referrer_id=?').bind(user.id).first();
    const earned=await env.DB.prepare('SELECT COUNT(*) AS n,COALESCE(SUM(points),0) AS points FROM vm_referral_rewards WHERE beneficiary_id=? AND applied=1').bind(user.id).first();
    return json({ok:true,code,emailVerified:!!verified,invitedCount:invited.n,rewardedCount:earned.n,earnedPoints:earned.points,rewardPoints:25,rewardsEnabled:env.REFERRAL_REWARDS_ENABLED!=='false',emailSendingEnabled:verificationOn(env)&&env.EMAIL_DELIVERY_ENABLED==='true'});
  }
  if(!verificationOn(env))throw new HttpError(503,'تأكيد البريد مؤجّل حتى اكتمال الربط؛ لم يتم إرسال كود.');
  if(request.method!=='POST')throw new HttpError(405,'طريقة غير مسموحة');
  if(request.headers.get('origin')!==new URL(request.url).origin)throw new HttpError(403,'مصدر الطلب غير مسموح');
  if(path==='/api/auth/email/request'){
    if(env.EMAIL_DELIVERY_ENABLED!=='true')throw new HttpError(503,'إرسال البريد غير مفعّل بعد؛ لم يتم إرسال كود.');
    if(!mailProviders(env).length)throw new HttpError(503,'خدمات البريد لم تكتمل إعداداتها بعد؛ لم يتم إرسال كود.');
    const verified=await env.DB.prepare('SELECT verified_at FROM vm_email_verified WHERE account_id=?').bind(user.id).first();
    if(verified)return json({ok:true,alreadyVerified:true});
    await limit(request,env,'email-request-ip',6,3600000);
    await limit(request,env,'email-request-account',3,3600000,user.id);
    const now=Date.now(),id=randomHex(16),code=String(secureInteger(1000000)).padStart(6,'0');
    const hash=await emailCodeHash(env,id,code);
    const reserve=await env.DB.prepare(`INSERT INTO vm_email_challenges(account_id,challenge_id,code_hash,status,attempts,expires_at,updated_at,claim_id,provider) VALUES(?,?,?,'sending',0,?,?,NULL,NULL)
      ON CONFLICT(account_id) DO UPDATE SET challenge_id=excluded.challenge_id,code_hash=excluded.code_hash,status='sending',attempts=0,expires_at=excluded.expires_at,updated_at=excluded.updated_at,claim_id=NULL,provider=NULL
      WHERE vm_email_challenges.updated_at<=? AND (vm_email_challenges.status NOT IN ('sending','unknown') OR vm_email_challenges.expires_at<=?)
      RETURNING challenge_id`).bind(user.id,id,hash,now+EMAIL_TTL_MS,now,now-60000,now).first();
    if(!reserve)throw new HttpError(429,'انتظر قبل طلب كود آخر؛ لا تعِد الإرسال تلقائيًا.');
    const delivery=await deliverVerificationEmail(user,code,id,env);
    await env.DB.prepare('UPDATE vm_email_challenges SET status=?,provider=?,updated_at=? WHERE account_id=? AND challenge_id=? AND status=\'sending\'').bind(delivery.status,delivery.provider,Date.now(),user.id,id).run();
    if(delivery.status==='unknown')return json({ok:false,code:'EMAIL_DELIVERY_UNKNOWN',error:'لم يتأكد قبول الإرسال. إذا وصلك الكود يمكنك إدخاله؛ لا تكرر الطلب الآن.'},502);
    if(delivery.status!=='sent')throw new HttpError(503,'رفضت خدمات البريد الإرسال؛ لم يتم تأكيد البريد أو إضافة نقاط.');
    return json({ok:true,message:'قبلت خدمة البريد طلب الإرسال؛ راجع الوارد والرسائل غير المرغوب فيها.',expiresInSeconds:600});
  }
  if(path==='/api/auth/email/verify'){
    const data=await body(request);
    if(typeof data.code!=='string'||!/^\d{6}$/.test(data.code))throw new HttpError(400,'أدخل كود التأكيد المكوّن من 6 أرقام');
    await limit(request,env,'email-verify-account',10,3600000,user.id);
    const done=await env.DB.prepare('SELECT verified_at FROM vm_email_verified WHERE account_id=?').bind(user.id).first();
    if(done)return json({ok:true,alreadyVerified:true,rewardGranted:false});
    const now=Date.now();
    const challenge=await env.DB.prepare("UPDATE vm_email_challenges SET attempts=attempts+1 WHERE account_id=? AND status IN ('sent','unknown') AND expires_at>? AND attempts<5 RETURNING challenge_id,code_hash").bind(user.id,now).first();
    if(!challenge||!equal(challenge.code_hash,await emailCodeHash(env,challenge.challenge_id,data.code)))throw new HttpError(400,'الكود غير صحيح أو انتهت صلاحيته أو تجاوز عدد المحاولات');
    const claim=randomHex(16),rewardEnabled=env.REFERRAL_REWARDS_ENABLED!=='false'?1:0;
    const claimExists="EXISTS(SELECT 1 FROM vm_email_challenges c WHERE c.account_id=? AND c.claim_id=?)";
    await env.DB.batch([
      env.DB.prepare("UPDATE vm_email_challenges SET status='consumed',claim_id=?,updated_at=? WHERE account_id=? AND challenge_id=? AND status IN ('sent','unknown') AND expires_at>? AND attempts<=5").bind(claim,now,user.id,challenge.challenge_id,now),
      env.DB.prepare('INSERT OR IGNORE INTO vm_email_verified(account_id,verified_at) SELECT ?,? WHERE '+claimExists).bind(user.id,now,user.id,claim),
      env.DB.prepare(`INSERT OR IGNORE INTO vm_referral_rewards(invitee_id,beneficiary_id,points,applied,created_at)
        SELECT l.invitee_id,l.referrer_id,25,0,? FROM vm_referral_links l JOIN vm_accounts a ON a.id=l.referrer_id
        WHERE l.invitee_id=? AND a.role='merchant' AND ?=1 AND `+claimExists).bind(now,user.id,rewardEnabled,user.id,claim),
      env.DB.prepare('UPDATE vm_accounts SET points=points+25 WHERE id=(SELECT beneficiary_id FROM vm_referral_rewards WHERE invitee_id=? AND applied=0) AND '+claimExists).bind(user.id,user.id,claim),
      env.DB.prepare('UPDATE vm_referral_rewards SET applied=1 WHERE invitee_id=? AND applied=0 AND '+claimExists).bind(user.id,user.id,claim),
    ]);
    const verified=await env.DB.prepare('SELECT verified_at FROM vm_email_verified WHERE account_id=?').bind(user.id).first();
    if(!verified)throw new HttpError(409,'تم استخدام المحاولة؛ حدّث حالة الحساب');
    return json({ok:true,emailVerified:true,message:'تم تأكيد بريدك الإلكتروني.'});
  }
  throw new HttpError(404,'المسار غير موجود');
}

async function prepareDatabase(env) {
  try { await ensureSchema(env); }
  catch (error) {
    if (error?.code === 'DB_MISSING') throw new HttpError(503, DB_MISSING_MESSAGE);
    console.error('Vicks schema init failed:', String(error?.message || error).slice(0, 300));
    throw new HttpError(503, 'تعذرت تهيئة جداول قاعدة البيانات تلقائيًا (SCHEMA_INIT_FAILED). تأكد أن D1 المربوطة هي vicks_market وراجع Logs في Cloudflare، أو اضبط AUTO_MIGRATE=false وطبّق ملفات الجداول يدويًا.');
  }
}

export async function handleApi(request, env, ctx = {}) {
  env = normalizeEnv(env);
  const { pathname, searchParams } = new URL(request.url);
  if (pathname === '/api/system/status' && request.method === 'GET') {
    // Public, read-only and secret-free: only binding names and ok/missing states.
    if (env.DB && typeof env.DB.prepare === 'function') { try { await ensureSchema(env); } catch { /* reported below */ } }
    const status = await bindingStatus(env, searchParams.get('deep') === '1');
    return json(status, status.ok ? 200 : 503, { 'Cache-Control': 'no-store' });
  }
  if (pathname === '/api/auth/signup/config' && request.method === 'GET') return json(signupPublicConfig(request,env));
  if(pathname.startsWith('/api/owner/temporary/'))return handleOwnerTemporary(request,env,{HttpError,json,body,limit,digest,randomHex,passwordHash,equal,secureInteger,privateOwnerChat,ownerTelegram,publicAccount,sessionCookie,SESSION_MS,notifyOwnerLogin});
  if (pathname === '/api/health' && request.method === 'GET') {
    requireDatabase(env);
    await prepareDatabase(env);
    await env.DB.prepare('SELECT 1 AS ok').first();
    const tables = await env.DB.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('vm_accounts','vm_sessions','vm_merchant_state','vm_rate_limits')").first();
    const ready = tables?.n === 4;
    return json({ ok: ready, database: 'D1', schemaReady: ready }, ready ? 200 : 503);
  }
  if (request.method === 'POST') checkOrigin(request);
  if (pathname === '/api/pattern-alert') {
    return json({ ok: false, error: 'تم إيقاف إرسال نمط الدخول. لا تُرسل بيانات التحقق إلى Telegram.' }, 410);
  }
  if(pathname==='/api/legal/config'&&request.method==='GET')return json({ok:true,version:LEGAL_VERSION,privacyUrl:'/?legal=privacy',termsUrl:'/?legal=terms',draft:!env.PRIVACY_CONTACT_EMAIL,contactEmail:env.PRIVACY_CONTACT_EMAIL||null});
  requireDatabase(env);
  await prepareDatabase(env);
  if (pathname === '/api/catalog' || pathname.startsWith('/api/publishing/') || pathname.startsWith('/api/media/') || pathname === '/api/merchant/publications' || pathname.startsWith('/api/merchant/publications/') || /^\/api\/products\/[a-f0-9]{32}(?:\/rating)?$/.test(pathname)) {
    return handlePublishing(request,env,{HttpError,json,body,text,session,limit,randomHex,digest,readState});
  }
  if(['/api/account/deletion','/api/account/deletion/request'].includes(pathname))return handleAccountDeletion(request,env,{HttpError,json,session,body,limit,passwordHash,equal,digest});
  if(pathname.startsWith('/api/community/'))return handleCommunity(request,env,{HttpError,json,session,body,text,limit,randomHex});
  if(pathname==='/api/reports'||pathname==='/api/blocks'||pathname.startsWith('/api/moderation/'))return handleModeration(request,env,{HttpError,json,session,body,text,limit,digest,randomHex});
  if(pathname==='/api/owner/operations'&&request.method==='GET'){
    const u=await session(request,env);if(u.role!=='owner')throw new HttpError(403,'هذه الصفحة للمالك فقط');
    const schema=await deletionTableExists(env),heartbeat=schema?await env.DB.prepare('SELECT last_success_at FROM vm_deletion_maintenance WHERE id=1').first():null;
    const last=heartbeat?.last_success_at||null;
    const tables=new Set((await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(x=>x.name));
    return json({ok:true,checkedAt:Date.now(),database:true,publishing:{enabled:env.PUBLIC_PUBLISHING_ENABLED==='true',schemaReady:tables.has('vm_publications'),mediaReady:!!(env.MEDIA?.get&&env.MEDIA?.put&&env.MEDIA?.delete)},community:{enabled:env.COMMUNITY_ENABLED==='true',schemaReady:await communityReady(env)},deletion:{enabled:env.ACCOUNT_DELETION_ENABLED==='true',schemaReady:schema,lastSuccessAt:last,schedulerReady:!!last&&Date.now()-last<1200000&&Date.now()>=last,pendingAccounts:schema?(await env.DB.prepare('SELECT COUNT(*) AS n FROM vm_account_deletions').first()).n:0,mediaQueue:schema?(await env.DB.prepare('SELECT COUNT(*) AS n FROM vm_deletion_media_jobs').first()).n:0},email:signupPublicConfig(request,env),communityMediaQueue:tables.has('vm_community_media_jobs')?(await env.DB.prepare('SELECT COUNT(*) AS n FROM vm_community_media_jobs').first()).n:0});
  }
  const merchantProfileMatch = pathname.match(/^\/api\/merchants\/([0-9]{10})\/profile$/);
  if (merchantProfileMatch && request.method === 'GET') {
    await limit(request,env,'public-merchant-profile',60,60000);
    const merchant = await env.DB.prepare("SELECT id,store_name,phone,country FROM vm_accounts WHERE id=? AND role='merchant'").bind(merchantProfileMatch[1]).first();
    if (!merchant || (await deletionTableExists(env) && await accountDeletion(env,merchant.id))) throw new HttpError(404,'المتجر غير متاح');
    const row=await env.DB.prepare('SELECT data FROM vm_merchant_state WHERE account_id=?').bind(merchant.id).first();
    let profile={};try{profile=JSON.parse(row?.data||'{}').profile||{};}catch{}
    return json({ok:true,merchant:{id:merchant.id,storeName:merchant.store_name,phone:merchant.phone||'',country:merchant.country||'',city:typeof profile.city==='string'?profile.city:'',bio:typeof profile.bio==='string'?profile.bio:''}});
  }
  const merchantLocationMatch = pathname.match(/^\/api\/merchants\/([0-9]{10})\/location$/);
  if (merchantLocationMatch && request.method === 'GET') {
    const merchant = await env.DB.prepare("SELECT * FROM vm_accounts WHERE id=? AND role='merchant'").bind(merchantLocationMatch[1]).first();
    if (!merchant||(await deletionTableExists(env)&&await accountDeletion(env,merchant.id))) throw new HttpError(404,'حساب التاجر غير موجود');
    const snapshot = await readState(merchant,env);
    return json({ok:true,accountId:merchant.id,country:merchant.country,city:snapshot.profile.city});
  }
  if (pathname === '/api/account/challenges') return accountChallenges(request,env);
  if (['/api/account/referrals','/api/auth/email/request','/api/auth/email/verify'].includes(pathname)) return signupFoundationRoute(request,env,pathname);
  if (pathname === '/api/owner/telegram-diagnostic') return ownerTelegramDiagnostic(request, env);
  if(pathname==='/api/owner/bootstrap/diagnostic')return ownerBootstrapDiagnostic(request,env);
  if (pathname === '/api/owner/bootstrap' || pathname === '/api/owner/bootstrap/status') return ownerSetupRoute(request, env);
  if ((pathname === '/api/auth/google/start' || pathname === GOOGLE_CALLBACK) && request.method === 'GET') return handleGoogle(request, env, ctx);
  if ((pathname === '/api/auth/facebook/start' || pathname === FACEBOOK_CALLBACK) && request.method === 'GET') return handleFacebook(request, env, ctx);
  if (['/api/auth/social/facebook', '/api/auth/social/facebook/start'].includes(pathname) && request.method === 'GET') return handleFacebook(new Request(new URL('/api/auth/facebook/start' + new URL(request.url).search, request.url), request), env, ctx);
  if (['/api/auth/social/google', '/api/auth/social/google/start'].includes(pathname) && request.method === 'GET') return handleGoogle(new Request(new URL('/api/auth/google/start' + new URL(request.url).search, request.url), request), env, ctx);
  if (pathname === '/api/auth/signup' && request.method === 'POST') {
    await limit(request, env, 'signup', 5, 3600000);
    const data = await body(request);
    const consent=legalConsent(data);
    const email = emailValue(data.email); const password = passwordValue(data.password, 8);
    const storeName = text(data.storeName, 'storeName', 100, 2);
    const phone = text(data.phone || '', 'phone', 30);
    const country = text(data.country || '', 'country', 80);
    // City lives in the existing server-owned merchant snapshot: no schema migration.
    const city = data.city === undefined ? '' : text(data.city, 'city', 80, 2);
    await checkAuthTurnstile(request,data,env);
    const referral=await signupReferral(data,env);
    const id = String(1000000000n + BigInt('0x' + randomHex(8)) % 9000000000n);
    const salt = randomHex(16); const hash = await passwordHash(password, salt);
    const user = { id, email, store_name: storeName, phone, country, points: 0, role: 'merchant' };
    try {
      const inserts=[
        env.DB.prepare('INSERT INTO vm_accounts(id,email,password_hash,password_salt,store_name,phone,country,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(id, email, hash, salt, storeName, phone, country, Date.now()),
        env.DB.prepare('INSERT INTO vm_merchant_state(account_id,data,updated_at) VALUES(?,?,?)').bind(id, JSON.stringify({profile:{city},legalConsent:consent}), Date.now()),
      ];
      if(foundationOn(env)){
        inserts.push(env.DB.prepare('INSERT INTO vm_referral_codes(account_id,code,created_at) VALUES(?,?,?)').bind(id,makeReferralCode(),Date.now()));
        if(referral)inserts.push(env.DB.prepare('INSERT INTO vm_referral_links(invitee_id,referrer_id,code,created_at) VALUES(?,?,?,?)').bind(id,referral.account_id,referral.code,Date.now()));
      }
      await env.DB.batch(inserts);
    } catch (error) {
      if (/unique constraint/i.test(String(error))) throw new HttpError(409, 'تعذر إنشاء الحساب؛ جرّب تسجيل الدخول إن كان البريد مسجلاً');
      throw error;
    }
    return createSession(user, request, env);
  }
  if ((pathname === '/api/auth/login' || pathname === '/api/owner/login') && request.method === 'POST') {
    const owner = pathname === '/api/owner/login';
    try { await limit(request, env, owner ? 'owner-login' : 'login', owner ? 3 : 10, owner ? 10800000 : 900000); }
    catch (error) { if (owner && error instanceof HttpError && error.status === 429) await ownerLoginFailed(request, env, ctx); throw error; } // blocked attempts still count
    const data = await body(request); const email = emailValue(data.email); const password = passwordValue(data.password, 1);
    const user = await env.DB.prepare('SELECT * FROM vm_accounts WHERE email=?').bind(email).first();
    // Use the same PBKDF2 work for a missing account; no demo credentials accepted.
    const hash = await passwordHash(password, user?.password_salt || '00000000000000000000000000000000');
    let valid = !!user && equal(hash, user.password_hash) && (owner || user.role !== 'owner');
    if (owner) {
      const pin = typeof data.pin === 'string' && data.pin.length <= 200 ? data.pin : '';
      const pinHash = await passwordHash(pin, user?.pin_salt || '00000000000000000000000000000000');
      valid = valid && user.role === 'owner' && !!user.pin_hash && equal(pinHash, user.pin_hash);
      if (valid) valid = await ownerSelectedValue(user, data, env);
    }
    if (!valid) { if (owner) await ownerLoginFailed(request, env, ctx); throw new HttpError(401, 'بيانات الدخول غير صحيحة'); }
    const rateKey = await digest(`${owner ? 'owner-login' : 'login'}:${request.headers.get('cf-connecting-ip') || 'unknown'}`);
    await env.DB.prepare('DELETE FROM vm_rate_limits WHERE key=?').bind(rateKey).run();
    const response = await createSession(user, request, env);
    if (owner) { await ownerLoginReset(request, env); await notifyOwnerLogin(user, env); }
    else queueMerchantLoginNotice(user, request, env, ctx);
    return response;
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
    for (const [key, max] of Object.entries({ storeName: 100, phone: 30, country: 80, city: 80, telegram: 100, bio: 2000, avatar: 200000 })) {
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
    const snapshot = { ...(current.legalConsent ? {legalConsent:current.legalConsent} : {}), profile: { city: profile.city || '', telegram: profile.telegram || '', bio: profile.bio || '', avatar: profile.avatar || '' }, settings };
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
    // Open to everyone (no login). Abuse is bounded by same-origin checks + a per-IP hourly limit.
    checkOrigin(request); await limit(request, env, 'ai', 30, 3600000);
    if (!env.AI?.run) throw new HttpError(503, 'خدمة AI غير مربوطة');
    const data = await body(request);
    if (data.image) throw new HttpError(501, 'تحليل الصور غير مهيأ');
    const prompt = text(data.prompt, 'prompt', 2000, 1);
    const result = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', { messages: [{ role: 'system', content: 'أنت Vicks AI مساعد متجر فيكس ماركت. أجب بالعربية بإيجاز ووضوح ولباقة، وساعد المستخدم في البحث عن المنتجات والعروض والتواصل مع التجار. لا تذكر معلومات دفع أو بيانات خاصة ولا تدّعِ أنك نفّذت طلبًا أو شراءً.' }, { role: 'user', content: prompt }], max_tokens: 400 });
    if (typeof result?.response !== 'string') throw new HttpError(502, 'تعذر الحصول على رد من AI');
    return json({ ok: true, text: result.response });
  }
  if (pathname === '/api/search/visual') return json({ ok: false, error: 'البحث بالصور غير مهيأ' }, 501);
  if (pathname === '/api/owner/gate' && request.method === 'POST') {
    checkOrigin(request);
    await limit(request, env, 'owner-gate', 8, 600000);
    const data = await body(request);
    return json({ ok: ownerTrigger(env, String(data.value ?? '').trim()) });
  }
  if (pathname === '/api/auth/recovery/request' && request.method === 'POST') {
    await limit(request, env, 'recovery-request', 5, 3600000);
    const data = await body(request);
    const email = emailValue(data.email);
    if (env.TURNSTILE_ENABLED === 'true') await checkAuthTurnstile(request, data, env, 'recovery');
    await limit(request, env, 'recovery-email', 3, 3600000, email);
    if (!mailProviders(env).length) throw new HttpError(503, 'خدمة البريد غير مهيأة؛ لم يتم إرسال رمز.');
    const reply = () => json({ ok: true, expiresInSeconds: 600, resendAfterSeconds: 45, message: 'إذا كان البريد مسجلاً فقد أُرسل رمز التحقق.' });
    const account = await env.DB.prepare("SELECT id,email,password_hash FROM vm_accounts WHERE email=? AND role='merchant'").bind(email).first();
    if (!account || String(account.password_hash).startsWith('!')) return reply();
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');
    const hash = await emailCodeHash(env, 'recovery:' + account.id, code);
    await env.DB.prepare('INSERT INTO vm_recovery_challenges(account_id,code_hash,attempts,expires_at,created_at) VALUES(?,?,0,?,?) ON CONFLICT(account_id) DO UPDATE SET code_hash=excluded.code_hash,attempts=0,expires_at=excluded.expires_at,created_at=excluded.created_at').bind(account.id, hash, Date.now() + 600000, Date.now()).run();
    const delivery = await deliverVerificationEmail(account, code, 'recovery-' + randomHex(8), env, true);
    if (delivery.status === 'failed') { await env.DB.prepare('DELETE FROM vm_recovery_challenges WHERE account_id=?').bind(account.id).run(); throw new HttpError(502, 'تعذر إرسال رمز الاستعادة الآن'); }
    return reply();
  }
  if (['/api/auth/recovery/confirm', '/api/auth/recovery/verify', '/api/auth/recovery/reset'].includes(pathname) && request.method === 'POST') {
    await limit(request, env, 'recovery-confirm', 10, 3600000);
    const data = await body(request);
    const email = emailValue(data.email);
    await limit(request, env, 'recovery-confirm-email', 6, 3600000, email);
    const code = String(data.code ?? data.otp ?? '');
    const next = passwordValue(data.password ?? data.newPassword, 8);
    const bad = () => { throw new HttpError(400, 'الرمز غير صحيح أو منتهي'); };
    if (!/^\d{4}$/.test(code)) bad();
    const account = await env.DB.prepare("SELECT id,password_hash FROM vm_accounts WHERE email=? AND role='merchant'").bind(email).first();
    if (!account || String(account.password_hash).startsWith('!')) bad();
    const ch = await env.DB.prepare('UPDATE vm_recovery_challenges SET attempts=attempts+1 WHERE account_id=? AND expires_at>? AND attempts<5 RETURNING code_hash').bind(account.id, Date.now()).first();
    if (!ch) bad();
    if (!equal(await emailCodeHash(env, 'recovery:' + account.id, code), ch.code_hash)) bad();
    const salt = randomHex(16);
    await env.DB.batch([
      env.DB.prepare('UPDATE vm_accounts SET password_hash=?,password_salt=? WHERE id=?').bind(await passwordHash(next, salt), salt, account.id),
      env.DB.prepare('DELETE FROM vm_sessions WHERE account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM vm_recovery_challenges WHERE account_id=?').bind(account.id)
    ]);
    return json({ ok: true, message: 'تم تغيير كلمة المرور؛ سجّل الدخول بها.' });
  }
  if (pathname.startsWith('/api/auth/recovery') || pathname.startsWith('/api/auth/social')) return json({ ok: false, error: 'خدمة البريد أو تسجيل الدخول الاجتماعي غير مهيأة؛ لم يتم تنفيذ العملية.' }, 501);
  return json({ ok: false, error: 'المسار غير موجود' }, 404);
}
export default {
  async scheduled(controller,env,ctx){env=normalizeEnv(env);const task=(async()=>{await runDeletionMaintenance(env);await communityMaintenance(env);})();if(ctx?.waitUntil){ctx.waitUntil(task);return;}await task;},
  async fetch(request, env, ctx) {
    env = normalizeEnv(env);
    const path = new URL(request.url).pathname;
    if ((path === '/owner-telegram-check' || path === '/api/owner/telegram-check') && request.method === 'GET') return diagnosticPage();
    if (path === '/api' || path.startsWith('/api/')) {
      try { return await handleApi(request, env, ctx); }
      catch (error) {
        if (error instanceof HttpError) return json({ ok: false, error: error.message, message: error.message }, error.status, error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : {});
        // No SQL, secrets, password hashes or provider responses in client errors/logs.
        console.error('Vicks API failed; check D1 binding and migration status.');
        return json({ ok: false, error: 'تعذر تنفيذ الطلب. تحقق من ربط DB وتطبيق ملفات الجداول.' }, 503);
      }
    }
    // Defense in depth in addition to .assetsignore: never publish server/config/test source.
    if (/(?:^|\/)(?:(?:worker|schema|moderation-server|publishing-server|account-deletion-server|community-server|owner-temporary-server)\.js|wrangler\.[^/]+|server-reference\.js|package[^/]*\.json|[^/]*\.sql|[^/]*\.md|\.[^/]+)$/.test(path) || /^\/(?:migrations|tests|tools)\//.test(path)) return new Response('Not found', { status: 404 });
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
  },
};
