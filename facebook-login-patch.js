// =====================================================================
// تسجيل الدخول بـ Facebook لـ vicksmarket  (مبني على نفس منطق Google الموجود)
//
// التركيب (خطوتين فقط داخل Cloudflare ← Workers ← vicksmarket ← Edit code):
//
// 1) الصق الجزء "A" كله مرة واحدة فوق السطر:
//        async function handleGoogle(request, env, ctx = {}) {
//
// 2) ضيف الجزء "B" (سطر واحد) فوق السطر اللي فيه:
//        if ((pathname === "/api/auth/google/start" || pathname === GOOGLE_CALLBACK) ...
//
// المتغيرات المطلوبة في Settings ← Variables:
//    FACEBOOK_APP_ID        (موجود عندك كـ Secret)
//    FACEBOOK_APP_SECRET    (Secret - جديد)
//    FACEBOOK_REDIRECT_URI  (Text) = https://vicksmarket.vicksmarket.workers.dev/api/auth/facebook/callback
//
// جداول القاعدة (vm_facebook_identities و vm_facebook_oauth) اتعملت بالفعل.
// =====================================================================


// ======================= A) الصق ده فوق handleGoogle =======================

var FACEBOOK_COOKIE = "__Host-vm_facebook";
var FACEBOOK_CALLBACK = "/api/auth/facebook/callback";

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
    const config2 = facebookConfig(request, env);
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


// ======================= B) سطر واحد في الـ router =======================
// ضيفه فوق سطر google/start في الـ router:

  if ((pathname === "/api/auth/facebook/start" || pathname === FACEBOOK_CALLBACK) && request.method === "GET") return handleFacebook(request, env, ctx);
