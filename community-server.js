import { mediaSignature } from './publishing-server.js';
// Real suggestions/support. No demo acknowledgements, client-granted roles or public private-media URLs.
export async function communityReady(env){return !!env.DB?.prepare&&!!await env.DB.prepare("SELECT COUNT(*) AS yes FROM sqlite_master WHERE type='table' AND name IN ('vm_community_entries','vm_community_votes','vm_community_replies','vm_community_media','vm_community_media_jobs','vm_community_reply_votes') HAVING COUNT(*)=6").first();}
export async function communityMaintenance(env){
 if(!await communityReady(env))return;
 const now=Date.now();
 await env.DB.batch([
  env.DB.prepare('INSERT OR IGNORE INTO vm_community_media_jobs(object_key,created_at) SELECT object_key,? FROM vm_community_media WHERE entry_id IS NULL AND created_at<?').bind(now,now-86400000),
  env.DB.prepare('DELETE FROM vm_community_media WHERE entry_id IS NULL AND created_at<?').bind(now-86400000),
 ]);
 if(env.MEDIA?.delete){const jobs=(await env.DB.prepare('SELECT object_key FROM vm_community_media_jobs ORDER BY COALESCE(last_attempt_at,0),created_at LIMIT 8').all()).results;for(const j of jobs)try{await env.MEDIA.delete(j.object_key);await env.DB.prepare('DELETE FROM vm_community_media_jobs WHERE object_key=?').bind(j.object_key).run();}catch{await env.DB.prepare('UPDATE vm_community_media_jobs SET attempts=attempts+1,last_attempt_at=? WHERE object_key=?').bind(now,j.object_key).run();}}
}
export async function handleCommunity(request,env,h){
 const {HttpError:E,json,session,body,text,limit,randomHex}=h,db=env.DB,url=new URL(request.url),path=url.pathname,method=request.method,now=Date.now();
 const fail=(n,s)=>{throw new E(n,s);},key=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x),ready=await communityReady(env),enabled=ready&&env.COMMUNITY_ENABLED==='true';
 if(path==='/api/community/config'&&method==='GET')return json({ok:true,enabled,schemaReady:ready,mediaReady:!!(env.MEDIA?.get&&env.MEDIA?.put&&env.MEDIA?.delete),requiresLogin:true});
 if(!enabled)fail(503,'الشكاوى والاقتراحات لم تُفعّل على الخادم بعد؛ لم يُرسل أو يُحفظ أي شيء.');
 let me;async function auth(){return me||(me=await session(request,env));}async function owner(){const u=await auth();if(u.role!=='owner')fail(403,'هذه العملية للمالك فقط');return u;}
 async function entry(id){if(!key(id))fail(404,'السجل غير موجود');const e=await db.prepare("SELECT e.* FROM vm_community_entries e JOIN vm_accounts a ON a.id=e.account_id WHERE e.id=?").bind(id).first();if(!e)fail(404,'السجل غير موجود');return e;}
 async function visible(e){if(e.visibility==='public')return;const u=await auth();if(u.role!=='owner'&&u.id!==e.account_id)fail(404,'السجل غير متاح');}
 const table=!!await db.prepare("SELECT 1 AS yes FROM sqlite_master WHERE name='vm_account_deletions'").first();
 const live=table?' AND NOT EXISTS(SELECT 1 FROM vm_account_deletions d WHERE d.account_id=e.account_id)':'';
 async function dto(e,viewer){
  const votes=(await db.prepare('SELECT value,COUNT(*) AS n FROM vm_community_votes WHERE entry_id=? GROUP BY value').bind(e.id).all()).results;
  const replies=(await db.prepare('SELECT r.id,r.details,r.created_at,a.store_name,a.role,(SELECT COUNT(*) FROM vm_community_reply_votes v WHERE v.reply_id=r.id) AS likes,(SELECT COUNT(*) FROM vm_community_reply_votes v WHERE v.reply_id=r.id AND v.account_id=?) AS liked FROM vm_community_replies r JOIN vm_accounts a ON a.id=r.account_id WHERE r.entry_id=? ORDER BY r.created_at DESC,r.id DESC LIMIT 50').bind(viewer?.id||'',e.id).all()).results;
  const media=await db.prepare('SELECT id,content_type FROM vm_community_media WHERE entry_id=?').bind(e.id).first();
  const author=await db.prepare('SELECT store_name FROM vm_accounts WHERE id=?').bind(e.account_id).first();
  const vote=viewer?await db.prepare('SELECT value FROM vm_community_votes WHERE entry_id=? AND account_id=?').bind(e.id,viewer.id).first():null;
  return {id:e.id,kind:e.kind,visibility:e.visibility,details:e.details,category:e.category,status:e.status,adminReply:e.admin_reply,createdAt:e.created_at,updatedAt:e.updated_at,reference:e.id,referenceNote:e.reference_note,author:e.kind==='suggestion'?author?.store_name||'عضو':'صاحب الشكوى',likes:votes.find(v=>v.value===1)?.n||0,dislikes:votes.find(v=>v.value===-1)?.n||0,myVote:vote?.value||0,image:media?.content_type.startsWith('image/')?'/api/community/media/'+media.id:'',attachment:media?{url:'/api/community/media/'+media.id,type:media.content_type.split('/')[0]}:null,replies:[...replies].reverse().map(r=>({id:r.id,text:r.details,likes:r.likes,likedByMe:!!r.liked,author:r.role==='owner'?'الإدارة':r.store_name,createdAt:r.created_at})),...(viewer?.role==='owner'?{accountId:e.account_id}:{})};
 }
 async function viewer(){try{return await auth();}catch(e){if(e.status===401)return null;throw e;}}
 if(path==='/api/community/entries'&&method==='GET'){
  const v=await viewer(),scope=url.searchParams.get('scope')||'public';if(!['public','mine','admin'].includes(scope))fail(400,'تصفية غير صالحة');if(scope==='mine')await auth();if(scope==='admin')await owner();
  const kind=url.searchParams.get('kind');if(kind&&!['suggestion','complaint'].includes(kind))fail(400,'نوع غير صالح');
  const cursor=url.searchParams.get('cursor'),pair=cursor?.match(/^(\d+)\.([a-f0-9]{32})$/);if(cursor&&!pair)fail(400,'مؤشر غير صالح');let cutoff=Number(pair?.[1]||url.searchParams.get('before')||now+1),beforeId=pair?.[2]||'ffffffffffffffffffffffffffffffff';if(!Number.isSafeInteger(cutoff)||cutoff<0)fail(400,'مؤشر غير صالح');
  const args=[cutoff,cutoff,beforeId];let where='(e.created_at<? OR (e.created_at=? AND e.id<?))'+live;
  if(scope==='public')where+=" AND e.visibility='public'";if(scope==='mine'){where+=' AND e.account_id=?';args.push(v.id);}if(kind){where+=' AND e.kind=?';args.push(kind);}
  const found=(await db.prepare('SELECT e.* FROM vm_community_entries e WHERE '+where+' ORDER BY e.created_at DESC,e.id DESC LIMIT 7').bind(...args).all()).results;
  const items=[];for(const e of found.slice(0,6))items.push(await dto(e,v));return json({ok:true,items,nextCursor:found.length>6?found[5].created_at+'.'+found[5].id:null});
 }
 if(path==='/api/community/upload'&&method==='POST'){
  const u=await auth();await limit(request,env,'community-upload',12,3600000,u.id);if(!env.MEDIA?.put||!env.MEDIA?.delete)fail(503,'تخزين المرفقات غير جاهز');
  if(Number(request.headers.get('content-length'))>8*1024*1024)fail(413,'الحد الأقصى للصورة 8 ميجابايت');const reader=request.body?.getReader();if(!reader)fail(400,'ملف فارغ');let total=0;const chunks=[];while(true){const part=await reader.read();if(part.done)break;total+=part.value.length;if(total>8*1024*1024){await reader.cancel();fail(413,'حد الصورة 8 ميجابايت');}chunks.push(part.value);}const bytes=new Uint8Array(total);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}if(bytes.length<12||bytes.length>8*1024*1024)fail(413,'حجم الصورة غير صالح');
  let type=request.headers.get('content-type')?.split(';')[0].trim();type=({'audio/x-wav':'audio/wav','audio/x-m4a':'audio/mp4','audio/mp3':'audio/mpeg'})[type]||type;
  const allowed=['image/png','image/jpeg','image/webp','image/gif','video/mp4','video/webm','audio/mpeg','audio/wav','audio/ogg','audio/mp4','audio/aac','audio/webm'];if(!allowed.includes(type)||!mediaSignature(type?.split('/')[0],type,bytes))fail(415,'نوع أو توقيع ملف غير صالح؛ لا يقبل SVG أو HTML');if(type.startsWith('image/')&&bytes.length>4*1024*1024)fail(413,'حد الصورة 4 ميجابايت');
  const n=await db.prepare('SELECT COUNT(*) AS n FROM vm_community_media WHERE account_id=? AND entry_id IS NULL').bind(u.id).first();if(n.n>=5)fail(429,'لديك صور غير مستخدمة؛ حاول لاحقًا');
  const id=randomHex(16),objectKey='community/'+u.id+'/'+id;await db.prepare('INSERT INTO vm_community_media(id,account_id,object_key,content_type,bytes,created_at) VALUES(?,?,?,?,?,?)').bind(id,u.id,objectKey,type,bytes.length,now).run();
  try{await env.MEDIA.put(objectKey,bytes,{httpMetadata:{contentType:type}});}catch{await db.prepare('DELETE FROM vm_community_media WHERE id=?').bind(id).run();fail(503,'فشل رفع الصورة؛ لم يتم إرسال البلاغ');}
  if(!await db.prepare('SELECT id FROM vm_accounts WHERE id=?').bind(u.id).first()){await db.prepare('INSERT OR IGNORE INTO vm_community_media_jobs VALUES(?,?,0,NULL)').bind(objectKey,Date.now()).run();fail(410,'الحساب محذوف؛ جُدول تنظيف الملف');}
  return json({ok:true,mediaId:id});
 }
 const mediaMatch=path.match(/^\/api\/community\/media\/([a-f0-9]{32})$/);
 if(mediaMatch&&['GET','HEAD'].includes(method)){
  const m=await db.prepare('SELECT * FROM vm_community_media WHERE id=?').bind(mediaMatch[1]).first();if(!m)fail(404,'الصورة غير موجودة');if(m.entry_id){const e=await entry(m.entry_id);if(table&&await db.prepare('SELECT 1 AS yes FROM vm_account_deletions WHERE account_id=?').bind(e.account_id).first())fail(404,'الصورة غير متاحة');await visible(e);}else{const u=await auth();if(u.id!==m.account_id&&u.role!=='owner')fail(404,'الصورة غير متاحة');}
  if(!env.MEDIA?.get)fail(503,'التخزين غير جاهز');const headers={'Content-Type':m.content_type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes','Content-Security-Policy':"default-src 'none'; sandbox"};let start=0,end=m.bytes-1,status=200;const range=request.headers.get('range');if(range){const r=range.match(/^bytes=(\d+)-(\d*)$/);if(!r)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+m.bytes}});start=Number(r[1]);end=r[2]?Math.min(Number(r[2]),end):end;if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=m.bytes)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+m.bytes}});status=206;headers['Content-Range']=`bytes ${start}-${end}/${m.bytes}`;}headers['Content-Length']=String(end-start+1);if(method==='HEAD')return new Response(null,{status,headers});const obj=await env.MEDIA.get(m.object_key,range?{range:{offset:start,length:end-start+1}}:undefined);if(!obj)fail(404,'المرفق غير موجود');return new Response(obj.body,{status,headers});
 }
 if(path==='/api/community/entries'&&method==='POST'){
  const u=await auth();await limit(request,env,'community-create',10,3600000,u.id);const d=await body(request);if(!key(d.requestId))fail(400,'مفتاح طلب غير صالح');if(!['suggestion','complaint'].includes(d.kind)||!['public','private'].includes(d.visibility)||d.kind==='suggestion'&&d.visibility!=='public')fail(400,'نوع أو خصوصية غير صالحة');
  const details=text(d.details,'التفاصيل',3000,5),category=text(d.category||'أخرى','التصنيف',50,1),referenceNote=text(d.referenceNote||'','مرجع أضافه المستخدم',150);const old=await db.prepare('SELECT * FROM vm_community_entries WHERE account_id=? AND request_id=?').bind(u.id,d.requestId).first();if(old){if(old.details!==details||old.kind!==d.kind||old.visibility!==d.visibility||old.reference_note!==referenceNote)fail(409,'المحاولة مستخدمة لمحتوى مختلف');return json({ok:true,item:await dto(old,u)});}
  if(d.mediaId){if(!key(d.mediaId)||!await db.prepare('SELECT id FROM vm_community_media WHERE id=? AND account_id=? AND entry_id IS NULL').bind(d.mediaId,u.id).first())fail(400,'المرفق لا يخص حسابك أو مستخدم');}
  const id=randomHex(16),stmts=[db.prepare('INSERT OR IGNORE INTO vm_community_entries(id,account_id,kind,visibility,details,category,reference_note,created_at,updated_at,request_id) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,u.id,d.kind,d.visibility,details,category,referenceNote,now,now,d.requestId)];
  if(d.mediaId)stmts.push(db.prepare('UPDATE vm_community_media SET entry_id=(SELECT id FROM vm_community_entries WHERE account_id=? AND request_id=? AND details=? AND kind=? AND visibility=?) WHERE id=? AND account_id=? AND entry_id IS NULL AND EXISTS(SELECT 1 FROM vm_community_entries WHERE account_id=? AND request_id=? AND details=? AND kind=? AND visibility=?)').bind(u.id,d.requestId,details,d.kind,d.visibility,d.mediaId,u.id,u.id,d.requestId,details,d.kind,d.visibility));await db.batch(stmts);const saved=await db.prepare('SELECT * FROM vm_community_entries WHERE account_id=? AND request_id=?').bind(u.id,d.requestId).first();if(!saved||saved.details!==details||saved.kind!==d.kind||saved.visibility!==d.visibility||saved.reference_note!==referenceNote)fail(409,'المحاولة مستخدمة لمحتوى مختلف');return json({ok:true,item:await dto(saved,u)});
 }
 const replyVote=path.match(/^\/api\/community\/replies\/([a-f0-9]{32})\/vote$/);
 if(replyVote&&method==='POST'){const u=await auth();await limit(request,env,'community-reply-vote',40,3600000,u.id);const r=await db.prepare('SELECT entry_id FROM vm_community_replies WHERE id=?').bind(replyVote[1]).first();if(!r)fail(404,'الرد غير موجود');const e=await entry(r.entry_id);await visible(e);if(table&&await db.prepare('SELECT 1 AS yes FROM vm_account_deletions WHERE account_id=?').bind(e.account_id).first())fail(404,'السجل غير متاح');const d=await body(request);if(![0,1].includes(d.value))fail(400,'تصويت غير صالح');if(d.value)await db.prepare('INSERT OR IGNORE INTO vm_community_reply_votes VALUES(?,?)').bind(replyVote[1],u.id).run();else await db.prepare('DELETE FROM vm_community_reply_votes WHERE reply_id=? AND account_id=?').bind(replyVote[1],u.id).run();return json({ok:true});}
 const action=path.match(/^\/api\/community\/entries\/([a-f0-9]{32})\/(vote|reply|moderate)$/);
 if(action&&method==='POST'){
  const u=await auth(),e=await entry(action[1]);if(table&&await db.prepare('SELECT 1 AS yes FROM vm_account_deletions WHERE account_id=?').bind(e.account_id).first())fail(404,'السجل غير متاح');await visible(e);const d=await body(request);await limit(request,env,'community-'+action[2],40,3600000,u.id);
  if(action[2]==='moderate'){await owner();if(!['review','progress','resolved'].includes(d.status))fail(400,'حالة غير صالحة');const reply=text(d.reply||'','الرد',2000);await db.prepare('UPDATE vm_community_entries SET status=?,admin_reply=?,updated_at=? WHERE id=?').bind(d.status,reply,now,e.id).run();}
  else if(action[2]==='vote'){if(e.visibility!=='public')fail(403,'لا يمكن التصويت على الخاص');if(![-1,0,1].includes(d.value)||e.kind==='complaint'&&d.value===-1)fail(400,'تصويت غير صالح');if(d.value===0)await db.prepare('DELETE FROM vm_community_votes WHERE entry_id=? AND account_id=?').bind(e.id,u.id).run();else await db.prepare('INSERT INTO vm_community_votes VALUES(?,?,?) ON CONFLICT(entry_id,account_id) DO UPDATE SET value=excluded.value').bind(e.id,u.id,d.value).run();}
  else{if(e.kind==='complaint'&&u.id!==e.account_id&&u.role!=='owner')fail(403,'متابعة الشكوى لصاحبها والإدارة فقط');const details=text(d.details,'الرد',1500,2);if(!key(d.requestId))fail(400,'مفتاح غير صالح');await db.prepare('INSERT OR IGNORE INTO vm_community_replies VALUES(?,?,?,?,?,?)').bind(randomHex(16),e.id,u.id,details,now,d.requestId).run();}
  return json({ok:true,item:await dto(await entry(e.id),u)});
 }
 fail(404,'المسار غير موجود');
}
