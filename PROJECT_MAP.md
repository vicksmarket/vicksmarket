# خريطة مشروع فيكس ماركت

> مولّدة تلقائيًا من الكود بتاريخ 2026-12-19. أرقام الأسطر تقريبية وتتغير مع أي تعديل؛ لإعادة التوليد: `node make-project-map.mjs`.

## 1) أين أجد ماذا؟ (جدول سريع)
| أريد تعديل… | افتح |
|---|---|
| شكل أي شاشة / أماكن الأزرار | `index.html` (ابحث بالـ id من القسم 3) + `app.css` |
| البحث والفلاتر والترتيب | `store-pro.js` |
| كارت المنتج / صفحة المنتج | `index.html` ← `renderProductCard` و`pubProductDetails` |
| الشكاوى (الشكل) | `index.html` ← `complaints-page-view` و`renderComplaintComposer` و`renderComplaintsPage` |
| الشكاوى (الإرسال للسيرفر) | `platform-client.js` ← `communityCreate` + `community-server.js` |
| الإبلاغ والحظر | `moderation.js` + `moderation-server.js` |
| تسجيل الدخول / التسجيل / جوجل / فيسبوك | `index.html` ← `auth*` + `worker.js` |
| النشر ورفع الصور | `index.html` ← دوال `pub*` + `publishing-server.js` |
| المساعد الذكي | `index.html` ← `renderVicksAiChat` + `worker.js` ← `/api/ai/chat` |
| الجداول وربط قاعدة البيانات | `schema.js` + `wrangler.jsonc` |
| الأيقونة / اسم التطبيق / الألوان | `manifest.webmanifest` + ملفات `app-icon-*.png` |
| الأمان والنطاقات المسموحة | `_headers` |

## 2) الملفات
| الملف | دوره | متى أعدّله |
|---|---|---|
| `index.html` | الصفحة الوحيدة للموقع: كل الشاشات (الرئيسية، الدخول، الشكاوى، الاقتراحات، البروفايل، النشر، المساعد) + منطق الواجهة الرئيسي | تعديل أي شاشة أو سلوك في الواجهة |
| `app.css` | تنسيقات Tailwind المجمّعة + طبقات التحسين في آخره (بين علامات start/end) | تعديل الشكل والمسافات |
| `platform-client.js` | ربط الواجهة بالسيرفر: الشكاوى والاقتراحات (community*)، الإحالة، التحقق، وروابط المشاركة | تعديل إرسال/تحميل الشكاوى أو التكامل مع API |
| `store-pro.js` | البحث الذكي والفلاتر والترتيب وصفحة النتائج واقتراحات البحث وتحسينات صفحة المنتج | تعديل البحث/التصفية/ترتيب المنتجات |
| `moderation.js` | واجهة الإبلاغ والحظر وقائمة المحظورين وطابور البلاغات للمالك | تعديل الإبلاغ والحظر |
| `guard.js` | إجراءات الردع: منع الطباعة وحفظ الصور وتغبيش الصفحة عند الخروج | تعديل الحماية |
| `sw.js` | Service Worker: كاش الواجهة وعمل الموقع بدون نت. غيّر VERSION عند إضافة ملفات ثابتة | إضافة ملف ثابت للكاش |
| `manifest.webmanifest` | إعدادات التطبيق (PWA): الأيقونات واللقطات والألوان | تغيير أيقونة/اسم التطبيق |
| `worker.js` | نقطة دخول السيرفر (Cloudflare Worker): التوجيه والدخول والتسجيل وجوجل/فيسبوك والمساعد الذكي والدفع | تعديل API الدخول أو التوجيه |
| `publishing-server.js` | API النشر: المنتجات والقصص والوسائط والتقييمات والكتالوج | تعديل النشر/الكتالوج |
| `community-server.js` | API الشكاوى والاقتراحات والتصويت والردود | تعديل الشكاوى/الاقتراحات في السيرفر |
| `moderation-server.js` | API البلاغات والحظر وطابور المراجعة | تعديل الإبلاغ/الحظر في السيرفر |
| `account-deletion-server.js` | API حذف الحساب وجدولة الحذف وتنظيف الوسائط | تعديل حذف الحساب |
| `owner-temporary-server.js` | الدخول المؤقت للمالك | تعديل دخول المالك |
| `schema.js` | تهيئة قاعدة البيانات تلقائيًا + فحص الربط (DB/vicks_storage) + بيانات تجريبية | إضافة جدول أو عمود (ارفع SCHEMA_VERSION) |
| `wrangler.jsonc` | إعدادات النشر والـ Bindings (D1 وKV وR2 وAI) + المتغيرات العادية `vars` | ربط خدمة جديدة أو تغيير متغير عادي |
| `secrets.template.json / scripts/set-secrets.mjs / SETUP.md` | قالب أسماء الأسرار وسكربت رفعها (`npm run secrets`) وخطوات الإعداد | إضافة سر جديد: ضيف اسمه في القالب |
| `_headers` | رؤوس الأمان (CSP, HSTS) وكاش الملفات | السماح بنطاق خارجي جديد |
| `.assetsignore` | قائمة الملفات المسموح نشرها كملفات ثابتة. أي ملف جديد للمتصفح لازم يُضاف هنا بعلامة ! | عند إضافة ملف يخدمه الموقع |
| `0010…0012_*.sql` | ملفات الجداول (الخاصة بالنشر والحذف والبلاغات) للتطبيق اليدوي إن لزم | مرجع للجداول |
| `test-*.mjs` | اختبارات: `npm test` (worker وschema وmoderation) | قبل أي رفع |
| `robots.txt / sitemap.xml` | محركات البحث | — |
| `TESTING.md` | ملاحظات الإعداد والمتغيرات | — |

