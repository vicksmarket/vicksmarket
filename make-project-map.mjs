// يولّد PROJECT_MAP.md من الكود نفسه. التشغيل: node make-project-map.mjs
import fs from 'node:fs';
const read = (f) => fs.readFileSync(f, 'utf8');
const lines = (f) => read(f).split('\n');
const ROLES = [
  ['index.html', 'الصفحة الوحيدة للموقع: كل الشاشات (الرئيسية، الدخول، الشكاوى، الاقتراحات، البروفايل، النشر، المساعد) + منطق الواجهة الرئيسي', 'تعديل أي شاشة أو سلوك في الواجهة'],
  ['app.css', 'تنسيقات Tailwind المجمّعة + طبقات التحسين في آخره (بين علامات start/end)', 'تعديل الشكل والمسافات'],
  ['platform-client.js', 'ربط الواجهة بالسيرفر: الشكاوى والاقتراحات (community*)، الإحالة، التحقق، وروابط المشاركة', 'تعديل إرسال/تحميل الشكاوى أو التكامل مع API'],
  ['store-pro.js', 'البحث الذكي والفلاتر والترتيب وصفحة النتائج واقتراحات البحث وتحسينات صفحة المنتج', 'تعديل البحث/التصفية/ترتيب المنتجات'],
  ['moderation.js', 'واجهة الإبلاغ والحظر وقائمة المحظورين وطابور البلاغات للمالك', 'تعديل الإبلاغ والحظر'],
  ['guard.js', 'إجراءات الردع: منع الطباعة وحفظ الصور وتغبيش الصفحة عند الخروج', 'تعديل الحماية'],
  ['sw.js', 'Service Worker: كاش الواجهة وعمل الموقع بدون نت. غيّر VERSION عند إضافة ملفات ثابتة', 'إضافة ملف ثابت للكاش'],
  ['manifest.webmanifest', 'إعدادات التطبيق (PWA): الأيقونات واللقطات والألوان', 'تغيير أيقونة/اسم التطبيق'],
  ['worker.js', 'نقطة دخول السيرفر (Cloudflare Worker): التوجيه والدخول والتسجيل وجوجل/فيسبوك والمساعد الذكي والدفع', 'تعديل API الدخول أو التوجيه'],
  ['publishing-server.js', 'API النشر: المنتجات والقصص والوسائط والتقييمات والكتالوج', 'تعديل النشر/الكتالوج'],
  ['community-server.js', 'API الشكاوى والاقتراحات والتصويت والردود', 'تعديل الشكاوى/الاقتراحات في السيرفر'],
  ['moderation-server.js', 'API البلاغات والحظر وطابور المراجعة', 'تعديل الإبلاغ/الحظر في السيرفر'],
  ['account-deletion-server.js', 'API حذف الحساب وجدولة الحذف وتنظيف الوسائط', 'تعديل حذف الحساب'],
  ['owner-temporary-server.js', 'الدخول المؤقت للمالك', 'تعديل دخول المالك'],
  ['schema.js', 'تهيئة قاعدة البيانات تلقائيًا + فحص الربط (DB/vicks_storage) + بيانات تجريبية', 'إضافة جدول أو عمود (ارفع SCHEMA_VERSION)'],
  ['wrangler.jsonc', 'إعدادات النشر والـ Bindings (D1 وKV وR2 وAI) + المتغيرات العادية `vars`', 'ربط خدمة جديدة أو تغيير متغير عادي'],
  ['secrets.template.json / scripts/set-secrets.mjs / SETUP.md', 'قالب أسماء الأسرار وسكربت رفعها (`npm run secrets`) وخطوات الإعداد', 'إضافة سر جديد: ضيف اسمه في القالب'],
  ['_headers', 'رؤوس الأمان (CSP, HSTS) وكاش الملفات', 'السماح بنطاق خارجي جديد'],
  ['.assetsignore', 'قائمة الملفات المسموح نشرها كملفات ثابتة. أي ملف جديد للمتصفح لازم يُضاف هنا بعلامة !', 'عند إضافة ملف يخدمه الموقع'],
  ['0010…0012_*.sql', 'ملفات الجداول (الخاصة بالنشر والحذف والبلاغات) للتطبيق اليدوي إن لزم', 'مرجع للجداول'],
  ['test-*.mjs', 'اختبارات: `npm test` (worker وschema وmoderation)', 'قبل أي رفع'],
  ['robots.txt / sitemap.xml', 'محركات البحث', '—'],
  ['TESTING.md', 'ملاحظات الإعداد والمتغيرات', '—'],
];
const out = [];
const p = (s = '') => out.push(s);

