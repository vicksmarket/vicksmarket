/* VICKS MARKET — store-pro.js
   Amazon-style discovery: smart Arabic search, filters + sort, results page,
   search suggestions, richer product page (price/discount, info, gallery zoom, similar items, share link).
   Loaded after the main inline script; wraps existing globals. No colors/icons of the site are changed. */
(function () {
  'use strict';
  var PER_PAGE = 20;

  /* ---------- helpers ---------- */
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 1632); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 1776); })
      .replace(/[^\p{L}\p{N}\s.]/gu, ' ').replace(/\s+/g, ' ').trim();
  }
  function priceOf(p) {
    if (typeof p.price === 'number' && isFinite(p.price)) return p.price;
    var t = norm(p.priceEn || p.priceFormatted || '').replace(/,/g, '');
    var m = t.match(/\d+(\.\d+)?/);
    return m ? parseFloat(m[0]) : 0;
  }
  function num(v) {
    if (v == null || v === '') return null;
    var n = parseFloat(norm(v).replace(/[^\d.]/g, ''));
    return isFinite(n) ? n : null;
  }
  function catLabel(p) {
    var c = (typeof CATEGORIES !== 'undefined') && CATEGORIES.find(function (x) { return x.id === p.category; });
    return c ? c.labelAr.replace(/\s*\(.*\)\s*/, '') : '';
  }
  function money(n) {
    return typeof pubMoney === 'function' ? pubMoney(n) : Number(n).toLocaleString('ar-EG') + ' ج.م';
  }
  function dflt() { return { sort: 'default', min: null, max: null, discount: false, used: false, page: 1 }; }
  function F() { if (!state.vmFilters) state.vmFilters = dflt(); return state.vmFilters; }
  function esc(s) { return typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s); }
  function escA(s) { return typeof escapeAttr === 'function' ? escapeAttr(String(s == null ? '' : s)) : String(s); }
  function active(f) { f = f || F(); return f.sort !== 'default' || f.min != null || f.max != null || f.discount || f.used; }
  function resultsMode() { return String(state.searchQuery || '').trim() !== '' || active(); }
  var SORTS = { default: 'الأنسب', newest: 'الأحدث', priceAsc: 'السعر: الأقل أولًا', priceDesc: 'السعر: الأعلى أولًا', discount: 'الأعلى خصمًا' };

  /* ---------- filtering + sorting ---------- */
  function filterList(f, ignoreSort) {
    if (!state.siteStarted) return [];
    var q = norm(state.searchQuery), tokens = q ? q.split(' ') : [];
    var list = PRODUCTS.filter(function (p) {
      if (state.activeSellerFilter && p.sellerName !== state.activeSellerFilter) return false;
      if (state.activeCategory !== 'all') {
        if (state.activeCategory === 'used') { if (!p.isUsed && p.category !== 'used') return false; }
        else if (p.category !== state.activeCategory) return false;
      }
      if (window.vmBlocked && window.vmBlocked.has(p.sellerId)) return false;
      var pr = priceOf(p);
      if (f.min != null && pr < f.min) return false;
      if (f.max != null && pr > f.max) return false;
      if (f.discount && !(Number(p.discountPercent) > 0 || p.isDeal)) return false;
      if (f.used && !(p.isUsed || p.category === 'used')) return false;
      if (tokens.length) {
        var hay = norm([p.titleAr, p.titleEn, p.sellerName, p.priceFormatted, p.descriptionAr, p.city, p.color, catLabel(p)].join(' '));
        for (var i = 0; i < tokens.length; i++) if (hay.indexOf(tokens[i]) === -1) return false;
      }
      return true;
    });
    if (ignoreSort) return list;
    var sort = f.sort;
    if (sort === 'default' && tokens.length) {
      var score = function (p) {
        var t = norm(p.titleAr + ' ' + p.titleEn), s = norm(p.sellerName), d = norm(p.descriptionAr), sc = 0;
        tokens.forEach(function (k) {
          if (t.indexOf(k) !== -1) sc += 5;
          if (t.split(' ').some(function (w) { return w.indexOf(k) === 0; })) sc += 2;
          if (s.indexOf(k) !== -1) sc += 2;
          if (d.indexOf(k) !== -1) sc += 1;
        });
        return sc;
      };
      list = list.map(function (p, i) { return { p: p, i: i, s: score(p) }; })
        .sort(function (a, b) { return b.s - a.s || a.i - b.i; }).map(function (x) { return x.p; });
    } else if (sort === 'priceAsc') list = list.slice().sort(function (a, b) { return priceOf(a) - priceOf(b); });
    else if (sort === 'priceDesc') list = list.slice().sort(function (a, b) { return priceOf(b) - priceOf(a); });
    else if (sort === 'discount') list = list.slice().sort(function (a, b) { return (Number(b.discountPercent) || 0) - (Number(a.discountPercent) || 0); });
    else if (sort === 'newest') {
      var ts = function (p) { var v = p.createdAt || p.created_at || p.publishedAt || p.updatedAt || 0; var n = typeof v === 'number' ? v : Date.parse(v); return isFinite(n) ? n : 0; };
      if (list.some(function (p) { return ts(p) > 0; })) list = list.slice().sort(function (a, b) { return ts(b) - ts(a); });
    }
    return list;
  }
  window.getFilteredProducts = function () { return filterList(F(), false); };

  /* ---------- results page ---------- */
  var lastSig = '';
  var _renderStorefronts = window.renderStorefronts;
  window.renderStorefronts = function () {
    var f = F(), sig = JSON.stringify([state.searchQuery, state.activeCategory, state.activeSellerFilter, f.sort, f.min, f.max, f.discount, f.used]);
    if (sig !== lastSig) { f.page = 1; lastSig = sig; }
    if (!state.siteStarted || !resultsMode()) return _renderStorefronts();
    var container = document.getElementById('storefronts-container'), empty = document.getElementById('empty-state');
    if (!container || !empty) return _renderStorefronts();
    var list = filterList(f, false);
    if (!list.length) { container.innerHTML = ''; empty.classList.toggle('hidden', PRODUCTS.length === 0); return; }
    empty.classList.add('hidden');
    var shown = list.slice(0, f.page * PER_PAGE), q = String(state.searchQuery || '').trim();
    var head = '<div class="vm-results-head"><span class="vm-results-count">' + list.length.toLocaleString('ar-EG') + ' نتيجة' + (q ? ' لـ «' + esc(q) + '»' : '') + '</span>' +
      '<button type="button" class="vm-results-sort" onclick="vmOpenFilters()">' + SORTS[f.sort] + ' <i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button></div>';
    var more = list.length > shown.length ? '<button type="button" class="vm-more" onclick="vmMore()">عرض المزيد (' + (list.length - shown.length).toLocaleString('ar-EG') + ')</button>' : '';
    container.innerHTML = '<section aria-label="نتائج البحث" class="vm-results px-3 sm:px-5 py-3">' + head +
      '<div class="' + (state.layoutMode === 'horizontal' ? 'vm-results-list' : 'vm-results-grid') + '">' +
      shown.map(function (p) { return renderProductCard(p, false); }).join('') + '</div>' + more + '</section>';
  };
  window.vmMore = function () { F().page++; renderStorefronts(); };

  /* ---------- filter pill (inside the categories strip) + active-filter chips ---------- */
  var barHtml = '';
  function chip(label, key) {
    return '<span class="vm-chip">' + esc(label) + '<button type="button" onclick="vmClear(\'' + key + '\')" aria-label="إزالة ' + escA(label) + '">✕</button></span>';
  }
  function activeCount() {
    var f = F(); return (f.sort !== 'default' ? 1 : 0) + ((f.min != null || f.max != null) ? 1 : 0) + (f.discount ? 1 : 0) + (f.used ? 1 : 0);
  }
  function ensurePill() {
    var c = document.getElementById('categories-container'); if (!c) return;
    var n = activeCount(), pill = document.getElementById('vm-filter-pill');
    if (!pill || pill.parentElement !== c) {
      pill = document.createElement('button'); pill.id = 'vm-filter-pill'; pill.type = 'button';
      pill.setAttribute('aria-label', 'تصفية وترتيب'); pill.title = 'تصفية وترتيب';
      pill.addEventListener('click', function () { vmOpenFilters(); });
      var all = c.querySelector('#category-all-pill');
      if (all) all.insertAdjacentElement('afterend', pill); else c.insertBefore(pill, c.firstChild);
    }
    var html = '<i class="fa-solid fa-sliders" aria-hidden="true"></i><span>تصفية</span>' + (n ? '<b class="vm-fb-count">' + n + '</b>' : '');
    if (pill.__h !== html) { pill.innerHTML = html; pill.__h = html; }
    var cls = 'vm-filter-pill shrink-0 h-9 px-3.5 rounded-full border text-xs sm:text-sm font-extrabold flex items-center gap-1.5 transition active:scale-95' + (n ? ' is-active' : '');
    if (pill.className !== cls) pill.className = cls;
  }
  function renderBar() {
    var st = document.getElementById('stories-container'), sec = st && st.closest('section');
    if (sec) sec.classList.toggle('vm-empty', !st.children.length);
    ensurePill();
    var cats = document.querySelector('#app-root > section[aria-label="التصنيفات"]');
    if (!cats) return;
    var bar = document.getElementById('vm-filter-bar');
    if (!bar) {
      bar = document.createElement('section');
      bar.id = 'vm-filter-bar'; bar.setAttribute('aria-label', 'الفلاتر المفعّلة'); bar.className = 'vm-filter-bar';
      cats.insertAdjacentElement('afterend', bar);
    }
    var f = F(), chips = [], n = activeCount();
    if (f.sort !== 'default') chips.push(chip(SORTS[f.sort], 'sort'));
    if (f.min != null || f.max != null) chips.push(chip((f.min != null && f.max != null) ? f.min + ' – ' + f.max + ' ج.م' : f.min != null ? 'من ' + f.min + ' ج.م' : 'حتى ' + f.max + ' ج.م', 'price'));
    if (f.discount) chips.push(chip('عروض وخصومات', 'discount'));
    if (f.used) chips.push(chip('مستعمل', 'used'));
    var html = n ? '<div class="vm-fb-chips no-scrollbar">' + chips.join('') + '<button type="button" class="vm-fb-clear" onclick="vmReset(true)">مسح الكل</button></div>' : '';
    bar.hidden = !n;
    if (html !== barHtml) { bar.innerHTML = html; barHtml = html; }
  }

  var _renderAll = window.renderAll;
  window.renderAll = function () { _renderAll(); renderBar(); };

  window.vmClear = function (key) {
    var f = F();
    if (key === 'sort') f.sort = 'default';
    else if (key === 'price') { f.min = null; f.max = null; }
    else if (key === 'discount') f.discount = false;
    else if (key === 'used') f.used = false;
    renderAll();
  };
  window.vmReset = function (silent) {
    state.vmFilters = dflt();
    if (silent === true) { renderAll(); return; }
    closeModal(); renderAll();
  };
  var _resetAll = window.resetAllFilters;
  window.resetAllFilters = function () { state.vmFilters = dflt(); _resetAll(); };

  /* ---------- filter sheet ---------- */
  var draft = null;
  function draftCount() {
    var d = { sort: draft.sort, min: draft.min, max: draft.max, discount: draft.discount, used: draft.used, page: 1 };
    return filterList(d, true).length;
  }
  function refreshApply() {
    var b = document.getElementById('vm-apply'); if (b) b.textContent = 'عرض ' + draftCount().toLocaleString('ar-EG') + ' نتيجة';
  }
  window.vmOpenFilters = function () {
    var f = F(); draft = { sort: f.sort, min: f.min, max: f.max, discount: f.discount, used: f.used };
    var sorts = Object.keys(SORTS).map(function (k) {
      return '<button type="button" class="vm-opt' + (draft.sort === k ? ' on' : '') + '" data-sort="' + k + '" onclick="vmPickSort(\'' + k + '\')">' + SORTS[k] + '</button>';
    }).join('');
    var body = '<div class="vm-sheet">' +
      '<h5>الترتيب</h5><div class="vm-opts" id="vm-sort-opts">' + sorts + '</div>' +
      '<h5>السعر (ج.م)</h5><div class="vm-price"><input id="vm-min" type="text" inputmode="numeric" placeholder="من" value="' + (draft.min != null ? draft.min : '') + '" oninput="vmDraftPrice()">' +
      '<span>—</span><input id="vm-max" type="text" inputmode="numeric" placeholder="إلى" value="' + (draft.max != null ? draft.max : '') + '" oninput="vmDraftPrice()"></div>' +
      '<div class="vm-opts"><button type="button" class="vm-opt" onclick="vmQuickPrice(null,500)">أقل من 500</button><button type="button" class="vm-opt" onclick="vmQuickPrice(500,2000)">500 – 2000</button><button type="button" class="vm-opt" onclick="vmQuickPrice(2000,10000)">2000 – 10000</button><button type="button" class="vm-opt" onclick="vmQuickPrice(10000,null)">أكثر من 10000</button></div>' +
      '<h5>خيارات</h5>' +
      '<label class="vm-check"><input type="checkbox" id="vm-discount"' + (draft.discount ? ' checked' : '') + ' onchange="vmDraftFlag()"><span>عروض وخصومات فقط</span></label>' +
      '<label class="vm-check"><input type="checkbox" id="vm-used"' + (draft.used ? ' checked' : '') + ' onchange="vmDraftFlag()"><span>مستعمل فقط</span></label>' +
      (window.vmBlocked && window.vmBlocked.size() ? '<button type="button" class="vm-bl-link" onclick="closeModal();vmOpenBlocked()">المحظورون (' + window.vmBlocked.size() + ')</button>' : '') +
      '<div class="vm-actions"><button type="button" id="vm-apply" class="vm-apply" onclick="vmApply()">عرض النتائج</button><button type="button" class="vm-reset" onclick="vmReset()">إعادة ضبط</button></div></div>';
    openModal('تصفية وترتيب', body); refreshApply();
  };
  window.vmPickSort = function (k) {
    draft.sort = k;
    document.querySelectorAll('#vm-sort-opts .vm-opt').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-sort') === k); });
    refreshApply();
  };
  window.vmDraftPrice = function () {
    draft.min = num(document.getElementById('vm-min').value); draft.max = num(document.getElementById('vm-max').value); refreshApply();
  };
  window.vmQuickPrice = function (a, b) {
    document.getElementById('vm-min').value = a == null ? '' : a; document.getElementById('vm-max').value = b == null ? '' : b; vmDraftPrice();
  };
  window.vmDraftFlag = function () {
    draft.discount = document.getElementById('vm-discount').checked; draft.used = document.getElementById('vm-used').checked; refreshApply();
  };
  window.vmApply = function () {
    var f = F();
    if (draft.min != null && draft.max != null && draft.min > draft.max) { var t = draft.min; draft.min = draft.max; draft.max = t; }
    f.sort = draft.sort; f.min = draft.min; f.max = draft.max; f.discount = draft.discount; f.used = draft.used; f.page = 1;
    closeModal(); renderAll(); window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /* ---------- search suggestions + recent searches ---------- */
  var RKEY = 'vm_recent_searches';
  function recent() { try { return JSON.parse(localStorage.getItem(RKEY) || '[]').filter(function (x) { return typeof x === 'string'; }).slice(0, 6); } catch (e) { return []; } }
  function saveRecent(q) {
    q = String(q || '').trim(); if (q.length < 2) return;
    var list = recent().filter(function (x) { return norm(x) !== norm(q); }); list.unshift(q);
    try { localStorage.setItem(RKEY, JSON.stringify(list.slice(0, 6))); } catch (e) { }
  }
  function suggestBox(input) {
    var box = document.getElementById('vm-suggest');
    if (!box) { box = document.createElement('div'); box.id = 'vm-suggest'; box.className = 'vm-suggest hidden'; input.parentElement.appendChild(box); }
    return box;
  }
  function item(icon, text, q) {
    return '<button type="button" class="vm-sg-item" data-q="' + escA(q) + '"><i class="fa-solid ' + icon + '" aria-hidden="true"></i><span>' + esc(text) + '</span></button>';
  }
  function showSuggest() {
    var input = document.getElementById('header-search-input'); if (!input) return;
    var box = suggestBox(input), v = input.value.trim(), nq = norm(v), html = '';
    if (!nq) {
      var r = recent();
      if (r.length) html = '<div class="vm-sg-title"><span>عمليات بحث سابقة</span><button type="button" class="vm-sg-clear">مسح</button></div>' + r.map(function (x) { return item('fa-clock-rotate-left', x, x); }).join('');
    } else {
      var seen = {}, out = [], toks = nq.split(' ');
      PRODUCTS.forEach(function (p) {
        var t = String(p.titleAr || '').trim(), k = norm(t);
        if (!k || seen[k]) return;
        var okAll = toks.every(function (x) { return k.indexOf(x) !== -1; });
        if (okAll) { seen[k] = 1; out.push(t); }
      });
      html = out.slice(0, 6).map(function (t) { return item('fa-magnifying-glass', t, t); }).join('');
    }
    box.innerHTML = html; box.classList.toggle('hidden', !html);
  }
  function hideSuggest() { var b = document.getElementById('vm-suggest'); if (b) b.classList.add('hidden'); }
  function bindSearch() {
    var input = document.getElementById('header-search-input'); if (!input || input.__vm) return; input.__vm = 1;
    input.addEventListener('focus', showSuggest);
    input.addEventListener('input', showSuggest);
    input.addEventListener('blur', function () { saveRecent(input.value); setTimeout(hideSuggest, 120); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { saveRecent(input.value); hideSuggest(); input.blur(); } if (e.key === 'Escape') hideSuggest(); });
    input.setAttribute('enterkeyhint', 'search'); input.setAttribute('autocomplete', 'off');
    suggestBox(input).addEventListener('pointerdown', function (e) {
      e.preventDefault();
      var clr = e.target.closest('.vm-sg-clear');
      if (clr) { try { localStorage.removeItem(RKEY); } catch (x) { } showSuggest(); return; }
      var b = e.target.closest('.vm-sg-item'); if (!b) return;
      var q = b.getAttribute('data-q'); input.value = q; saveRecent(q); handleHeaderSearchInput(q); hideSuggest(); input.blur();
    });
  }

  /* ---------- product page ---------- */
  function priceHtml(p, row) {
    var pct = Number(p.discountPercent) || 0;
    if (pct > 0) {
      var cur = typeof p.price === 'number' ? p.price : priceOf(p);
      var orig = Number(p.originalPrice) || (cur ? cur / (1 - pct / 100) : 0);
      return '<span class="vm-price-wrap' + (row ? ' row' : '') + '"><span class="vm-price-now">' + esc(p.priceFormatted) + '</span>' +
        (orig ? '<span class="vm-price-old">' + esc(money(Math.round(orig))) + '</span>' : '') +
        '<span class="vm-price-off">خصم ' + pct + '%</span></span>';
    }
    return '<span class="' + (row ? 'vm-price-wrap row' : 'block') + ' text-base font-black text-orange-600 dark:text-orange-400">' + esc(p.priceFormatted) + '</span>';
  }
  window.vmPriceHtml = priceHtml;
  function infoHtml(p) {
    var rows = [], c = catLabel(p);
    if (c) rows.push(['القسم', esc(c)]);
    rows.push(['الحالة', (p.isUsed || p.category === 'used') ? 'مستعمل' : 'جديد']);
    if (typeof p.city === 'string' && p.city.trim()) rows.push(['المدينة', esc(p.city.trim())]);
    var m = (typeof STOREFRONTS !== 'undefined') && STOREFRONTS.find(function (x) { return x.id === p.mallId; });
    if (m && (m.titleRight || m.subtitleAr)) rows.push(['الرف', esc(m.titleRight || m.subtitleAr)]);
    var raw = p.stock;
    if ((typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '')) && Number.isSafeInteger(Number(raw)) && Number(raw) >= 0) {
      var s = Number(raw);
      rows.unshift(['التوفر', s === 0 ? '<b class="vm-stock out">غير متوفر</b>' : s <= 3 ? '<b class="vm-stock low">آخر ' + s + ' قطع</b>' : '<b class="vm-stock in">متوفر</b>']);
    }
    return '<dl class="vm-info">' + rows.map(function (r) { return '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>'; }).join('') + '</dl>';
  }
  function simCard(x) {
    return '<button type="button" class="vm-sim" onclick="openProductModal(\'' + escA(x.id) + '\')"><img loading="lazy" decoding="async" src="' + safeUrl(x.image) + '" alt="' + escA(x.titleAr) + '" onerror="handleImgError(this)"><span class="t">' + esc(x.titleAr) + '</span><span class="p">' + esc(x.priceFormatted) + '</span></button>';
  }
  function extrasHtml(p, share) {
    var cur = priceOf(p);
    var same = PRODUCTS.filter(function (x) { return x.id !== p.id && x.category === p.category; })
      .sort(function (a, b) { return Math.abs(priceOf(a) - cur) - Math.abs(priceOf(b) - cur); }).slice(0, 8);
    var seller = PRODUCTS.filter(function (x) { return x.id !== p.id && x.sellerName === p.sellerName && same.indexOf(x) === -1; }).slice(0, 8);
    var out = '';
    if (share) out += '<div class="vm-extra-actions"><button type="button" class="vm-share" onclick="shareProduct(\'' + escA(p.id) + '\')"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i><span>مشاركة المنتج</span></button></div>';
    if (same.length) out += '<h5 class="vm-sec">منتجات مشابهة</h5><div class="vm-sim-row no-scrollbar">' + same.map(simCard).join('') + '</div>';
    if (seller.length) out += '<h5 class="vm-sec">المزيد من ' + esc(p.sellerName) + '</h5><div class="vm-sim-row no-scrollbar">' + seller.map(simCard).join('') + '</div>';
    return out;
  }
  window.vmInfoHtml = infoHtml;
  window.vmExtrasHtml = function (p) { return extrasHtml(p, true); };
  window.vmSimilarHtml = function (p) { return extrasHtml(p, false); };

  var _gallery = window.renderProductDetailsGallery;
  window.renderProductDetailsGallery = function (p, b) {
    var n = (Array.isArray(p.images) && p.images.length ? p.images : [p.image]).filter(function (u) { return typeof u === 'string' && u; }).length;
    return '<div class="vm-gallery-wrap">' + _gallery(p, b) + (n > 1 ? '<span dir="ltr" class="vm-gallery-count" data-gallery-count data-n="' + n + '">1 / ' + n + '</span>' : '') + '</div>';
  };
  document.addEventListener('scroll', function (e) {
    var g = e.target; if (!g || !g.classList || !g.classList.contains('vm-details-gallery')) return;
    var c = g.parentElement && g.parentElement.querySelector('[data-gallery-count]'); if (!c) return;
    var n = +c.getAttribute('data-n') || 1, w = g.clientWidth + 12, i = Math.min(n - 1, Math.max(0, Math.round(Math.abs(g.scrollLeft) / w)));
    c.textContent = (i + 1) + ' / ' + n;
  }, true);

  var _open = window.openProductModal;
  window.openProductModal = function (id, deals) {
    _open(id, deals);
    var mb = document.getElementById('modal-body'); if (mb) mb.scrollTop = 0;
    var mc = mb && mb.parentElement; if (mc) mc.scrollTop = 0;
  };
  /* image zoom */
  document.addEventListener('click', function (e) {
    var img = e.target.closest && e.target.closest('.vm-details-slide img'); if (!img) return;
    var box = document.createElement('div'); box.id = 'vm-lightbox'; box.className = 'vm-lightbox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'عرض الصورة');
    box.innerHTML = '<button type="button" class="vm-lb-x" aria-label="إغلاق">✕</button><div class="vm-lb-scroll"><img alt="' + escA(img.alt) + '" src="' + escA(img.currentSrc || img.src) + '"></div>';
    document.body.appendChild(box);
    var close = function () { box.remove(); document.removeEventListener('keydown', onKey); };
    var onKey = function (ev) { if (ev.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    box.querySelector('.vm-lb-x').onclick = close;
    box.addEventListener('click', function (ev) { if (ev.target === box || ev.target.classList.contains('vm-lb-scroll')) close(); else box.classList.toggle('zoom'); });
  });

  /* ---------- init ---------- */
  function init() {
    F(); bindSearch(); renderBar();
    var c = document.getElementById('categories-container');
    if (c) { var t; new MutationObserver(function () { clearTimeout(t); t = setTimeout(ensurePill, 40); }).observe(c, { childList: true }); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.vmNorm = norm;
})();