ملفات الأيقونات والصور: `app-icon-192.png` / `app-icon-512.png` / `app-icon-maskable-512.png` / `app-icon-monochrome-512.png` / `apple-touch-icon.png` / `favicon-48.png` / `screenshot-*.png`.

## 3) خريطة `index.html`
### الشاشات والأقسام الرئيسية (بالـ id)
| id | السطر |
|---|---|
| `app-root` | 1481 |
| `header-search-bar` | 1542 |
| `visual-search-preview-box` | 1606 |
| `active-filter-bar` | 1630 |
| `categories-container` | 1647 |
| `stories-container` | 1713 |
| `auth-portal-view` | 1724 |
| `auth-view-signin` | 1753 |
| `auth-view-signup` | 1846 |
| `auth-view-forgot` | 2077 |
| `tab-overview` | 2405 |
| `overviewProductsShowcase` | 2480 |
| `accountDeletionPanel` | 2738 |
| `publishingPage` | 2761 |
| `storyViewerModal` | 2765 |
| `vipModal` | 2772 |
| `toastContainer` | 3009 |
| `merchant-profile-page-view` | 3015 |
| `vicks-ai-page-view` | 3048 |
| `vicks-ai-image-preview-wrap` | 3108 |
| `story-page-content` | 3229 |
| `suggestions-page-view` | 3235 |
| `suggestions-page-feed` | 3262 |
| `suggestion-image-preview-wrap` | 3269 |
| `complaints-page-view` | 3341 |
| `complaints-page-scroll` | 3369 |
| `complaints-page-feed` | 3428 |
| `accountDeletionRulesPage` | 3518 |
| `legalPage` | 3525 |
| `modal-body` | 3591 |
| `pubPreview` | 12070 |
| `story-active-progress-bar` | 12159 |