p('# خريطة مشروع فيكس ماركت');
p('');
p('> مولّدة تلقائيًا من الكود بتاريخ ' + new Date().toISOString().slice(0, 10) + '. أرقام الأسطر تقريبية وتتغير مع أي تعديل؛ لإعادة التوليد: `node make-project-map.mjs`.');
p('');
p('## 1) أين أجد ماذا؟ (جدول سريع)');
p('| أريد تعديل… | افتح |');
p('|---|---|');
for (const [a, b] of [
  ['شكل أي شاشة / أماكن الأزرار', '`index.html` (ابحث بالـ id من القسم 3) + `app.css`'],
  ['البحث والفلاتر والترتيب', '`store-pro.js`'],
  ['كارت المنتج / صفحة المنتج', '`index.html` ← `renderProductCard` و`pubProductDetails`'],
  ['الشكاوى (الشكل)', '`index.html` ← `complaints-page-view` و`renderComplaintComposer` و`renderComplaintsPage`'],
  ['الشكاوى (الإرسال للسيرفر)', '`platform-client.js` ← `communityCreate` + `community-server.js`'],
  ['الإبلاغ والحظر', '`moderation.js` + `moderation-server.js`'],
  ['تسجيل الدخول / التسجيل / جوجل / فيسبوك', '`index.html` ← `auth*` + `worker.js`'],
  ['النشر ورفع الصور', '`index.html` ← دوال `pub*` + `publishing-server.js`'],
  ['المساعد الذكي', '`index.html` ← `renderVicksAiChat` + `worker.js` ← `/api/ai/chat`'],
  ['الجداول وربط قاعدة البيانات', '`schema.js` + `wrangler.jsonc`'],
  ['الأيقونة / اسم التطبيق / الألوان', '`manifest.webmanifest` + ملفات `app-icon-*.png`'],
  ['الأمان والنطاقات المسموحة', '`_headers`'],
]) p(`| ${a} | ${b} |`);
p('');

p('## 2) الملفات');
p('| الملف | دوره | متى أعدّله |');
p('|---|---|---|');
for (const [f, r, w] of ROLES) p(`| \`${f}\` | ${r} | ${w} |`);
p('');
p('ملفات الأيقونات والصور: `app-icon-192.png` / `app-icon-512.png` / `app-icon-maskable-512.png` / `app-icon-monochrome-512.png` / `apple-touch-icon.png` / `favicon-48.png` / `screenshot-*.png`.');
p('');

// ---- index.html
const idx = lines('index.html');
p('## 3) خريطة `index.html`');
p('### الشاشات والأقسام الرئيسية (بالـ id)');
p('| id | السطر |');
p('|---|---|');
idx.forEach((l, i) => {
  const m = l.match(/<(section|div|header|aside|footer)\b[^>]*\bid="([A-Za-z0-9_-]+)"/);
  if (m && /view|page|modal|portal|container|panel|root|stage|bar/i.test(m[2]) && !/^\s{14,}/.test(l)) p(`| \`${m[2]}\` | ${i + 1} |`);
});
p('');
const GROUPS = [
  ['الرئيسية والتصنيفات والرفوف', /^(renderAll|renderStorefronts|renderCategories|renderStories|renderProductCard|renderHorizontalProductCard|getFilteredProducts|filterBy|resetAllFilters|setLayoutMode|toggleLayout|renderActiveFilter|updateFilterBanner|updateStorefront)/],
  ['البحث والرؤية بالصورة', /(Search|Visual)/],
  ['المنتج وتفاصيله وتقييمه', /(ProductModal|ProductDetails|Rating|Gallery|Specs|openWhatsApp|shareProduct|toggleLike|handleImg)/],
  ['القصص', /(Story|Stories)/],
  ['بروفايل التاجر', /(Merchant|Seller|Verification)/],
  ['الشكاوى', /(Complaint)/],
  ['الاقتراحات', /(Suggestion)/],
  ['الدخول والتسجيل', /^(auth|authHandle|openAuth|closeAuth|handleSignup|handleLogin)/i],
  ['النشر (pub*)', /^pub[A-Z]/],
  ['المساعد الذكي', /(VicksAi|queryVicksAi)/],
  ['النوافذ والإشعارات', /^(openModal|closeModal|showToast|renderToast|openConfirm)/],
  ['لوحة الإدارة', /(Admin)/],
  ['الثيم واللغة', /(Theme|DarkMode|Lang|Rtl|Browser)/],
];
const fnRe = /^\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/;
const fns = [];
idx.forEach((l, i) => { const m = l.match(fnRe); if (m) fns.push([m[1], i + 1]); });
p('### الدوال حسب الموضوع (الاسم:السطر)');
const used = new Set();
for (const [title, re] of GROUPS) {
  const hit = fns.filter(([n]) => re.test(n) && !used.has(n)); hit.forEach(([n]) => used.add(n));
  if (hit.length) p(`- **${title}:** ` + hit.map(([n, l]) => `\`${n}\`:${l}`).join('، '));
}
const rest = fns.filter(([n]) => !used.has(n));
p(`- **أخرى (${rest.length} دالة):** ابحث باسمها: \`grep -n "function الاسم" index.html\``);
p('');

