/* guard.js — content-protection deterrents.
   A website cannot technically block OS screenshots (that needs a native app with FLAG_SECURE).
   These measures: block printing / save-as-PDF, image save menus + dragging, blur the page when the
   app goes to background (recent-apps preview), and clear the clipboard on PrintScreen. */
(function () {
  'use strict';
  var root = document.documentElement, timer;
  function hide() { clearTimeout(timer); root.classList.add('vm-privacy'); }
  function show(delay) { clearTimeout(timer); timer = setTimeout(function () { root.classList.remove('vm-privacy'); }, delay || 80); }
  document.addEventListener('visibilitychange', function () { if (document.hidden) hide(); else show(120); });
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', function () { show(120); });
  window.addEventListener('beforeprint', hide);
  window.addEventListener('afterprint', function () { show(300); });
  document.addEventListener('keydown', function (e) {
    var k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (k === 'PrintScreen' || (ctrl && (k === 'p' || k === 'P' || k === 's' || k === 'S')) || (e.metaKey && e.shiftKey && /^[345]$/.test(k))) {
      if (k === 'PrintScreen') { hide(); try { navigator.clipboard.writeText(' '); } catch (x) { } show(1500); }
      else if (!/^[345]$/.test(k)) e.preventDefault();
    }
  }, true);
  document.addEventListener('keyup', function (e) { if (e.key === 'PrintScreen') { try { navigator.clipboard.writeText(' '); } catch (x) { } } }, true);
  document.addEventListener('contextmenu', function (e) { var t = e.target; if (t && t.closest && t.closest('img,video,canvas,picture,.vm-details-gallery,.vm-lightbox')) e.preventDefault(); }, true);
  document.addEventListener('dragstart', function (e) { if (e.target && e.target.tagName === 'IMG') e.preventDefault(); }, true);
})();