### الدوال حسب الموضوع (الاسم:السطر)
- **الرئيسية والتصنيفات والرفوف:** `renderCategories`:4577، `renderStories`:4781، `toggleLayoutModePopover`:4942، `setLayoutMode`:4985، `getFilteredProducts`:5005، `renderProductCard`:5108، `renderHorizontalProductCard`:5259، `renderStorefronts`:5436، `updateFilterBanner`:5563، `renderAll`:5971، `filterBySeller`:7076، `resetAllFilters`:7087
- **البحث والرؤية بالصورة:** `toggleHeaderSearchBar`:5620، `handleHeaderSearchInput`:5643، `clearHeaderSearch`:5659، `triggerCameraSearch`:5676، `handleVisualSearchFile`:5772، `applyVisualSearchResult`:5785، `clearVisualSearch`:5831
- **المنتج وتفاصيله وتقييمه:** `handleImgError`:3675، `handleImgLoad`:3683، `setProductRating`:5027، `renderProductDescriptionSpecs`:5095، `renderProductDetailsGallery`:5103، `triggerGalleryUpload`:5668، `toggleLike`:7121، `shareProduct`:7132، `openProductModal`:7183، `openWhatsAppModal`:7275، `triggerVicksAiGalleryUpload`:9171، `mp_openProductModal`:10382، `pubProductDetails`:12149
- **القصص:** `clearStoryProgressTimer`:7304، `openStoryModal`:7311، `openStoryPage`:7315، `closeStoryPage`:7336، `goToAdjacentStory`:7348، `getStorySlides`:7388، `startStoryProgressTimer`:7418، `toggleStoryPause`:7440، `toggleStoryMute`:7445، `toggleStoryMoreMenu`:7451، `toggleStoryLike`:7456، `openStoryQuickBuy`:7466، `closeStoryQuickBuy`:7472، `addStoryProductToBag`:7477، `submitStoryDirectReply`:7486، `renderStoryPage`:7509، `shareStoryLink`:7826، `selectSellerFromStory`:8303، `hasActiveMerchantStory`:9926، `syncAvatarStoryAppearance`:9930، `mp_renderStories`:10056، `mp_openStoryModal`:10083، `autoFillStoryFromProduct`:10087، `handleStoryImageFile`:10100، `publishNewStory`:10104، `deleteStory`:10108، `viewStory`:10112، `closeStoryViewer`:10116، `purchaseStoryQuotaPlan`:11371، `pubStoryCancelHold`:12038، `pubStoryStartHold`:12039، `pubStoryMoveHold`:12043، `pubStoryOpenEmoji`:12044، `pubStoryCloseEmoji`:12045، `pubStorySelectEmoji`:12046، `pubStoryReactionKey`:12047، `pubRenderSimpleStoryComposer`:12048، `pubRenderSimpleStoryMedia`:12053، `pubReactToStory`:12055، `pubStoryCurrent`:12154، `pubRenderStory`:12156
- **بروفايل التاجر:** `createDefaultMerchantAccount`:3695، `ensureSellerProfile`:3706، `getVerificationBadgeMeta`:4428، `getMerchantVerificationState`:4480، `setMerchantVerificationBadge`:4491، `addNewMerchantFromAdmin`:4530، `renderMerchantCityLine`:5068، `getSellerPhoneClean`:5393، `callSeller`:5414، `openMerchantProfilePage`:7839، `closeMerchantProfilePage`:7861، `setMerchantProfileTab`:7871، `shareCurrentMerchantProfile`:7878، `callMerchantDirectly`:7890، `openMerchantWhatsAppDirectly`:7904، `refreshPublicMerchantCity`:7920، `renderMerchantProfilePage`:7934، `renderMerchantGridItem`:8218، `authResetRecoverRobotVerification`:8725، `authResetRobotVerification`:8730، `clearMerchantAvatarProtection`:9138، `syncAuthToMerchantProfile`:9442، `bindMerchantAvatarGestures`:9971، `copyMerchantId`:10021، `addMerchantPoints`:10413، `computeVerificationCost`:11006، `selectVerificationBadge`:11015، `selectVerificationDuration`:11021، `renderVerificationSection`:11027، `purchaseVerificationPlan`:11127، `handleMerchantLogin`:11654، `quickSwitchMerchant`:11665، `handleAdminVerificationSignin`:11740، `openPublishedMerchant`:12148
- **الشكاوى:** `normalizeComplaintStatus`:6512، `formatComplaintDate`:6519، `openComplaintsModal`:6531، `closeComplaintsPage`:6543، `getComplaintsForTab`:6551، `renderComplaintComposer`:6562، `renderComplaintTabs`:6598، `renderComplaintsPage`:6620، `toggleComplaintConfirm`:6731، `openComplaintImageViewer`:6744، `closeComplaintImageViewer`:6754، `setDraftComplaintType`:6765، `setPublicComplaintsFilter`:6770، `updateComplaintCounter`:6778، `handleComplaintImageUpload`:6784، `clearDraftComplaintImage`:6796، `submitNewComplaint`:6804، `openAdminComplaintsPanel`:6838، `markComplaintResolved`:7058، `pruneExpiredComplaints`:9640، `startFreshComplaintChat`:9658، `renderComplaintAttachmentBar`:10517، `clearComplaintAttachment`:10550، `handleComplaintMediaUpload`:10559، `toggleComplaintVoiceRecording`:10575، `submitPublicComplaintOrReply`:10644، `openPrivateComplaintModal`:10708، `submitPrivateComplaint`:10716، `togglePublicComplaintLike`:10755، `renderPublicComplaints`:10765
- **الاقتراحات:** `openSuggestionsPage`:5993، `closeSuggestionsPage`:6003، `openSuggestionsModal`:6010، `openSuggestionPhotoPreview`:6014، `triggerSuggestionImagePicker`:6034، `handleSuggestionImageSelect`:6042، `updateSuggestionDraftImagePreview`:6055، `clearSuggestionAttachedImage`:6071، `getSuggestionsForTab`:6093، `renderSuggestionTabs`:6104، `setSuggestionsTab`:6126، `renderSuggestionCategoryChips`:6133، `syncSuggestionCategoryVisibility`:6155، `selectSuggestionCategory`:6162، `renderSuggestionsPage`:6167، `toggleSuggestionReplies`:6364، `focusSuggestionReply`:6369، `cancelSuggestionReply`:6375، `submitSuggestionReply`:6396، `voteSuggestion`:6425، `submitNewSuggestion`:6458
- **الدخول والتسجيل:** `openAuthPortalPage`:8309، `closeAuthPortalPage`:8325، `authReturnToStore`:8334، `authPopulateCountries`:8540، `authUpdateDialBadgeUI`:8554، `authRenderDialList`:8561، `authToggleDialDropdown`:8599، `authCloseDialDropdown`:8619، `authFilterDialCodes`:8626، `authSelectDialCountry`:8630، `authOnCountryChange`:8650، `authOnPhoneKeyDown`:8659، `authOnPhoneInput`:8665، `authShowFieldError`:8734، `authClearFieldError`:8744، `authClearAllErrors`:8754، `authIsValidEmail`:8762، `authSwitchMode`:8766، `authTogglePassword`:8789، `authUpdatePasswordStrength`:8799، `authHandleSocialLogin`:8826، `authStartOtpTimer`:8837، `authRestartOtpTimer`:8860، `authResetRecoveryToStep1`:8865، `openAuthModal`:11632
- **النشر (pub*):** `pubNode`:11966، `pubSetStatus`:11967، `pubField`:11968، `pubProductMallOptions`:11969، `pubSelect`:11981، `pubProductColorPicker`:11982، `pubCloseProductColor`:11989، `pubOpenProductColor`:11990، `pubApplyProductColor`:11997، `pubChooseProductColor`:11998، `pubCard`:12009، `pubRevoke`:12010، `pubStopPreview`:12011، `pubClose`:12012، `pubConfig`:12015، `pubOpen`:12016، `pubProductHeader`:12033، `pubRenderComposer`:12056، `pubUrl`:12076، `pubMime`:12077، `pubChooseFiles`:12078، `pubRemoveFile`:12084، `pubChooseMusic`:12085، `pubRemoveMusic`:12086، `pubRenderMedia`:12087، `pubUpdatePreview`:12093، `pubEmoji`:12100، `pubPreviewPlay`:12101، `pubUpload`:12102، `pubSubmit`:12103، `pubCleanup`:12124، `pubDashboardItem`:12125، `pubRefreshMine`:12126، `pubDelete`:12127، `pubPublicProduct`:12128، `pubLoadPublic`:12129، `pubRate`:12138، `pubOpenLinked`:12153، `pubStopViewer`:12155، `pubInit`:12164
- **المساعد الذكي:** `openVicksAiPage`:9147، `closeVicksAiPage`:9161، `triggerVicksAiCameraCapture`:9179، `handleVicksAiImageSelect`:9187، `updateVicksAiDraftImagePreview`:9202، `clearVicksAiAttachedImage`:9218، `resetVicksAiChat`:9228، `renderVicksAiChat`:9240، `selectProductFromVicksAi`:9312، `generateVicksAiReply`:9325
- **النوافذ والإشعارات:** `openModal`:5592، `closeModal`:5604، `showToast`:9359
- **الثيم واللغة:** `toggleDarkMode`:7112، `mp_toggleDarkMode`:9742
- **أخرى (180 دالة):** ابحث باسمها: `grep -n "function الاسم" index.html`