// ---- platform-client
p('## 4) `platform-client.js` — الدوال');
const pc = lines('platform-client.js'); const pcf = [];
pc.forEach((l, i) => { for (const m of l.matchAll(/(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)) pcf.push(`\`${m[1]}\`:${i + 1}`); });
p(pcf.join('، '));
p('');

// ---- API routes
p('## 5) مسارات الـ API ← الملف المسؤول');
const routeFiles = ['worker.js', 'publishing-server.js', 'community-server.js', 'moderation-server.js', 'account-deletion-server.js', 'owner-temporary-server.js'];
p('| المسار | الملف |');
p('|---|---|');
const seen = new Set();
for (const f of routeFiles) {
  const src = read(f);
  for (const m of src.matchAll(/(?:pathname|path)\s*(?:===?|\.startsWith\()\s*\(?['"`](\/api\/[A-Za-z0-9_\-\/.]*)['"`]/g)) {
    const key = m[1] + '|' + f; if (!seen.has(key)) { seen.add(key); p(`| \`${m[1]}\` | \`${f}\` |`); }
  }
}
p('');
p('> مسارات ذات معرّفات (مثل `/api/merchant/publications/:id`) تُطابَق بتعبيرات منتظمة داخل `publishing-server.js` و`moderation-server.js`.');
p('');

// ---- DB
p('## 6) جداول قاعدة البيانات (D1: `vicks_market`)');
const sch = read('schema.js');
const tables = [...sch.matchAll(/\['(vm_[a-z_]+)',\s*\[/g)].map((m) => m[1]).concat([...sch.matchAll(/CREATE TABLE IF NOT EXISTS (vm_[a-z_]+)/g)].map((m) => m[1]));
p([...new Set(tables)].map((t) => `\`${t}\``).join('، '));
p('');
p('تُنشأ تلقائيًا من `schema.js` (حقل `SCHEMA_VERSION`) أول طلب؛ لإضافة جدول: ضعه في `schema.js` ثم ارفع الرقم.');
p('');

// ---- env
p('## 7) المتغيرات والـ Bindings');
const envUse = new Map();
for (const f of routeFiles.concat(['schema.js'])) for (const m of read(f).matchAll(/\benv2?\??\.([A-Z][A-Z0-9_]+|vicks_storage|DB|MEDIA|AI|ASSETS)\b/g)) { if (!envUse.has(m[1])) envUse.set(m[1], new Set()); envUse.get(m[1]).add(f); }
p([...envUse.keys()].sort().map((k) => `\`${k}\``).join('، '));
p('');
p('الأساسية: `DB` (D1) و`vicks_storage` (KV) أو `MEDIA` (R2) و`AI`. الباقي أعلام ومفاتيح اختيارية موضحة في `TESTING.md`.');
p('');

p('## 8) أوامر مفيدة');
p('```');
p('npm test                      # كل الاختبارات');
p('node make-project-map.mjs     # إعادة توليد هذه الخريطة');
p('grep -n "function openProductModal" index.html     # الوصول لدالة');
p('grep -rn "/api/community" *.js                      # من يستخدم مسارًا');
p('```');
p('');
p('## 9) قواعد عند الإضافة');
p('- ملف جديد يخدمه الموقع للمتصفح: أضفه في `.assetsignore` بسطر `!اسم-الملف` وفي قائمة `SHELL` داخل `sw.js` وارفع `VERSION`.');
p('- ملف سيرفر جديد: استورده من `worker.js` وأضف اسمه في تعبير الحماية بآخر `worker.js` (قائمة الملفات المحجوبة).');
p('- جدول جديد: `schema.js` + ملف SQL مرجعي + اختبار.');
fs.writeFileSync('PROJECT_MAP.md', out.join('\n') + '\n');
console.log('PROJECT_MAP.md', out.length, 'lines');
