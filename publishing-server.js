import { deletionTableExists } from './account-deletion-server.js';
// Real shared publications. No deployment, purchase, secret, or browser-trusted balances.
export const PUBLISH_MALLS = [
 {id:'deals-shelf',name:'DAILY DEALS • رف العروض',cost:0},
 {id:'mall-of-egypt',name:'MALL OF EGYPT',cost:18},
 {id:'cfc',name:'CAIRO FESTIVAL CITY (CFC)',cost:15},
 {id:'city-stars',name:'CITY STARS',cost:12},
 {id:'mall-of-arabia',name:'MALL OF ARABIA',cost:10},
 {id:'americana-plaza',name:'AMERICANA PLAZA',cost:8},
 {id:'used-shelf',name:'رف المستعمل',cost:5},
 ...Array.from({length:10},(_,i)=>({id:'nameless-shelf-'+(i+1),name:'VICKS MARKET • الرف '+(i+1),cost:0})),
];
const CATEGORIES=['إلكترونيات','ملابس وأزياء','عطور وتجميل','منزل ومطبخ','السوبر ماركت','أخرى'];
const LIMITS={image:8*1024*1024,video:40*1024*1024,audio:12*1024*1024};
const TYPES={image:['image/jpeg','image/png','image/webp','image/gif'],video:['video/mp4','video/webm'],audio:['audio/mpeg','audio/wav','audio/ogg','audio/mp4','audio/aac','audio/webm']};
const baseActive="p.deleted=0 AND (p.expires_at IS NULL OR p.expires_at>?)";
const idOK=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const url=id=>'/api/media/'+id;
const config=env=>({ok:true,enabled:env.PUBLIC_PUBLISHING_ENABLED==='true',mediaReady:!!(env.MEDIA?.put&&env.MEDIA?.get),malls:PUBLISH_MALLS,categories:CATEGORIES,limits:Object.fromEntries(Object.entries(LIMITS).map(([k,v])=>[k,Math.min(v,env.MEDIA?.maxBytes||Infinity)])),storyLifetimeHours:24});
export function mediaSignature(kind,type,b){
 const ascii=(start,n)=>String.fromCharCode(...b.slice(start,start+n));
 if(type==='image/jpeg')return b[0]===255&&b[1]===216&&b[2]===255;
 if(type==='image/png')return [137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v);
 if(type==='image/gif')return ['GIF87a','GIF89a'].includes(ascii(0,6));
 if(type==='image/webp')return ascii(0,4)==='RIFF'&&ascii(8,4)==='WEBP';
 if(type==='video/mp4'||type==='audio/mp4')return ascii(4,4)==='ftyp';
 if(type==='video/webm'||type==='audio/webm')return [26,69,223,163].every((v,i)=>b[i]===v);
 if(type==='audio/ogg')return ascii(0,4)==='OggS';
 if(type==='audio/wav')return ascii(0,4)==='RIFF'&&ascii(8,4)==='WAVE';
 if(type==='audio/mpeg')return ascii(0,3)==='ID3'||(b[0]===255&&(b[1]&224)===224);
 if(type==='audio/aac')return b[0]===255&&(b[1]&246)===240;
 return false;
}
async function readBytes(request,max,E){
 if(Number(request.headers.get('content-length'))>max)throw new E(413,'حجم الملف أكبر من الحد المسموح');
 const reader=request.body?.getReader();if(!reader)throw new E(400,'ملف فارغ');
 const chunks=[];let length=0;
 while(true){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>max){await reader.cancel();throw new E(413,'حجم الملف أكبر من الحد المسموح');}chunks.push(value);}
 if(length<12)throw new E(400,'الملف غير صالح');const bytes=new Uint8Array(length);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length;}return bytes;
}
export async function handlePublishing(request,env,h){
 const {HttpError:E,json,body,text,session,limit,randomHex,digest,readState}=h;
 const path=new URL(request.url).pathname, method=request.method;
 const fail=(status,message)=>{throw new E(status,message);};
 if(path==='/api/publishing/config'&&method==='GET')return json(config(env));
 if(path==='/api/catalog'&&method==='GET'&&env.PUBLIC_PUBLISHING_ENABLED!=='true')return json({ok:true,enabled:false,products:[],stories:[],nextCursor:null});
 if(env.PUBLIC_PUBLISHING_ENABLED!=='true')fail(503,'النشر العام غير مفعّل بعد؛ لم يتم نشر محتوى أو خصم نقاط.');
 const db=env.DB,now=Date.now();
 const hidingDeletions=await deletionTableExists(env);
 const active=baseActive+(hidingDeletions?' AND NOT EXISTS(SELECT 1 FROM vm_account_deletions del WHERE del.account_id=p.account_id)':'');
 const visibleAccount=hidingDeletions?' AND NOT EXISTS(SELECT 1 FROM vm_account_deletions del WHERE del.account_id=p.account_id)':'';
 async function merchant(){const u=await session(request,env);if(u.role!=='merchant')fail(403,'النشر من حساب تاجر فقط');return u;}
 async function rows(stmt){return (await stmt.all()).results;}
 async function asset(id,user,kind){if(!idOK(id))fail(400,'معرّف ملف غير صالح');const a=await db.prepare('SELECT * FROM vm_media WHERE id=? AND account_id=?').bind(id,user.id).first();if(!a|| (kind&&a.kind!==kind))fail(400,'الملف لا يخص الحساب أو نوعه غير صحيح');return a;}
 async function publication(id,own){if(!idOK(id))fail(404,'المحتوى غير موجود');const p=await db.prepare("SELECT p.* FROM vm_publications p JOIN vm_accounts owner ON owner.id=p.account_id WHERE p.id=? AND p.deleted=0 AND owner.role='merchant'"+visibleAccount).bind(id).first();if(!p||(own&&p.account_id!==own.id))fail(404,'المحتوى غير موجود أو لا تملك صلاحية تعديله');return p;}
 async function dtoMany(publications){
  const mapped=new Map();
  // Keep D1 usage within free-plan query/parameter limits, even for 500 own posts.
  for(let offset=0;offset<publications.length;offset+=80){
   const ids=publications.slice(offset,offset+80).map(p=>p.id);
   const found=await rows(db.prepare(`SELECT p.*,a.id AS seller_id,a.store_name,a.phone,a.country,s.data AS merchant_data,
    (SELECT COUNT(*) FROM vm_product_ratings r WHERE r.product_id=p.id) AS rating_count,
    (SELECT COALESCE(AVG(stars),0) FROM vm_product_ratings r WHERE r.product_id=p.id) AS rating_average
    FROM vm_publications p JOIN vm_accounts a ON a.id=p.account_id LEFT JOIN vm_merchant_state s ON s.account_id=a.id
    WHERE p.id IN (${ids.map(()=>'?').join(',')}) AND a.role='merchant'${visibleAccount}`).bind(...ids));
   for(const p of found){const data=JSON.parse(p.data);let sellerCity='';try{sellerCity=JSON.parse(p.merchant_data||'{}').profile?.city||'';}catch{}const city=typeof data.city==='string'?data.city:sellerCity;
    mapped.set(p.id,{...data,id:p.id,kind:p.kind,mallId:p.mall_id,revision:p.revision,createdAt:p.created_at,expiresAt:p.expires_at,sellerId:p.seller_id,sellerName:p.store_name,sellerPhone:p.phone,country:p.country,city,sellerCity,images:(data.imageIds||[]).map(url),mediaUrl:data.mediaId?url(data.mediaId):null,musicUrl:data.musicId?url(data.musicId):null,rating:p.kind==='product'?Math.round(p.rating_average*10)/10:0,ratingCount:p.kind==='product'?p.rating_count:0});
   }
  }
  return publications.map(p=>mapped.get(p.id)).filter(Boolean);
 }
 async function dto(p){return (await dtoMany([p]))[0]||null;}
 if(path==='/api/catalog'&&method==='GET'){
  const u=new URL(request.url),kind=u.searchParams.get('kind')||'product';if(!['product','story'].includes(kind))fail(400,'نوع محتوى غير صحيح');
  const raw=u.searchParams.get('cursor');let time=now+1,id='z'.repeat(32);
  if(raw){const m=raw.match(/^(\d{1,16}):([a-f0-9]{32})$/);if(!m)fail(400,'مؤشر غير صحيح');time=Number(m[1]);id=m[2];}
  const found=await rows(db.prepare(`SELECT p.* FROM vm_publications p JOIN vm_accounts a ON a.id=p.account_id WHERE ${active} AND a.role='merchant' AND p.kind=? AND (p.created_at<? OR (p.created_at=? AND p.id<?)) ORDER BY p.created_at DESC,p.id DESC LIMIT 31`).bind(now,kind,time,time,id));
  const more=found.length>30,page=found.slice(0,30),data=await dtoMany(page),last=page.at(-1);
  return json({ok:true,enabled:true,items:data,nextCursor:more?last.created_at+':'+last.id:null},200,{'Cache-Control':'public, max-age=30, s-maxage=60'});
 }
 if(path==='/api/merchant/publications'&&method==='GET'){
  const user=await merchant();const data=await rows(db.prepare('SELECT * FROM vm_publications WHERE account_id=? AND deleted=0 ORDER BY created_at DESC LIMIT 500').bind(user.id));
  return json({ok:true,items:await dtoMany(data.filter(p=>!p.expires_at||p.expires_at>now))});
 }
 if(path==='/api/publishing/upload'&&method==='POST'){
  const user=await merchant();if(!env.MEDIA?.put)fail(503,'لا توجد مساحة لتخزين الملفات: اربط KV باسم vicks_storage (أو R2 باسم MEDIA) من Settings ← Bindings ثم أعد النشر؛ لم يتم رفع الملف.');
  await limit(request,env,'media-upload-account',40,3600000,user.id);await limit(request,env,'media-upload-ip',80,3600000);
  const kind=request.headers.get('x-media-kind'),rawType=request.headers.get('content-type')?.split(';')[0].trim().toLowerCase(),type=({'audio/x-m4a':'audio/mp4','audio/x-wav':'audio/wav','audio/wave':'audio/wav','image/jpg':'image/jpeg'})[rawType]||rawType;
  if(!TYPES[kind]?.includes(type))fail(415,'نوع الملف غير مدعوم. استخدم JPEG/PNG/WebP/GIF أو MP4/WebM أو MP3/WAV/OGG/M4A/AAC.');
  // Reclaim expired-story/deleted/draft files older than a day. Bounded to 10
  // objects/request so a free D1 invocation never becomes an unbounded cleanup job.
  if(env.MEDIA?.delete){
   const stale=await rows(db.prepare(`SELECT m.id,m.object_key FROM vm_media m WHERE m.account_id=? AND m.created_at<? AND NOT EXISTS(SELECT 1 FROM vm_publication_assets r JOIN vm_publications p ON p.id=r.publication_id WHERE r.media_id=m.id AND ${active}) LIMIT 10`).bind(user.id,now-86400000,now));
   for(const old of stale){const removed=await db.batch([
    db.prepare('DELETE FROM vm_publication_assets WHERE media_id=? AND publication_id IN (SELECT id FROM vm_publications WHERE deleted=1 OR expires_at<=?)').bind(old.id,now),
    db.prepare('DELETE FROM vm_media WHERE id=? AND account_id=? AND NOT EXISTS(SELECT 1 FROM vm_publication_assets WHERE media_id=?) RETURNING object_key').bind(old.id,user.id,old.id),
   ]);if(removed[1].results.length){try{await env.MEDIA.delete(old.object_key);}catch{ /* No active publication references it; storage operator can sweep orphan objects. */ }}}
  }
  const bytes=await readBytes(request,Math.min(LIMITS[kind],env.MEDIA?.maxBytes||Infinity),E);if(!mediaSignature(kind,type,bytes))fail(415,'محتوى الملف لا يطابق نوعه؛ لم يُقبل الملف.');
  // Reserve quota in D1 before external storage; concurrent uploads cannot bypass the quota.
  const id=randomHex(16),key='merchant/'+user.id+'/'+id;
  const reserve=await db.prepare(`INSERT INTO vm_media(id,account_id,object_key,kind,content_type,bytes,created_at) SELECT ?,?,?,?,?,?,? WHERE COALESCE((SELECT SUM(bytes) FROM vm_media WHERE account_id=?),0)+?<=? RETURNING id`).bind(id,user.id,key,kind,type,bytes.length,now,user.id,bytes.length,200*1024*1024).first();
  if(!reserve)fail(413,'تجاوزت مساحة الملفات المخصصة للحساب (200 ميجابايت)');
  try{await env.MEDIA.put(key,bytes,{httpMetadata:{contentType:type}});}catch{await db.prepare('DELETE FROM vm_media WHERE id=?').bind(id).run();fail(503,'تعذر تخزين الملف؛ لم يتم نشره.');}
  // A purge can complete while an already-authorized R2 upload is in flight.
  if(hidingDeletions&&!await db.prepare('SELECT id FROM vm_accounts WHERE id=?').bind(user.id).first()){
   await db.prepare('INSERT OR IGNORE INTO vm_deletion_media_jobs(object_key,created_at) VALUES(?,?)').bind(key,Date.now()).run();
   fail(410,'الحساب محذوف؛ جُدولت إزالة الملف المتأخر.');
  }
  return json({ok:true,media:{id,url:url(id),kind,bytes:bytes.length}});
 }
 const mediaDelete=path.match(/^\/api\/publishing\/media\/([a-f0-9]{32})\/delete$/);
 if(mediaDelete&&method==='POST'){
  const user=await merchant();const a=await asset(mediaDelete[1],user);if(!env.MEDIA?.delete)fail(503,'تخزين الملفات غير مربوط');
  const result=await db.batch([
   db.prepare('DELETE FROM vm_publication_assets WHERE media_id=? AND publication_id IN (SELECT id FROM vm_publications WHERE deleted=1 OR expires_at<=?)').bind(a.id,now),
   db.prepare('DELETE FROM vm_media WHERE id=? AND account_id=? AND NOT EXISTS(SELECT 1 FROM vm_publication_assets WHERE media_id=?) RETURNING object_key').bind(a.id,user.id,a.id),
  ]);
  if(!result[1].results.length)fail(409,'الملف مستخدم في منشور نشط؛ احذف المنشور أو أزل الملف منه أولًا');
  let cleanupPending=false;try{await env.MEDIA.delete(a.object_key);}catch{cleanupPending=true;}
  return json({ok:true,deleted:true,cleanupPending});
 }
 const mediaMatch=path.match(/^\/api\/media\/([a-f0-9]{32})$/);
 if(mediaMatch&&['GET','HEAD'].includes(method)){
  if(!env.MEDIA?.get)fail(503,'تخزين الملفات غير مربوط');const a=await db.prepare('SELECT * FROM vm_media WHERE id=?').bind(mediaMatch[1]).first();if(!a)fail(404,'الملف غير موجود');
  const publicUse=await db.prepare(`SELECT 1 AS found FROM vm_publication_assets r JOIN vm_publications p ON p.id=r.publication_id JOIN vm_accounts u ON u.id=p.account_id WHERE r.media_id=? AND ${active} AND u.role='merchant' LIMIT 1`).bind(a.id,now).first();
  if(!publicUse){const user=await session(request,env);if(user.id!==a.account_id)fail(404,'الملف غير متاح');}
  const headers={'Content-Type':a.content_type,'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Cache-Control':publicUse?'public, max-age=300, s-maxage=300':'private, no-store','Accept-Ranges':'bytes','Content-Disposition':'inline'};
  const range=request.headers.get('range');let start=0,end=a.bytes-1,status=200;
  if(range){const m=range.match(/^bytes=(\d+)-(\d*)$/);if(!m)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+a.bytes}});start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),end):end;if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=a.bytes)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+a.bytes}});status=206;headers['Content-Range']=`bytes ${start}-${end}/${a.bytes}`;}
  headers['Content-Length']=String(end-start+1);if(method==='HEAD')return new Response(null,{status,headers});
  const stored=await env.MEDIA.get(a.object_key,range?{range:{offset:start,length:end-start+1}}:undefined);if(!stored)fail(404,'الملف غير موجود في التخزين');return new Response(stored.body,{status,headers});
 }
 const productMatch=path.match(/^\/api\/products\/([a-f0-9]{32})$/);
 if(productMatch&&method==='GET'){const p=await publication(productMatch[1]);if(p.kind!=='product')fail(404,'المنتج غير موجود');return json({ok:true,item:await dto(p)});}
 const ratingMatch=path.match(/^\/api\/products\/([a-f0-9]{32})\/rating$/);
 if(ratingMatch&&method==='POST'){
  const user=await merchant();await limit(request,env,'product-rating',30,3600000,user.id);const p=await publication(ratingMatch[1]);if(p.kind!=='product'||p.account_id===user.id)fail(403,'لا يمكن للتاجر تقييم منتجه بنفسه');const data=await body(request);if(!Number.isInteger(data.stars)||data.stars<1||data.stars>5)fail(400,'التقييم من نجمة إلى خمس نجوم');
  await db.prepare('INSERT INTO vm_product_ratings(product_id,account_id,stars,updated_at) VALUES(?,?,?,?) ON CONFLICT(product_id,account_id) DO UPDATE SET stars=excluded.stars,updated_at=excluded.updated_at').bind(p.id,user.id,data.stars,now).run();return json({ok:true,item:await dto(p),myRating:data.stars});
 }
 const entryMatch=path.match(/^\/api\/merchant\/publications(?:\/([a-f0-9]{32})(?:\/(delete))?)?$/);
 if(entryMatch&&method==='POST'){
  const user=await merchant();await limit(request,env,'publication-write',40,3600000,user.id);const input=await body(request);const existing=entryMatch[1]?await publication(entryMatch[1],user):null;
  if(entryMatch[2]==='delete'){
   await db.prepare('UPDATE vm_publications SET deleted=1,updated_at=? WHERE id=? AND account_id=?').bind(now,existing.id,user.id).run();return json({ok:true,deleted:true});
  }
  if(existing?.expires_at && existing.expires_at<=now)fail(410,'انتهت صلاحية الستوري؛ أنشئ ستوري جديدًا');
  if(!env.MEDIA?.get||!env.MEDIA?.put)fail(503,'لا توجد مساحة لتخزين الملفات: اربط KV باسم vicks_storage (أو R2 باسم MEDIA) ثم أعد النشر؛ لم يتم نشر محتوى أو خصم نقاط.');
  for(const key of ['rating','stars','points','sellerId','accountId'])if(input[key]!==undefined)fail(400,'التقييم والرصيد وهوية التاجر ليست حقول نشر قابلة للتعديل');
  if(!idOK(input.requestId))fail(400,'مفتاح محاولة النشر غير صالح');const kind=existing?.kind||input.kind;if(!['product','story'].includes(kind))fail(400,'نوع نشر غير صحيح');
  const ids=[],data={};let mall=null,cost=0;
  data.caption=text(input.caption||'','الوصف',3000);data.title=text(kind==='story'&&(input.title===undefined||input.title==='')?'ستوري':input.title,'العنوان',140,2);
  data.discountPercent=input.discountPercent===undefined||input.discountPercent===null||input.discountPercent===''?0:input.discountPercent;
  if(!Number.isInteger(data.discountPercent)||data.discountPercent<0||data.discountPercent>99)fail(400,'الخصم اختياري ومن 1 إلى 99 عند إضافته');
  if(kind==='product'){
   mall=PUBLISH_MALLS.find(m=>m.id===input.mallId);if(!mall)fail(400,'اختر مولًا أو رفًا من القائمة');cost=!existing||existing.mall_id!==mall.id?mall.cost:0;
   if(typeof input.price!=='number'||!Number.isFinite(input.price)||input.price<0.01||input.price>100000000)fail(400,'سعر المنتج غير صالح');data.originalPrice=Math.round(input.price*100)/100;data.price=Math.max(1,Math.round(data.originalPrice*(100-data.discountPercent)))/100;data.currency='EGP';
   if(!CATEGORIES.includes(input.category))fail(400,'فئة غير صحيحة');data.category=input.category;
   if(!Array.isArray(input.imageIds)||input.imageIds.length<1||input.imageIds.length>5||new Set(input.imageIds).size!==input.imageIds.length)fail(400,'أضف من صورة إلى خمس صور مختلفة');
   for(const id of input.imageIds){await asset(id,user,'image');ids.push(id);}data.imageIds=input.imageIds;
   for(const [key,max] of Object.entries({brand:80,material:250,color:100,size:100,sku:80,delivery:500}))data[key]=text(input[key]||'',key,max);
   // Store per-product city in existing JSON; explicit blank must not inherit account city.
   const oldData=existing?JSON.parse(existing.data):{};
   if(input.city!==undefined)data.city=text(input.city,'المدينة',80);
   else if(!existing)data.city='';
   else if(typeof oldData.city==='string')data.city=oldData.city;
   data.condition=input.condition||'new';if(!['new','used'].includes(data.condition))fail(400,'حالة المنتج غير صحيحة');data.stock=input.stock===undefined?1:input.stock;if(!Number.isInteger(data.stock)||data.stock<0||data.stock>1000000)fail(400,'الكمية غير صحيحة');
  }else{
   const oldData=existing?JSON.parse(existing.data):{};
   const storyPrice=input.storyPrice===undefined?(oldData.storyPrice??null):input.storyPrice;
   if(storyPrice!==null&&(typeof storyPrice!=='number'||!Number.isFinite(storyPrice)||storyPrice<0.01||storyPrice>100000000))fail(400,'سعر الستوري اختياري ويجب أن يكون رقمًا صالحًا');
   data.storyPrice=storyPrice===null?null:Math.round(storyPrice*100)/100;
   const reaction=input.reactionEmoji===undefined?(oldData.reactionEmoji||'❤️'):input.reactionEmoji;
   if(!["❤️","🧡","💛","💚","💙","💜","🖤","🤍","🤎","🩷","🩵","🩶","💔","❤️‍🔥","💕","💖","💗","💘","😍","🥰","😘","😊","😁","😂","🤣","🥹","🥳","😎","🤩","😮","😲","😢","😭","🥺","😡","🤬","🤔","😴","🤯","😱","👍","👎","👏","🙌","🙏","💪","🤝","👌","✌️","🤟","🔥","💯","🎉","🎊","✨","⭐","🌟","🌹","💐","🎁"].includes(reaction))fail(400,'اختر رمز تفاعل من القائمة');data.reactionEmoji=reaction;
   const a=await asset(input.mediaId,user);if(!['image','video'].includes(a.kind))fail(400,'الستوري صورة أو فيديو');data.mediaId=a.id;data.mediaKind=a.kind;ids.push(a.id);
   if(input.musicId){await asset(input.musicId,user,'audio');if(input.musicRightsConfirmed!==true)fail(400,'أكد حق استخدام الملف الصوتي');data.musicId=input.musicId;data.musicRightsConfirmed=true;ids.push(input.musicId);}
   data.textColor=input.textColor||'white';data.textPosition=input.textPosition||'bottom';data.textSize=input.textSize||'medium';if(!['white','yellow','pink','black'].includes(data.textColor)||!['top','center','bottom'].includes(data.textPosition)||!['small','medium','large'].includes(data.textSize))fail(400,'إعدادات كتابة الستوري غير صالحة');
   data.musicStart=Number(input.musicStart||0);if(!Number.isFinite(data.musicStart)||data.musicStart<0||data.musicStart>600)fail(400,'بداية الموسيقى غير صالحة');
   data.productId=input.productId||null;if(data.productId){const linked=await publication(data.productId,user);if(linked.kind!=='product')fail(400,'اختر منتجًا من متجرك');}
  }
  const fingerprint=await digest(JSON.stringify({existing:existing?.id||null,revision:input.revision||null,kind,mall:mall?.id||null,data}));
  const prior=await db.prepare('SELECT * FROM vm_publish_operations WHERE account_id=? AND request_id=?').bind(user.id,input.requestId).first();
  if(prior){if(prior.fingerprint!==fingerprint)fail(409,'مفتاح المحاولة مستخدم لمحتوى مختلف');const result=await publication(prior.publication_id,user);return json({ok:true,item:await dto(result),cost:prior.cost,replayed:true});}
  if(kind==='story'&&!existing){const total=await db.prepare("SELECT COUNT(*) AS n FROM vm_publications WHERE account_id=? AND kind='story' AND deleted=0 AND expires_at>?").bind(user.id,now).first();if(total.n>=20)fail(429,'الحد الأقصى 20 ستوري نشطًا للحساب');}
  if(existing&&(!Number.isInteger(input.revision)||input.revision!==existing.revision))fail(409,'المحتوى تغيّر؛ حدّث الصفحة قبل التعديل');
  const id=existing?.id||randomHex(16),expires=kind==='story'?(existing?.expires_at||now+86400000):null;
  // Reservation, debit, content, media links and audit completion are one D1 transaction.
  const guard=existing?' AND EXISTS(SELECT 1 FROM vm_publications WHERE id=? AND account_id=? AND revision=? AND deleted=0)':kind==='story'?" AND (SELECT COUNT(*) FROM vm_publications WHERE account_id=? AND kind='story' AND deleted=0 AND expires_at>?)<20":'';
  const values=[user.id,input.requestId,id,fingerprint,cost,now,user.id,cost];if(existing)values.push(id,user.id,existing.revision);else if(kind==='story')values.push(user.id,now);
  const eligible="EXISTS(SELECT 1 FROM vm_publish_operations WHERE account_id=? AND request_id=? AND applied=0)";
  const statements=[db.prepare(`INSERT OR IGNORE INTO vm_publish_operations(account_id,request_id,publication_id,fingerprint,cost,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM vm_accounts WHERE id=? AND role='merchant' AND points>=?)${guard}`).bind(...values),db.prepare('UPDATE vm_accounts SET points=points-? WHERE id=? AND '+eligible).bind(cost,user.id,user.id,input.requestId)];
  if(existing)statements.push(db.prepare('UPDATE vm_publications SET mall_id=?,data=?,revision=revision+1,updated_at=? WHERE id=? AND account_id=? AND '+eligible).bind(mall?.id||null,JSON.stringify(data),now,id,user.id,user.id,input.requestId));
  else statements.push(db.prepare(`INSERT INTO vm_publications(id,account_id,kind,mall_id,data,created_at,updated_at,expires_at) SELECT ?,?,?,?,?,?,?,? WHERE `+eligible).bind(id,user.id,kind,mall?.id||null,JSON.stringify(data),now,now,expires,user.id,input.requestId));
  statements.push(db.prepare('DELETE FROM vm_publication_assets WHERE publication_id=? AND '+eligible).bind(id,user.id,input.requestId));
  for(const mediaId of ids)statements.push(db.prepare('INSERT INTO vm_publication_assets(publication_id,media_id) SELECT ?,? WHERE '+eligible).bind(id,mediaId,user.id,input.requestId));
  statements.push(db.prepare('UPDATE vm_publish_operations SET applied=1 WHERE account_id=? AND request_id=? AND applied=0').bind(user.id,input.requestId));
  await db.batch(statements);
  const op=await db.prepare('SELECT * FROM vm_publish_operations WHERE account_id=? AND request_id=?').bind(user.id,input.requestId).first();
  if(!op)fail(existing?409:402,existing?'الرصيد غير كافٍ أو تغيّر المحتوى؛ لم يتم التعديل.':'رصيد النقاط غير كافٍ؛ لم يتم النشر.');if(op.fingerprint!==fingerprint)fail(409,'محاولة متعارضة؛ حدّث بيانات الحساب');
  return json({ok:true,item:await dto(await publication(op.publication_id,user)),cost:op.cost,replayed:op.publication_id!==id});
 }
 fail(404,'المسار غير موجود');
}
