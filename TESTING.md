# test/full-fixes — اختبر قبل النشر

## آلي (على جهازك)
`npm test` (Node 22+) — 16 اختبار على الـ Worker بقاعدة SQLite حقيقية: 429 + Retry-After، كاش الكتالوج، الدفع/VIP = 503، استعادة كلمة السر، عدم كشف وجود الإيميل.

## يدوي على Worker تجريبي (لا تنشر على vicksmarket قبلها)
1. `npx wrangler deploy --name vicksmarket-test` مع D1 تجريبية (`wrangler d1 execute <db> --file=0011_*.sql` ثم 0010 لو لزم).
2. 429: كرّر `curl -i -X POST https://<test>/api/auth/recovery/request -H 'content-type: application/json' -d '{"email":"a@b.co"}'` ست مرات → السادسة 429 مع `Retry-After`.
3. الكاش: `curl -I https://<test>/api/catalog?kind=product` → `Cache-Control: public, max-age=30`.
4. الاستعادة: اطلب رمزًا لإيميل تاجر (يحتاج BREVO/RESEND + EMAIL_VERIFICATION_PEPPER) ثم POST `/api/auth/recovery/confirm` بـ `{email,code,password}`؛ سجّل الدخول بالباسورد الجديد؛ الجلسات القديمة تتلغى.
5. الدفع: POST `/api/payments/x` بجلسة تاجر → 503.
6. الواجهة: افتح الموقع، تأكد أن الاسم/الهاتف/النقاط تظهر "—/0" قبل الدخول وتتحدث بعده، وأن أيقونات Font Awesome والخطوط تظهر (هيدر CSP).
   لو شيء اختفى: غيّر اسم الهيدر في `_headers` إلى `Content-Security-Policy-Report-Only` وراجع Console.
7. XSS: سجّل تاجر باسم متجر `&#39;);alert(1);//` وافتح صفحة منتجاته/قصصه — يجب ألا يظهر alert.

## ⚠️ مهم جدًا قبل النشر: باب المالك
كلمة فتح صفحة المالك لم تعد مكتوبة في الواجهة ولا في الـ Worker. بقت تُفحص في السيرفر فقط ضد Secret اسمه `OWNER_BOOTSTRAP_TRIGGER` (12–64 حرف بدون `@`). **لو ما ضفتوش قبل النشر، صفحة المالك هتفضل مقفولة.** اكتب الكلمة في خانة البريد بشاشة تسجيل الدخول العادية.

## يدوي في Cloudflare قبل النشر
Variables: PUBLIC_PUBLISHING_ENABLED=true، TURNSTILE_ENABLED=true، GOOGLE_REDIRECT_URI، FACEBOOK_REDIRECT_URI، PRIVACY_CONTACT_EMAIL.
Google/Facebook (كلهم لازم يكتملوا): GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET + GOOGLE_REDIRECT_URI=https://<موقعك>/api/auth/google/callback ، و FACEBOOK_APP_ID (أرقام) + FACEBOOK_APP_SECRET + FACEBOOK_REDIRECT_URI=https://<موقعك>/api/auth/facebook/callback — نفس الدومين اللي بتفتح منه الموقع بالظبط. لو ناقص شيء يظهر في الموقع "الدخول بجوجل/فيسبوك غير مفعّل بعد".
Secrets: OWNER_BOOTSTRAP_TRIGGER (12+ حرف)، TURNSTILE_SITE_KEY/SECRET_KEY، GOOGLE_CLIENT_ID، FACEBOOK_APP_SECRET، EMAIL_VERIFICATION_PEPPER (32+)، BREVO_SENDER_EMAIL أو RESEND_FROM_EMAIL؛ حوّل OWNER_TELEGRAM_DIAGNOSTIC_KEY إلى Secret.
فيسبوك (Live): في Data Deletion Instructions URL ضع `https://<موقعك>/?legal=privacy`، وفي Valid OAuth Redirect URIs رابط `/api/auth/facebook/callback`.
R2: فعّل الخدمة، أنشئ Bucket، فك التعليق عن `r2_buckets` في wrangler.jsonc. احذف: DEEPSEEK_API_KEY، ZAPIER_WEBHOOK_URL، TELEGRAM_TOKEN.

## الربط والتهيئة التلقائية (DB + vicks_storage)
- أسماء الـ Bindings المعتمدة: `DB` (D1: vicks_market) و `vicks_storage` (KV). اختياري: `MEDIA` (R2) ويأخذ الأولوية لو وُجد، و `AI` للمساعد.
- أول طلب API يشغّل `schema.js`: ينشئ الجداول الناقصة فقط (`CREATE ... IF NOT EXISTS`)، ويضيف الأعمدة الناقصة القابلة للإفراغ، ويسجّل النسخة في `vm_schema_meta`. لا يحذف ولا يعدّل بيانات. لإيقافه: `AUTO_MIGRATE=false`.
- بيانات تجريبية (6 منتجات + حساب لا يمكن الدخول به) تُضاف فقط لو لا يوجد أي تاجر ولا أي منشور. تختفي تلقائيًا عند أول منشور حقيقي. لإيقافها: `SEED_DEMO_DATA=false`.
- الفحص: افتح `/api/system/status` (أو `?deep=1` لاختبار كتابة/قراءة KV). يعرض حالة كل Binding برسالة عربية محددة. `/api/health` يتحقق من الجداول.
- حد KV: 25 ميجابايت للملف الواحد (يُضبط حد الفيديو تلقائيًا). للملفات الأكبر اربط R2 باسم `MEDIA`.
- تنبيه: النشر من GitHub يستبدل الـ Bindings المضافة من اللوحة فقط؛ ضع `kv_namespaces` في `wrangler.jsonc` بالـ ID الحقيقي.

## الإبلاغ والحظر (متطلب محتوى المستخدمين في جوجل بلاي)
- الزائر والمستخدم يستطيعان الإبلاغ عن منتج أو قصة أو منشور عام أو تاجر (زر في صفحة المنتج وقائمة القصة وبروفايل التاجر وكروت الشكاوى/الاقتراحات). الحظر يخفي منتجات وقصص التاجر عن الشخص نفسه (يُحفظ على الجهاز، ويتزامن مع الحساب بعد الدخول).
- المالك يرى البلاغات من رابط «البلاغات» أسفل الصفحة أو من `/?reports=1`، ويقدر: حذف المحتوى (منتج/قصة)، تمت المراجعة، تجاهل.
- الجداول: `vm_reports` و`vm_blocks` (تُنشأ تلقائيًا، SCHEMA_VERSION 4، والملف المرجعي `0012_vm_moderation_reports_blocks.sql`).
- خريطة الملفات: `PROJECT_MAP.md` (تُعاد بـ `node make-project-map.mjs`).