## 4) `platform-client.js` — الدوال
`platformBackArrows`:3، `openDeletionRules`:12، `closeDeletionRules`:13، `homeSyncBrowserTheme`:37، `platformCommunityNotice`:39، `communityMap`:40، `communityLoad`:41، `platformCommunityControls`:47، `communityMine`:49، `communityUpload`:50، `communityCreate`:51، `communityAction`:60، `openAdminComplaintsPanel`:65، `communityModerate`:66، `platformOperations`:69، `platformPreservedServiceHints`:70، `platformShareProduct`:75، `platformHonestSupportLabels`:84، `merchantCommunityLoad`:87، `merchantCommunitySend`:88، `platformOpenMerchantLink`:99

## 5) مسارات الـ API ← الملف المسؤول
| المسار | الملف |
|---|---|
| `/api/auth/facebook/callback` | `worker.js` |
| `/api/auth/facebook/start` | `worker.js` |
| `/api/auth/google/start` | `worker.js` |
| `/api/owner/bootstrap/status` | `worker.js` |
| `/api/account/referrals` | `worker.js` |
| `/api/auth/email/request` | `worker.js` |
| `/api/auth/email/verify` | `worker.js` |
| `/api/system/status` | `worker.js` |
| `/api/auth/signup/config` | `worker.js` |
| `/api/owner/temporary/` | `worker.js` |
| `/api/health` | `worker.js` |
| `/api/pattern-alert` | `worker.js` |
| `/api/legal/config` | `worker.js` |
| `/api/catalog` | `worker.js` |
| `/api/publishing/` | `worker.js` |
| `/api/media/` | `worker.js` |
| `/api/merchant/publications` | `worker.js` |
| `/api/merchant/publications/` | `worker.js` |
| `/api/community/` | `worker.js` |
| `/api/reports` | `worker.js` |
| `/api/blocks` | `worker.js` |
| `/api/moderation/` | `worker.js` |
| `/api/owner/operations` | `worker.js` |
| `/api/account/challenges` | `worker.js` |
| `/api/owner/telegram-diagnostic` | `worker.js` |
| `/api/owner/bootstrap/diagnostic` | `worker.js` |
| `/api/owner/bootstrap` | `worker.js` |
| `/api/auth/signup` | `worker.js` |
| `/api/auth/login` | `worker.js` |
| `/api/owner/login` | `worker.js` |
| `/api/owner/status` | `worker.js` |
| `/api/auth/session` | `worker.js` |
| `/api/auth/logout` | `worker.js` |
| `/api/merchant/state` | `worker.js` |
| `/api/secure/action` | `worker.js` |
| `/api/payments/` | `worker.js` |
| `/api/ai/chat` | `worker.js` |
| `/api/search/visual` | `worker.js` |
| `/api/owner/gate` | `worker.js` |
| `/api/auth/recovery/request` | `worker.js` |
| `/api/auth/recovery` | `worker.js` |
| `/api/auth/social` | `worker.js` |
| `/api/owner/telegram-check` | `worker.js` |
| `/api/` | `worker.js` |
| `/api/publishing/config` | `publishing-server.js` |
| `/api/catalog` | `publishing-server.js` |
| `/api/merchant/publications` | `publishing-server.js` |
| `/api/publishing/upload` | `publishing-server.js` |
| `/api/community/config` | `community-server.js` |
| `/api/community/entries` | `community-server.js` |
| `/api/community/upload` | `community-server.js` |
| `/api/reports` | `moderation-server.js` |
| `/api/blocks` | `moderation-server.js` |
| `/api/moderation/reports` | `moderation-server.js` |
| `/api/account/deletion` | `account-deletion-server.js` |
| `/api/owner/temporary/config` | `owner-temporary-server.js` |
| `/api/owner/temporary/request` | `owner-temporary-server.js` |
| `/api/owner/temporary/login` | `owner-temporary-server.js` |

