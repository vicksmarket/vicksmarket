// Fixed-destination owner login challenges. No permanent account/credential changes.
const TTL=60000,COOLDOWN=15000;
const clockSQL="CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
async function schemaReady(env){
 if(!env.DB?.prepare)return false;
 const r=await env.DB.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('vm_owner_temporary_logins','vm_owner_temporary_gate')").first();return r?.n===2;
}
function configured(request,env){return env.OWNER_TEMP_LOGIN_ENABLED==='true'&&env.OWNER_BOOTSTRAP_ORIGIN===new URL(request.url).origin&&env.OWNER_BOOTSTRAP_ORIGIN.startsWith('https://');}
export async function handleOwnerTemporary(request,env,h){
 const {HttpError:E,json,body,limit,digest,randomHex,passwordHash,equal,secureInteger,privateOwnerChat,ownerTelegram,publicAccount,sessionCookie,SESSION_MS,notifyOwnerLogin}=h;
 const path=new URL(request.url).pathname;
 const fail=(status,message)=>{throw new E(status,message);};
 const enabled=env.OWNER_TEMP_LOGIN_ENABLED==='true',ready=await schemaReady(env),available=ready&&configured(request,env);
 if(path==='/api/owner/temporary/config'&&request.method==='GET')return json({ok:true,enabled,available,ttlSeconds:60,cooldownSeconds:15,message:!enabled?'الدخول المؤقت غير مفعّل.':!available?'الدخول المؤقت غير جاهز؛ راجع إعدادات الخادم والجداول.':'صل الدوائر لإرسال بيانات دخول مؤقتة إلى محادثة المالك الخاصة.'});
 if(request.method!=='POST')fail(405,'طريقة غير مسموحة');
 if(!available)fail(503,'الدخول المؤقت غير مفعّل أو غير جاهز؛ لم يتم تغيير حساب المالك.');
 if(request.headers.get('origin')!==new URL(request.url).origin||request.headers.get('sec-fetch-site')==='cross-site')fail(403,'مصدر الطلب غير مسموح');
 const d=await body(request),db=env.DB;
 if(path==='/api/owner/temporary/request'){
  if(d.patternComplete!==true)fail(400,'صل الدوائر الثلاث أولًا.');
  // Reject caller-controlled destinations or account changes, even if extra fields are supplied.
  if(Object.keys(d).some(k=>k!=='patternComplete'))fail(400,'طلب غير صالح؛ الوجهة وهوية المالك يحددهما الخادم.');
  await limit(request,env,'owner-temp-request-ip',6,300000);
  await limit(request,env,'owner-temp-request-global',20,3600000,'fixed-owner-chat');
  const owners=(await db.prepare("SELECT id FROM vm_accounts WHERE role='owner' ORDER BY id LIMIT 2").all()).results;
  if(owners.length!==1)fail(409,'يلزم حساب مالك واحد مهيّأ مسبقًا؛ لم ننشئ حسابًا أو نغيّر أي بيانات.');
  const ownerId=owners[0].id,id=randomHex(32),now=Date.now();
  const gate=await db.prepare('UPDATE vm_owner_temporary_gate SET request_id=?,busy_until=?,last_requested_at=? WHERE id=1 AND busy_until<=? AND last_requested_at<=? RETURNING id').bind(id,now+45000,now,now,now-COOLDOWN).first();
  if(!gate)fail(429,'انتظر انتهاء الطلب الحالي أو مرور 15 ثانية قبل توصيل الدوائر مجددًا.');
  try{
   await privateOwnerChat(env);
   const email='owner-temp-'+randomHex(10)+'@owner.invalid',password=randomHex(20),pin=String(secureInteger(1000000)).padStart(6,'0');
   const salt=randomHex(16),pinSalt=randomHex(16),target=10+secureInteger(90),slots=[target];
   while(slots.length<7){const n=10+secureInteger(90);if(!slots.includes(n))slots.push(n);}
   for(let i=slots.length-1;i>0;i--){const j=secureInteger(i+1);[slots[i],slots[j]]=[slots[j],slots[i]];}
   await db.prepare("INSERT INTO vm_owner_temporary_logins(request_id,owner_id,email,password_hash,password_salt,pin_hash,pin_salt,slot_hash,slots_json,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,'sending',?)").bind(id,ownerId,email,await passwordHash(password,salt),salt,await passwordHash(pin,pinSalt),pinSalt,await digest(String(target)),JSON.stringify(slots),Date.now()).run();
   // Plaintext is held only for this message; never returned to the requester or stored in SQL.
   const delivery=await ownerTelegram(env,[
    'دخول مؤقت لمالك VICKS MARKET — ليس تغييرًا لبيانات الحساب',
    'مرجع الطلب: '+id,
    'بريد الدخول المؤقت: '+email,
    'هذا معرّف دخول وليس صندوق بريد حقيقيًا.',
    'كلمة المرور المؤقتة: '+password,
    'PIN (ستة أرقام، احتفظ بالأصفار): '+pin,
    'اختَر الخانة التي تحمل الرقم: '+target,
    'صلاحية الدخول: 60 ثانية من تفعيل الطلب بعد تأكيد الإرسال، ولمرة واحدة.',
    'لا تستخدم الرسالة إلا بعد تأكيد الإرسال في صفحة الدخول. الإصدار الجديد الناجح يلغي السابق.',
    'إذا لم تطلب الدخول فتجاهل الرسالة. لا تشارك هذه البيانات مع أي شخص.',
   ].join('\n'));
   if(!Number.isInteger(delivery?.message_id))throw Error('delivery not acknowledged');
   const activated=Date.now(),expiresAt=activated+TTL;
   const guard="EXISTS(SELECT 1 FROM vm_owner_temporary_gate g WHERE g.id=1 AND g.request_id=? AND g.busy_until>?) AND EXISTS(SELECT 1 FROM vm_accounts a WHERE a.id=? AND a.role='owner')";
   const results=await db.batch([
    db.prepare("UPDATE vm_owner_temporary_logins SET status='superseded' WHERE status='active' AND owner_id=? AND "+guard).bind(ownerId,id,activated,ownerId),
    db.prepare("UPDATE vm_owner_temporary_logins SET status='active',expires_at=? WHERE request_id=? AND status='sending' AND "+guard).bind(expiresAt,id,id,activated,ownerId),
    db.prepare("DELETE FROM vm_owner_temporary_logins WHERE request_id<>? AND status<>'active' AND created_at<?").bind(id,activated-86400000),
   ]);
   if(!results[1]?.meta?.changes)throw Error('activation unavailable');
   return json({ok:true,requestId:id,slots,expiresAt,serverNow:Date.now(),message:'أُرسلت بيانات دخول مؤقتة للمحادثة الخاصة؛ استخدم أحدث رسالة خلال 60 ثانية.'});
  }catch{
   // An ambiguous Telegram timeout must not activate unknown credentials or auto-retry.
   await db.prepare("UPDATE vm_owner_temporary_logins SET status='failed' WHERE request_id=? AND status='sending'").bind(id).run();
   fail(503,'لم نؤكد إرسال وتفعيل البيانات المؤقتة؛ لا تستخدم رسالة محتملة. الحساب وبياناته الدائمة لم يتغيرا.');
  }finally{await db.prepare('UPDATE vm_owner_temporary_gate SET busy_until=0 WHERE id=1 AND request_id=?').bind(id).run();}
 }
 if(path==='/api/owner/temporary/login'){
  await limit(request,env,'owner-temp-login',6,300000);
  if(typeof d.requestId!=='string'||!/^[a-f0-9]{64}$/.test(d.requestId)||typeof d.email!=='string'||d.email.length>254||typeof d.password!=='string'||d.password.length>200||typeof d.pin!=='string'||!/^\d{6}$/.test(d.pin))fail(401,'بيانات الدخول المؤقتة غير صحيحة أو انتهت صلاحيتها.');
  const row=await db.prepare('SELECT * FROM vm_owner_temporary_logins WHERE request_id=? AND email=?').bind(d.requestId,d.email.trim().toLowerCase()).first();
  const hash=await passwordHash(d.password,row?.password_salt||'00000000000000000000000000000000'),pinHash=await passwordHash(d.pin,row?.pin_salt||'00000000000000000000000000000000');
  const slotValid=Number.isInteger(d.selectedNumber)&&d.selectedNumber>=10&&d.selectedNumber<=99&&equal(await digest(String(d.selectedNumber)),row?.slot_hash||'');
  if(!row||row.status!=='active'||row.expires_at<=Date.now()||!equal(hash,row.password_hash)||!equal(pinHash,row.pin_hash)||!slotValid)fail(401,'بيانات الدخول المؤقتة غير صحيحة أو انتهت صلاحيتها.');
  const user=await db.prepare("SELECT * FROM vm_accounts WHERE id=? AND role='owner'").bind(row.owner_id).first();if(!user)fail(401,'حساب المالك غير متاح.');
  const claim=randomHex(16),token=randomHex(),tokenHash=await digest(token),now=Date.now();
  const results=await db.batch([
   db.prepare("UPDATE vm_owner_temporary_logins SET status='used',claim_id=? WHERE request_id=? AND status='active' AND expires_at>MAX(?,"+clockSQL+") AND EXISTS(SELECT 1 FROM vm_accounts a WHERE a.id=owner_id AND a.role='owner')").bind(claim,row.request_id,now),
   db.prepare("INSERT INTO vm_sessions(token_hash,account_id,expires_at) SELECT ?,owner_id,? FROM vm_owner_temporary_logins WHERE request_id=? AND status='used' AND claim_id=? AND expires_at>MAX(?,"+clockSQL+") AND EXISTS(SELECT 1 FROM vm_accounts a WHERE a.id=owner_id AND a.role='owner')").bind(tokenHash,now+SESSION_MS,row.request_id,claim,now),
  ]);
  if(!results[1]?.meta?.changes)fail(401,'استُخدمت بيانات الدخول المؤقتة أو انتهت صلاحيتها؛ اطلب رسالة جديدة.');
  await notifyOwnerLogin(user,env);
  return json({ok:true,account:publicAccount(user),email:user.email,roleLabel:'مالك الموقع والأدمن'},200,{'Set-Cookie':sessionCookie(token)});
 }
 fail(404,'المسار غير موجود');
}
