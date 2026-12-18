import { DatabaseSync } from 'node:sqlite';
import worker,{digest} from './worker.js';
const db = new DatabaseSync(':memory:');
db.exec(`
CREATE TABLE vm_accounts(id TEXT PRIMARY KEY,email TEXT,password_hash TEXT,password_salt TEXT,pin_hash TEXT,pin_salt TEXT,role TEXT DEFAULT 'merchant',store_name TEXT,phone TEXT,country TEXT,points INTEGER DEFAULT 0,created_at INTEGER);
CREATE TABLE vm_sessions(token_hash TEXT PRIMARY KEY,account_id TEXT,expires_at INTEGER);
CREATE TABLE vm_rate_limits(key TEXT PRIMARY KEY,hits INTEGER,reset_at INTEGER);
CREATE TABLE vm_recovery_challenges(account_id TEXT PRIMARY KEY,code_hash TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,expires_at INTEGER NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE vm_publications(id TEXT PRIMARY KEY,account_id TEXT,kind TEXT,mall_id TEXT,data TEXT,revision INTEGER DEFAULT 1,deleted INTEGER DEFAULT 0,created_at INTEGER,updated_at INTEGER,expires_at INTEGER);
CREATE TABLE vm_media(id TEXT PRIMARY KEY,account_id TEXT,object_key TEXT,kind TEXT,content_type TEXT,bytes INTEGER,created_at INTEGER);
CREATE TABLE vm_publication_assets(publication_id TEXT,media_id TEXT);
CREATE TABLE vm_product_ratings(product_id TEXT,account_id TEXT,stars INTEGER,updated_at INTEGER);
`);
let writes=0;
const wrap=(sql)=>{const st=db.prepare(sql);let args=[];const o={bind(...a){args=a;return o;},
 async first(){const r=/^\s*(INSERT|UPDATE|DELETE)/i.test(sql);if(r)writes++;return st.get(...args)??null;},
 async run(){writes++;st.run(...args);return {success:true};},
 async all(){return {results:st.all(...args)};},_exec(){if(/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)&&!/RETURNING/i.test(sql)){writes++;st.run(...args);return {results:[]};}writes+=/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)?1:0;return {results:st.all(...args)};}};return o;};
const DB={prepare:wrap,async batch(list){return list.map(s=>s._exec());}};
let mails=[];
globalThis.fetch=async(url,opt)=>{mails.push(JSON.parse(opt.body));return new Response('{}',{status:201});};
const env={DB,AUTO_MIGRATE:'false',ASSETS:{fetch:()=>new Response('x')},EMAIL_VERIFICATION_PEPPER:'p'.repeat(40),BREVO_API_KEY:'k',BREVO_SENDER_EMAIL:'s@x.io',PUBLIC_PUBLISHING_ENABLED:'true'};
const call=async(path,{method='GET',json,ip='1.1.1.1',headers={}}={})=>{
  const h={'cf-connecting-ip':ip,origin:'https://t.test',...headers};
  if(json)h['content-type']='application/json';
  const r=await worker.fetch(new Request('https://t.test'+path,{method,headers:h,body:json?JSON.stringify(json):undefined}),env,{waitUntil(){}});
  let b=null;try{b=await r.clone().json();}catch{}
  return {s:r.status,h:r.headers,b};};
