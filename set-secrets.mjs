#!/usr/bin/env node
/* يرفع أسرار Cloudflare من secrets.local.json بأمر واحد.
   الاستخدام:  node scripts/set-secrets.mjs            (رفع فعلي)
               node scripts/set-secrets.mjs --dry-run  (عرض ما سيُرفع بدون رفع ولا اتصال)
   - يتخطى أي قيمة فاضية.
   - يولّد EMAIL_VERIFICATION_PEPPER (32 حرف) و OWNER_BOOTSTRAP_TRIGGER (16 حرف) لو فاضيين وغير موجودين على Cloudflare،
     ويحفظهم في secrets.local.json ويطبعهم مرة واحدة.
   - لا يطبع أي قيمة سرية غير القيمتين المولّدتين. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DRY = process.argv.includes('--dry-run');
const TEMPLATE = path.join(ROOT, 'secrets.template.json');
const LOCAL = path.join(ROOT, 'secrets.local.json');
const WRANGLER = path.join(ROOT, 'wrangler.jsonc');
const GENERATED = { EMAIL_VERIFICATION_PEPPER: () => crypto.randomBytes(24).toString('hex'), OWNER_BOOTSTRAP_TRIGGER: () => crypto.randomBytes(12).toString('base64url').slice(0, 16) };
const CHECKS = {
  GOOGLE_CLIENT_ID: [/\.apps\.googleusercontent\.com$/, 'عادةً ينتهي بـ .apps.googleusercontent.com'],
  FACEBOOK_APP_ID: [/^\d{8,20}$/, 'يجب أن يكون أرقامًا فقط'],
  OWNER_TELEGRAM_BOT_TOKEN: [/^\d+:[A-Za-z0-9_-]{20,}$/, 'الصيغة المتوقعة أرقام:حروف من BotFather'],
  EMAIL_VERIFICATION_PEPPER: [/^.{32,}$/, 'يجب 32 حرفًا على الأقل'],
  OWNER_BOOTSTRAP_TRIGGER: [/^.{8,}$/, 'يجب 8 أحرف على الأقل'],
};
const die = (m) => { console.error('✖ ' + m); process.exit(1); };

function stripJsonc(s) { // يحذف تعليقات // خارج النصوص فقط
  let out = '', ins = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (ins) { out += c; if (c === '\\') out += s[++i]; else if (c === '"') ins = false; }
    else if (c === '"') { ins = true; out += c; }
    else if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; out += '\n'; }
    else out += c;
  }
  return out;
}
const readJson = (f, jsonc = false) => { try { const t = fs.readFileSync(f, 'utf8'); return JSON.parse(jsonc ? stripJsonc(t) : t); } catch (e) { die(`تعذر قراءة ${path.basename(f)}: ${e.message}`); } };

if (!fs.existsSync(TEMPLATE)) die('secrets.template.json غير موجود.');
const template = readJson(TEMPLATE);
const names = Object.keys(template);
const wrangler = readJson(WRANGLER, true);
const varNames = Object.keys(wrangler.vars || {});

// 1) ممنوع اسم يكون Variable وSecret معًا
const clash = names.filter((n) => varNames.includes(n));
if (clash.length) die(`هذه الأسماء معرّفة كـ vars في wrangler.jsonc وكأسرار في القالب معًا: ${clash.join('، ')}. احذفها من واحد منهما.`);

// 2) الملف المحلي
let local;
if (!fs.existsSync(LOCAL)) {
  if (!DRY) fs.writeFileSync(LOCAL, JSON.stringify(template, null, 2) + '\n', { mode: 0o600 });
  console.log(DRY ? 'ℹ secrets.local.json غير موجود (سيُنشأ من القالب عند التشغيل الفعلي).' : 'ℹ تم إنشاء secrets.local.json من القالب. املأ القيم فيه ثم أعد التشغيل لرفعها.');
  local = { ...template };
} else local = readJson(LOCAL);
const unknown = Object.keys(local).filter((k) => !names.includes(k));
if (unknown.length) console.log(`⚠ مفاتيح غير معروفة في secrets.local.json وسيتم تجاهلها: ${unknown.join('، ')}`);

const run = (args, opts = {}) => spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['--yes', 'wrangler', ...args], { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32', ...opts });

// 3) الأسرار الموجودة حاليًا على Cloudflare
let existing = [];
if (DRY) console.log('ℹ وضع التجربة: لن يتم الاتصال بـ Cloudflare، وسيُفترض أنه لا توجد أسرار حالية.');
else {
  const r = run(['secret', 'list', '--format', 'json']);
  if (r.status !== 0) die('تعذر قراءة الأسرار الحالية. تأكد أنك مسجّل دخول (npx wrangler login) وأن اسم الـ Worker في wrangler.jsonc صحيح.\n' + (r.stderr || '').trim().split('\n').slice(-3).join('\n'));
  try { existing = JSON.parse(r.stdout).map((x) => x.name); } catch { die('تعذر تحليل ناتج wrangler secret list.'); }
  const clash2 = existing.filter((n) => varNames.includes(n));
  if (clash2.length) die(`هذه الأسماء موجودة كأسرار على Cloudflare وكـ vars في wrangler.jsonc: ${clash2.join('، ')}. احذف أحدهما أولًا.`);
}

// 4) توليد القيمتين التلقائيتين لو لزم
const generated = {};
for (const [name, gen] of Object.entries(GENERATED)) {
  const v = String(local[name] ?? '').trim();
  if (!v && !existing.includes(name)) { generated[name] = gen(); local[name] = generated[name]; }
}
if (Object.keys(generated).length && !DRY) fs.writeFileSync(LOCAL, JSON.stringify({ ...template, ...local }, null, 2) + '\n', { mode: 0o600 });

// 5) الحمولة: كل قيمة غير فاضية
const payload = {}, skipped = [];
for (const n of names) { const v = String(local[n] ?? '').trim(); if (v) payload[n] = v; else skipped.push(n); }
for (const [n, v] of Object.entries(payload)) { const c = CHECKS[n]; if (c && !c[0].test(v)) console.log(`⚠ ${n}: ${c[1]}`); }

if (Object.keys(generated).length) {
  if (DRY) console.log(`\nℹ سيتم توليد قيمة عشوائية لـ: ${Object.keys(generated).join('، ')} عند التشغيل الفعلي (لن تُطبع الآن).\n`);
  else {
    console.log('\n🔑 تم توليد قيم جديدة وحفظها في secrets.local.json (تُطبع هذه المرة فقط، احتفظ بها):');
    for (const [n, v] of Object.entries(generated)) console.log(`   ${n} = ${v}`);
    console.log('');
  }
}
console.log(`سيتم رفع (${Object.keys(payload).length}): ${Object.keys(payload).join('، ') || '—'}`);
console.log(`تم تخطيها لأنها فاضية (${skipped.length}): ${skipped.join('، ') || '—'}`);
if (DRY) { console.log('\n(تجربة فقط — لم يُرفع شيء)'); process.exit(0); }
if (!Object.keys(payload).length) { console.log('\nلا توجد قيم للرفع. املأ secrets.local.json أولًا.'); process.exit(0); }

// 6) الرفع
const tmp = path.join(os.tmpdir(), `vm-secrets-${crypto.randomBytes(6).toString('hex')}.json`);
try {
  fs.writeFileSync(tmp, JSON.stringify(payload), { mode: 0o600 });
  const r = run(['secret', 'bulk', tmp], { stdio: 'inherit' });
  if (r.status !== 0) die('فشل رفع الأسرار. راجع رسالة wrangler أعلاه.');
} finally { try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ } }
console.log('\n✔ تم رفع الأسرار. الخطوة التالية: Deploy ثم افتح /api/system/status?deep=1');