> مسارات ذات معرّفات (مثل `/api/merchant/publications/:id`) تُطابَق بتعبيرات منتظمة داخل `publishing-server.js` و`moderation-server.js`.

## 6) جداول قاعدة البيانات (D1: `vicks_market`)
`vm_accounts`، `vm_sessions`، `vm_rate_limits`، `vm_merchant_state`، `vm_email_challenges`، `vm_email_verified`، `vm_owner_bootstrap`، `vm_referral_codes`، `vm_referral_links`، `vm_referral_rewards`، `vm_community_entries`، `vm_community_replies`، `vm_community_reply_votes`، `vm_community_votes`، `vm_community_media`، `vm_community_media_jobs`، `vm_publications`، `vm_media`، `vm_publication_assets`، `vm_publish_operations`، `vm_product_ratings`، `vm_google_identities`، `vm_google_oauth`، `vm_account_deletions`، `vm_deletion_reauth`، `vm_deletion_media_jobs`، `vm_deletion_maintenance`، `vm_facebook_identities`، `vm_facebook_oauth`، `vm_recovery_challenges`، `vm_owner_temporary_logins`، `vm_owner_temporary_gate`، `vm_reports`، `vm_blocks`، `vm_schema_meta`

تُنشأ تلقائيًا من `schema.js` (حقل `SCHEMA_VERSION`) أول طلب؛ لإضافة جدول: ضعه في `schema.js` ثم ارفع الرقم.