let pass=0,fail=0;const ok=(n,c,x='')=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':'  '+x));};
// 1) catalog cache
let r=await call('/api/catalog?kind=product');
ok('catalog 200 + cache',r.s===200&&/max-age=30/.test(r.h.get('cache-control')||''),JSON.stringify([r.s,r.h.get('cache-control')]));
// 2) payments/vip stay 503 (with a valid merchant session)
db.prepare("INSERT INTO vm_accounts(id,email,password_hash,password_salt,role,created_at) VALUES('1000000002','m@b.co','h','s','merchant',1)").run();
const tok='ab'.repeat(32);db.prepare('INSERT INTO vm_sessions VALUES(?,?,?)').run(await digest(tok),'1000000002',9999999999999);
for(const p of ['/api/payments/start','/api/secure/action']){r=await call(p,{method:'POST',json:{},headers:{cookie:'__Host-vm_session='+tok}});ok(p+' stays 503',r.s===503,JSON.stringify([r.s,r.b]));}
// 2b) AI chat is open to anonymous visitors (no session), needs the AI binding
r=await call('/api/ai/chat',{method:'POST',json:{prompt:'مرحبا'}});
ok('AI without binding -> 503 (not 401)',r.s===503,JSON.stringify([r.s,r.b]));
env.AI={async run(){return {response:'أهلا بك'};}};
r=await call('/api/ai/chat',{method:'POST',json:{prompt:'مرحبا'},ip:'9.9.9.9'});
ok('AI works for anonymous visitor',r.s===200&&r.b?.text==='أهلا بك',JSON.stringify([r.s,r.b]));
r=await call('/api/ai/chat',{method:'POST',json:{prompt:'x'},ip:'9.9.9.8',headers:{origin:'https://evil.test'}});
ok('AI rejects cross-origin',r.s===403,JSON.stringify([r.s,r.b]));
delete env.AI;
// 3) social route without config -> safe error
r=await call('/api/auth/social/facebook');ok('facebook start w/o config -> friendly redirect',r.s===303||r.s===302,JSON.stringify([r.s,r.b]));
// 4) recovery flow
db.prepare("INSERT INTO vm_accounts(id,email,password_hash,password_salt,role,created_at) VALUES('1000000001','a@b.co','oldhash','oldsalt','merchant',1)").run();
db.prepare("INSERT INTO vm_sessions VALUES('h1','1000000001',9999999999999)").run();
r=await call('/api/auth/recovery/request',{method:'POST',json:{email:'a@b.co'},ip:'2.2.2.2'});
ok('recovery request 200',r.s===200&&r.b.ok===true,JSON.stringify([r.s,r.b]));
const code=(mails.at(-1)?.textContent||'').match(/: (\d{4})/)?.[1];
ok('OTP mailed (4 digits)',!!code,JSON.stringify(mails));
r=await call('/api/auth/recovery/request',{method:'POST',json:{email:'nobody@b.co'},ip:'2.2.2.3'});
ok('unknown email -> same 200 (no enumeration)',r.s===200&&mails.length===1,JSON.stringify([r.s,mails.length]));
r=await call('/api/auth/recovery/confirm',{method:'POST',json:{email:'a@b.co',code:'0000'===code?'1111':'0000',password:'NewPassw0rd!'},ip:'3.3.3.3'});
ok('wrong OTP -> 400',r.s===400,r.s);
r=await call('/api/auth/recovery/confirm',{method:'POST',json:{email:'a@b.co',code,password:'NewPassw0rd!'},ip:'3.3.3.4'});
ok('right OTP -> 200',r.s===200&&r.b.ok,JSON.stringify([r.s,r.b]));
const acc=db.prepare("SELECT password_hash FROM vm_accounts WHERE id='1000000001'").get();
ok('password changed',acc.password_hash!=='oldhash');
ok('sessions revoked',db.prepare('SELECT COUNT(*) n FROM vm_sessions WHERE account_id=\'1000000001\'').get().n===0);
ok('challenge consumed',db.prepare('SELECT COUNT(*) n FROM vm_recovery_challenges').get().n===0);
r=await call('/api/auth/recovery/confirm',{method:'POST',json:{email:'a@b.co',code,password:'AnotherPass1!'},ip:'3.3.3.5'});
ok('OTP not reusable -> 400',r.s===400,r.s);
// 5) 429 + Retry-After + no further DB writes once blocked
let last;for(let i=0;i<7;i++)last=await call('/api/auth/recovery/request',{method:'POST',json:{email:'z@b.co'},ip:'9.9.9.9'});
ok('429 after limit',last.s===429,last.s);
const ra=Number(last.h.get('retry-after'));ok('Retry-After header numeric',Number.isFinite(ra)&&ra>0&&ra<=3600,last.h.get('retry-after'));
const before=writes;await call('/api/auth/recovery/request',{method:'POST',json:{email:'z@b.co'},ip:'9.9.9.9'});
ok('blocked key causes 0 DB writes',writes===before,writes-before);
// 6) owner gate: phrase lives only in the OWNER_BOOTSTRAP_TRIGGER secret
env.OWNER_BOOTSTRAP_TRIGGER='correct-horse-battery';
r=await call('/api/owner/gate',{method:'POST',json:{value:'correct-horse-battery'},ip:'7.7.7.7'});
ok('gate accepts the secret',r.s===200&&r.b.ok===true,JSON.stringify([r.s,r.b]));
r=await call('/api/owner/gate',{method:'POST',json:{value:'wrong-phrase-123'},ip:'7.7.7.7'});
ok('gate rejects wrong phrase',r.s===200&&r.b.ok===false,JSON.stringify([r.s,r.b]));
env.OWNER_BOOTSTRAP_TRIGGER='momMOM2023#';
r=await call('/api/owner/gate',{method:'POST',json:{value:'momMOM2023#'},ip:'7.7.7.9'});
ok('gate accepts an 11-character phrase',r.s===200&&r.b.ok===true,JSON.stringify([r.s,r.b]));
r=await call('/api/owner/gate',{method:'POST',json:{value:'momMOM2023'},ip:'7.7.7.9'});
ok('gate rejects a near-miss phrase',r.s===200&&r.b.ok===false,JSON.stringify([r.s,r.b]));
env.OWNER_BOOTSTRAP_TRIGGER='short12';
r=await call('/api/owner/gate',{method:'POST',json:{value:'short12'},ip:'7.7.7.9'});
ok('gate refuses phrases under 8 characters',r.s===200&&r.b.ok===false,JSON.stringify([r.s,r.b]));
env.OWNER_BOOTSTRAP_TRIGGER='correct-horse-battery';
delete env.OWNER_BOOTSTRAP_TRIGGER;
r=await call('/api/owner/gate',{method:'POST',json:{value:'correct-horse-battery'},ip:'7.7.7.7'});
ok('gate closed when secret unset',r.s===200&&r.b.ok===false,JSON.stringify([r.s,r.b]));
let g;for(let i=0;i<9;i++)g=await call('/api/owner/gate',{method:'POST',json:{value:'x'.repeat(14)},ip:'8.8.8.8'});
ok('gate rate-limited (429)',g.s===429&&!!g.h.get('retry-after'),g.s);
console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
