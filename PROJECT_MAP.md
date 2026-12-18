# خريطة مشروع فيكس ماركت

> مولّدة تلقائيًا من الكود بتاريخ 2026-12-18. أرقام الأسطر تقريبية وتتغير مع أي تعديل؛ لإعادة التوليد: `node make-project-map.mjs`.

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
| `pubPreview` | 12062 |
| `story-active-progress-bar` | 12151 |

### الدوال حسب الموضوع (الاسم:السطر)
- **الرئيسية والتصنيفات والرفوف:** `renderCategories`:4577، `renderStories`:4773، `toggleLayoutModePopover`:4934، `setLayoutMode`:4977، `getFilteredProducts`:4997، `renderProductCard`:5100، `renderHorizontalProductCard`:5251، `renderStorefronts`:5428، `updateFilterBanner`:5555، `renderAll`:5963، `filterBySeller`:7068، `resetAllFilters`:7079
- **البحث والرؤية بالصورة:** `toggleHeaderSearchBar`:5612، `handleHeaderSearchInput`:5635، `clearHeaderSearch`:5651، `triggerCameraSearch`:5668، `handleVisualSearchFile`:5764، `applyVisualSearchResult`:5777، `clearVisualSearch`:5823
- **المنتج وتفاصيله وتقييمه:** `handleImgError`:3675، `handleImgLoad`:3683، `setProductRating`:5019، `renderProductDescriptionSpecs`:5087، `renderProductDetailsGallery`:5095، `triggerGalleryUpload`:5660، `toggleLike`:7113، `shareProduct`:7124، `openProductModal`:7175، `openWhatsAppModal`:7267، `triggerVicksAiGalleryUpload`:9163، `mp_openProductModal`:10374، `pubProductDetails`:12141
- **القصص:** `clearStoryProgressTimer`:7296، `openStoryModal`:7303، `openStoryPage`:7307، `closeStoryPage`:7328، `goToAdjacentStory`:7340، `getStorySlides`:7380، `startStoryProgressTimer`:7410، `toggleStoryPause`:7432، `toggleStoryMute`:7437، `toggleStoryMoreMenu`:7443، `toggleStoryLike`:7448، `openStoryQuickBuy`:7458، `closeStoryQuickBuy`:7464، `addStoryProductToBag`:7469، `submitStoryDirectReply`:7478، `renderStoryPage`:7501، `shareStoryLink`:7818، `selectSellerFromStory`:8295، `hasActiveMerchantStory`:9918، `syncAvatarStoryAppearance`:9922، `mp_renderStories`:10048، `mp_openStoryModal`:10075، `autoFillStoryFromProduct`:10079، `handleStoryImageFile`:10092، `publishNewStory`:10096، `deleteStory`:10100، `viewStory`:10104، `closeStoryViewer`:10108، `purchaseStoryQuotaPlan`:11363، `pubStoryCancelHold`:12030، `pubStoryStartHold`:12031، `pubStoryMoveHold`:12035، `pubStoryOpenEmoji`:12036، `pubStoryCloseEmoji`:12037، `pubStorySelectEmoji`:12038، `pubStoryReactionKey`:12039، `pubRenderSimpleStoryComposer`:12040، `pubRenderSimpleStoryMedia`:12045، `pubReactToStory`:12047، `pubStoryCurrent`:12146، `pubRenderStory`:12148
- **بروفايل التاجر:** `createDefaultMerchantAccount`:3695، `ensureSellerProfile`:3706، `getVerificationBadgeMeta`:4428، `getMerchantVerificationState`:4480، `setMerchantVerificationBadge`:4491، `addNewMerchantFromAdmin`:4530، `renderMerchantCityLine`:5060، `getSellerPhoneClean`:5385، `callSeller`:5406، `openMerchantProfilePage`:7831، `closeMerchantProfilePage`:7853، `setMerchantProfileTab`:7863، `shareCurrentMerchantProfile`:7870، `callMerchantDirectly`:7882، `openMerchantWhatsAppDirectly`:7896، `refreshPublicMerchantCity`:7912، `renderMerchantProfilePage`:7926، `renderMerchantGridItem`:8210، `authResetRecoverRobotVerification`:8717، `authResetRobotVerification`:8722، `clearMerchantAvatarProtection`:9130، `syncAuthToMerchantProfile`:9434، `bindMerchantAvatarGestures`:9963، `copyMerchantId`:10013، `addMerchantPoints`:10405، `computeVerificationCost`:10998، `selectVerificationBadge`:11007، `selectVerificationDuration`:11013، `renderVerificationSection`:11019، `purchaseVerificationPlan`:11119، `handleMerchantLogin`:11646، `quickSwitchMerchant`:11657، `handleAdminVerificationSignin`:11732، `openPublishedMerchant`:12140
- **الشكاوى:** `normalizeComplaintStatus`:6504، `formatComplaintDate`:6511، `openComplaintsModal`:6523، `closeComplaintsPage`:6535، `getComplaintsForTab`:6543، `renderComplaintComposer`:6554، `renderComplaintTabs`:6590، `renderComplaintsPage`:6612، `toggleComplaintConfirm`:6723، `openComplaintImageViewer`:6736، `closeComplaintImageViewer`:6746، `setDraftComplaintType`:6757، `setPublicComplaintsFilter`:6762، `updateComplaintCounter`:6770، `handleComplaintImageUpload`:6776، `clearDraftComplaintImage`:6788، `submitNewComplaint`:6796، `openAdminComplaintsPanel`:6830، `markComplaintResolved`:7050، `pruneExpiredComplaints`:9632، `startFreshComplaintChat`:9650، `renderComplaintAttachmentBar`:10509، `clearComplaintAttachment`:10542، `handleComplaintMediaUpload`:10551، `toggleComplaintVoiceRecording`:10567، `submitPublicComplaintOrReply`:10636، `openPrivateComplaintModal`:10700، `submitPrivateComplaint`:10708، `togglePublicComplaintLike`:10747، `renderPublicComplaints`:10757
- **الاقتراحات:** `openSuggestionsPage`:5985، `closeSuggestionsPage`:5995، `openSuggestionsModal`:6002، `openSuggestionPhotoPreview`:6006، `triggerSuggestionImagePicker`:6026، `handleSuggestionImageSelect`:6034، `updateSuggestionDraftImagePreview`:6047، `clearSuggestionAttachedImage`:6063، `getSuggestionsForTab`:6085، `renderSuggestionTabs`:6096، `setSuggestionsTab`:6118، `renderSuggestionCategoryChips`:6125، `syncSuggestionCategoryVisibility`:6147، `selectSuggestionCategory`:6154، `renderSuggestionsPage`:6159، `toggleSuggestionReplies`:6356، `focusSuggestionReply`:6361، `cancelSuggestionReply`:6367، `submitSuggestionReply`:6388، `voteSuggestion`:6417، `submitNewSuggestion`:6450
- **الدخول والتسجيل:** `openAuthPortalPage`:8301، `closeAuthPortalPage`:8317، `authReturnToStore`:8326، `authPopulateCountries`:8532، `authUpdateDialBadgeUI`:8546، `authRenderDialList`:8553، `authToggleDialDropdown`:8591، `authCloseDialDropdown`:8611، `authFilterDialCodes`:8618، `authSelectDialCountry`:8622، `authOnCountryChange`:8642، `authOnPhoneKeyDown`:8651، `authOnPhoneInput`:8657، `authShowFieldError`:8726، `authClearFieldError`:8736، `authClearAllErrors`:8746، `authIsValidEmail`:8754، `authSwitchMode`:8758، `authTogglePassword`:8781، `authUpdatePasswordStrength`:8791، `authHandleSocialLogin`:8818، `authStartOtpTimer`:8829، `authRestartOtpTimer`:8852، `authResetRecoveryToStep1`:8857، `openAuthModal`:11624
- **النشر (pub*):** `pubNode`:11958، `pubSetStatus`:11959، `pubField`:11960، `pubProductMallOptions`:11961، `pubSelect`:11973، `pubProductColorPicker`:11974، `pubCloseProductColor`:11981، `pubOpenProductColor`:11982، `pubApplyProductColor`:11989، `pubChooseProductColor`:11990، `pubCard`:12001، `pubRevoke`:12002، `pubStopPreview`:12003، `pubClose`:12004، `pubConfig`:12007، `pubOpen`:12008، `pubProductHeader`:12025، `pubRenderComposer`:12048، `pubUrl`:12068، `pubMime`:12069، `pubChooseFiles`:12070، `pubRemoveFile`:12076، `pubChooseMusic`:12077، `pubRemoveMusic`:12078، `pubRenderMedia`:12079، `pubUpdatePreview`:12085، `pubEmoji`:12092، `pubPreviewPlay`:12093، `pubUpload`:12094، `pubSubmit`:12095، `pubCleanup`:12116، `pubDashboardItem`:12117، `pubRefreshMine`:12118، `pubDelete`:12119، `pubPublicProduct`:12120، `pubLoadPublic`:12121، `pubRate`:12130، `pubOpenLinked`:12145، `pubStopViewer`:12147، `pubInit`:12156
- **المساعد الذكي:** `openVicksAiPage`:9139، `closeVicksAiPage`:9153، `triggerVicksAiCameraCapture`:9171، `handleVicksAiImageSelect`:9179، `updateVicksAiDraftImagePreview`:9194، `clearVicksAiAttachedImage`:9210، `resetVicksAiChat`:9220، `renderVicksAiChat`:9232، `selectProductFromVicksAi`:9304، `generateVicksAiReply`:9317
- **النوافذ والإشعارات:** `openModal`:5584، `closeModal`:5596، `showToast`:9351
- **الثيم واللغة:** `toggleDarkMode`:7104، `mp_toggleDarkMode`:9734
- **أخرى (179 دالة):** ابحث باسمها: `grep -n "function الاسم" index.html`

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