## 7) المتغيرات والـ Bindings
`ACCOUNT_DELETION_ENABLED`، `AI`، `ASSETS`، `AUTO_MIGRATE`، `BREVO_API_KEY`، `BREVO_SENDER_EMAIL`، `COMMUNITY_ENABLED`، `DB`، `EMAILJS_PRIVATE_KEY`، `EMAILJS_PUBLIC_KEY`، `EMAILJS_SERVICE_ID`، `EMAILJS_TEMPLATE_ID`، `EMAIL_DELIVERY_ENABLED`، `EMAIL_PROVIDER_ORDER`، `EMAIL_VERIFICATION_ENABLED`، `EMAIL_VERIFICATION_PEPPER`، `FACEBOOK_APP_ID`، `FACEBOOK_APP_SECRET`، `FACEBOOK_REDIRECT_URI`، `GOOGLE_CLIENT_ID`، `GOOGLE_CLIENT_SECRET`، `GOOGLE_REDIRECT_URI`، `MEDIA`، `MERCHANT_TELEGRAM_NOTIFICATIONS_ENABLED`، `OWNER_BOOTSTRAP_ENABLED`، `OWNER_BOOTSTRAP_ORIGIN`، `OWNER_BOOTSTRAP_TRIGGER`، `OWNER_TELEGRAM_BOT_TOKEN`، `OWNER_TELEGRAM_CHAT_ID`، `OWNER_TELEGRAM_DIAGNOSTIC_KEY`، `OWNER_TEMP_LOGIN_ENABLED`، `PRIVACY_CONTACT_EMAIL`، `PUBLIC_PUBLISHING_ENABLED`، `REFERRAL_REWARDS_ENABLED`، `RESEND_API_KEY`، `RESEND_FROM_EMAIL`، `SEED_DEMO_DATA`، `SIGNUP_FOUNDATION_ENABLED`، `TURNSTILE_ENABLED`، `TURNSTILE_SECRET_KEY`، `TURNSTILE_SITE_KEY`، `vicks_storage`

الأساسية: `DB` (D1) و`vicks_storage` (KV) أو `MEDIA` (R2) و`AI`. الباقي أعلام ومفاتيح اختيارية موضحة في `TESTING.md`.

## 8) أوامر مفيدة
```
npm test                      # كل الاختبارات
node make-project-map.mjs     # إعادة توليد هذه الخريطة
grep -n "function openProductModal" index.html     # الوصول لدالة
grep -rn "/api/community" *.js                      # من يستخدم مسارًا
```

## 9) قواعد عند الإضافة
- ملف جديد يخدمه الموقع للمتصفح: أضفه في `.assetsignore` بسطر `!اسم-الملف` وفي قائمة `SHELL` داخل `sw.js` وارفع `VERSION`.
- ملف سيرفر جديد: استورده من `worker.js` وأضف اسمه في تعبير الحماية بآخر `worker.js` (قائمة الملفات المحجوبة).
- جدول جديد: `schema.js` + ملف SQL مرجعي + اختبار.
