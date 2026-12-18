    /* platform:update:start — live state, no demonstration support records */
    const platformArrow='<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
    function platformBackArrows(root=document){
      root.querySelectorAll('button,a[role="button"]').forEach(el=>{if(el.dataset.vmBack||el.querySelector('img')||el.closest('#sideDrawer')||el.querySelector('input'))return;const label=(el.getAttribute('aria-label')||el.textContent||'').trim(),on=el.getAttribute('onclick')||'';
        if(!/رجوع|رجع|عودة|العودة|الرجوع/.test(label)&&!/(?:closeAuthPortalPage|closeSuggestionsPage|closeComplaintsPage|closeVicksAiPage|closeStoryPage|closeMerchantProfilePage|pubClose|closeLegalPage|closeDeletionRules)\(/.test(on))return;
        if(/نسيت|تذكرت|تسجيل الدخول|إنشاء حساب/.test(label)||(/إغلاق|إلغاء/.test(label)&&!/رجوع|عودة/.test(label)))return;
        el.dataset.vmBack='1';el.setAttribute('aria-label',label||'رجوع');el.title=label||'رجوع';el.innerHTML=platformArrow;
        Object.assign(el.style,{width:'32px',height:'32px',minWidth:'32px',padding:'8px',display:'inline-flex',alignItems:'center',justifyContent:'center',borderRadius:'50%',flexShrink:'0'});
      });
    }
    let platformRulesFocus=null,platformRulesOverflow='';
    function openDeletionRules(fromHistory=false){const page=document.getElementById('accountDeletionRulesPage');if(!page.hidden)return;platformRulesFocus=document.activeElement;platformRulesOverflow=document.body.style.overflow;page.hidden=false;page.style.display='block';document.body.style.overflow='hidden';page.scrollTop=0;const u=new URL(location.href);u.searchParams.set('deletionRules','1');if(!fromHistory)history.pushState({...history.state,vmDeletionRules:true},'',u);document.getElementById('deletionRulesHeading').focus();}
    function closeDeletionRules(fromHistory=false){const page=document.getElementById('accountDeletionRulesPage');if(page.hidden)return;page.hidden=true;page.style.display='none';document.body.style.overflow=platformRulesOverflow;platformRulesFocus?.focus({preventScroll:true});if(!fromHistory){if(history.state?.vmDeletionRules)history.back();else{const u=new URL(location.href);u.searchParams.delete('deletionRules');history.replaceState(history.state,'',u);}}}
    window.addEventListener('popstate',()=>{if(new URL(location.href).searchParams.get('deletionRules')==='1')openDeletionRules(true);else closeDeletionRules(true);});
    document.addEventListener('keydown',e=>{const p=document.getElementById('accountDeletionRulesPage');if(p.hidden)return;if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closeDeletionRules();}if(e.key==='Tab'){const a=[...p.querySelectorAll('button,a[href]')].filter(x=>x.getClientRects().length),first=a[0],last=a.at(-1);if(e.shiftKey&&(document.activeElement===first||document.activeElement.id==='deletionRulesHeading')){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}},true);
    const platformPreviousStorefronts=renderStorefronts;
    // Home cleanup: preserve the real catalog renderer; never add fake products.
    renderStorefronts=function(){
      platformPreviousStorefronts();
      const root=document.getElementById('storefronts-container');if(!root)return;
      const products=getFilteredProducts(),search=Boolean(state.searchQuery?.trim()||state.activeCategory!=='all'||state.activeSellerFilter);
      if(!products.length)root.replaceChildren();
      root.classList.add('vm-clean-catalog');root.classList.toggle('vm-catalog-empty',!products.length);
      const old=document.getElementById('empty-state');if(old)old.classList.add('hidden');
      const status=document.createElement('p');status.id='catalogStatus';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
      status.className='vm-catalog-status';
      const type=platformState.catalog;
      status.textContent=type==='error'?'تعذر تحميل المنتجات؛ حاول إعادة تحميل الصفحة.':type==='disabled'?'عرض المنتجات غير متاح حاليًا.':type==='loading'?'جارٍ تحميل المنتجات.':!products.length?(search?'لا توجد نتائج مطابقة للبحث أو التصنيف.':'لا توجد منتجات منشورة حاليًا.') : '';
      // Landing is intentionally blank. A search failure remains a quiet, useful hint.
      status.classList.toggle('vm-search-empty',!products.length&&search&&type==='ready');
      root.prepend(status);
      const watermark=document.createElement('div');watermark.id='homeWatermark';watermark.setAttribute('aria-hidden','true');
      watermark.innerHTML='<div class="vm-watermark-brand"><img data-site-logo alt="" draggable="false"><span dir="ltr">VICKS MARKET</span></div>';
      const logo=document.querySelector('#app-root > header img[data-site-logo]')?.getAttribute('src');if(logo)watermark.querySelector('img').src=logo;
      root.append(watermark);
    };
    function homeSyncBrowserTheme(){const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=document.documentElement.classList.contains('dark')?'#0f172a':'#ffffff';}
    homeSyncBrowserTheme();new MutationObserver(homeSyncBrowserTheme).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
    function platformCommunityNotice(message,error=false){for(const id of ['suggestions-page-feed','complaints-page-feed']){const feed=document.getElementById(id);if(!feed)continue;let el=feed.parentElement.querySelector('[data-community-status]');if(!el){el=document.createElement('div');el.dataset.communityStatus='1';el.className='p-3 text-sm leading-7';el.setAttribute('role','status');feed.before(el);}el.textContent=message;el.style.color=error?'#b91c1c':'';}}
    function communityMap(e){const status={review:'قيد المراجعة',progress:'جاري المتابعة',resolved:'تم الحل'}[e.status];return {...e,type:e.visibility,title:'',status,authorType:'merchant',avatar:DEFAULT_IMG,time:new Date(e.createdAt).toLocaleString('ar-EG'),createdTs:e.createdAt,createdAt:new Date(e.createdAt).toLocaleString('ar-EG'),confirmCount:e.likes,confirmedByMe:e.myVote===1,likedByMe:e.myVote===1,dislikedByMe:e.myVote===-1,replies:e.replies.map(r=>({...r,avatar:DEFAULT_IMG,time:new Date(r.createdAt).toLocaleString('ar-EG'),likes:r.likes,likedByMe:r.likedByMe}))};}
    async function communityLoad(scope=platformState.scope,more=false){const generation=++platformState.requests,who=state.authAccount?.id||null;if(platformState.scope!==scope){state.complaints=[];state.suggestions=[];}platformState.scope=scope;
      try{platformCommunityNotice('جارٍ تحميل السجلات الحقيقية من الخادم…');const c=await vicksApiRequest('/api/community/config');if(generation!==platformState.requests)return;platformState.community=c;if(!c.enabled)throw new Error('الخدمة بانتظار تفعيل الجداول والإعدادات. لم تُرسل شكاوى أو اقتراحات إلى الإدارة.');
        for(const kind of ['suggestion','complaint']){const cursor=more?platformState.cursors[kind]:null;if(more&&!cursor)continue;const r=await vicksApiRequest('/api/community/entries?kind='+kind+'&scope='+scope+(cursor?'&cursor='+encodeURIComponent(cursor):''));if(generation!==platformState.requests||(state.authAccount?.id||null)!==who)return;const k=kind==='suggestion'?'suggestions':'complaints',items=r.items.map(communityMap);state[k]=more?[...state[k],...items.filter(x=>!state[k].some(y=>y.id===x.id))]:items;platformState.cursors[kind]=r.nextCursor;}
        renderSuggestionsPage();renderComplaintsPage();platformCommunityNotice(scope==='mine'?'سجلات حسابك من الخادم؛ الشكاوى الخاصة لا تظهر للزوار.':'سجلات عامة حقيقية. الشكوى الخاصة متاحة لصاحبها والمالك فقط.');platformCommunityControls();
      }catch(e){if(generation!==platformState.requests)return;if(!more){state.suggestions=[];state.complaints=[];renderSuggestionsPage();renderComplaintsPage();}platformCommunityNotice(e.message,true);}
    }
    function platformCommunityControls(){const feed=document.getElementById('complaints-page-feed');if(!feed)return;let bar=document.getElementById('communityControls');if(!bar){bar=document.createElement('div');bar.id='communityControls';bar.className='vm-cmp-controls';feed.before(bar);}bar.innerHTML='<button type="button" class="vm-cmp-chip'+(platformState.scope!=='mine'?' is-on':'')+'" onclick="communityLoad(\'public\')">العامة</button><button type="button" class="vm-cmp-chip'+(platformState.scope==='mine'?' is-on':'')+'" onclick="communityMine()">طلباتي الخاصة والعامة</button><button type="button" class="vm-cmp-chip vm-cmp-chip-more" onclick="communityLoad(undefined,true)">تحميل الأقدم</button>';}
    const platformPublicComplaints=getComplaintsForTab;getComplaintsForTab=function(){return platformState.scope==='mine'?state.complaints:platformPublicComplaints();};
    function communityMine(){if(!state.authAccount){showToast('سجّل الدخول لعرض طلباتك الخاصة.');openAuthPortalPage('signin');return;}communityLoad('mine');}
    async function communityUpload(dataUrl){if(!dataUrl)return null;const blob=await(await fetch(dataUrl)).blob();if(blob.size>8*1024*1024)throw new Error('حد المرفق 8 ميجابايت، والصور 4 ميجابايت');const r=await fetch('/api/community/upload',{method:'POST',credentials:'same-origin',headers:{'Content-Type':blob.type},body:blob});const d=await r.json();if(!r.ok)throw new Error(d.error||'فشل رفع المرفق');return d.mediaId;}
    async function communityCreate(kind,event){event.preventDefault();if(platformState.busy)return;if(!state.authAccount){showToast('سجّل الدخول لإرسال محتوى حقيقي ومتابعته.');openAuthPortalPage('signin');return;}const id=kind==='suggestion'?'suggestion-details-input':'complaint-details-input',input=document.getElementById(id),details=input?.value?.trim();if(!details||details.length<5){showToast('اكتب تفاصيل لا تقل عن 5 أحرف.');return;}
      const visibility=kind==='suggestion'?'public':state.draftComplaintType||'public',targetEl=document.getElementById('complaint-target-input'),target=kind==='complaint'&&visibility==='private'?(targetEl?.value||'').trim():'';if(kind==='complaint'&&visibility==='private'&&target.length<2){showToast('اكتب آي دي الشخص المشكو منه (حرفان على الأقل).');targetEl?.focus();return;}
      platformState.busy=true;const image=kind==='suggestion'?state.draftSuggestionImage:state.draftComplaintImage;const signature=JSON.stringify([kind,visibility,details,image,target]);let attempt=platformState.tokens[kind];if(attempt?.signature!==signature)attempt=platformState.tokens[kind]={signature,requestId:crypto.randomUUID().replaceAll('-',''),mediaId:null};
      try{if(image&&!attempt.mediaId)attempt.mediaId=await communityUpload(image);const r=await vicksApiRequest('/api/community/entries',{requestId:attempt.requestId,kind,visibility,details,mediaId:attempt.mediaId,category:kind==='suggestion'?state.draftSuggestionCategory||'أخرى':'أخرى',...(target?{referenceNote:target}:{})});input.value='';if(targetEl)targetEl.value='';if(kind==='complaint')document.getElementById('complaint-details-counter')&&(document.getElementById('complaint-details-counter').textContent='0 / 3000');if(kind==='suggestion')clearSuggestionAttachedImage();else clearDraftComplaintImage();delete platformState.tokens[kind];await communityLoad(visibility==='private'?'mine':'public');showToast('حُفظ على الخادم. رقم المتابعة: '+r.item.reference);}
      catch(e){showToast(e.message);platformCommunityNotice(e.message,true);}finally{platformState.busy=false;}
    }
    submitNewSuggestion=e=>communityCreate('suggestion',e);submitNewComplaint=e=>communityCreate('complaint',e);
    const platformOpenSuggestions=openSuggestionsPage;openSuggestionsPage=function(){state.suggestions=[];platformOpenSuggestions();communityLoad('public');};
    const platformOpenComplaints=openComplaintsModal;openComplaintsModal=function(){state.complaints=[];platformOpenComplaints();platformCommunityControls();communityLoad('public');};
    async function communityAction(id,action,payload){if(!state.authAccount){showToast('سجّل الدخول أولًا.');openAuthPortalPage('signin');return;}try{await vicksApiRequest('/api/community/entries/'+id+'/'+action,payload);await communityLoad();}catch(e){showToast(e.message);}}
    voteSuggestion=function(id,type){const p=state.suggestions.find(x=>x.id===id);if(p)communityAction(id,'vote',{value:type==='like'?(p.likedByMe?0:1):(p.dislikedByMe?0:-1)});};
    toggleComplaintConfirm=function(id){const p=state.complaints.find(x=>x.id===id);if(p)communityAction(id,'vote',{value:p.confirmedByMe?0:1});};
    submitSuggestionReply=function(e,id){e.preventDefault();const input=document.getElementById('reply-input-'+id);if(input?.value?.trim())communityAction(id,'reply',{details:input.value.trim(),requestId:crypto.randomUUID().replaceAll('-','')});};
    toggleReplyLike=async function(id,replyId){if(!state.authAccount){showToast('سجّل الدخول أولًا.');return;}const r=state.suggestions.find(x=>x.id===id)?.replies.find(x=>x.id===replyId);if(!r)return;try{await vicksApiRequest('/api/community/replies/'+replyId+'/vote',{value:r.likedByMe?0:1});await communityLoad();}catch(e){showToast(e.message);}};
    async function openAdminComplaintsPanel(cursor=''){if(cursor==='verification'){showToast('اعتماد شارات التجار على الخادم غير مفعّل بعد؛ لم تتغير أي شارة.');return;}if(cursor==='complaints')cursor='';platformState.adminCursor=cursor;try{const session=await vicksApiRequest('/api/auth/session');if(session.account.role!=='owner')throw new Error('إدارة السجلات للمالك فقط؛ يمكنك متابعة طلباتك من «طلباتي».');const result=await vicksApiRequest('/api/community/entries?scope=admin'+(cursor?'&cursor='+encodeURIComponent(cursor):''));const content=result.items.map(p=>'<section class="border rounded-2xl p-4 space-y-3"><small>'+escapeHtml(p.reference)+' — '+(p.visibility==='private'?'خاصة':'عامة')+'</small><p class="text-sm leading-7">'+escapeHtml(p.details)+'</p>'+(p.attachment?'<'+(p.attachment.type==='image'?'img':p.attachment.type)+' '+(p.attachment.type==='image'?'alt="مرفق الإدارة"':'controls')+' src="'+escapeAttr(p.attachment.url)+'" class="max-h-48 w-full">'+(p.attachment.type==='image'?'':'</'+p.attachment.type+'>'):'')+'<label class="block text-sm">حالة المتابعة<select id="communityStatus-'+p.id+'" class="block p-2 bg-white dark:bg-slate-800"><option value="review" '+(p.status==='review'?'selected':'')+'>قيد المراجعة</option><option value="progress" '+(p.status==='progress'?'selected':'')+'>جاري المتابعة</option><option value="resolved" '+(p.status==='resolved'?'selected':'')+'>تم الحل</option></select></label><label class="block text-sm">رد الإدارة<textarea id="communityReply-'+p.id+'" maxlength="2000" class="block w-full p-2 bg-gray-50 dark:bg-slate-800">'+escapeHtml(p.adminReply)+'</textarea></label><button class="px-4 py-2 rounded-full bg-orange-500 text-white text-sm" onclick="communityModerate(\''+p.id+'\')">حفظ الحالة والرد</button></section>').join('');openModal('إدارة حقيقية — الشكاوى والاقتراحات','<div class="space-y-4"><p class="text-xs">أحدث 6 سجلات. لا يُرسل رد أو يغيّر حالة إلا بعد نجاح الخادم.</p>'+content+(result.nextCursor?'<button class="p-3 text-orange-600" onclick="openAdminComplaintsPanel(\''+result.nextCursor+'\')">السجلات الأقدم</button>':'')+'<button onclick="platformOperations()" class="p-3 rounded-full bg-gray-100 dark:bg-slate-800">حالة الخدمات والمهام</button></div>');}catch(e){showToast(e.message);}}
    async function communityModerate(id){try{await vicksApiRequest('/api/community/entries/'+id+'/moderate',{status:document.getElementById('communityStatus-'+id).value,reply:document.getElementById('communityReply-'+id).value});showToast('حُفظ الرد والحالة على الخادم.');await openAdminComplaintsPanel(platformState.adminCursor||'');}catch(e){showToast(e.message);}}
    markComplaintResolved=id=>communityAction(id,'moderate',{status:'resolved',reply:'تمت مراجعة الشكوى وحلّها.'});
    setMerchantVerificationBadge=function(){showToast('توثيق التجار يحتاج مسار اعتماد موثوقًا على الخادم؛ لم تُمنح شارة محلية.');};
    async function platformOperations(){try{const r=await vicksApiRequest('/api/owner/operations');const yes=v=>v?'جاهز / مفعّل':'غير جاهز / غير مفعّل',rows=[['قاعدة البيانات',yes(r.database)],['النشر',yes(r.publishing.enabled&&r.publishing.schemaReady&&r.publishing.mediaReady)],['الشكاوى والاقتراحات',yes(r.community.enabled&&r.community.schemaReady)],['متغير الحذف والجداول',yes(r.deletion.enabled&&r.deletion.schemaReady)],['Cron حديث',yes(r.deletion.schedulerReady)],['آخر تنظيف',r.deletion.lastSuccessAt?new Date(r.deletion.lastSuccessAt).toLocaleString('ar-EG'):'لم يسجل'],['طلبات حذف قائمة',r.deletion.pendingAccounts],['ملفات حذف تنتظر التنظيف',r.deletion.mediaQueue+r.communityMediaQueue],['البريد',yes(r.email.emailSendingEnabled)],['تأكيد البريد',yes(r.email.verificationEnabled)],['Turnstile',yes(r.email.turnstileEnabled)]];openModal('حالة الخدمات — للمالك فقط','<dl class="space-y-3">'+rows.map(([k,v])=>'<div class="flex justify-between gap-4 border-b pb-2 text-sm"><dt>'+k+'</dt><dd>'+escapeHtml(String(v))+'</dd></div>').join('')+'</dl><p class="mt-4 text-xs leading-7">فحص إعدادات ونبضة تشغيل، وليس ضمانًا لنجاح البريد أو الدفع أو كل ملفات التخزين. لا تُعرض مفاتيح سرية.</p>');}catch(e){showToast(e.message);}}
    function platformPreservedServiceHints(){const note='خدمة مؤجلة — الأيقونة محفوظة';for(const el of document.querySelectorAll('[onclick="authHandleSocialLogin(\'Facebook\')"]')){el.title=note;el.setAttribute('aria-description','غير مربوط بالخادم؛ استخدم البريد وكلمة المرور.');el.querySelectorAll('[data-service-hint]').forEach(n=>n.remove());}
      for(const el of document.querySelectorAll('[aria-label="رفع صورة من الجهاز"],[aria-label="فتح الكاميرا للبحث بالصور"]')){el.title='البحث بالصور غير مهيأ بعد';el.setAttribute('aria-description',el.title);}
      const signup=document.getElementById('authSignupForm');if(signup)for(const input of signup.querySelectorAll('[required]')){const label=signup.querySelector('label[for="'+input.id+'"]');if(label&&!label.dataset.required){label.dataset.required='1';label.append(' *');}}
      const hint=document.getElementById('authSignupPhone');if(hint)hint.setAttribute('inputmode','tel');
    }
    async function platformShareProduct(id){const u=new URL(location.pathname,location.origin);u.searchParams.set('product',id);try{if(navigator.share)await navigator.share({title:'منتج على فيكس ماركت',url:u.href});else{await navigator.clipboard.writeText(u.href);showToast('تم نسخ الرابط.');}}catch(e){if(e.name!=='AbortError')showToast(u.href);}}
    const linkedProduct=new URL(location.href).searchParams.get('product');if(linkedProduct&&/^[a-f0-9]{32}$/.test(linkedProduct))pubOpenLinked(linkedProduct);
    state.suggestions=[];state.complaints=[];appState.publicComplaints=[];appState.privateComplaints=[];updateFooterCounters();
    platformCommunityControls();platformPreservedServiceHints();
    platformBackArrows();let platformMutationPending=false;new MutationObserver(()=>{if(platformMutationPending)return;platformMutationPending=true;requestAnimationFrame(()=>{platformMutationPending=false;platformBackArrows();});}).observe(document.body,{subtree:true,childList:true});
    const platformPreviousAccept=acceptServerAccount;acceptServerAccount=async function(a){await platformPreviousAccept(a);state.suggestions=[];state.complaints=[];platformState.tokens={};platformState.requests++;if(state.activePage==='complaints'||state.activePage==='suggestions')communityLoad('public');};
    const platformOldLogout=logoutFromControlPanel;logoutFromControlPanel=async function(){await platformOldLogout();if(!state.authAccount){state.suggestions=[];state.complaints=[];platformState.tokens={};platformState.requests++;merchantCommunityLoading++;renderSuggestionsPage();renderComplaintsPage();renderPublicComplaints();}};
    if(new URL(location.href).searchParams.get('deletionRules')==='1')openDeletionRules(true);
    renderStorefronts();communityLoad('public');
    function platformHonestSupportLabels(){const root=document.getElementById('tab-complaints');if(!root)return;const map=[['شكاوى التجار • شات خاص مع الإدارة','شكاوى التجار • متابعة خاصة مع الإدارة'],['محادثة مباشرة خاصة مع أدمن الموقع لرفع الشكاوى والتفاعل والرد وإرفاق الصور والفيديوهات والتسجيلات الصوتية','متابعة خاصة محفوظة على الخادم لرفع الشكاوى والرد وإرفاق الصور والفيديو والتسجيلات؛ حدّث الصفحة لقراءة رد الإدارة.'],['شات خاص للإدارة','متابعة خاصة للإدارة'],['حذف الشات وبدء شات جديد','بدء متابعة جديدة دون حذف السجلات'],['شات خاص مع الأدمن','متابعة خاصة مع الإدارة']];const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;while(node=walker.nextNode()){let value=node.nodeValue;for(const [a,b]of map)value=value.replaceAll(a,b);if(value!==node.nodeValue)node.nodeValue=value;}for(const b of root.querySelectorAll('button[onclick="startFreshComplaintChat()"]')){b.title='بدء متابعة جديدة؛ لا يحذف الطلبات المحفوظة';b.setAttribute('aria-label',b.title);}}
    pruneExpiredComplaints=function(){return false;};
    let merchantCommunityLoading=0;
    async function merchantCommunityLoad(){const id=state.authAccount?.id,version=++merchantCommunityLoading;if(!id)return;try{const r=await vicksApiRequest('/api/community/entries?kind=complaint&scope=mine');if(version!==merchantCommunityLoading||state.authAccount?.id!==id)return;appState.publicComplaints=r.items.map(p=>({id:p.id,text:escapeHtml(p.details),time:new Date(p.createdAt).toLocaleString('ar-EG'),createdAt:p.createdAt,idOrIp:escapeHtml(p.reference+(p.referenceNote?' — مرجع صاحب الطلب: '+p.referenceNote:'')),attachment:p.attachment?{...p.attachment,name:'مرفق الشكوى'}:null,liked:p.myVote===1,likes:p.likes,replies:[...p.replies.map(x=>({id:x.id,sender:escapeHtml(x.author),text:escapeHtml(x.text),time:new Date(x.createdAt).toLocaleString('ar-EG')})),...(p.adminReply?[{sender:'أدمن الموقع',text:escapeHtml(p.adminReply),time:new Date(p.updatedAt).toLocaleString('ar-EG')}]:[])]}));renderPublicComplaints();}catch(e){appState.publicComplaints=[];renderPublicComplaints();showToast(e.message);}}
    async function merchantCommunitySend(event,isPrivateModal=false){event.preventDefault();if(platformState.busy)return;if(!state.authAccount){showToast('سجّل الدخول أولًا.');return;}const input=document.getElementById(isPrivateModal?'privateComplaintDetailsInput':'publicComplaintComposerInput'),details=input?.value.trim();if(!details||details.length<5){showToast('اكتب تفاصيل لا تقل عن 5 أحرف.');return;}const attachment=isPrivateModal?null:complaintDraftAttachment;
      platformState.busy=true;const signature=JSON.stringify([details,attachment?.url||'',isPrivateModal?'new-private':activePublicReplyComplaintId||'new-private']);let attempt=platformState.tokens.merchant;if(attempt?.signature!==signature)attempt=platformState.tokens.merchant={signature,requestId:crypto.randomUUID().replaceAll('-',''),mediaId:null};try{const requestId=attempt.requestId;if(!isPrivateModal&&activePublicReplyComplaintId){if(attachment)throw new Error('مرفق المتابعة غير متاح؛ أضف الصورة في شكوى مستقلة.');await vicksApiRequest('/api/community/entries/'+activePublicReplyComplaintId+'/reply',{details,requestId});clearPublicReplyTarget();}else{if(attachment&&!attempt.mediaId)attempt.mediaId=await communityUpload(attachment.url);const mediaId=attempt.mediaId;await vicksApiRequest('/api/community/entries',{kind:'complaint',visibility:'private',details,requestId,mediaId,referenceNote:document.getElementById(isPrivateModal?'privateComplaintIdInput':'publicComplaintIdIp')?.value?.trim()||''});}delete platformState.tokens.merchant;input.value='';clearComplaintAttachment();if(isPrivateModal)mp_closeModal('privateComplaintModal');await merchantCommunityLoad();showToast('حُفظت المراسلة الخاصة على الخادم. تابع رد الإدارة هنا؛ لا يوجد وعد برد لحظي.');}catch(e){showToast(e.message);}finally{platformState.busy=false;}}
    submitPublicComplaintOrReply=e=>merchantCommunitySend(e,false);submitPrivateComplaint=e=>merchantCommunitySend(e,true);
    const platformOldRenderMerchantComplaints=renderPublicComplaints;renderPublicComplaints=function(){platformOldRenderMerchantComplaints();platformHonestSupportLabels();const c=document.getElementById('publicComplaintsList');if(c&&!c.querySelector('[data-real-support-note]')){const n=document.createElement('p');n.dataset.realSupportNote='1';n.className='text-xs leading-6 text-gray-500 p-3';n.textContent='متابعة خاصة محفوظة على الخادم وليست محادثة فورية. اضغط تحديث لعرض أحدث رد. لا تُرسل كلمة مرور أو رمز تحقق.';const b=document.createElement('button');b.type='button';b.className='px-3 py-2 text-orange-600 text-sm';b.textContent='تحديث المتابعة';b.onclick=merchantCommunityLoad;n.append(b);c.prepend(n);}};
    togglePublicComplaintLike=function(){showToast('هذه متابعة خاصة؛ التفاعل العام متاح على الشكاوى العامة فقط.');};
    startFreshComplaintChat=function(){activePublicReplyComplaintId=null;clearPublicReplyTarget();document.getElementById('publicComplaintComposerInput')?.focus();};
    const platformPriorTab=switchTab;switchTab=function(tab){platformPriorTab(tab);if(tab==='complaints')merchantCommunityLoad();};

    /* platform:update:end */

    /* Merchant link in owner login notifications; public profile, never impersonation. */
    async function platformOpenMerchantLink(){
      const u=new URL(location.href),id=u.searchParams.get('merchant');
      if(!id||u.searchParams.has('legal')||u.searchParams.has('deletionRules'))return;
      if(!/^[0-9]{10}$/.test(id)){showToast('رابط المتجر غير صالح.');return;}
      try{
        const r=await vicksApiRequest('/api/merchants/'+id+'/profile'),p=r.merchant;
        const target=ensureSellerProfile(p.storeName);
        Object.assign(target,{publicServerProfile:true,merchantId:p.id,phone:p.phone,email:'',city:p.city,country:p.country,bio:p.bio,avatar:DEFAULT_IMG,verified:false,badgeTier:'none'});
        openMerchantProfilePage(p.storeName);
      }catch(e){showToast(e.message||'تعذر فتح المتجر.');}
    }
    window.addEventListener('load',()=>{platformOpenMerchantLink();},{once:true});

/* ui-request:shared-headers — reuse the home brand, preserve page actions and back handlers. */
(function(){
  var selectors=['#auth-portal-view > header','#control-panel-view > header','#vipModal > header','#merchant-profile-page-view > div:first-child','#vicks-ai-page-view > header','#suggestions-page-view > div:first-child','#complaints-page-view > div:first-child','#accountDeletionRulesPage > header','#legalPage > header','#publishingPage > header'];
  function normalize(h){
    if(!h||h.dataset.vmUnifiedHeader)return;
    var home=document.querySelector('#app-root > header');
    if(!home)return;
    var originalBrand=home.querySelector('button[aria-label="VICKS MARKET Home"]');if(!originalBrand)return;
    h.dataset.vmUnifiedHeader='1';
    var back=[].find.call(h.querySelectorAll('button,a[role="button"]'),function(b){return /رجوع|عودة|العودة/.test(b.getAttribute('aria-label')||b.title||b.textContent);});
    var actions=[].filter.call(h.querySelectorAll('button'),function(b){
      if(b===back||b.querySelector('[data-site-logo],.vm-publish-header-logo'))return false;
      var on=b.getAttribute('onclick')||'';
      return !/toggleDarkMode|toggleHeaderSearchBar|openAccountOrProfilePage/.test(on)&&!!on;
    });
    var labels=[].filter.call(h.querySelectorAll('h1,h3,#headerStoreName,#merchant-profile-top-handle,#suggestions-page-total-badge,#complaints-page-total-badge,#vipModalPointsBalance'),function(n){return !actions.some(function(a){return a.contains(n);});});
    var row=document.createElement('div');row.className='vm-shared-header-row';
    var identity=document.createElement('div');identity.className='vm-shared-header-identity';
    if(!back){back=document.createElement('button');back.type='button';back.setAttribute('aria-label','رجوع');back.innerHTML=typeof platformArrow==='string'?platformArrow:'→';back.onclick=function(){if(typeof pubClose==='function'&&h.closest('#publishingPage'))pubClose();};}
    back.classList.add('vm-shared-header-back');identity.appendChild(back);
    var brand=originalBrand.cloneNode(true);brand.removeAttribute('onclick');brand.removeAttribute('aria-label');brand.className='vm-shared-header-brand';brand.setAttribute('aria-label','رجوع');brand.onclick=function(){back.click();};
    identity.appendChild(brand);row.appendChild(identity);
    var tools=document.createElement('div');tools.className='vm-shared-header-tools';actions.forEach(function(a){tools.appendChild(a);});row.appendChild(tools);
    var context=document.createElement('div');context.className='vm-shared-header-context';labels.forEach(function(n){context.appendChild(n.id==='vipModalPointsBalance'?n.parentElement:n);});
    h.replaceChildren(row);if(context.children.length)h.appendChild(context);
    h.classList.add('vm-shared-header');
  }
  function sync(){selectors.forEach(function(s){normalize(document.querySelector(s));});}
  window.vmSyncSharedHeaders=sync;
  sync();var pending=false;new MutationObserver(function(){if(pending)return;pending=true;requestAnimationFrame(function(){pending=false;sync();});}).observe(document.body,{subtree:true,childList:true});
})();
/* ui-followup:global-bot — overlay the existing assistant without closing or resetting the current page. */
(function(){
  var opened=false,previousFocus=null,previousOverflow='',attributes=null;
  var page=document.getElementById('vicks-ai-page-view');
  var bot=document.getElementById('floating-assistant-btn');
  if(!page||!bot)return;
  var previousClose=window.closeVicksAiPage;
  function close(){
    if(!opened)return;opened=false;
    document.body.classList.remove('vm-global-ai-open');document.body.style.overflow=previousOverflow;
    ['role','aria-modal','aria-label'].forEach(function(k){if(attributes[k]===null)page.removeAttribute(k);else page.setAttribute(k,attributes[k]);});
    bot.setAttribute('aria-expanded','false');
    if(previousFocus&&previousFocus.isConnected)previousFocus.focus({preventScroll:true});
  }
  window.vmToggleGlobalAssistant=function(){
    if(opened){close();return;}
    // If the standalone assistant is already open, do not create a second chat.
    if(document.body.classList.contains('ai-chat-view-active')){document.getElementById('vicks-ai-input')?.focus();return;}
    previousFocus=document.activeElement;previousOverflow=document.body.style.overflow;
    attributes={};['role','aria-modal','aria-label'].forEach(function(k){attributes[k]=page.getAttribute(k);});
    opened=true;document.body.classList.add('vm-global-ai-open');document.body.style.overflow='hidden';
    page.setAttribute('role','dialog');page.setAttribute('aria-modal','true');page.setAttribute('aria-label','مساعد فيكس ماركت');bot.setAttribute('aria-expanded','true');
    renderVicksAiChat();requestAnimationFrame(function(){document.getElementById('vicks-ai-input')?.focus();});
  };
  window.closeVicksAiPage=function(restoreStore){if(opened){close();return;}return previousClose(restoreStore);};
  bot.setAttribute('aria-expanded','false');bot.setAttribute('aria-controls','vicks-ai-page-view');
  document.addEventListener('keydown',function(e){
    if(!opened)return;
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();return;}
    if(e.key!=='Tab')return;
    var list=[].filter.call(page.querySelectorAll('button,a[href],input,textarea,select,[tabindex]'),function(x){return !x.disabled&&x.tabIndex>=0&&x.getClientRects().length;});list.push(bot);
    var first=list[0],last=list[list.length-1];
    if(e.shiftKey&&(document.activeElement===first||!page.contains(document.activeElement)&&document.activeElement!==bot)){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&(document.activeElement===last||!page.contains(document.activeElement)&&document.activeElement!==bot)){e.preventDefault();first.focus();}
  },true);
})();
