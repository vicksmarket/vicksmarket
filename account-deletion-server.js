// Account lifecycle. Seven-day recovery is cancelled only by successful authentication.
// Cron and deadline-time login enforce an irreversible lock; media cleanup is durable/retryable.
export const DELETION_POLICY_VERSION='2026-12-01.delete.v1';
export const DELETION_GRACE_MS=7*24*60*60*1000;
export async function deletionTableExists(env){if(!env.DB?.prepare)return false;return !!await env.DB.prepare("SELECT 1 AS yes FROM sqlite_master WHERE type='table' AND name='vm_account_deletions'").first();}
export async function accountDeletion(env,id){return env.DB.prepare('SELECT * FROM vm_account_deletions WHERE account_id=?').bind(id).first();}
async function tables(env){return new Set((await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'vm_%'").all()).results.map(x=>x.name));}
export async function purgeAccount(env,id,now=Date.now()){
 const db=env.DB;
 // Claim cannot race a recovery: both compare due_at strictly against the same cutoff.
 await db.prepare("UPDATE vm_account_deletions SET status='purging' WHERE account_id=? AND due_at<=? AND status='pending' AND EXISTS(SELECT 1 FROM vm_accounts WHERE id=? AND role='merchant')").bind(id,now,id).run();
 const d=await accountDeletion(env,id);if(!d||d.status!=='purging'||d.due_at>now)return false;
 const present=await tables(env),statements=[];
 const guard="EXISTS(SELECT 1 FROM vm_account_deletions d JOIN vm_accounts a ON a.id=d.account_id WHERE d.account_id=? AND d.status='purging' AND d.due_at<=? AND a.role='merchant')";
 const add=(sql,...values)=>statements.push(db.prepare(sql+' AND '+guard).bind(...values,id,now));
 if(present.has('vm_community_media'))statements.push(db.prepare('INSERT OR IGNORE INTO vm_community_media_jobs(object_key,created_at) SELECT object_key,? FROM vm_community_media WHERE account_id=? AND '+guard).bind(now,id,id,now));
 if(present.has('vm_media'))statements.push(db.prepare('INSERT OR IGNORE INTO vm_deletion_media_jobs(object_key,created_at) SELECT object_key,? FROM vm_media WHERE account_id=? AND '+guard).bind(now,id,id,now));
 if(present.has('vm_product_ratings'))add('DELETE FROM vm_product_ratings WHERE (account_id=? OR product_id IN (SELECT id FROM vm_publications WHERE account_id=?))',id,id);
 if(present.has('vm_publication_assets'))add('DELETE FROM vm_publication_assets WHERE (publication_id IN (SELECT id FROM vm_publications WHERE account_id=?) OR media_id IN (SELECT id FROM vm_media WHERE account_id=?))',id,id);
 for(const name of ['vm_publish_operations','vm_publications','vm_media'])if(present.has(name))add('DELETE FROM '+name+' WHERE account_id=?',id);
 if(present.has('vm_referral_rewards'))add('DELETE FROM vm_referral_rewards WHERE (invitee_id=? OR beneficiary_id=?)',id,id);
 if(present.has('vm_referral_links'))add('DELETE FROM vm_referral_links WHERE (invitee_id=? OR referrer_id=?)',id,id);
 // Optional tables may predate this release; do not assume every old migration exists.
 for(const name of ['vm_referral_codes','vm_email_verified','vm_email_challenges','vm_google_identities','vm_facebook_identities','vm_deletion_reauth','vm_sessions','vm_merchant_state'])if(present.has(name))add('DELETE FROM '+name+' WHERE account_id=?',id);
 if(present.has('vm_owner_bootstrap'))add('UPDATE vm_owner_bootstrap SET owner_id=NULL WHERE owner_id=?',id);
 add("DELETE FROM vm_accounts WHERE id=? AND role='merchant'",id);
 // Queueing media cleanup and removing all account-linked live records is one transaction.
 const results=await db.batch(statements);return (results.at(-1)?.meta?.changes||0)>0;
}
export async function runDeletionMaintenance(env){
 if(!await deletionTableExists(env))return {ready:false};
 const now=Date.now();
 const due=await env.DB.prepare("SELECT d.account_id FROM vm_account_deletions d JOIN vm_accounts a ON a.id=d.account_id WHERE d.due_at<=? AND a.role='merchant' ORDER BY d.due_at LIMIT 1").bind(now).first();
 let removed=false;if(due)removed=await purgeAccount(env,due.account_id,now);
 let filesRemoved=0;
 if(env.MEDIA?.delete){
  const jobs=(await env.DB.prepare('SELECT object_key FROM vm_deletion_media_jobs ORDER BY COALESCE(last_attempt_at,0),created_at LIMIT 8').all()).results;
  for(const job of jobs){try{await env.MEDIA.delete(job.object_key);await env.DB.prepare('DELETE FROM vm_deletion_media_jobs WHERE object_key=?').bind(job.object_key).run();filesRemoved++;}catch{await env.DB.prepare('UPDATE vm_deletion_media_jobs SET attempts=attempts+1,last_attempt_at=? WHERE object_key=?').bind(now,job.object_key).run();}}
 }
 await env.DB.prepare('INSERT INTO vm_deletion_maintenance(id,last_success_at) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET last_success_at=excluded.last_success_at').bind(Date.now()).run();
 return {ready:true,removed,filesRemoved};
}
export async function handleAccountDeletion(request,env,h){
 const {HttpError:E,json,session,body,limit,passwordHash,equal,digest}=h;
 const fail=(status,message)=>{throw new E(status,message);};
 const user=await session(request,env);if(user.role!=='merchant')fail(403,'حذف الحساب من هنا متاح لحساب التاجر فقط، وليس حساب المالك.');
 const ready=await deletionTableExists(env),path=new URL(request.url).pathname;
 let schedulerReady=false;
 if(ready){const row=await env.DB.prepare('SELECT last_success_at FROM vm_deletion_maintenance WHERE id=1').first();schedulerReady=!!row&&row.last_success_at<=Date.now()&&Date.now()-row.last_success_at<20*60*1000;}
 const storageReady=typeof env.MEDIA?.delete==='function';
 const enabled=ready&&schedulerReady&&storageReady&&env.ACCOUNT_DELETION_ENABLED==='true';
 const socialProvider=user.password_hash==='!google-only'?'google':user.password_hash==='!facebook-only'?'facebook':null;const googleOnly=!!socialProvider;
 const token=request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-vm_session=([a-f0-9]{64})(?:;|$)/)?.[1];
 const sessionHash=token?await digest(token):'';
 let recentGoogleAuth=false;
 if(ready&&googleOnly)recentGoogleAuth=!!await env.DB.prepare('SELECT 1 AS yes FROM vm_deletion_reauth WHERE session_hash=? AND account_id=? AND expires_at>?').bind(sessionHash,user.id,Date.now()).first();
 if(path==='/api/account/deletion'&&request.method==='GET')return json({ok:true,accountId:user.id,enabled,schemaReady:ready,schedulerReady,storageReady,graceDays:7,policyVersion:DELETION_POLICY_VERSION,confirmationMethod:googleOnly?'google_reauth':'password',provider:socialProvider,recentGoogleAuth});
 if(path!=='/api/account/deletion/request'||request.method!=='POST')fail(405,'طريقة غير مسموحة');
 if(!enabled)fail(503,'حذف الحساب غير مفعّل حتى اكتمال الجداول وتشغيل التنظيف التلقائي؛ لم يُسجل طلب حذف.');
 await limit(request,env,'account-deletion-account',3,3600000,user.id);await limit(request,env,'account-deletion-ip',6,3600000);
 const data=await body(request);
 if(data.acceptDeletionPolicy!==true||data.policyVersion!==DELETION_POLICY_VERSION||data.confirmation!=='حذف')fail(428,'اقرأ شروط حذف الحساب ووافق عليها، ثم اكتب كلمة حذف للتأكيد.');
 if(data.accountId!==undefined&&data.accountId!==user.id)fail(403,'لا يمكنك طلب حذف حساب آخر');
 if(typeof data.requestId!=='string'||!/^[a-f0-9]{32}$/.test(data.requestId))fail(400,'مفتاح طلب غير صالح');
 if(googleOnly){if(!recentGoogleAuth)fail(401,'أعد تسجيل الدخول بنجاح عبر '+(socialProvider==='facebook'?'Facebook':'Google')+' من نفس الحساب أولًا؛ يلزم تأكيد حديث خلال عشر دقائق.');}
 else{if(typeof data.password!=='string'||!data.password||data.password.length>200||!equal(await passwordHash(data.password,user.password_salt),user.password_hash))fail(401,'كلمة المرور الحالية غير صحيحة؛ لم يُسجل طلب حذف.');}
 const now=Date.now(),due=now+DELETION_GRACE_MS;
 await env.DB.batch([
  env.DB.prepare("INSERT OR IGNORE INTO vm_account_deletions(account_id,request_id,requested_at,due_at,status,policy_version,accepted_at) SELECT ?,?,?,?,'pending',?,? WHERE EXISTS(SELECT 1 FROM vm_accounts WHERE id=? AND role='merchant') AND EXISTS(SELECT 1 FROM vm_sessions WHERE token_hash=? AND account_id=? AND expires_at>?)").bind(user.id,data.requestId,now,due,DELETION_POLICY_VERSION,now,user.id,sessionHash,user.id,now),
  env.DB.prepare('DELETE FROM vm_sessions WHERE account_id=? AND EXISTS(SELECT 1 FROM vm_account_deletions WHERE account_id=? AND request_id=?)').bind(user.id,user.id,data.requestId),
 ]);
 const pending=await accountDeletion(env,user.id);if(!pending)fail(409,'لم يبق طلب حذف معلّق؛ ربما أُلغي بتسجيل دخول آخر. حدّث جلسة الحساب.');
 return json({ok:true,pending:true,requestedAt:pending.requested_at,deleteAfter:pending.due_at,graceDays:7,policyVersion:pending.policy_version},200,{'Set-Cookie':'__Host-vm_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict'});
}
