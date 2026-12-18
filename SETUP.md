# إعداد فيكس ماركت على Cloudflare (متغيرات وأسرار)

المتغيرات العادية موجودة جاهزة في `wrangler.jsonc` داخل `vars`، وتنزل مع كل Deploy.
الأسرار (المفاتيح والتوكنات) **لا تُكتب في الكود ولا على GitHub**: تُكتب في `secrets.local.json` على جهازك فقط، ويرفعها السكربت.

## قبل البدء
- Node.js 20 أو أحدث على جهازك، ومعاك حساب Cloudflare.
- تسجيل الدخول مرة واحدة: `npx wrangler login`

## الخطوات
1. **أنشئ ملف القيم:** انسخ `secrets.template.json` باسم `secrets.local.json`، أو شغّل `npm run secrets` وهو ينشئه لك.
   الملف مستبعد من GitHub (`.gitignore`) ومن النشر (`.assetsignore`).
2. **املأ القيم** اللي عندك واترك الباقي فاضي (الفاضي يتخطّاه السكربت). مصدر كل قيمة:

   | الاسم | تجيبه من |
   |---|---|
   | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google Cloud ← APIs & Services ← Credentials ← OAuth client |
   | `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET` | developers.facebook.com ← تطبيقك ← App settings ← Basic |
   | `BREVO_API_KEY` / `BREVO_SENDER_EMAIL` | Brevo ← SMTP & API ← API Keys، والإيميل المرسِل المعتمد عندك |
   | `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | Resend ← API Keys، وإيميل من دومين موثّق |
   | `EMAILJS_*` (4 قيم) | EmailJS ← Account (Public/Private Key) و Email Services و Email Templates |
   | `PRIVACY_CONTACT_EMAIL` | إيميل التواصل الذي يظهر في صفحة الخصوصية |
   | `OWNER_TELEGRAM_BOT_TOKEN` | @BotFather على تيليجرام (الشكل `أرقام:حروف`) |
   | `OWNER_TELEGRAM_DIAGNOSTIC_KEY` | أي نص طويل عشوائي من اختيارك (اختياري) |
   | `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | Cloudflare ← Turnstile (مطلوبان فقط لو فعّلت `TURNSTILE_ENABLED`) |
   | `EMAIL_VERIFICATION_PEPPER` / `OWNER_BOOTSTRAP_TRIGGER` | **تلقائي**: يولّدهما السكربت لو تركتهما فاضيين ولم يكونا موجودين على Cloudflare |

   تحتاج مزوّد إيميل واحد فقط (Brevo أو Resend أو EmailJS).
3. **ربط تخزين الصور** (لا يمكن أتمتته لأنه يحتاج رقمًا من حسابك): افتح `wrangler.jsonc`، وفك التعليق عن سطر `kv_namespaces` وضع الـ ID الحقيقي لمساحة `vicks_storage` (Cloudflare ← Storage & Databases ← KV)، أو سطر `r2_buckets` لو تستخدم R2.
   الربطان `DB` (D1) و`AI` معرّفان بالفعل في الملف.
4. **تجربة بدون رفع:** `npm run secrets:dry` — يعرض أسماء ما سيُرفع وما سيُتخطى (لا يتصل بـ Cloudflare ولا يطبع قيمًا).
5. **الرفع الفعلي:** `npm run secrets`
   - لو ولّد `EMAIL_VERIFICATION_PEPPER` و`OWNER_BOOTSTRAP_TRIGGER` سيطبعهما **مرة واحدة** ويحفظهما في `secrets.local.json`؛ احتفظ بـ`OWNER_BOOTSTRAP_TRIGGER` لأنك ستحتاجه لدخول المالك.
6. **Deploy:** ارفع التعديلات على GitHub (أو `npm run deploy`).
7. **تأكد:** افتح `https://vicksmarket.vicksmarket.workers.dev/api/system/status?deep=1` — المفروض `"ok":true`. أي ربط ناقص يكتب لك اسمه وطريقة إصلاحه.
8. **بعد أول دخول ناجح كمالك:** غيّر في `wrangler.jsonc` القيمتين `OWNER_BOOTSTRAP_ENABLED` و`OWNER_TEMP_LOGIN_ENABLED` إلى `"false"` وارفع. (فتحهما مؤقت فقط.)

## قواعد مهمة
- **ممنوع اسم واحد يكون Variable وSecret معًا.** السكربت يتوقف لو وجد تعارضًا بين القالب و`vars`، أو بين `vars` والأسرار الموجودة على Cloudflare.
- لو أضفت سرًّا من قبل كـ Variable من الداشبورد، **احذفه من الداشبورد أولًا** ثم شغّل السكربت.
- المتغيرات النصية (`vars`) قيمها نصوص دائمًا: `"true"` وليست `true`.
- `OWNER_TELEGRAM_CHAT_ID` اتنقل إلى `vars` (قيمة عادية وليست سرًّا). لو الـ repo عام، الرقم سيكون ظاهرًا للجميع.
- `AUTO_MIGRATE` و`REFERRAL_REWARDS_ENABLED` و`EMAIL_PROVIDER_ORDER` على الافتراضي ولا تحتاج ضبطًا.
- لا ترفع `secrets.local.json` ولا ترسله في أي شات. لو تسرّب أي سر، غيّره من مصدره ثم أعد تشغيل السكربت.
