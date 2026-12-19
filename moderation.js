/* moderation.js — report content, block sellers, owner review queue (Google Play UGC requirements).
   Loaded after the main script. Server side: moderation-server.js. */
(function () {
  'use strict';
  var BKEY = 'vm_blocked_sellers', HEX = /^[a-f0-9]{32}$/;
  var blocked = new Map(); // seller account id -> store name
  var TYPE_LABEL = { product: 'المنتج', story: 'القصة', community: 'المنشور', seller: 'التاجر' };
  var REASONS = [['inappropriate', 'محتوى غير لائق أو مسيء'], ['fraud', 'احتيال أو معلومات مضللة'], ['copyright', 'انتهاك حقوق أو محتوى مسروق'], ['spam', 'محتوى مزعج أو إعلان'], ['other', 'سبب آخر']];
  var REASON_LABEL = {}; REASONS.forEach(function (r) { REASON_LABEL[r[0]] = r[1]; });

  function esc(s) { return typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s); }
  function escA(s) { return typeof escapeAttr === 'function' ? escapeAttr(String(s == null ? '' : s)) : String(s == null ? '' : s); }
  function toast(m) { try { showToast(m); } catch (e) { /* ignore */ } }
  function me() { return (typeof state !== 'undefined' && state.authAccount) || null; }

  function loadLocal() { try { var o = JSON.parse(localStorage.getItem(BKEY) || '{}'); Object.keys(o).forEach(function (k) { if (HEX.test(k)) blocked.set(k, String(o[k] || '')); }); } catch (e) { /* ignore */ } }
  function saveLocal() { try { var o = {}; blocked.forEach(function (n, id) { o[id] = n; }); localStorage.setItem(BKEY, JSON.stringify(o)); } catch (e) { /* ignore */ } }
  window.vmBlocked = { has: function (id) { return blocked.has(id); }, size: function () { return blocked.size; } };

  async function api(path, method, payload) {
    var r = await fetch(path, { method: method || 'GET', credentials: 'same-origin', headers: payload ? { 'content-type': 'application/json' } : {}, body: payload ? JSON.stringify(payload) : undefined });
    var b = null; try { b = await r.json(); } catch (e) { /* ignore */ }
    if (!r.ok) { var err = new Error((b && b.error) || 'تعذر تنفيذ الطلب'); err.status = r.status; throw err; }
    return b;
  }
  function refresh() { try { renderAll(); } catch (e) { /* ignore */ } }

  /* ---------- report dialog ---------- */
  var ctx = null;
  window.vmReport = function (type, id) {
    if (!HEX.test(String(id || ''))) { if (typeof openComplaintsModal === 'function') openComplaintsModal(); return; } // demo/local content
    ctx = { type: type, id: id };
    var list = REASONS.map(function (r, i) {
      return '<label class="vm-rp-opt"><input type="radio" name="vm-rp-reason" value="' + r[0] + '"' + (i === 0 ? ' checked' : '') + '><span>' + esc(r[1]) + '</span></label>';
    }).join('');
    var html = '<div class="vm-rp"><p class="vm-rp-lead">ما سبب الإبلاغ عن ' + esc(TYPE_LABEL[type] || 'المحتوى') + '؟</p>' + list +
      '<textarea id="vm-rp-details" rows="3" maxlength="500" placeholder="تفاصيل إضافية (اختياري)"></textarea>' +
      '<div class="vm-rp-actions"><button type="button" class="vm-rp-send" onclick="vmSendReport()"><i class="fa-regular fa-flag"></i><span>إرسال البلاغ</span></button>' +
      '<button type="button" class="vm-rp-cancel" onclick="closeModal()">إلغاء</button></div>' +
      '<button type="button" class="vm-rp-link" onclick="closeModal(); openComplaintsModal();">أو قدّم شكوى للإدارة</button></div>';
    openModal('إبلاغ عن ' + (TYPE_LABEL[type] || 'محتوى'), html);
  };
  window.vmSendReport = async function () {
    if (!ctx) return;
    var reason = (document.querySelector('input[name="vm-rp-reason"]:checked') || {}).value;
    var details = (document.getElementById('vm-rp-details') || {}).value || '';
    if (reason === 'other' && details.trim().length < 3) { toast('اكتب تفاصيل البلاغ (3 أحرف على الأقل).'); return; }
    try {
      var r = await api('/api/reports', 'POST', { targetType: ctx.type, targetId: ctx.id, reason: reason, details: details.trim() });
      closeModal(); toast(r.duplicate ? 'سبق أن أبلغت عن هذا المحتوى، شكرًا لك.' : 'شكرًا لك، تم استلام بلاغك وسنراجعه.');
    } catch (e) { toast(e.message); }
  };

  /* ---------- block / unblock ---------- */
  window.vmBlockSeller = function (id, name) {
    if (!HEX.test(String(id || ''))) return;
    var m = me(); if (m && m.id === id) { toast('لا يمكنك حظر حسابك.'); return; }
    ctx = { id: id, name: String(name || '') };
    openModal('حظر التاجر', '<div class="vm-rp"><p class="vm-rp-lead">لن تظهر لك منتجات أو قصص «' + esc(ctx.name || 'هذا التاجر') + '» بعد الآن. يمكنك إلغاء الحظر في أي وقت من «المحظورون» أسفل الصفحة.</p>' +
      '<div class="vm-rp-actions"><button type="button" class="vm-rp-send is-danger" onclick="vmConfirmBlock()"><i class="fa-solid fa-ban"></i><span>تأكيد الحظر</span></button><button type="button" class="vm-rp-cancel" onclick="closeModal()">إلغاء</button></div></div>');
  };
  window.vmConfirmBlock = async function () {
    if (!ctx) return;
    blocked.set(ctx.id, ctx.name); saveLocal();
    if (me()) { try { await api('/api/blocks', 'POST', { sellerId: ctx.id, blocked: true }); } catch (e) { /* kept on this device */ } }
    closeModal();
    try { if (document.body.classList.contains('merchant-profile-view-active')) closeMerchantProfilePage(true); } catch (e) { /* ignore */ }
    refresh(); toast('تم حظر التاجر.'); decorateFooter();
  };
  window.vmUnblock = async function (id) {
    blocked.delete(id); saveLocal();
    if (me()) { try { await api('/api/blocks', 'POST', { sellerId: id, blocked: false }); } catch (e) { /* ignore */ } }
    toast('تم إلغاء الحظر.');
    try { if (typeof pubLoadPublic === 'function') await pubLoadPublic(true); } catch (e) { /* ignore */ }
    refresh(); window.vmOpenBlocked();
  };
  window.vmOpenBlocked = function () {
    var rows = [];
    blocked.forEach(function (name, id) {
      rows.push('<div class="vm-bl-row"><span>' + esc(name || 'تاجر') + '</span><button type="button" onclick="vmUnblock(\'' + escA(id) + '\')">إلغاء الحظر</button></div>');
    });
    openModal('المحظورون', '<div class="vm-rp">' + (rows.length ? rows.join('') : '<p class="vm-rp-lead">لا يوجد تجار محظورون.</p>') + '</div>');
  };

  async function syncBlocks() {
    var m = me(); if (!m || syncBlocks.last === m.id) return; syncBlocks.last = m.id;
    try { var r = await api('/api/blocks'); (r.blocked || []).forEach(function (b) { if (HEX.test(b.id) && !blocked.has(b.id)) blocked.set(b.id, b.name || ''); }); saveLocal(); refresh(); } catch (e) { /* ignore */ }
  }

  /* ---------- product page row ---------- */
  window.vmReportRow = function (p) {
    if (!p || !HEX.test(String(p.id || ''))) return '';
    var m = me(); if (m && m.id === p.sellerId) return '';
    return '<div class="vm-report-row"><button type="button" onclick="closeModal(); vmReport(\'product\',\'' + escA(p.id) + '\')"><i class="fa-regular fa-flag" aria-hidden="true"></i><span>إبلاغ عن المنتج</span></button>' +
      (HEX.test(String(p.sellerId || '')) ? '<button type="button" onclick="closeModal(); vmBlockSeller(\'' + escA(p.sellerId) + '\',\'' + escA(p.sellerName || '') + '\')"><i class="fa-solid fa-ban" aria-hidden="true"></i><span>حظر التاجر</span></button>' : '') + '</div>';
  };

  /* ---------- hide blocked sellers' stories ---------- */
  var _stories = window.renderStories;
  if (typeof _stories === 'function') {
    window.renderStories = function () {
      if (!blocked.size || typeof STORIES === 'undefined') return _stories();
      var saved = STORIES.slice();
      STORIES.splice(0, STORIES.length, ...saved.filter(function (s) { return !blocked.has(s.sellerId); }));
      try { return _stories(); } finally { STORIES.splice(0, STORIES.length, ...saved); }
    };
  }
  var _renderAll = window.renderAll;
  window.renderAll = function () { _renderAll(); syncBlocks(); decorateFooter(); decorateCommunity(); };

  /* ---------- report buttons on public community cards (complaints + suggestions) ---------- */
  function decorateCommunity() {
    if (typeof platformState !== 'undefined' && platformState.scope === 'mine') return;
    [['complaints-page-feed', /toggleComplaintConfirm\('([a-f0-9]{32})'\)/], ['suggestions-page-feed', /voteSuggestion\('([a-f0-9]{32})'/]].forEach(function (pair) {
      var feed = document.getElementById(pair[0]); if (!feed) return;
      feed.querySelectorAll('article').forEach(function (a) {
        if (a.querySelector('.vm-flag-btn')) return;
        var btn = a.querySelector('button[onclick]'), id = null;
        a.querySelectorAll('button[onclick]').forEach(function (b) { var m = (b.getAttribute('onclick') || '').match(pair[1]); if (m && !id) { id = m[1]; btn = b; } });
        if (!id || !btn || !btn.parentElement) return;
        var f = document.createElement('button');
        f.type = 'button'; f.className = 'vm-flag-btn'; f.setAttribute('aria-label', 'إبلاغ عن المنشور'); f.title = 'إبلاغ';
        f.innerHTML = '<i class="fa-regular fa-flag" aria-hidden="true"></i><span>إبلاغ</span>';
        f.addEventListener('click', function (e) { e.stopPropagation(); vmReport('community', id); });
        btn.parentElement.appendChild(f);
      });
    });
  }
  var obsTargets = ['complaints-page-feed', 'suggestions-page-feed'];
  function observeFeeds() {
    obsTargets.forEach(function (id) {
      var el = document.getElementById(id); if (!el || el.__vmObs) return; el.__vmObs = 1;
      var t; new MutationObserver(function () { clearTimeout(t); t = setTimeout(decorateCommunity, 60); }).observe(el, { childList: true });
    });
  }

  /* ---------- merchant profile: report / block row ---------- */
  function decorateProfile() {
    var box = document.getElementById('merchant-profile-content'); if (!box) return;
    if (box.querySelector('.vm-report-row')) return;
    var id = null, name = '';
    try { name = state.activeMerchantName; id = ensureSellerProfile(name).merchantId; } catch (e) { /* ignore */ }
    var m = me(); if (!HEX.test(String(id || '')) || (m && m.id === id)) return;
    var row = document.createElement('div'); row.className = 'vm-report-row is-profile';
    row.innerHTML = '<button type="button" onclick="vmReport(\'seller\',\'' + escA(id) + '\')"><i class="fa-regular fa-flag" aria-hidden="true"></i><span>إبلاغ عن التاجر</span></button><button type="button" onclick="vmBlockSeller(\'' + escA(id) + '\',\'' + escA(name) + '\')"><i class="fa-solid fa-ban" aria-hidden="true"></i><span>حظر التاجر</span></button>';
    box.appendChild(row);
  }
  function observeProfile() {
    var box = document.getElementById('merchant-profile-content'); if (!box || box.__vmObs) return; box.__vmObs = 1;
    var t; new MutationObserver(function () { clearTimeout(t); t = setTimeout(decorateProfile, 60); }).observe(box, { childList: true });
  }

  /* ---------- footer links: blocked list (everyone) + reports queue (owner) ---------- */
  function decorateFooter() {
    var footer = document.querySelector('#app-root > footer'); if (!footer) return;
    var anchors = footer.querySelectorAll('a'); if (!anchors.length) return;
    var last = anchors[anchors.length - 1];
    function ensure(id, label, handler, show) {
      var el = document.getElementById(id);
      if (!show) { if (el) el.remove(); return; }
      if (el) return;
      el = document.createElement('a'); el.id = id; el.href = '#'; el.setAttribute('role', 'button'); el.textContent = label;
      el.className = last.className; el.addEventListener('click', function (e) { e.preventDefault(); handler(); });
      last.insertAdjacentElement('afterend', el);
    }
    ensure('vm-foot-blocked', 'المحظورون', window.vmOpenBlocked, false); // footer link removed by request (window.vmOpenBlocked is kept)
    var m = me(); ensure('vm-foot-reports', 'البلاغات', window.vmOpenReports, !!(m && m.role === 'owner'));
  }

  /* ---------- owner review queue ---------- */
  window.vmOpenReports = async function () {
    openModal('البلاغات', '<div class="vm-rp"><p class="vm-rp-lead">جارٍ التحميل…</p></div>');
    try {
      var r = await api('/api/moderation/reports?status=open');
      var items = r.items || [];
      var html = items.length ? items.map(function (it) {
        var canRemove = it.type === 'product' || it.type === 'story';
        return '<article class="vm-rq"><div class="vm-rq-top"><b>' + esc(TYPE_LABEL[it.type] || it.type) + '</b><span>' + esc(REASON_LABEL[it.reason] || it.reason) + (it.openCount > 1 ? ' • ' + it.openCount + ' بلاغات' : '') + '</span></div>' +
          '<p class="vm-rq-sum">' + esc(it.summary || '—') + '</p>' + (it.sellerName ? '<p class="vm-rq-meta">التاجر: ' + esc(it.sellerName) + '</p>' : '') +
          (it.details ? '<p class="vm-rq-meta">' + esc(it.details) + '</p>' : '') +
          '<p class="vm-rq-meta">' + esc(new Date(it.createdAt).toLocaleString('ar-EG')) + '</p>' +
          '<div class="vm-rq-actions">' + (canRemove ? '<button type="button" class="is-danger" onclick="vmReportAction(\'' + escA(it.id) + '\',\'remove\')">حذف المحتوى</button>' : '') +
          '<button type="button" onclick="vmReportAction(\'' + escA(it.id) + '\',\'review\')">تمت المراجعة</button><button type="button" onclick="vmReportAction(\'' + escA(it.id) + '\',\'dismiss\')">تجاهل</button></div></article>';
      }).join('') : '<p class="vm-rp-lead">لا توجد بلاغات مفتوحة.</p>';
      openModal('البلاغات (' + items.length + ')', '<div class="vm-rp">' + html + '</div>');
    } catch (e) { openModal('البلاغات', '<div class="vm-rp"><p class="vm-rp-lead">' + esc(e.status === 403 || e.status === 401 ? 'هذه الصفحة للمالك فقط.' : e.message) + '</p></div>'); }
  };
  window.vmReportAction = async function (id, action) {
    if (action === 'remove' && !confirm('سيتم حذف هذا المحتوى من الموقع. متابعة؟')) return;
    try { await api('/api/moderation/reports/' + id, 'POST', { action: action }); toast('تم تنفيذ الإجراء.'); try { if (action === 'remove' && typeof pubLoadPublic === 'function') pubLoadPublic(true); } catch (e) { /* ignore */ } window.vmOpenReports(); }
    catch (e) { toast(e.message); }
  };

  function init() {
    loadLocal(); observeFeeds(); observeProfile(); decorateFooter(); decorateCommunity(); decorateProfile(); syncBlocks();
    if (/[?&]reports=1\b/.test(location.search)) setTimeout(function () { if (me() && me().role === 'owner') window.vmOpenReports(); }, 1500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
