// ── STATE ──
var allLists = [], selectedSheetId = null, selectedSheetName = '';
var currentPanel = 'overview', modalSaveFn = null;
var pendingImg = {};   // { fieldId: base64string }
var currentProductsSheetId = null;
var productViewMode = 'grid'; // the table overflows phone screens; cards fit
var currentProductsCache = [];
var _changedStockRows = {}; // rowIndex → true when user edits a stock input

// SVG icons (defined once, reused everywhere)
var SVG_EDIT = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
var SVG_TRASH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
var SVG_SEARCH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
var SVG_CART = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>';
var PLACEHOLDER = 'img/no-photo.svg';

// ── INIT ──
var _au = sessionStorage.getItem('_au') || '';

// Placeholder until js/profile.js puts the picture and display name in the chip
google.script.run.withSuccessHandler(function(email) {
  var name = document.getElementById('userEmail'), pic = document.getElementById('userAvatar');
  if (name) name.textContent = email || _au || 'ไม่ทราบ';
  if (pic) pic.textContent = (email || _au || '?').charAt(0).toUpperCase();
}).getAdminEmail();

// Faye flirts with the owner only; staff get the professional version (js/faye-voice.js)
google.script.run.withSuccessHandler(function(owner) {
  if (window.FayeVoice) FayeVoice.setStaff(!owner);
}).isShopOwner();

// Install the admin page as an app. Chrome/Edge offer a real install prompt; iPhone
// Safari has none, so the button shows the steps instead. Hidden once running as the app.
(function() {
  var btn = document.getElementById('installBtn'), prompt = null;
  if (!btn) return;
  function installed() { return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; }
  function refresh() { btn.style.display = installed() ? 'none' : ''; }
  window.addEventListener('beforeinstallprompt', function(e) { e.preventDefault(); prompt = e; });
  window.addEventListener('appinstalled', function() { prompt = null; toast('ติดตั้งแอปแล้ว', 'success'); btn.style.display = 'none'; });
  function showSteps() {
    var ua = navigator.userAgent;
    var ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var inApp = /FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\//i.test(ua);
    var steps = inApp ? ['เปิดหน้านี้ใน ' + (ios ? 'Safari' : 'Chrome') + ' ก่อน (แอปแชทติดตั้งไม่ได้)', 'กด "ติดตั้งแอป" อีกครั้ง']
      : ios ? ['กดปุ่มแชร์ (สี่เหลี่ยมมีลูกศรขึ้น) ที่แถบเบราว์เซอร์', 'เลือก "เพิ่มไปยังหน้าจอโฮม"', 'กด "เพิ่ม"']
      : ['เปิดเมนูของเบราว์เซอร์ (⋮)', 'เลือก "ติดตั้งแอป" หรือ "เพิ่มลงในหน้าจอหลัก"', 'ถ้าไม่มีตัวเลือกนี้ ให้เปิดหน้านี้ด้วย Chrome หรือ Edge'];
    var ol = document.createElement('ol'); ol.className = 'install-steps';
    steps.forEach(function(s) { var li = document.createElement('li'); li.textContent = s; ol.appendChild(li); });
    var body = el('modalBody'); body.innerHTML = ''; body.appendChild(ol);
    openModal(uiIcon('phone') + ' ติดตั้งแอป', '', null);
  }
  btn.onclick = function() {
    if (!prompt) { showSteps(); return; }
    var p = prompt; prompt = null; // Each prompt can only be shown once
    p.prompt();
  };
  refresh();
  window.matchMedia('(display-mode: standalone)').addEventListener('change', refresh);
})();

var logoutBtn = document.getElementById('logoutBtn');
if (logoutBtn) {
  logoutBtn.onclick = function() {
    localStorage.removeItem('_adminUser');
    localStorage.removeItem('_adminPass');
    sessionStorage.removeItem('_au');
    sessionStorage.removeItem('_ap');
    var done = function() { window.location.href = 'admin-login.html'; };
    if (window.__sbSignOut) { window.__sbSignOut().then(done, done); } else { done(); }
  };
}

// Mobile Sidebar Toggle Logic
var menuBtn = document.getElementById('menuBtn');
var sidebar = document.getElementById('sidebar');
var overlay = document.getElementById('sidebarOverlay');

function toggleSidebar() {
  if (sidebar.classList.contains('open')) {
    sidebar.classList.remove('open');
    overlay.classList.remove('open');
  } else {
    sidebar.classList.add('open');
    overlay.classList.add('open');
  }
}

if (menuBtn) menuBtn.onclick = toggleSidebar;

// Phones: swipe right to open the side menu, swipe left to close it.
// A swipe that starts inside something that scrolls sideways (tabs, tables,
// the topbar) belongs to that, unless it starts at the very left edge.
(function() {
  var s = null;
  function scrollsSideways(n) {
    for (; n && n !== document.body; n = n.parentNode) {
      if (n.nodeType === 1 && n.scrollWidth > n.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true;
    }
    return false;
  }
  document.addEventListener('touchstart', function(e) {
    s = null;
    if (e.touches.length !== 1 || window.innerWidth > 850 || !sidebar) return;
    if (document.getElementById('modal').classList.contains('open')) return;
    var t = e.touches[0], open = sidebar.classList.contains('open');
    if (!open && t.clientX > 32 && (scrollsSideways(e.target) || e.target.closest('input,textarea,select,[draggable=true]'))) return;
    if (e.target.closest('#faye')) return; // carrying Faye is not a swipe
    s = { x: t.clientX, y: t.clientY, at: Date.now(), open: open };
  }, { passive: true });
  document.addEventListener('touchend', function(e) {
    if (!s) return;
    var t = e.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y, quick = Date.now() - s.at < 600, was = s;
    s = null;
    if (!quick || Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
    if (typeof _touchDrag !== 'undefined' && _touchDrag && _touchDrag.live) return; // a row is being dragged
    if (sidebar.classList.contains('open') !== was.open) return;
    if ((dx > 0 && !was.open) || (dx < 0 && was.open)) toggleSidebar();
  }, { passive: true });
})();
if (overlay) overlay.onclick = toggleSidebar;

var navItems = document.querySelectorAll('.nav-item[data-panel]');
for (var ni = 0; ni < navItems.length; ni++) {
  navItems[ni].onclick = (function(btn) {
    return function() { 
      switchPanel(btn.getAttribute('data-panel')); 
      // Auto-close sidebar on mobile after clicking a link
      if (window.innerWidth <= 850 && sidebar.classList.contains('open')) {
        toggleSidebar();
      }
    };
  })(navItems[ni]);
}
document.getElementById('modalCancel').onclick = closeModal;
var _modalMousedownTarget = null;
document.getElementById('modal').addEventListener('mousedown', function(e) { _modalMousedownTarget = e.target; });
document.getElementById('modal').addEventListener('mouseup', function(e) { if (e.target === this && _modalMousedownTarget === this) closeModal(); _modalMousedownTarget = null; });
document.getElementById('modalSave').onclick = function() { if (modalSaveFn) modalSaveFn(); };
// ════════════════════════════════
// FAYE — the shop's little helper. Shown on every admin screen; pick him up
// and drop him anywhere (the spot is remembered on this device). Tap him for:
// what's new, a customer / product search, shortcuts to every screen and
// tips for the screen you're on. He speaks up when a new order or slip arrives.
// ════════════════════════════════
var fayeBox = el('faye');
if (window.FayeCompanion && FayeCompanion.outfit === 'christmas') fayeBox.classList.add('xmas'); // seasonal outfit (faye.js)
var fayeHelp = el('fayeHelp');
// ตั้งค่าร้าน → ผู้ช่วย: his name, greeting, size and corner. Off here = js/faye-load.js left his
// scripts out and html.no-faye hides this box (and no stand-in picture is asked for).
var FAYE_SET = window.KagaShop ? KagaShop.faye : { name: 'Faye', greeting: '', size: 'm', corner: 'br' };
var fayeOff = document.documentElement.classList.contains('no-faye');
var FAYE_BL = FAYE_SET.corner === 'bl';
function fayeN(t) { return String(t).split('Faye').join(FAYE_SET.name); }
fayeBox.classList.add('size-' + FAYE_SET.size);
if (FAYE_BL) fayeBox.classList.add('corner-bl');
if (FAYE_SET.name !== 'Faye') { // his name in the box's text and labels (as text)
  var fayeWalk = document.createTreeWalker(fayeBox, NodeFilter.SHOW_TEXT), fayeNode;
  while ((fayeNode = fayeWalk.nextNode())) if (fayeNode.nodeValue.indexOf('Faye') >= 0) fayeNode.nodeValue = fayeN(fayeNode.nodeValue);
  fayeBox.querySelectorAll('[aria-label],[placeholder]').forEach(function(e) {
    ['aria-label', 'placeholder'].forEach(function(a) { var v = e.getAttribute(a); if (v && v.indexOf('Faye') >= 0) e.setAttribute(a, fayeN(v)); });
  });
}
if (FAYE_BL) { fayeBox.querySelector('#fayeHome .faye-ico').textContent = '↙️'; fayeBox.querySelector('#fayeHome .faye-lbl').textContent = 'กลับมุมซ้ายล่าง'; }
var fayeReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
var fayePaused = false, fayeHeld = false;
var FAYE_SPEED = 1; // 1 = the artwork's own pace; lower = slower moves
var FAYE_REST = [15000, 25000]; // stands still (breathing) 15–25 s between idle activities
// The animated pixel Faye (faye/faye.js). The page moves his box itself, so the
// canvas ignores the pointer; we tell it when he's picked up, carried and dropped.
var faye = null;
try { if (window.FayeCompanion) faye = FayeCompanion.mount(fayeHelp.querySelector('.faye-stage'), { interactive: false, speed: FAYE_SPEED, rest: FAYE_REST }); } catch (e) { faye = null; }
// Until his drawings are in, a still Faye stands in and the 💬 cue stays hidden
if (!fayeOff) fayeBox.classList.add('loading');
if (faye) faye.ready.then(function() { fayeBox.classList.remove('loading'); }, function() { fayeBox.classList.remove('loading'); fayeBox.classList.add('no-art'); });
else if (!fayeOff) { fayeBox.classList.remove('loading'); fayeBox.classList.add('no-art'); }
function fayeStore(k, v) {
  try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {}
  return null;
}
// One-shot reaction (wakes him first if he's napping)
function fayeDo(id) {
  if (!faye || fayePaused || fayeHeld) return;
  faye.wake(); fayeSyncNap();
  try { faye.play(id); } catch (e) {}
}
// 💬 next to Faye shows only while he's awake (CSS also hides it when held or chat is open)
function fayeSyncNap() { fayeBox.classList.toggle('napping', !!(faye && faye.asleep)); }

// ── Nap: nothing tapped, typed or scrolled for a while → yawn and curl up.
// Any touch on the page wakes him (rub eyes, stretch, stand up). ──
var FAYE_NAP_MS = 90 * 1000, fayeNapTimer = null, fayeLastNudge = 0;
function fayeNapLater() {
  clearTimeout(fayeNapTimer);
  fayeNapTimer = setTimeout(function() {
    if (!faye || fayeHeld || fayeHelp.open || fayePaused || document.hidden) return fayeNapLater();
    faye.doze(); fayeSyncNap();
  }, FAYE_NAP_MS);
}
function fayeNudge(e) {
  if (e.type === 'pointermove' || e.type === 'scroll') { // cheap: at most once a second
    var now = Date.now(); if (now - fayeLastNudge < 1000) return; fayeLastNudge = now;
  }
  if (faye && faye.asleep && e.type !== 'pointermove' && e.type !== 'scroll') {
    faye.wake();
    if (!fayeHelp.open && !fayePaused) setTimeout(function() { if (el('fayeBubble').hidden) fayeSay(fayeLine('wake'), 4000, false); }, 2600);
  }
  fayeSyncNap();
  fayeNapLater();
}
['pointerdown', 'keydown', 'wheel', 'scroll', 'pointermove'].forEach(function(t) {
  document.addEventListener(t, fayeNudge, { capture: true, passive: true });
});
document.addEventListener('visibilitychange', function() { if (!document.hidden) fayeNapLater(); });
fayeNapLater();

// ── Personality (js/faye-voice.js): pokes and things he says on his own ──
var fayeTapAt = 0, fayePokeAt = 0, fayePokes = 0;
function fayePoke(n) {
  if (!faye || fayePaused) return;
  var t = window.FayeVoice ? FayeVoice.tap(n) : { text: 'หืม?', anim: 'surprise' };
  faye.wake(); fayeSyncNap();
  try { faye.play(t.anim); } catch (x) {}
  if (fayeHelp.open) fayeSays(t.text); else fayeSay(t.text, 3000, false);
}
// Every 3–6 minutes, if he's awake and nothing else is going on, he says something
var FAYE_REMARK_MS = [3 * 60000, 6 * 60000], fayeRemarkTimer = null;
function fayeRemarkLater() {
  clearTimeout(fayeRemarkTimer);
  fayeRemarkTimer = setTimeout(function() {
    fayeRemarkLater();
    if (!faye || !window.FayeVoice || faye.asleep || fayeHeld || fayePaused || fayeHelp.open || document.hidden) return;
    if (!el('fayeBubble').hidden || document.querySelector('#modal.open')) return;
    var text = FayeVoice.idle(faye.current, currentPanel, new Date().getHours());
    if (text) fayeSay(text, 5000, false);
  }, FAYE_REMARK_MS[0] + Math.random() * (FAYE_REMARK_MS[1] - FAYE_REMARK_MS[0]));
}
fayeRemarkLater();

// ── Busy: while the page waits on the server for a moment, he thinks ──
var fayeBusyTimer = null;
window.addEventListener('apibusy', function(e) {
  if (!faye) return;
  clearTimeout(fayeBusyTimer);
  if (e.detail > 0) fayeBusyTimer = setTimeout(function() { if (!faye.asleep && !fayeHeld) faye.setMode('thinking'); }, 700);
  else if (!faye.asleep) faye.setMode('idle');
});

// ── Where he stands: saved as a share of the free space, so it survives
// rotating the phone or resizing the window ──
function fayePlace() {
  var pos = null;
  try { pos = JSON.parse(fayeStore('fayePos') || 'null'); } catch (e) {}
  if (pos) {
    var r = fayeBox.getBoundingClientRect();
    fayeBox.style.left = Math.round(pos.x * Math.max(0, innerWidth - r.width)) + 'px';
    fayeBox.style.top = Math.round(pos.y * Math.max(0, innerHeight - r.height)) + 'px';
    fayeBox.style.right = 'auto'; fayeBox.style.bottom = 'auto';
  } else {
    fayeBox.style.left = fayeBox.style.top = fayeBox.style.right = fayeBox.style.bottom = '';
  }
  fayeSide();
}
// Open the panel (and the speech bubble) toward the roomier side of the screen
function fayeSide() {
  var r = fayeBox.getBoundingClientRect();
  fayeBox.classList.toggle('below', r.top + r.height / 2 < innerHeight / 2);
  fayeBox.classList.toggle('left', r.left + r.width / 2 < innerWidth / 2);
}
window.addEventListener('resize', fayePlace);
var fayeStrolling = false, fayeWalkX = 0;
function fayeSavePosition() {
  var r = fayeBox.getBoundingClientRect();
  fayeStore('fayePos', JSON.stringify({
    x: innerWidth > r.width ? r.left / (innerWidth - r.width) : 0,
    y: innerHeight > r.height ? r.top / (innerHeight - r.height) : 0
  }));
  fayeSide();
}
fayeHelp.querySelector('.faye-stage').addEventListener('faye:walk', function(e) {
  if (fayeHeld || fayePaused || fayeHelp.open || document.hidden || fayeReducedMotion.matches) return;
  var r = fayeBox.getBoundingClientRect();
  if (r.bottom < innerHeight - 40) return;
  if (!fayeStrolling) fayeWalkX = r.left;
  fayeStrolling = true;
  fayeWalkX = Math.max(0, Math.min(innerWidth - r.width, fayeWalkX + e.detail.dx));
  fayeBox.style.left = Math.round(fayeWalkX) + 'px';
  fayeBox.style.right = 'auto';
  fayeSide();
});
fayeHelp.querySelector('.faye-stage').addEventListener('faye:state', function(e) {
  if (fayeStrolling && e.detail.id !== 'walk') {
    fayeStrolling = false;
    fayeSavePosition();
  }
});

// ── Pick up and drop ──
(function() {
  var summary = fayeHelp.querySelector('summary'), d = null, dragged = false;
  summary.addEventListener('pointerdown', function(e) {
    if (e.button) return;
    var r = fayeBox.getBoundingClientRect();
    d = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height, live: false };
  });
  summary.addEventListener('pointermove', function(e) {
    if (!d || e.pointerId !== d.id) return;
    if (!d.live) {
      if (Math.abs(e.clientX - d.x) < 6 && Math.abs(e.clientY - d.y) < 6) return;
      d.live = true; fayeHeld = true;
      try { summary.setPointerCapture(d.id); } catch (x) {}
      fayeHelp.open = false; fayeBubbleHide();
      fayeBox.classList.add('held');
      d.lastX = e.clientX;
      if (faye) faye.grab(); // dangles while carried
    }
    if (faye) faye.carry(e.clientX - d.lastX);
    d.lastX = e.clientX;
    var x = Math.min(Math.max(0, e.clientX - d.dx), innerWidth - d.w);
    var y = Math.min(Math.max(0, e.clientY - d.dy), innerHeight - d.h);
    fayeBox.style.left = x + 'px'; fayeBox.style.top = y + 'px';
    fayeBox.style.right = 'auto'; fayeBox.style.bottom = 'auto';
  });
  function drop(e) {
    if (!d || e.pointerId !== d.id) return;
    var was = d; d = null;
    if (!was.live) return;
    if (e.type === 'pointercancel' && faye) faye.release();
    dragged = true; fayeHeld = false;
    fayeBox.classList.remove('held');
    fayeSavePosition();
    if (faye) faye.release(); // lands, settles, carries on
    fayeNapLater();
  }
  summary.addEventListener('pointerup', drop);
  summary.addEventListener('pointercancel', drop);
  // A drop must not also open the panel
  summary.addEventListener('click', function(e) {
    if (dragged) { e.preventDefault(); dragged = false; return; }
    // Tapping him again quickly is a poke: he reacts instead of opening/closing his panel
    var now = Date.now();
    if (now - fayeTapAt < 650) {
      e.preventDefault();
      if (now - fayePokeAt > 4000) fayePokes = 0;
      fayePokes++; fayePokeAt = now;
      fayePoke(fayePokes);
    }
    fayeTapAt = now;
  });
  summary.addEventListener('contextmenu', function(e) { e.preventDefault(); });
})();

// ── Speech bubble (works while the panel is closed) ──
var fayeBubbleTimer = null;
function fayeSay(text, ms, anim) {
  var b = el('fayeBubble');
  b.textContent = text; b.hidden = false;
  fayeSide();
  clearTimeout(fayeBubbleTimer);
  fayeBubbleTimer = setTimeout(fayeBubbleHide, ms || 6000);
  if (anim !== false) fayeDo(anim || 'hello');
  else if (faye && faye.talk) faye.talk(Math.max(650, Math.min(2100, text.length * 26)));
}
// A line from his voice (js/faye-voice.js); '' when there is none
function fayeLine(kind, key) { return window.FayeVoice ? FayeVoice.line(kind, key) : ''; }
// A last cheeky line under one of his answers
// (sales answers pick their own animation: countMoney / sad)
var FAYE_QUIP_ANIM = { waitingNone: 'celebrate', waitingMany: 'dizzy', lowNone: 'relieved', lowSome: 'oops', buyList: 'highFive' };
function fayeQuip(key) {
  if (FAYE_QUIP_ANIM[key]) fayeDo(FAYE_QUIP_ANIM[key]);
  var q = fayeLine('quip', key); return q ? '\n\n' + q : '';
}
function fayeBubbleHide() { clearTimeout(fayeBubbleTimer); el('fayeBubble').hidden = true; }
el('fayeBubble').addEventListener('click', function() { fayeBubbleHide(); fayeHelp.open = true; });

// ── What's in the panel ──
var FAYE_TIPS = {
  common: [['ย้าย ' + FAYE_SET.name + ' ยังไง?', 'กดที่ตัวผมค้างไว้แล้วลากไปวางตรงไหนก็ได้เลยครับ ผมจะจำที่นั้นไว้ในเครื่องนี้'], ['Faye หลับอยู่?', 'ถ้าไม่มีใครแตะหน้าจอสักชั่วครู่ (ราว 1 นาทีครึ่ง) ผมจะงีบครับ แตะตรงไหนก็ได้ผมก็ตื่นแล้ว']],
  orderlists: [
    ['สร้างรอบใหม่ยังไง?', 'กด “+ สร้างรายการใหม่” ที่แถบด้านบนครับ'],
    ['จัดลำดับรอบยังไง?', 'กดค้างที่พื้นที่ว่างของการ์ด แล้วลากไปวางบนการ์ดอีกใบ ลำดับนี้คือลำดับที่ลูกค้าเห็นในหน้าร้านครับ'],
    ['ซ่อนรอบจากลูกค้า?', 'กดปุ่มแว่นดำบนการ์ด รอบจะหายจากหน้าร้าน แต่หลังร้านยังเห็นและใช้งานได้ครับ']
  ],
  orders: [
    ['หาออเดอร์เร็ว ๆ', 'พิมพ์ชื่อลูกค้า เบอร์ ชื่อสินค้า หรือแท็ก (เช่น ชื่อตัวละคร) ในช่องค้นหาได้เลยครับ หรือใช้ช่องค้นหาของผมก็ได้'],
    ['ลูกค้าไม่จ่าย ลบบิลยังไง?', 'กด “🗑 ลบบิล” บนการ์ดของลูกค้าคนนั้น สินค้าจะคืนกลับเข้าสต็อกให้ครับ'],
    ['ดูเฉพาะช่วงวันที่?', 'กดปุ่ม วันนี้ / 7 วัน / เดือนนี้ หรือเลือกวันที่ “ตั้งแต่ … ถึง …” ด้านบนครับ']
  ],
  products: [
    ['จัดลำดับสินค้า?', 'กดค้างที่พื้นที่ว่างของสินค้า แล้วลากไปวางบนอีกชิ้นครับ'],
    ['ค้นหาสินค้า?', 'ช่องค้นหาด้านบนหาได้ทั้งชื่อและแท็กครับ']
  ],
  status: [['ใส่ของลงบิลยังไง?', 'ลากรายการไปวางในบิล บนมือถือให้กดค้างแล้วลากครับ']],
  slips: [['สลิปอยู่ผิดออเดอร์?', 'ลากสลิปไปวางบนออเดอร์หรือบิลที่ถูก หรือกดปุ่ม “ย้าย” ครับ']],
  tags: [['คำที่ยังไม่รู้จักคืออะไร?', 'คำในชื่อสินค้าที่ยังไม่มีแท็ก กด “+ แท็ก” เพื่อสร้างใหม่ “= แท็ก” เพื่อเป็นอีกชื่อของแท็กเดิม หรือ “ข้าม” ถ้าไม่ใช่คำสำคัญครับ']]
};
function fayeGreeting() {
  var h = new Date().getHours();
  return h < 11 ? 'อรุณสวัสดิ์ครับ' : h < 17 ? 'สวัสดีตอนบ่ายครับ' : 'สวัสดีตอนเย็นครับ';
}
// ── His panel is a little conversation: a main menu, each item opens a
// sub-menu (‹ goes back), and Faye answers in his speech bubble ──
var FAYE_VIEWS = {
  news: 'มีอะไรใหม่', find: 'ค้นหาออเดอร์', go: 'ไปหน้าอื่น', tips: 'ถามเรื่องหน้านี้', settings: 'ตั้งค่า Faye'
};
function fayeUnread() { return typeof notifUnread === 'function' && _notif && _notif.loaded ? notifUnread() : 0; }
// The chat log is saved in this browser (fayeChat), so it comes back after a reload or
// when the page is reopened; "ล้างแชท" clears it. Answer buttons are not saved.
// Old messages are trimmed past FAYE_LOG_MAX.
var FAYE_LOG_MAX = 80, _fayePending = null;
function fayeLogAdd(node) {
  var log = el('fayeLog');
  log.appendChild(node);
  while (log.children.length > FAYE_LOG_MAX) log.removeChild(log.firstChild);
  log.scrollTop = log.scrollHeight;
  return node;
}
var _fayeSaveTimer = null;
function fayeLogSave() {
  clearTimeout(_fayeSaveTimer);
  _fayeSaveTimer = setTimeout(function() {
    var rows = Array.prototype.filter.call(el('fayeLog').children, function(n) {
      return n.tagName === 'P' && !n.classList.contains('wait');
    }).slice(-40).map(function(n) { return [n.classList.contains('faye-you') ? 'y' : 'f', n.textContent]; });
    fayeStore('fayeChat', rows.length ? JSON.stringify(rows) : null);
    fayeStore('fayeChatAt', String(Date.now()));
  }, 300);
}
// After FAYE_FORGET_MS without chatting, a reopened page starts a fresh chat (log and memory).
var FAYE_FORGET_MS = 4 * 3600 * 1000;
(function fayeLogRestore() {
  if (Date.now() - Number(fayeStore('fayeChatAt') || 0) > FAYE_FORGET_MS) {
    fayeStore('fayeChat', null); fayeStore('fayeMemo', null); fayeStore('fayeChatAt', null);
  }
  var rows = []; try { rows = JSON.parse(fayeStore('fayeChat') || '[]'); } catch (e) {}
  rows.forEach(function(r) {
    var p = document.createElement('p'); p.className = r[0] === 'y' ? 'faye-you' : 'faye-reply'; p.textContent = r[1];
    fayeLogAdd(p);
  });
})();
function fayeYou(text) {
  var p = document.createElement('p'); p.className = 'faye-you'; p.textContent = text;
  fayeLogAdd(p); fayeLogSave();
  return p;
}
// Faye's turn. Fills the "…" bubble of a question still being answered, else adds one.
// acts: [[label, fn], …] → buttons under this answer.
function fayeSays(text, acts) {
  var r = _fayePending;
  _fayePending = null;
  if (!r) { r = document.createElement('p'); r.className = 'faye-reply'; fayeLogAdd(r); }
  r.classList.remove('wait');
  r.textContent = text;
  if (acts && acts.length) {
    var box = div('faye-acts');
    acts.forEach(function(a) {
      var b = makeBtn('faye-go-btn', '', a[1]); b.type = 'button'; b.textContent = a[0]; box.appendChild(b);
    });
    r.after(box);
  }
  el('fayeLog').scrollTop = el('fayeLog').scrollHeight;
  fayeLogSave();
  if (faye && faye.talk && text) faye.talk(Math.max(650, Math.min(2100, text.length * 26)));
  fayeSuggest();
  return r;
}
// ── Suggested questions: 2–3 chips under the chat, picked for the screen you're on.
// Each one carries its own action, so tapping it never needs the AI. ──
var _fayeLastSug = '';
// Suggestions for the screen Faye is on: that screen's own buttons first (shortcuts that
// open the same forms), then questions he answers about it. Each chip is [label, action]:
// an action object runs through fayeRun; a function is a shortcut.
function fayeSuggestions() {
  var B = window.FayeBrain, today = B.day(new Date().toISOString()), month = today.slice(0, 8) + '01';
  var round = selectedSheetId && selectedSheetId !== 'ALL' ? { id: selectedSheetId, name: selectedSheetName } : null;
  var Q = {
    today: ['วันนี้ขายได้เท่าไร?', { do: 'sales', from: today, to: today }],
    week: ['สัปดาห์นี้เทียบสัปดาห์ก่อน?', { do: 'sales_compare', from: B.shift(today, -6), to: today }],
    topCust: ['ใครซื้อเยอะสุดเดือนนี้?', { do: 'top_customers', from: month, to: today, item: '', query: '' }],
    topProd: ['ขายอะไรดีสุดเดือนนี้?', { do: 'top_products', from: month, to: today, query: '' }],
    waiting: ['มีออเดอร์รอจัดส่งเท่าไร?', { do: 'waiting' }],
    low: ['ของชิ้นไหนใกล้หมด?', { do: 'low_stock' }],
  };
  var list = [];
  switch (currentPanel) {
    case 'orderlists':
      list.push(['＋ สร้างรอบใหม่', openCreateOrderListModal], Q.today, Q.topCust, Q.topProd);
      break;
    case 'orders':
      if (round) list.push(['รอบนี้ต้องสั่งอะไรบ้าง?', { do: 'buy_list', listId: round.id, item: '' }],
        ['รอบนี้ขายได้เท่าไร?', { do: 'round_sales', listId: round.id, query: '' }],
        ['ใครซื้อรอบนี้เยอะสุด?', { do: 'top_customers', from: '', to: '', item: '', query: round.name }]);
      list.push(Q.today, Q.waiting, Q.topCust);
      break;
    case 'products':
      if (round) {
        list.push(['📦 นำเข้าจากคลัง', function() { switchPanel('stock'); }]);
        list.push(['🖥 เปิดโหมด POS', function() { openPOSMode({ sheetId: round.id, name: round.name }); }]);
        list.push(['อะไรขายดีในรอบนี้?', { do: 'top_products', from: '', to: '', query: round.name }],
          ['รอบนี้ต้องสั่งอะไรบ้าง?', { do: 'buy_list', listId: round.id, item: '' }]);
      }
      list.push(Q.topProd, Q.low);
      break;
    case 'stock':
      list.push(['＋ เพิ่มสินค้า', openCreateStockModal], ['📋 เพิ่มหลาย', openBulkStockModal], Q.low,
        ['🗑 ลบที่เลือก', whDeleteSelected]);
      break;
    case 'restock':
      list.push(Q.low, Q.topProd, Q.waiting);
      break;
    case 'status': case 'slips':
      list.push(Q.waiting, Q.today, Q.week);
      break;
    case 'history':
      list.push(['📥 นำเข้าจากชีต', openImportStatusSheet], ['📤 อัปเดตชีต', openSheetsSync], ['🔄 สถานะเว็บจากชีต', openStatusFromSheet]);
      break;
    case 'po':
      list.push(['＋ เพิ่มรายการ', function() { openPoForm(null); }], Q.low, Q.topProd);
      break;
    case 'tags':
      list.push(['＋ เพิ่มคำ', function() { openTagTermModal(null); }], Q.topProd);
      break;
    case 'team':
      list.push(['＋ เพิ่มทีมงาน', openTeamAdd]);
      break;
  }
  // Top up with general questions so there are always a few
  list.push(Q.today, Q.topCust, Q.topProd, Q.week, Q.waiting, Q.low);
  var seen = {};
  return list.filter(function(x) {
    if (!x || seen[x[0]] || x[0] === _fayeLastSug) return false;
    return (seen[x[0]] = true);
  }).slice(0, 3);
}
function fayeSuggest() {
  var box = el('fayeSuggest'); if (!box || !window.FayeBrain) return;
  box.innerHTML = '';
  fayeSuggestions().forEach(function(s) {
    var shortcut = typeof s[1] === 'function';
    var b = makeBtn('faye-sug' + (shortcut ? ' act' : ''), '', function() {
      _fayeLastSug = s[0]; _fayeAsked = s[0];
      fayeYou(s[0]);
      if (!shortcut) return fayeRun(s[1]);
      // A screen's own button: say so, close the panel so the form isn't hidden, then open it
      fayeSays('จัดให้ครับ');
      fayeHelp.open = false;
      setTimeout(s[1], 120);
    });
    b.type = 'button'; b.textContent = s[0]; b.title = s[0];
    box.appendChild(b);
  });
}
function fayeWaiting() {
  var r = document.createElement('p'); r.className = 'faye-reply wait'; r.textContent = '…';
  _fayePending = fayeLogAdd(r);
}
function fayeChat(you, reply) { if (you) fayeYou(you); return fayeSays(reply); }
function fayeGreet() {
  var unread = fayeUnread();
  var hi = FAYE_SET.greeting || (window.FayeVoice ? FayeVoice.line('greet', FayeVoice.part(new Date().getHours())) : fayeGreeting() + ' ให้ผมช่วยอะไรดีครับ?');
  fayeSays(hi + (unread ? '\nมีเรื่องใหม่ ' + unread + ' เรื่องนะ ดูที่ ☰ เมนู → มีอะไรใหม่' : ''));
}
el('fayeClear').addEventListener('click', function() {
  el('fayeLog').innerHTML = ''; _fayePending = null; fayeStore('fayeMemo', null); fayeGreet();
  el('fayeAskInput').focus();
});

// ── Ask Faye: a type box. Simple commands are matched in the page; anything else
// goes to the faye-chat function (Gemini), which only picks ONE action from a fixed
// list. The page then looks the data up itself (js/faye-brain.js), so the AI never
// sees shop data. This version only reads and opens screens — it changes nothing. ──
var _fayeAsked = '', _fayeOrders = null, _fayeOrdersAt = 0, _fayeKeep = false;
// Faye answers in his panel; acts: [[label, fn], …] become buttons under the answer
function fayeTell(text, acts) {
  if (!fayeHelp.open) fayeHelp.open = true;
  fayeSays(text, acts);
}
// ponytail: all orders are re-read at most once a minute per question; a server-side lookup if the shop outgrows it
function fayeOrders(cb) {
  if (_fayeOrders && Date.now() - _fayeOrdersAt < 60000) return cb(_fayeOrders);
  var bad = function() { fayeTell('โหลดคำสั่งซื้อไม่สำเร็จ ลองใหม่อีกครั้งนะครับ'); };
  google.script.run.withSuccessHandler(function(r) {
    var res = {}; try { res = JSON.parse(r); } catch (e) {}
    if (res.status !== 'Success') return bad();
    _fayeOrders = res.orders || []; _fayeOrdersAt = Date.now(); cb(_fayeOrders);
  }).withFailureHandler(bad).adminGetAllOrders();
}
function fayePanels() {
  return Array.prototype.map.call(document.querySelectorAll('.nav-item[data-panel]'), function(n) {
    return { id: n.getAttribute('data-panel'), label: n.textContent.trim() };
  });
}
function fayeFindOrders(q) { el('fayeFindInput').value = q; el('fayeFind').requestSubmit(); }
function fayeDay(d) { return new Date(d + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }); }
// "17 พ.ย.", "1 – 18 พ.ย.", or "ทั้งหมด" when no dates were given
function fayePeriod(from, to) {
  var ok = /^\d{4}-\d{2}-\d{2}$/;
  if (!ok.test(from || '')) return 'ทั้งหมด';
  if (!ok.test(to || '') || to === from) return fayeDay(from);
  return fayeDay(from) + ' – ' + fayeDay(to);
}
function fayeDates(a) { var ok = /^\d{4}-\d{2}-\d{2}$/; return { from: ok.test(a.from || '') ? a.from : '', to: ok.test(a.to || '') ? a.to : (ok.test(a.from || '') ? a.from : '') }; }
// A short answer that also shows as his speech bubble (the panel may close on the way)
function fayeNote(text, ms, anim) { fayeSays(text); fayeSay(text, ms, anim); }
// What the AI remembers between questions (also after a reload): each question with the
// action Faye took and his own short line. His answers with shop data are never included.
function fayeMemo() {
  if (Date.now() - Number(fayeStore('fayeChatAt') || 0) > FAYE_FORGET_MS) return []; // a tab left open for hours
  try { return JSON.parse(fayeStore('fayeMemo') || '[]'); } catch (e) { return []; } }
function fayeRemember(q, a) {
  if (!q) return;
  var m = fayeMemo();
  if (m.length && m[m.length - 1].q === q && m[m.length - 1].do === a.do) return; // a button under the same answer
  m.push({ q: String(q).slice(0, 200), do: String(a.do || ''), say: String(a.say || '').slice(0, 200),
    about: String(a.customer || a.item || a.query || a.panel || (a.from ? a.from + (a.to && a.to !== a.from ? '..' + a.to : '') : '')).slice(0, 80) });
  fayeStore('fayeMemo', JSON.stringify(m.slice(-8)));
}
function fayeRun(a) {
  var B = window.FayeBrain;
  fayeRemember(_fayeAsked, a);
  if (a.do === 'goto' && VALID_PANELS.indexOf(a.panel) !== -1) {
    switchPanel(a.panel); fayeNote(a.say || 'มาแล้วครับ', 5000, 'yes');
  } else if (a.do === 'find_orders' && (a.query || a.customer)) {
    fayeFindOrders(a.query || a.customer); fayeNote(a.say || 'ค้นให้แล้วครับ', 5000, 'yes');
  } else if (a.do === 'ship_status' && a.customer) {
    fayeOrders(function(orders) {
      var c = B.customer(orders, a.customer);
      if (!c.names.length) return fayeDo('shrug'), fayeTell('ไม่เจอลูกค้าชื่อ “' + a.customer + '” ในคำสั่งซื้อครับ');
      if (!c.rows.length) {
        return fayeTell('เจอ ' + c.names.length + ' คนที่ชื่อคล้ายกัน หมายถึงคนไหนครับ?', c.names.slice(0, 6).map(function(n) {
          return [n, function() { fayeRun({ do: 'ship_status', customer: n }); }];
        }));
      }
      var live = c.rows.filter(function(o) { return o.status !== 'ยกเลิก'; });
      var sent = live.filter(function(o) { return o.shippedAt; }).length;
      // What is still on the way first, then the newest shipped
      var rows = live.slice().sort(function(x, y) { return (x.shippedAt ? 1 : 0) - (y.shippedAt ? 1 : 0) || String(y.shippedAt || y.timestamp).localeCompare(String(x.shippedAt || x.timestamp)); });
      var lines = rows.slice(0, 8).map(function(o) {
        return '• ' + o.product + ' ×' + o.qty + ' — ' + B.stage(o) + (o.tracking ? ' (' + o.tracking + ')' : '');
      });
      if (rows.length > 8) lines.push('…และอีก ' + (rows.length - 8) + ' รายการ');
      fayeTell(c.names[0] + ': ' + live.length + ' รายการ · จัดส่งแล้ว ' + sent + ' · ยังไม่ส่ง ' + (live.length - sent) + '\n' + lines.join('\n'),
        [['เปิดออเดอร์ของ ' + c.names[0], function() { fayeFindOrders(c.names[0]); }]]);
    });
  } else if (a.do === 'sales') {
    var today = B.day(new Date().toISOString()), ok = /^\d{4}-\d{2}-\d{2}$/;
    var from = ok.test(a.from) ? a.from : today, to = ok.test(a.to) ? a.to : from;
    if (from > to) { var sw = from; from = to; to = sw; }
    fayeOrders(function(orders) {
      var s = B.sales(orders, from, to);
      var row = function(name, g) { return name + ': ' + g.lines + ' รายการ ' + g.qty + ' ชิ้น ' + baht(g.baht); };
      fayeTell('ยอดขาย ' + fayeDay(from) + (to !== from ? ' – ' + fayeDay(to) : '') + '\n' +
        row('หน้าเว็บ', s.web) + '\n' + row('หน้าร้าน (POS)', s.pos) + '\nรวม ' + baht(s.web.baht + s.pos.baht) +
        (s.noPrice ? '\n(ไม่นับ ' + s.noPrice + ' รายการที่ไม่มีราคา)' : '') +
        fayeQuip(s.web.baht + s.pos.baht > 0 ? 'salesUp' : 'salesZero'));
      fayeDo(s.web.baht + s.pos.baht > 0 ? 'countMoney' : 'sad');
    });
  } else if (a.do === 'buy_list') {
    // What to buy for a round — the numbers of "สรุปตามสินค้า" on the orders page
    var here = selectedSheetId && selectedSheetId !== 'ALL' ? selectedSheetId : '';
    var q = B.roundWords(a.item || a.query || '');
    var pick = a.listId || (q ? '' : here);
    if (!q && !pick) return fayeTell('รอบไหนครับ? พิมพ์ชื่อรอบมาได้เลย เช่น “Shutline ต้องสั่งอะไรบ้าง”');
    fayeOrders(function(orders) {
      var r = B.buyList(orders, q, pick);
      if (r.rounds.length > 1) {
        return fayeTell('เจอ ' + r.rounds.length + ' รอบที่ชื่อตรงกัน หมายถึงรอบไหนครับ?', r.rounds.slice(0, 8).map(function(x) {
          return [x.name, function() { fayeRun({ do: 'buy_list', listId: x.listId, item: x.name }); }];
        }));
      }
      if (!r.items.length && !r.gifts.length) return fayeDo('shrug'), fayeTell('ไม่เจอออเดอร์ของ “' + (q || selectedSheetName) + '” ครับ');
      var round = r.rounds[0];
      // "Shutline X Mercury Nov26 MD - ตุ๊กตาคู่" → "ตุ๊กตาคู่" when the round's name is already in the title
      var short = function(n) {
        n = n.replace(/^ของแถม\s*:\s*/, ''); // already under the "ของแถม" heading
        if (!round || n.toLowerCase().indexOf(round.name.toLowerCase()) !== 0) return n;
        return n.slice(round.name.length).replace(/^[\s\-–:]+/, '') || n;
      };
      var line = function(g) {
        return '• ' + short(g.name) + ': ' + g.qty + ' ชิ้น' +
          (g.variants.length ? ' (' + g.variants.map(function(v) { return v.name + ' ' + v.qty; }).join(' · ') + ')' : '');
      };
      var text = (round ? 'รอบ ' + round.name : 'สินค้าที่มีคำว่า “' + q + '” ทุกรอบ') + '\n' +
        'ต้องสั่ง ' + r.items.length + ' สินค้า · รวม ' + r.qty + ' ชิ้น\n' + r.items.map(line).join('\n');
      if (r.gifts.length) text += '\n\nของแถม ' + r.giftQty + ' ชิ้น\n' + r.gifts.map(line).join('\n');
      if (r.cancelled) text += '\n\n(ไม่นับ ' + r.cancelled + ' รายการที่ยกเลิก)';
      text += fayeQuip('buyList');
      fayeTell(text, round && round.listId ? [['เปิดสรุปตามสินค้าของรอบนี้', function() {
        selectedSheetId = round.listId; selectedSheetName = round.name; _ordView = 'items'; switchPanel('orders');
      }]] : []);
    });
  } else if (a.do === 'top_customers') {
    // Who bought the most (or who bought one product, most pieces first)
    var tcd = fayeDates(a);
    fayeOrders(function(orders) {
      var r = B.topCustomers(orders, { from: tcd.from, to: tcd.to, item: a.item || '', round: a.query || '' });
      var what = (a.item ? 'ใครซื้อ “' + a.item + '”' : 'ลูกค้าที่ซื้อเยอะสุด') + (a.query ? ' · รอบ ' + a.query : '') + ' (' + fayePeriod(tcd.from, tcd.to) + ')';
      if (!r.rows.length) return fayeTell(what + '\nยังไม่มีใครซื้อเลยครับ');
      var lines = r.rows.slice(0, 10).map(function(c, i) {
        return (i + 1) + '. ' + c.name + ' — ' + (r.byQty ? c.qty + ' ชิ้น (' + baht(c.baht) + ')' : baht(c.baht) + ' (' + c.qty + ' ชิ้น)');
      });
      if (r.rows.length > 10) lines.push('…และอีก ' + (r.rows.length - 10) + ' คน');
      fayeTell(what + '\n' + lines.join('\n') + '\nรวม ' + r.rows.length + ' คน · ' + baht(r.baht) + ' · ' + r.qty + ' ชิ้น' + fayeQuip('salesUp'),
        [['ดูออเดอร์ของ ' + r.rows[0].name, function() { fayeFindOrders(r.rows[0].name); }]]);
    });
  } else if (a.do === 'top_products') {
    var tpd = fayeDates(a);
    fayeOrders(function(orders) {
      var list = B.topProducts(orders, { from: tpd.from, to: tpd.to, round: a.query || '' });
      var what = 'สินค้าขายดี' + (a.query ? ' · รอบ ' + a.query : '') + ' (' + fayePeriod(tpd.from, tpd.to) + ')';
      if (!list.length) return fayeTell(what + '\nยังไม่มีการขายในช่วงนี้ครับ' + fayeQuip('salesZero'));
      var shown = list.slice(0, 10), count = {};
      shown.forEach(function(x) { count[x.short] = (count[x.short] || 0) + 1; });
      fayeTell(what + '\n' + shown.map(function(x, i) {
        return (i + 1) + '. ' + (count[x.short] > 1 ? x.name : x.short) + ' — ' + x.qty + ' ชิ้น · ' + x.buyers + ' คน';
      }).join('\n') + (list.length > 10 ? '\n…และอีก ' + (list.length - 10) + ' รายการ' : '') + fayeQuip('salesUp'));
    });
  } else if (a.do === 'customer_total' && a.customer) {
    fayeOrders(function(orders) {
      var c = B.customerTotal(orders, a.customer);
      if (!c.names.length) return fayeTell('ไม่เจอลูกค้าชื่อ “' + a.customer + '” ในคำสั่งซื้อครับ');
      if (c.names.length > 1) {
        return fayeTell('เจอ ' + c.names.length + ' คนที่ชื่อคล้ายกัน หมายถึงคนไหนครับ?', c.names.slice(0, 6).map(function(n) {
          return [n, function() { fayeRun({ do: 'customer_total', customer: n }); }];
        }));
      }
      var who = c.names[0];
      fayeTell(who + ' ซื้อไปทั้งหมด ' + baht(c.baht) + '\n' + c.qty + ' ชิ้น · ' + c.lines + ' รายการ · ' + c.rounds + ' รอบ' +
        (c.first ? '\nสั่งครั้งแรก ' + fayeDay(c.first) + (c.last !== c.first ? ' · ล่าสุด ' + fayeDay(c.last) : '') : '') +
        (c.top.length ? '\nซื้อบ่อย: ' + c.top.map(function(t) { return t.name + ' ×' + t.qty; }).join(', ') : '') +
        (c.cancelled ? '\n(ไม่นับ ' + c.cancelled + ' รายการที่ยกเลิก)' : ''),
        [['ดูออเดอร์ของ ' + who, function() { fayeFindOrders(who); }], ['ของถึงไหนแล้ว', function() { fayeRun({ do: 'ship_status', customer: who }); }]]);
    });
  } else if (a.do === 'round_sales') {
    var here2 = selectedSheetId && selectedSheetId !== 'ALL' ? selectedSheetId : '';
    var rq = B.roundWords(a.query || a.item || ''), rpick = a.listId || (rq ? '' : here2), rsd = fayeDates(a);
    if (!rq && !rpick) return fayeTell('รอบไหนครับ? พิมพ์ชื่อรอบมาได้เลย เช่น “รอบ Shutline ขายได้เท่าไร”');
    fayeOrders(function(orders) {
      var r = B.roundSales(orders, rq, rpick, rsd.from, rsd.to);
      if (r.rounds.length > 1) {
        return fayeTell('เจอ ' + r.rounds.length + ' รอบที่ชื่อตรงกัน หมายถึงรอบไหนครับ?', r.rounds.slice(0, 8).map(function(x) {
          return [x.name, function() { fayeRun({ do: 'round_sales', listId: x.listId, query: x.name, from: rsd.from, to: rsd.to }); }];
        }));
      }
      if (!r.rounds.length) return fayeTell('ไม่เจอรอบ “' + (rq || selectedSheetName) + '” ครับ');
      var round = r.rounds[0];
      fayeTell('รอบ ' + round.name + (rsd.from ? ' (' + fayePeriod(rsd.from, rsd.to) + ')' : '') + '\n' +
        'ยอดขาย ' + baht(r.baht) + ' · ' + r.qty + ' ชิ้น\n' +
        'ลูกค้า ' + r.customers + ' คน · รอส่ง ' + r.waiting + ' รายการ · ส่งแล้ว ' + r.shipped +
        (r.pos ? '\nหน้าร้าน (POS) ' + baht(r.pos) : '') +
        (r.cancelled ? '\n(ไม่นับ ' + r.cancelled + ' รายการที่ยกเลิก)' : '') + fayeQuip(r.baht > 0 ? 'salesUp' : 'salesZero'),
        round.listId ? [['ต้องสั่งอะไรบ้าง', function() { fayeRun({ do: 'buy_list', listId: round.listId, item: '' }); }],
          ['เปิดสรุปตามสินค้า', function() { selectedSheetId = round.listId; selectedSheetName = round.name; _ordView = 'items'; switchPanel('orders'); }]] : []);
    });
  } else if (a.do === 'sales_compare') {
    var scd = fayeDates(a), td = B.day(new Date().toISOString());
    if (!scd.from) scd = { from: B.shift(td, -6), to: td }; // no dates: the last 7 days against the 7 before
    fayeOrders(function(orders) {
      var c = B.salesCompare(orders, scd.from, scd.to);
      var trend = c.change === null ? (c.now ? 'ช่วงก่อนหน้ายังไม่มียอด' : 'ทั้งสองช่วงยังไม่มียอด')
        : c.change > 0 ? '▲ เพิ่มขึ้น ' + c.change + '%' : c.change < 0 ? '▼ ลดลง ' + Math.abs(c.change) + '%' : 'เท่าเดิม';
      fayeTell('ยอดขาย ' + fayePeriod(c.from, c.to) + ': ' + baht(c.now) + ' (' + c.nowQty + ' ชิ้น)\n' +
        'ช่วงก่อนหน้า ' + fayePeriod(c.prevFrom, c.prevTo) + ': ' + baht(c.before) + ' (' + c.beforeQty + ' ชิ้น)\n' + trend +
        fayeQuip(c.change !== null && c.change < 0 ? 'salesZero' : 'salesUp'));
    });
  } else if (a.do === 'waiting') {
    fayeOrders(function(orders) {
      var w = B.waiting(orders), n = w.reduce(function(t, g) { return t + g.lines; }, 0);
      fayeTell(n ? 'รอจัดส่ง ' + n + ' รายการ\n' + w.slice(0, 8).map(function(g) { return '• ' + g.round + ': ' + g.lines + ' รายการ (' + g.customers + ' คน)'; }).join('\n') +
        (w.length > 8 ? '\n…และอีก ' + (w.length - 8) + ' รอบ' : '') + fayeQuip('waitingMany') : 'ไม่มีออเดอร์รอจัดส่งครับ' + fayeQuip('waitingNone'));
    });
  } else if (a.do === 'low_stock' || a.do === 'stock_of' || a.do === 'add_stock') {
    if (a.do === 'add_stock' && !a.item) { // no item named: the same form as "+ เพิ่มสินค้า" on the stock page
      switchPanel('stock'); openCreateStockModal(); return fayeNote(a.say || 'เปิดฟอร์มเพิ่มสินค้าให้แล้วครับ', 5000, 'yes');
    }
    loadStock(function() {
      var line = function(r) { return '• ' + r.name + ': ' + (r.free === null ? 'ไม่จำกัด' : 'ในคลัง ' + r.shelf + (r.held ? ' · จอง ' + r.held + ' · ว่าง ' + r.free : '')); };
      if (a.do === 'low_stock') {
        var low = B.lowStock(stockCache);
        return fayeTell(low.length ? 'ใกล้หมด (ว่างไม่เกิน 3 ชิ้น) ' + low.length + ' รายการ\n' + low.slice(0, 10).map(line).join('\n') +
          (low.length > 10 ? '\n…และอีก ' + (low.length - 10) + ' รายการ' : '') + fayeQuip('lowSome') : 'ยังไม่มีชิ้นไหนใกล้หมดครับ' + fayeQuip('lowNone'),
          [['ไปคลังสินค้า', function() { switchPanel('stock'); }]]);
      }
      var rows = B.findItems(stockCache, a.item);
      if (!rows.length) {
        return fayeDo('shrug'), fayeTell('ไม่เจอ “' + a.item + '” ในคลังครับ', [['เพิ่มเป็นสินค้าใหม่', function() { fayeRun({ do: 'add_stock', item: '' }); }]]);
      }
      if (a.do === 'stock_of') {
        return fayeTell(rows.slice(0, 10).map(line).join('\n') + (rows.length > 10 ? '\n…และอีก ' + (rows.length - 10) + ' รายการ' : ''));
      }
      var open = function(r) {
        switchPanel('stock');
        openQuickRestock(r.parent, r.child);
        var q = el('qrAdd'); // the form only opens — saving is still the admin's own tap
        if (q && a.qty > 0) { q.value = a.qty; q.dispatchEvent(new Event('input')); }
        fayeNote('เปิดฟอร์มเพิ่มสต็อก ' + r.name + ' ให้แล้วครับ ตรวจแล้วกดบันทึกได้เลย', 6000, 'yes');
      };
      if (rows.length === 1) return open(rows[0]);
      fayeTell('เจอ ' + rows.length + ' รายการ จะเพิ่มชิ้นไหนครับ?', rows.slice(0, 8).map(function(r) { return [r.name, function() { open(r); }]; }));
    });
  } else {
    fayeTell(a.say || 'ผมยังทำเรื่องนี้ไม่ได้ครับ');
  }
}
el('fayeAsk').addEventListener('submit', function(e) {
  e.preventDefault();
  var inp = el('fayeAskInput'), text = inp.value.trim(); if (!text) return;
  inp.value = '';
  _fayeAsked = text; _fayeLastSug = '';
  fayeYou(text);
  var cmd = window.FayeBrain.local(text, fayePanels());
  if (cmd) return fayeRun(cmd);
  fayeWaiting();
  var history = fayeMemo();
  var tips = (FAYE_TIPS[currentPanel] || []).concat(FAYE_TIPS.common);
  google.script.run.withSuccessHandler(function(r) {
    var res = {}; try { res = JSON.parse(r); } catch (x) {}
    if (res.status !== 'Success') return fayeDo('oops'), fayeTell(res.message || 'ขอโทษครับ ตอนนี้หัวผมตื้อไปแป๊บ… ลองถามใหม่อีกทีนะ');
    fayeRun(res.action || {});
  }).withFailureHandler(function() { fayeDo('oops'); fayeTell('ขอโทษครับ ตอนนี้หัวผมตื้อไปแป๊บ… ลองถามใหม่อีกทีนะ'); })
    .adminFayeAsk(text, { panels: fayePanels(), tips: tips, history: history });
});
function fayeMenuLabel(id, text) { el(id).querySelector('.faye-lbl').textContent = fayeN(text); }
function fayeView(name) {
  name = name || 'main';
  fayeHelp.querySelectorAll('.faye-view').forEach(function(v) { v.hidden = v.getAttribute('data-view') !== name; });
  el('fayeBack').hidden = name === 'main';
  el('fayeWhere').textContent = name === 'main' ? '' : fayeN(FAYE_VIEWS[name]);
  if (name !== 'main') el('fayeMenu').open = true;
  var you = name === 'main' ? '' : fayeN(FAYE_VIEWS[name]);
  var unread = fayeUnread();
  if (name === 'main') {
    if (!el('fayeLog').children.length) fayeGreet();
    [el('fayeNewsCount'), el('fayeMenuCount')].forEach(function(cnt) { cnt.textContent = unread > 99 ? '99+' : unread; cnt.hidden = !unread; });
  } else if (name === 'news') {
    var news = el('fayeNews'); news.innerHTML = '';
    if (unread) {
      var seen = notifSeen();
      _notif.events.filter(function(e) { return notifNewer(e.at, seen); }).slice(0, 5).forEach(function(e) {
        var row = div('faye-news-item'); row.textContent = notifText(e);
        row.appendChild(div('faye-news-time', escapeHtml(timeAgo(e.at))));
        news.appendChild(row);
      });
    }
    var all = makeBtn('faye-menu-item', '', function() { fayeHelp.open = false; el('notifBtn').click(); });
    all.type = 'button';
    all.innerHTML = '<span class="faye-ico">' + uiIcon('clipboard') + '</span><span class="faye-lbl">ดูการแจ้งเตือนทั้งหมด</span><span class="faye-chev">›</span>';
    news.appendChild(all);
    fayeChat(you, unread ? 'นี่คือเรื่องใหม่ ' + unread + ' เรื่องครับ' : 'ยังไม่มีอะไรใหม่เลยครับ ถ้ามีออเดอร์หรือสลิปเข้ามาผมจะบอกนะ');
    if (unread) fayeDo('letter');
  } else if (name === 'find') {
    fayeChat(you, 'อยากหาใครครับ? พิมพ์ชื่อลูกค้า เบอร์ หรือชื่อสินค้า ผมจะเปิดคำสั่งซื้อทุกรอบแล้วค้นให้');
    setTimeout(function() { el('fayeFindInput').focus(); }, 30);
  } else if (name === 'go') {
    var go = el('fayeGo'); go.innerHTML = '';
    document.querySelectorAll('.nav-item[data-panel]').forEach(function(n) {
      var p = n.getAttribute('data-panel');
      if (p === currentPanel) return;
      var b = makeBtn('faye-go-btn', '', function() { fayeHelp.open = false; switchPanel(p); });
      b.type = 'button'; b.textContent = n.textContent.trim(); go.appendChild(b);
    });
    var shop = document.createElement('a'); shop.className = 'faye-go-btn'; shop.href = './'; shop.target = '_blank'; shop.rel = 'noopener';
    shop.innerHTML = uiIcon('bag') + ' เปิดหน้าร้าน'; go.appendChild(shop);
    fayeChat(you, 'อยากไปหน้าไหนครับ?');
  } else if (name === 'tips') {
    var tips = el('fayeTopics'); tips.innerHTML = '';
    (FAYE_TIPS[currentPanel] || []).concat(FAYE_TIPS.common).forEach(function(t) {
      var b = makeBtn('faye-menu-item', '', function() {
        tips.querySelectorAll('.on').forEach(function(x) { x.classList.remove('on'); });
        b.classList.add('on');
        fayeChat(t[0], t[1]); fayeDo('yes');
      });
      b.type = 'button';
      b.innerHTML = '<span class="faye-ico">' + uiIcon('help') + '</span><span class="faye-lbl"></span>';
      b.querySelector('.faye-lbl').textContent = t[0];
      tips.appendChild(b);
    });
    fayeChat(you, 'สงสัยเรื่องไหนในหน้านี้ เลือกถามได้เลยครับ');
  } else if (name === 'settings') {
    fayeMenuLabel('fayeMini', fayeBox.classList.contains('mini') ? 'ขยาย Faye' : 'ย่อ Faye');
    fayeChat(you, 'ปรับตัวผมได้ตรงนี้ครับ');
  }
}
fayeHelp.querySelectorAll('[data-open]').forEach(function(b) {
  b.addEventListener('click', function() { fayeView(b.getAttribute('data-open')); });
});
el('fayeBack').addEventListener('click', function() { fayeView('main'); fayeHelp.querySelector('[data-open]').focus(); });
// Opening the panel: the chat stays as it was; only the menu goes back to its first page
function fayeFill() {
  fayeView('main');
  fayeSuggest();
  setTimeout(function() { el('fayeLog').scrollTop = el('fayeLog').scrollHeight; }, 0);
}
// Badge on Faye: unread count (kept in step with the bell)
function fayeBadge() {
  var n = typeof notifUnread === 'function' && _notif && _notif.loaded ? notifUnread() : 0, b = el('fayeBadge');
  b.textContent = n > 9 ? '9+' : n; b.hidden = !n;
}

// Search: open all orders and type the words into that page's search box
el('fayeFind').addEventListener('submit', function(e) {
  e.preventDefault();
  var q = el('fayeFindInput').value.trim(); if (!q) return;
  fayeHelp.open = false;
  selectedSheetId = 'ALL'; selectedSheetName = 'รวมทุกรายการ';
  switchPanel('orders');
  var tries = 0;
  (function fill() {
    var inp = document.querySelector('#content .search-row input');
    if (inp && document.querySelector('#ordersDataTable')) { inp.value = q; filterOrderRows(q); inp.focus(); return; }
    if (++tries < 60) setTimeout(fill, 250);
  })();
});

fayeHelp.addEventListener('toggle', function() {
  if (!fayeHelp.open && faye && faye.talk) faye.talk(0);
  if (fayeHelp.open) { fayeBubbleHide(); fayeSide(); fayeFill(); }
  if (fayeHelp.open) fayeDo('hello');
});
el('fayePause').addEventListener('click', function() {
  fayePaused = !fayePaused;
  this.setAttribute('aria-pressed', String(fayePaused));
  fayeMenuLabel('fayePause', fayePaused ? 'เล่นแอนิเมชัน' : 'พักแอนิเมชัน');
  this.querySelector('.faye-ico').innerHTML = uiIcon(fayePaused ? 'play' : 'pause');
  fayeChat('', fayePaused ? 'โอเค ผมจะอยู่นิ่ง ๆ ครับ' : 'กลับมาขยับแล้วครับ!');
  if (faye) faye.pause(fayePaused);
});
el('fayeMini').addEventListener('click', function() {
  var mini = !fayeBox.classList.contains('mini');
  fayeBox.classList.toggle('mini', mini);
  fayeStore('fayeMini', mini ? '1' : null);
  fayeMenuLabel('fayeMini', mini ? 'ขยาย Faye' : 'ย่อ Faye');
  fayeChat('', mini ? 'ตัวเล็กลงแล้วครับ' : 'กลับมาตัวเท่าเดิมแล้วครับ');
  fayePlace();
});
el('fayeHome').addEventListener('click', function() {
  fayeStore('fayePos', null); fayePlace(); fayeDo('hello');
  fayeChat('', FAYE_BL ? 'กลับมาอยู่มุมซ้ายล่างแล้วครับ' : 'กลับมาอยู่มุมขวาล่างแล้วครับ');
});
// Tap outside closes his panel
document.addEventListener('pointerdown', function(e) { if (fayeHelp.open && !fayeBox.contains(e.target)) fayeHelp.open = false; });
if (fayeStore('fayeMini') === '1') fayeBox.classList.add('mini');
fayePlace();
// Phones: while the page scrolls Faye slides mostly off the edge (and lets taps through), so
// she never sits on the card you're about to tap; she comes back once scrolling stops
(function() {
  var box = el('content'), mq = window.matchMedia('(max-width: 850px)'), timer = null;
  if (!box) return;
  box.addEventListener('scroll', function() {
    if (!mq.matches || fayeHelp.open || fayeBox.classList.contains('held')) return;
    fayeBox.classList.add('tucked');
    clearTimeout(timer);
    timer = setTimeout(function() { fayeBox.classList.remove('tucked'); }, 1200);
  }, { passive: true });
})();

// Escape closes the active admin controls, then Faye's help.
document.addEventListener('keydown', function(e) {
  if (e.key !== 'Escape') return;
  if (document.getElementById('imageActionPicker')) closeImageActionPicker();
  else if (document.getElementById('modal').classList.contains('open')) closeModal();
  else if (sidebar.classList.contains('open')) toggleSidebar();
  else if (fayeHelp.open && !el('fayeBack').hidden) fayeView('main'); // Esc in a sub-menu: back one step
  else if (fayeHelp.open) {
    fayeHelp.open = false;
    fayeHelp.querySelector('summary').focus();
  }
});
// ── Hash routing — the URL mirrors the open panel (#/products, #/orders …)
// so a refresh keeps your place and the back button navigates panels ──
var VALID_PANELS = ['orderlists', 'orders', 'products', 'status', 'slips', 'restock', 'stock', 'history', 'po', 'tags', 'team', 'settings'];
function panelFromHash() {
  var h = (location.hash || '').replace(/^#\/?/, '');
  return VALID_PANELS.indexOf(h) !== -1 ? h : 'orderlists';
}
window.addEventListener('hashchange', function() {
  var p = panelFromHash();
  if (p !== currentPanel) switchPanel(p);
});

loadAllLists(function() { switchPanel(panelFromHash()); loadTagMatcher(); });

// ── HELPERS ──
var _toastTimer = null, _toastErrs = [];
// action (optional): { label, onClick } — adds a button and keeps the toast up longer
function toast(msg, type, action, fayeAnimation) {
  var el = document.getElementById('toast');
  el.textContent = msg; el.className = (type || 'success') + ' show';
  el.style.pointerEvents = action ? 'auto' : '';
  if (action) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'toast-act'; b.textContent = action.label;
    b.onclick = function() { el.classList.remove('show'); el.style.pointerEvents = ''; action.onClick(); };
    el.appendChild(b);
  }
  if (_toastTimer) clearTimeout(_toastTimer);
  _toastTimer = setTimeout(function() { el.classList.remove('show'); el.style.pointerEvents = ''; _toastTimer = null; }, action ? 7000 : 3500);
  // Errors: sad, dizzy from the third within 20 s. Success: mostly a nod, sometimes a high five.
  if (type === 'error') { var now = Date.now(); _toastErrs = _toastErrs.filter(function(t) { return now - t < 20000; }).concat(now); }
  if (typeof fayeDo === 'function') fayeDo(fayeAnimation || (type === 'error' ? (_toastErrs.length >= 3 ? 'dizzy' : 'sad') : Math.random() < .25 ? 'highFive' : 'yes'));
  // …and now and then a word of his own (not every time, or it gets old)
  if (typeof fayeLine === 'function' && !fayeHelp.open && document.getElementById('fayeBubble').hidden && !(faye && faye.asleep) &&
      Math.random() < (type === 'error' ? .6 : .3)) {
    setTimeout(function() { if (document.getElementById('fayeBubble').hidden) fayeSay(fayeLine('toast', type === 'error' ? 'error' : 'success'), 4000, false); }, 900);
  }
}

// ── Beep — runs in parent window where AudioContext is already unlocked ──
var _beepCtx = null;
window.playBeep = function() {
  try {
    if (!_beepCtx) _beepCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (_beepCtx.state === 'suspended') _beepCtx.resume();
    var t = _beepCtx.currentTime;

    // First tone — main beep (high sine, sharp attack, fast decay)
    var o1 = _beepCtx.createOscillator();
    var g1 = _beepCtx.createGain();
    o1.connect(g1); g1.connect(_beepCtx.destination);
    o1.type = 'sine';
    o1.frequency.value = 1720;
    g1.gain.setValueAtTime(0, t);
    g1.gain.linearRampToValueAtTime(0.6, t + 0.005);  // instant attack
    g1.gain.exponentialRampToValueAtTime(0.001, t + 0.12); // fast decay
    o1.start(t);
    o1.stop(t + 0.12);

    // Second tone — subtle harmonic to give it body
    var o2 = _beepCtx.createOscillator();
    var g2 = _beepCtx.createGain();
    o2.connect(g2); g2.connect(_beepCtx.destination);
    o2.type = 'sine';
    o2.frequency.value = 3440;  // 2x harmonic
    g2.gain.setValueAtTime(0, t);
    g2.gain.linearRampToValueAtTime(0.15, t + 0.005);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    o2.start(t);
    o2.stop(t + 0.08);
  } catch(e) {}
};
function fmt(n) { return new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB'}).format(Number(n)||0); }
// Compact price for dense cards: ฿120, ฿1,250.50 (no ".00")
function baht(n) { return '฿' + (Number(n)||0).toLocaleString('th-TH',{maximumFractionDigits:2}); }
function el(id) { return document.getElementById(id); }
function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
function setContent(html) { el('content').innerHTML = html; }
function setLoading() {
  var d = document.createElement('div');
  d.className = 'state-loading';
  var s2 = document.createElement('div'); s2.className = 'spinner'; d.appendChild(s2);
  d.appendChild(document.createTextNode(' กำลังโหลด...'));
  el('content').innerHTML = '';
  el('content').appendChild(d);
}
function setTopbar(title, sub, actionsHtml) {
  var tb = el('topbar'); if (tb) tb.classList.remove('topbar-compact'); // the stock page adds it back
  el('topbarTitle').textContent = title;
  el('topbarSub').textContent = sub || '';
  el('topbarActions').innerHTML = actionsHtml || '';
}

function makeOptionsField(fieldId, initialOptions) {
  // initialOptions: array or comma-string
  // Each option gets its own labeled row + barcode field
  // Parse "Name:barcode" or plain "Name" from initialOptions
  var opts = [];       // option display names
  var initBcs = [];    // initial barcodes per option

  var rawList = [];
  if (Array.isArray(initialOptions)) {
    rawList = initialOptions.filter(Boolean);
  } else if (typeof initialOptions === 'string' && initialOptions.trim()) {
    rawList = initialOptions.split(',').map(function(o){ return o.trim(); }).filter(Boolean);
  }
  rawList.forEach(function(raw) {
    var colonIdx = raw.indexOf(':');
    if (colonIdx !== -1) {
      opts.push(raw.substring(0, colonIdx).trim());
      initBcs.push(raw.substring(colonIdx + 1).trim());
    } else {
      opts.push(raw);
      initBcs.push('');
    }
  });

  var wrap = div('modal-field modal-full');
  wrap.style.margin = '0';

  var lbl = document.createElement('label');
  lbl.textContent = 'ตัวเลือกสินค้า (แต่ละตัวเลือกมีบาร์โค้ดของตัวเอง)';
  wrap.appendChild(lbl);

  // Hidden input that stores final "Name:barcode,..." string
  var hidden = document.createElement('input');
  hidden.type = 'hidden';
  hidden.id = fieldId;

  // Hidden input that stores per-option barcodes separated by |
  var hiddenBarcodes = document.createElement('input');
  hiddenBarcodes.type = 'hidden';
  hiddenBarcodes.id = fieldId + '_barcodes';
  hiddenBarcodes.value = initBcs.join('|');

  // Container for per-option rows
  var optRows = document.createElement('div');
  optRows.id = fieldId + '_rows';
  optRows.style.cssText = 'display:flex;flex-direction:column;gap:14px;margin-bottom:10px;';

  // Add new option row
  function addOptRow(optName, barcodeVal, idx) {
    var rowNum = idx + 1;
    var paddedNum = rowNum < 10 ? '0' + rowNum : String(rowNum);
    var rowDiv = document.createElement('div');
    rowDiv.style.cssText = [
      'background:var(--surface-2);border:1.5px solid var(--border);',
      'border-radius:var(--radius-md);padding:12px 14px;position:relative;'
    ].join('');
    rowDiv.setAttribute('data-opt-idx', idx);

    // Header row: chip label + delete btn
    var hdr = document.createElement('div');
    hdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;';
    var badge = document.createElement('span');
    badge.style.cssText = [
      'display:inline-flex;align-items:center;gap:6px;',
      'background:var(--primary-light,#ede9ff);color:var(--primary);',
      'border:1.5px solid var(--primary);border-radius:999px;',
      'padding:3px 12px;font-size:0.8rem;font-weight:700;'
    ].join('');
    badge.innerHTML = uiIcon('tag') + ' ตัวเลือก ' + paddedNum;

    var delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.innerHTML = '&times; ลบ';
    delBtn.style.cssText = [
      'padding:3px 10px;font-size:0.75rem;font-weight:600;font-family:var(--font);',
      'background:none;color:var(--error,#FF4757);',
      'border:1.5px solid var(--error,#FF4757);border-radius:999px;cursor:pointer;'
    ].join('');
    delBtn.onclick = function() {
      var i2 = parseInt(rowDiv.getAttribute('data-opt-idx'), 10);
      opts.splice(i2, 1);
      updateHidden();
      renderOptRows();
    };

    hdr.appendChild(badge); hdr.appendChild(delBtn);
    rowDiv.appendChild(hdr);

    // Name input — no per-option image here: shop products only store
    // "name:barcode" text, so an image picker would silently discard files.
    // (Per-option images live on warehouse items, which do persist them.)
    var nameRow = document.createElement('div');
    nameRow.style.cssText = 'margin-bottom:10px;';
    var nameCol = document.createElement('div'); nameCol.style.cssText = 'min-width:0;';
    var nameLabel = document.createElement('label');
    nameLabel.textContent = 'ชื่อตัวเลือก';
    nameLabel.style.cssText = 'font-size:0.78rem;font-weight:600;color:var(--text-2);display:block;margin-bottom:4px;';
    var nameInp = document.createElement('input');
    nameInp.type = 'text';
    nameInp.value = optName || '';
    nameInp.placeholder = 'เช่น สีแดง, Size M, Version A';
    nameInp.style.cssText = 'width:100%;';
    nameInp.oninput = function() {
      opts[parseInt(rowDiv.getAttribute('data-opt-idx'), 10)] = nameInp.value.trim();
      updateHidden();
    };
    nameCol.appendChild(nameLabel); nameCol.appendChild(nameInp);
    nameRow.appendChild(nameCol);
    rowDiv.appendChild(nameRow);

    // Barcode field for this option
    var bcFieldId = fieldId + '_bc_' + idx;
    var bcLabel = document.createElement('label');
    bcLabel.textContent = 'บาร์โค้ดตัวเลือก ' + paddedNum;
    bcLabel.style.cssText = 'font-size:0.78rem;font-weight:600;color:var(--text-2);display:block;margin-bottom:4px;';
    rowDiv.appendChild(bcLabel);

    var bcRow = document.createElement('div');
    bcRow.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap;';
    var bcInp = document.createElement('input');
    bcInp.type = 'text';
    bcInp.id = bcFieldId;
    bcInp.value = barcodeVal || '';
    bcInp.placeholder = 'บาร์โค้ดสำหรับตัวเลือกนี้';
    bcInp.style.cssText = 'flex:1;min-width:120px;font-family:monospace;';
    bcInp.oninput = function() { updateHidden(); };

    // Camera scan button
    var scanBtn2 = document.createElement('button');
    scanBtn2.type = 'button';
    scanBtn2.innerHTML = uiIcon('camera');
    scanBtn2.title = 'สแกนบาร์โค้ด';
    scanBtn2.style.cssText = [
      'padding:9px 11px;font-size:0.75rem;font-weight:600;font-family:var(--font);',
      'background:var(--primary-light);color:var(--primary);',
      'border:1.5px solid var(--primary);border-radius:var(--radius-sm);cursor:pointer;'
    ].join('');
    scanBtn2.onclick = (function(inp2) { return function() {
      var scanToken2 = 'opt_bc_' + bcFieldId + '_' + Date.now();
      var popup2 = window.open('', 'opt_barcode_' + bcFieldId, 'width=420,height=600,resizable=yes');
      if (!popup2) { toast('กรุณาอนุญาต Pop-up', 'error'); return; }
      scanBtn2.innerHTML = uiIcon('stop'); scanBtn2.disabled = true;
      function resetScan2() { scanBtn2.innerHTML = uiIcon('camera'); scanBtn2.disabled = false; }
      function applyResult2(bc) {
        bc = String(bc || '').trim(); if (!bc) return;
        inp2.value = bc; updateHidden();
        generateBarcode(bc, bcFieldId);
        toast('สแกนได้: ' + bc, 'success');
        resetScan2();
        try { if (popup2 && !popup2.closed) popup2.close(); } catch(e) {}
      }
      window.__barcodeResultBridge = function(token, bc) {
        if (token !== scanToken2) return;
        applyResult2(bc);
        delete window.__barcodeResultBridge;
      };
      var popHtml = makeScannerPopupHtml(scanToken2);
      popup2.document.open(); popup2.document.write(popHtml); popup2.document.close();
      function onMsg2(e) {
        var d = e.data || {};
        if ((d.token === scanToken2) && (d.barcode || d.value)) {
          window.removeEventListener('message', onMsg2);
          delete window.__barcodeResultBridge;
          applyResult2(d.barcode || d.value);
        }
      }
      window.addEventListener('message', onMsg2);
      var chkPop2 = setInterval(function() {
        try {
          if (popup2 && !popup2.closed && popup2.__barcodeResult) {
            var res2 = String(popup2.__barcodeResult || '').trim();
            if (res2) { clearInterval(chkPop2); window.removeEventListener('message', onMsg2); delete window.__barcodeResultBridge; applyResult2(res2); popup2.close(); return; }
          }
          if (!popup2 || popup2.closed) { clearInterval(chkPop2); window.removeEventListener('message', onMsg2); delete window.__barcodeResultBridge; resetScan2(); }
        } catch(e2) { clearInterval(chkPop2); resetScan2(); }
      }, 250);
    }; })(bcInp);

    // Random barcode button
    var randBtn = document.createElement('button');
    randBtn.type = 'button';
    randBtn.innerHTML = uiIcon('shuffle') + ' สุ่ม';
    randBtn.title = 'สร้างบาร์โค้ดสุ่ม';
    randBtn.style.cssText = [
      'padding:9px 11px;font-size:0.75rem;font-weight:600;font-family:var(--font);',
      'background:var(--surface);color:var(--text-2);',
      'border:1.5px solid var(--border);border-radius:var(--radius-sm);cursor:pointer;white-space:nowrap;'
    ].join('');
    randBtn.onclick = function() {
      // Find previous option barcode, increment from it; or generate fresh
      var myIdx = parseInt(rowDiv.getAttribute('data-opt-idx'), 10);
      var prevBc = '';
      if (myIdx > 0) {
        var prevInp3 = document.getElementById(fieldId + '_bc_' + (myIdx - 1));
        if (prevInp3 && prevInp3.value) prevBc = prevInp3.value;
      }
      var rand = prevBc ? nextBarcodeFromPrevious(prevBc) : generateRandomBarcode();
      bcInp.value = rand;
      updateHidden();
      generateBarcode(rand, bcFieldId);
    };

    // Auto-render barcode on input (no separate preview button)
    bcInp.addEventListener('input', function() {
      var v = bcInp.value.trim();
      if (v.length >= 4) {
        generateBarcode(v, bcFieldId);
        var bw = document.getElementById(bcFieldId + '_barcode');
        if (bw) bw.style.display = 'block';
      }
    });

    bcRow.appendChild(bcInp); bcRow.appendChild(scanBtn2); bcRow.appendChild(randBtn);
    rowDiv.appendChild(bcRow);

    // Barcode canvas — shows automatically when barcode typed/loaded
    var bcWrap = document.createElement('div');
    bcWrap.id = bcFieldId + '_barcode';
    bcWrap.className = 'bc-preview-wrap';
    bcWrap.style.display = barcodeVal ? 'block' : 'none';
    var bcCanvas = document.createElement('canvas');
    bcCanvas.id = bcFieldId + '_canvas';
    bcWrap.appendChild(bcCanvas);
    rowDiv.appendChild(bcWrap);

    if (barcodeVal) { setTimeout(function() { generateBarcode(barcodeVal, bcFieldId); }, 300); }

    return rowDiv;
  }

  function updateHidden() {
    // Collect per-option barcodes. Look inside optRows, not the document: on the
    // first render the rows aren't attached yet, and a document lookup found
    // nothing — which wiped every option barcode on save.
    var bcs = opts.map(function(_, i) {
      var inp2 = optRows.querySelector('[id="' + fieldId + '_bc_' + i + '"]');
      return inp2 ? inp2.value.trim() : '';
    });
    hiddenBarcodes.value = bcs.join('|');
    // Store as "Name:barcode" combined in hidden (this is what gets saved to sheet)
    hidden.value = opts.map(function(name, i) {
      var bc = bcs[i] || '';
      return bc ? (name + ':' + bc) : name;
    }).join(',');
  }

  function renderOptRows() {
    optRows.innerHTML = '';
    var currentBcs = (hiddenBarcodes.value || '').split('|');
    opts.forEach(function(opt, i) {
      var bc = currentBcs[i] !== undefined ? currentBcs[i] : (initBcs[i] || '');
      var row = addOptRow(opt, bc, i);
      optRows.appendChild(row);
    });
    updateHidden();
  }

  // Add new option button
  var addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.innerHTML = '&#x2B; เพิ่มตัวเลือกใหม่';
  addBtn.style.cssText = [
    'display:inline-flex;align-items:center;gap:6px;',
    'padding:9px 16px;font-size:0.8rem;font-weight:700;font-family:var(--font);',
    'background:var(--primary-light);color:var(--primary);',
    'border:1.5px solid var(--primary);border-radius:var(--radius-sm);cursor:pointer;',
    'width:100%;justify-content:center;'
  ].join('');
  addBtn.onclick = function() {
    opts.push('');
    renderOptRows();
  };

  wrap.appendChild(optRows);
  wrap.appendChild(addBtn);
  wrap.appendChild(hidden);
  wrap.appendChild(hiddenBarcodes);

  var hint = document.createElement('div');
  hint.style.cssText = 'font-size:0.73rem;color:var(--text-3);margin-top:6px;';
  hint.textContent = 'แต่ละตัวเลือกมีบาร์โค้ดแยกกัน • กด "สุ่ม" เพื่อสร้างบาร์โค้ดอัตโนมัติ';
  wrap.appendChild(hint);

  // Initial render
  renderOptRows();

  return wrap;
}

function generateRandomBarcode() {
  // 10 random digits + "00" suffix = 12 chars, ends in 00
  var num = '';
  for (var i = 0; i < 10; i++) num += Math.floor(Math.random() * 10);
  return num + '00';
}

function nextBarcodeFromPrevious(prevBarcode) {
  // Increment the numeric suffix of a barcode by 1, preserving pad width
  var s = String(prevBarcode || '').trim();
  if (!s) return generateRandomBarcode();
  var m = s.match(/^(.*?)(\d+)$/);
  if (!m) return s + '01';
  var base3 = m[1], num3 = parseInt(m[2], 10), padLen3 = m[2].length;
  return base3 + String(num3 + 1).padStart(padLen3, '0');
}

function autoFillOptionBarcodes(fieldId, baseId) {
  if (!baseId) return;
  var rows = document.querySelectorAll('#' + fieldId + '_rows > div[data-opt-idx]');
  for (var i = 0; i < rows.length; i++) {
    var bcInp = document.getElementById(fieldId + '_bc_' + i);
    if (bcInp && !bcInp.value.trim()) {
      if (i === 0) {
        // First option: baseId + "01"
        bcInp.value = baseId + '01';
      } else {
        // Subsequent: increment from previous
        var prevInp = document.getElementById(fieldId + '_bc_' + (i - 1));
        bcInp.value = prevInp ? nextBarcodeFromPrevious(prevInp.value) : baseId + String(i + 1).padStart(2, '0');
      }
    }
  }
}

/**
 * Now updateHidden() stores the combined "Name:barcode" format directly in the hidden input.
 * This function is kept for compatibility — the hidden input already has the right format.
 */
function packageOptionsWithBarcodes(optNames, optBarcodes) {
  // optNames already contains "Name:barcode,..." from updateHidden()
  // If it doesn't have barcodes (legacy), try to merge with optBarcodes
  if (!optBarcodes) return optNames || '';
  var names = (optNames || '').split(',').map(function(n){ return n.trim(); }).filter(Boolean);
  var bcs   = optBarcodes.split('|').map(function(b){ return b.trim(); });
  var hasBc = bcs.some(function(b){ return b; });
  if (!hasBc) return optNames || '';
  return names.map(function(n, i) {
    // If name already has colon (already packaged), return as-is
    if (n.indexOf(':') !== -1) return n;
    var bc = bcs[i] || '';
    return bc ? n + ':' + bc : n;
  }).join(',');
}

// ════════════════════════════════
// BARCODE FIELD (Scan + Generate)
// ════════════════════════════════
var _barcodeScanner = null;

function stopBarcodeScanner() {
  if (_barcodeScanner) {
    try { _barcodeScanner.stop(); } catch(e) {}
    _barcodeScanner = null;
  }
}

// Open the camera scanner popup and drop the result into `input`.
// onDone(value) runs after a successful scan.
function scanBarcodeInto(input, btn, onDone) {
  var tok = 'scan_' + Date.now();
  var pop = window.open('', 'barcode_scanner', 'width=420,height=600,resizable=yes');
  if (!pop) { toast('กรุณาอนุญาต Pop-up สำหรับหน้านี้แล้วลองใหม่', 'error'); return; }
  var label = btn.innerHTML; btn.innerHTML = uiIcon('stop'); btn.disabled = true;
  function reset() { btn.innerHTML = label; btn.disabled = false; }
  function apply(v) {
    v = String(v || '').trim(); reset(); if (!v) return;
    input.value = v; input.dispatchEvent(new Event('input', { bubbles: true }));
    toast('สแกนได้: ' + v, 'success');
    if (onDone) onDone(v);
  }
  window.__barcodeResultBridge = function(t, v) { if (t !== tok) return; delete window.__barcodeResultBridge; apply(v); try { pop.close(); } catch (e) {} };
  pop.document.open(); pop.document.write(makeScannerPopupHtml(tok)); pop.document.close();
  var ck = setInterval(function() {
    try {
      if (pop && !pop.closed && pop.__barcodeResult) { var v = pop.__barcodeResult; clearInterval(ck); delete window.__barcodeResultBridge; apply(v); pop.close(); return; }
      if (!pop || pop.closed) { clearInterval(ck); delete window.__barcodeResultBridge; reset(); }
    } catch (e) { clearInterval(ck); reset(); }
  }, 250);
}

// continuous: stay open and keep sending codes (bulk "scan in a row") until
// the user taps done; a code must leave the frame before it counts again
function makeScannerPopupHtml(scanToken, continuous) {
  return [
    '<!DOCTYPE html><html><head><meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>สแกนบาร์โค้ด</title>',
    // iPhone Safari has no BarcodeDetector, so html5-qrcode fell back to its weak JS
    // decoder; this adds one (zxing-cpp, WebAssembly) only where it's missing
    '<script src="https://cdn.jsdelivr.net/npm/barcode-detector@3.2.2/dist/iife/polyfill.js"><\/script>',
    '<script src="https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js"><\/script>',
    '<script src="' + new URL('js/barcode-scan.js?v=20261102a', location.href).href + '"><\/script>',
    '<style>',
    '*{box-sizing:border-box;margin:0;padding:0;}',
    'body{background:#000;display:flex;flex-direction:column;',
    /* dvh: the visible height, without the part behind the browser toolbars */
    'height:100vh;height:100dvh;font-family:sans-serif;color:#fff;overflow:hidden;}',
    '#reader{width:100%;flex:1;overflow:hidden;position:relative;}',
    '#reader video{width:100%!important;height:100%!important;object-fit:cover;}',
    '#reader canvas{display:none!important;}',
    '#reader__scan_region{border:none!important;box-shadow:none!important;}',
    '#reader__scan_region img{display:none!important;}',
    '#qr-shaded-region{display:none!important;}',
    /* same size as the qrbox below: only this box is decoded */
    '#reader::after{content:"";position:absolute;top:50%;left:50%;',
    'transform:translate(-50%,-50%);width:min(85vw,440px);height:min(42.5vw,220px);',
    'border:3px solid #00C896;border-radius:8px;',
    'box-shadow:0 0 0 9999px rgba(0,0,0,0.45);pointer-events:none;}',
    '.bottom{width:100%;padding:16px 20px 28px;display:flex;flex-direction:column;',
    'align-items:center;gap:10px;background:rgba(0,0,0,0.8);backdrop-filter:blur(8px);}',
    '#status{font-size:0.82rem;color:#aaa;text-align:center;line-height:1.5;}',
    '#result{font-size:0.95rem;font-weight:700;color:#00C896;text-align:center;',
    'word-break:break-all;min-height:18px;}',
    /* Continuous mode: the count of added codes and the done button, together at the top
       (Safari's toolbar can cover the bottom of the screen) */
    '#topbar{position:fixed;top:max(12px,env(safe-area-inset-top));left:12px;right:12px;z-index:10;display:flex;align-items:stretch;gap:10px;}',
    '#counter{flex:1;min-width:0;display:flex;align-items:center;gap:12px;padding:8px 14px;border-radius:16px;',
    'background:rgba(0,0,0,0.72);border:2px solid #00C896;pointer-events:none;}',
    '#counter .n{font-size:2.3rem;font-weight:800;line-height:1;color:#00C896;}',
    '#counter .txt{display:flex;flex-direction:column;min-width:0;}',
    '#counter .l{font-size:0.8rem;color:#ddd;}',
    '#counter .last{font-size:0.75rem;color:#aaa;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '#counter.bump{animation:bump 0.35s ease-out;}',
    '@keyframes bump{0%{transform:scale(1.06);background:rgba(0,200,150,0.55);}100%{transform:scale(1);}}',
    '#doneTop{flex-shrink:0;padding:0 18px;border:none;border-radius:16px;background:#00C896;color:#04221A;',
    'font-size:1rem;font-weight:800;cursor:pointer;}',
    '#cancelBtn{padding:11px 0;background:#FF4757;color:#fff;border:none;',
    'border-radius:10px;font-size:0.92rem;font-weight:600;cursor:pointer;width:100%;max-width:320px;}',
    '</style></head>',
    '<body style="display:flex;flex-direction:column;">',
    continuous ? '<div id="topbar"><div id="counter" aria-live="polite"><span class="n">0</span>' +
      '<span class="txt"><span class="l">เพิ่มแล้ว (รายการ)</span><span class="last">ยังไม่ได้สแกน</span></span></div>' +
      '<button id="doneTop" type="button">&#x2713; เสร็จสิ้น</button></div>' : '',
    '<div id="reader" style="flex:1;"></div>',
    '<div class="bottom">',
    '  <div id="status">กำลังเปิดกล้อง...</div>',
    '  <div id="result"></div>',
    // Continuous mode closes with the done button at the top
    continuous ? '' : '  <button id="cancelBtn">ยกเลิก</button>',
    '</div>',
    '<script>',
    'var scanner=null,hasScanned=false;',
    'var SCAN_TOKEN="' + scanToken + '";',
    'var CONTINUOUS=' + (continuous ? 'true' : 'false') + ',sentCount=0,lastSent="";',
    'function sendResult(text){',
    '  text=String(text||"").trim();',
    '  if(!text||hasScanned)return;',
    '  hasScanned=true;',
    '  try{if(window.opener&&window.opener.playBeep)window.opener.playBeep();}catch(e){}',
    '  document.getElementById("result").textContent="✓ "+text;',
    '  document.getElementById("status").textContent="สแกนสำเร็จ!";',
    '  window.__barcodeResult=text;',
    '  var sent=false;',
    '  try{if(window.opener&&window.opener.__barcodeResultBridge){',
    '    window.opener.__barcodeResultBridge(SCAN_TOKEN,text);sent=true;',
    '  }}catch(e){}',
    '  if(!sent){try{window.opener&&window.opener.postMessage(',
    '    {type:"BARCODE_SCANNED",token:SCAN_TOKEN,barcode:text,value:text},"*"',
    '  );}catch(e){}}',
    '  if(CONTINUOUS){',
    '    sentCount++;lastSent=text;',
    '    document.getElementById("status").textContent="สแกนแล้ว "+sentCount+" ครั้ง — สแกนชิ้นถัดไปได้เลย";',
    '    setTimeout(function(){hasScanned=false;},900);',
    '    return;',
    '  }',
    '  if(scanner){try{scanner.stop();}catch(e){}}',
    '  setTimeout(function(){window.close();},700);',
    '}',
    /* The page that opened the scanner reports each code: added (counted) or refused */
    'var addedCount=0;',
    'window.__scanResult=function(ok,msg){',
    '  var c=document.getElementById("counter");if(!c)return;var last=c.querySelector(".last");',
    '  if(ok){addedCount++;c.querySelector(".n").textContent=addedCount;last.textContent="ล่าสุด: "+msg;last.style.color="";}',
    '  else{last.textContent="✗ "+msg;last.style.color="#FF6B7A";}',
    '  c.classList.remove("bump");void c.offsetWidth;c.classList.add("bump");',
    '};',
    'var lastT="",streak=0;',
    /* iPhone Pro cameras can't focus closer than ~15 cm: too close = blurry bars */
    'var AIM="เล็งบาร์โค้ดให้อยู่ในกรอบ · ถ้าภาพเบลอ ถือห่างขึ้นอีกนิด (~15 ซม.)";',
    'function onCode(text){',
    '  text=String(text||"").trim();',
    '  if(!text||hasScanned)return;',
    '  if(text===lastT){streak++;}else{lastT=text;streak=1;if(text!==lastSent)lastSent="";}',
    '  if(streak<2||text===lastSent)return;',
    '  sendResult(text);',
    '}',
    /* Full camera resolution when a detector exists; the old scanner otherwise */
    'function startScanner(){',
    '  if(!window.FastScan||!FastScan.supported())return startOldScanner();',
    '  var stop=FastScan.start(document.getElementById("reader"),{',
    '    box:function(w,h){var bw=Math.min(Math.floor(window.innerWidth*0.85),440);return{width:bw,height:Math.min(Math.floor(window.innerWidth*0.425),220)};},',
    '    onRead:onCode,',
    '    onReady:function(){document.getElementById("status").textContent=AIM;},',
    '    onCameraError:function(){document.getElementById("status").textContent="เปิดกล้องไม่ได้: กรุณาอนุญาตการใช้กล้อง";},',
    '    onBroken:startOldScanner',
    '  });',
    '  scanner={stop:stop};',
    '}',
    'function startOldScanner(){',
    '  scanner=new Html5Qrcode("reader");',
    '  scanner.start(',
    '    {facingMode:"environment"},',
    '    {fps:15,disableFlip:true,',
    '     qrbox:function(w,h){var bw=Math.min(Math.floor(w*0.85),440);return{width:bw,height:Math.min(Math.floor(bw/2),Math.floor(h*0.6))};},',
    '     experimentalFeatures:{useBarCodeDetectorIfSupported:true},',
    /* 1080p: thin bars stay sharp even when the phone is held further away */
    '     videoConstraints:{facingMode:"environment",width:{ideal:1920},height:{ideal:1080}},',
    '     formatsToSupport:[',
    '       Html5QrcodeSupportedFormats.EAN_13,',
    '       Html5QrcodeSupportedFormats.EAN_8,',
    '       Html5QrcodeSupportedFormats.CODE_128,',
    '       Html5QrcodeSupportedFormats.CODE_39,',
    '       Html5QrcodeSupportedFormats.UPC_A,',
    '       Html5QrcodeSupportedFormats.UPC_E,',
    '       Html5QrcodeSupportedFormats.QR_CODE',
    '     ]},',
    /* accept only after two identical consecutive reads — a misread
       almost never produces the same wrong value twice */
    '    onCode,',
    '    function(){if(!hasScanned)document.getElementById("status").textContent=AIM;}',
    '  ).then(function(){',
    '    document.getElementById("status").textContent=AIM;',
    '  }).catch(function(e){',
    '    document.getElementById("status").textContent="เปิดกล้องไม่ได้: กรุณาอนุญาตการใช้กล้อง";',
    '  });',
    '}',
    'function closeScanner(){',
    '  if(scanner){try{scanner.stop();}catch(e){}}',
    '  window.close();',
    '}',
    '["cancelBtn","doneTop"].forEach(function(id){var b=document.getElementById(id);if(b)b.onclick=closeScanner;});',
    'window.addEventListener("load",function(){startScanner();});',
    '<\/script></body></html>'
  ].join('');
}

function generateBarcode(value, fieldId) {
  var barcodeWrap = el(fieldId + '_barcode');
  var canvas = el(fieldId + '_canvas');
  if (!barcodeWrap || !canvas) return;

  function doGenerate() {
    try {
      JsBarcode(canvas, value, {
        format: 'CODE128',   // CODE128 accepts any alphanumeric string
        width: 2,
        height: 80,
        displayValue: true,
        fontSize: 14,
        margin: 10,
        background: '#ffffff',
        lineColor: '#1A1D3A'
      });

      // Show the barcode as a real <img> — canvases can't be long-press
      // saved on mobile — plus an explicit download button.
      var dataUrl = canvas.toDataURL('image/png');
      canvas.style.display = 'none';

      var img = barcodeWrap.querySelector('.bc-img');
      if (!img) {
        img = document.createElement('img');
        img.className = 'bc-img';
        img.alt = 'barcode';
        img.style.cssText = 'max-width:100%;display:block;margin:0 auto;';
        canvas.parentNode.insertBefore(img, canvas);
      }
      img.src = dataUrl;

      var dlBtn = barcodeWrap.querySelector('.bc-dl-btn');
      if (!dlBtn) {
        dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'bc-dl-btn';
        dlBtn.innerHTML = uiIcon('download') + ' บันทึกรูปบาร์โค้ด';
        dlBtn.style.cssText = 'display:block;margin:8px auto 0;padding:6px 16px;font-size:0.75rem;font-weight:700;font-family:var(--font);background:var(--surface);color:var(--text-2);border:1.5px solid var(--border-strong);border-radius:999px;cursor:pointer;';
        barcodeWrap.appendChild(dlBtn);
      }
      dlBtn.onclick = function(e) {
        e.preventDefault(); e.stopPropagation();
        var a = document.createElement('a');
        a.href = img.src;
        a.download = 'barcode_' + String(value).replace(/[^a-zA-Z0-9_-]/g, '_') + '.png';
        document.body.appendChild(a); a.click(); a.remove();
      };

      barcodeWrap.style.display = 'block';
    } catch(e) {
      toast('ไม่สามารถสร้างบาร์โค้ดได้: ตรวจสอบ ID อีกครั้ง', 'error');
    }
  }

  if (!window.JsBarcode) {
    var script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js';
    script.onload = doGenerate;
    document.head.appendChild(script);
  } else {
    doGenerate();
  }
}

function openModal(title, bodyHtml, saveFn, saveLabel) {
  el('modalTitle').innerHTML = title;

  if (bodyHtml) {
    el('modalBody').innerHTML = bodyHtml;
  }

  // Always reset the save button — a previous flow that disabled it
  // must never leave the next modal stuck unsaveable
  el('modalSave').textContent = saveLabel || 'บันทึก';
  el('modalSave').className = 'btn btn-primary';
  el('modalSave').disabled = false;
  el('modalSave').hidden = !saveFn; // view-only windows close with ยกเลิก
  el('modalSaveNext').hidden = true; // opt-in per modal
  el('modalSaveNext').disabled = false;
  modalSaveFn = saveFn;
  el('modal').classList.add('open');
}
function closeModal() {
  stockFormRemember();
  el('modal').classList.remove('open');
  modalSaveFn = null;
  pendingImg = {};
}

function switchPanel(panel) {
  currentPanel = panel;
  fayeHelp.open = false; // Faye stays on every screen; his panel closes on the way
  // Keep the URL in sync; replace on first load so back exits cleanly
  if (location.hash !== '#/' + panel) {
    if (!location.hash) history.replaceState(null, '', '#/' + panel);
    else location.hash = '#/' + panel;
  }
  var items = document.querySelectorAll('.nav-item[data-panel]');
  for (var i = 0; i < items.length; i++) {
    items[i].className = items[i].getAttribute('data-panel') === panel ? 'nav-item active' : 'nav-item';
  }
  if (panel === 'orderlists') renderOrderLists();
  else if (panel === 'orders')     renderOrdersPanel();
  else if (panel === 'slips')      renderSlipsPanel();
  else if (panel === 'status')     renderStatusPanel();
  else if (panel === 'products')   renderProductsPanel();
  else if (panel === 'restock')    renderRestockPanel();
  else if (panel === 'stock')      renderStockPanel();
  else if (panel === 'history')    renderHistoryPanel();
  else if (panel === 'po')         renderPoPanel();
  else if (panel === 'tags')       renderTagsPanel();
  else if (panel === 'team')       renderTeamPanel();
  else if (panel === 'settings')   renderSettingsPanel();
}
function loadAllLists(cb) {
  google.script.run.withSuccessHandler(function(r) {
    try { var res = JSON.parse(r); if (res.status === 'Success') allLists = res.rows || []; } catch(e) {}
    if (cb) cb();
  }).adminGetOrderLists();
}

// ── BUILD HELPERS — avoid quotes inside strings ──
function div(cls, content) {
  var d = document.createElement('div');
  if (cls) d.className = cls;
  if (content) d.innerHTML = content;
  return d;
}
// Top-bar button that can fold to just its icon; `order` 1 folds first
function tbBtn(cls, icon, label, order, onclick) {
  var b = makeBtn(cls + ' tb-btn', '<span class="tb-ic" aria-hidden="true">' + icon + '</span><span class="tb-lb">' + label + '</span>', onclick);
  b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
  b.dataset.shrink = order;
  return b;
}
// Show full labels, then fold buttons to icons one at a time until the bar fits
function fitTopbar() {
  var bar = el('topbarActions'); if (!bar) return;
  var btns = Array.prototype.slice.call(bar.querySelectorAll('.tb-btn[data-shrink]'));
  btns.forEach(function(b) { b.classList.remove('tb-icon'); });
  if (!btns.length) return;
  btns.sort(function(a, b) { return a.dataset.shrink - b.dataset.shrink; });
  function over() { return bar.scrollWidth > bar.clientWidth + 1; }
  for (var i = 0; i < btns.length && over(); i++) btns[i].classList.add('tb-icon');
}
(function() {
  var bar = el('topbarActions'); if (!bar) return;
  var raf = 0;
  function later() { cancelAnimationFrame(raf); raf = requestAnimationFrame(fitTopbar); }
  if (window.ResizeObserver) new ResizeObserver(later).observe(bar.parentElement);
  window.addEventListener('resize', later);
  new MutationObserver(later).observe(bar, { childList: true });
})();

function makeBtn(cls, label, onclick) {
  var b = document.createElement('button');
  b.className = cls; b.innerHTML = label;
  if (onclick) b.onclick = onclick;
  return b;
}
// In-page yes/no box, resolving true/false. Used instead of the browser's confirm(),
// which some embedded browsers block (it answers "no" at once, so buttons silently did nothing)
function askConfirm(msg, okLabel) {
  return new Promise(function(resolve) {
    var ov = div('ask-overlay'); ov.setAttribute('role', 'alertdialog'); ov.setAttribute('aria-modal', 'true');
    var box = div('ask-box');
    var p = div('ask-msg'); p.textContent = msg; box.appendChild(p);
    var row = div('ask-actions');
    function done(v) { document.removeEventListener('keydown', key, true); ov.remove(); resolve(v); }
    function key(e) { if (e.key === 'Escape') { e.stopPropagation(); done(false); } }
    var no = makeBtn('btn btn-ghost', 'ยกเลิก', function() { done(false); }); no.type = 'button';
    var yes = makeBtn('btn btn-primary', escapeHtml(okLabel || 'ยืนยัน'), function() { done(true); }); yes.type = 'button';
    row.appendChild(no); row.appendChild(yes); box.appendChild(row); ov.appendChild(box);
    ov.onclick = function(e) { if (e.target === ov) done(false); };
    document.addEventListener('keydown', key, true);
    document.body.appendChild(ov); yes.focus();
  });
}
function makeSpinner() {
  var w = document.createElement('div'); w.className = 'state-loading';
  var s = document.createElement('div'); s.className = 'spinner';
  w.appendChild(s); w.appendChild(document.createTextNode(' กำลังโหลด...'));
  return w;
}

function makeStat(label, value, cls) {
  var chip = div('stat-chip');
  var lbl = div('stat-chip-label'); lbl.textContent = label; chip.appendChild(lbl);
  var val = div('stat-chip-value' + (cls ? ' ' + cls : '')); val.textContent = value; chip.appendChild(val);
  return chip;
}

// Admin pickers list every order list: "Hide" only hides it from customers.
// Open first, hidden last; otherwise keeps the original order.
function getVisibleLists() {
  function rank(l) {
    var d = String(l.display).toLowerCase();
    var hidden = d === 'hidden' || d === 'hide' || d === 'false' || d === 'no';
    return (hidden ? 2 : 0) + (l.status === 'Open' ? 0 : 1);
  }
  return allLists.slice().sort(function(a, b) { return rank(a) - rank(b); });
}

// ════════════════════════════════
// BACKUP / EXPORT
// ════════════════════════════════
function csvCell(v) {
  var s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function downloadTextFile(name, text, mime) {
  var blob = new Blob([text], { type: mime + ';charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function() { URL.revokeObjectURL(url); }, 4000);
}

// Fetches every table and builds the two backup files:
// { json: {name, text}, csv: {name, text}, summary }
function buildBackupFiles(done, fail) {
  google.script.run.withSuccessHandler(function(r) {
    var res; try { res = JSON.parse(r); } catch(e) { return fail('สำรองข้อมูลไม่สำเร็จ'); }
    if (res.status !== 'Success') return fail(res.message || 'สำรองข้อมูลไม่สำเร็จ');
    var d = res.data || {};
    var now = new Date();
    var stamp = now.getFullYear() +
      String(now.getMonth() + 1).padStart(2, '0') +
      String(now.getDate()).padStart(2, '0') + '-' +
      String(now.getHours()).padStart(2, '0') +
      String(now.getMinutes()).padStart(2, '0');

    var listName = {};
    (d.order_lists || []).forEach(function(l) { listName[l.id] = l.name; });
    var head = ['วันที่', 'รายการ', 'ลูกค้า', 'สินค้า', 'จำนวน', 'ประเภท',
                'ราคา/ชิ้น', 'รวม', 'หยวน', 'รวมหยวน', 'ราคาเต็ม', 'รวมราคาเต็ม', 'เบอร์/หมายเหตุ'];
    var lines = [head.join(',')];
    (d.orders || []).forEach(function(o) {
      lines.push([
        o.created_at, listName[o.list_id] || '', o.customer, o.product, o.qty, o.pay_type,
        o.price, o.total, o.yuan, o.total_yuan, o.full_price, o.total_full, o.remark
      ].map(csvCell).join(','));
    });
    done({
      json: { name: 'orderhub-backup-' + stamp + '.json', text: JSON.stringify({ exportedAt: res.exportedAt, data: d }, null, 1) },
      // UTF-8 BOM so Thai text opens correctly in Excel
      csv: { name: 'orderhub-orders-' + stamp + '.csv', text: '﻿' + lines.join('\r\n') },
      summary: 'รายการ ' + (d.order_lists || []).length +
               ' / สินค้า ' + (d.products || []).length +
               ' / ออเดอร์ ' + (d.orders || []).length +
               ' / คลัง ' + (d.stock_items || []).length
    });
  }).withFailureHandler(function() { fail('สำรองข้อมูลไม่สำเร็จ — กรุณาลองใหม่'); }).adminExportAllData();
}

function exportBackup(btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'กำลังสำรอง...'; }
  function restoreBtn() { if (btn) { btn.disabled = false; btn.innerHTML = uiIcon('save') + ' สำรองข้อมูล'; } }
  buildBackupFiles(function(f) {
    restoreBtn();
    downloadTextFile(f.json.name, f.json.text, 'application/json');
    // Slight delay so browsers allow the second download
    setTimeout(function() { downloadTextFile(f.csv.name, f.csv.text, 'text/csv'); }, 500);
    toast('สำรองข้อมูลแล้ว: ' + f.summary, 'success');
  }, function(msg) { restoreBtn(); toast(msg, 'error'); });
}

// ── Backups kept in Supabase ──
// pg_cron takes a snapshot every night (newest 30 kept, see schema.sql);
// this window takes one now, downloads any snapshot, or downloads live data
function backupStamp(iso) {
  var d = new Date(iso);
  return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') +
    '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0');
}
function openBackupsModal() {
  openModal(uiIcon('save') + ' สำรองข้อมูล', '<div class="bk-wrap"><p class="bk-note">ระบบสำรองให้อัตโนมัติทุกคืน 03:00 (เก็บ 30 ครั้งล่าสุดใน Supabase)</p><div class="bk-acts"></div><div class="bk-list">กำลังโหลด...</div></div>',
    null);
  var acts = el('modalBody').querySelector('.bk-acts');
  var nowBtn = makeBtn('btn btn-primary btn-sm', 'สำรองตอนนี้', function() {
    nowBtn.disabled = true; nowBtn.textContent = 'กำลังสำรอง...';
    google.script.run.withSuccessHandler(function(r) {
      nowBtn.disabled = false; nowBtn.textContent = 'สำรองตอนนี้';
      var res = JSON.parse(r);
      if (res.status !== 'Success') { toast(res.message || 'สำรองไม่สำเร็จ', 'error'); return; }
      toast('สำรองแล้ว', 'success'); loadBackupList();
    }).withFailureHandler(function() { nowBtn.disabled = false; nowBtn.textContent = 'สำรองตอนนี้'; toast('สำรองไม่สำเร็จ', 'error'); }).adminTakeBackup();
  });
  var dlBtn = makeBtn('btn btn-ghost btn-sm', uiIcon('download') + ' ดาวน์โหลดข้อมูลล่าสุด (JSON + CSV)', function() { exportBackup(null); });
  acts.appendChild(nowBtn); acts.appendChild(dlBtn);
  loadBackupList();
}
function loadBackupList() {
  var list = el('modalBody').querySelector('.bk-list'); if (!list) return;
  google.script.run.withSuccessHandler(function(r) {
    var res; try { res = JSON.parse(r); } catch(e) { res = {}; }
    list.innerHTML = '';
    if (res.status !== 'Success') { list.appendChild(div('bk-note bk-warn', '')).textContent = res.message || 'โหลดไม่สำเร็จ'; return; }
    if (!res.backups.length) { list.appendChild(div('bk-note', 'ยังไม่มีข้อมูลสำรอง — กด "สำรองตอนนี้"')); return; }
    res.backups.forEach(function(b) {
      var s = b.summary || {};
      var row = div('bk-row');
      var info = div('bk-info');
      info.appendChild(div('bk-date')).textContent = new Date(b.created_at).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
      info.appendChild(div('bk-sum')).textContent = 'รายการ ' + (s.order_lists || 0) + ' · สินค้า ' + (s.products || 0) + ' · ออเดอร์ ' + (s.orders || 0) + ' · คลัง ' + (s.stock_items || 0);
      var get = makeBtn('btn btn-ghost btn-sm', uiIcon('download') + ' JSON', function() {
        get.disabled = true;
        google.script.run.withSuccessHandler(function(r2) {
          get.disabled = false;
          var d = JSON.parse(r2);
          if (d.status !== 'Success') { toast(d.message || 'ดาวน์โหลดไม่สำเร็จ', 'error'); return; }
          downloadTextFile('orderhub-backup-' + backupStamp(d.exportedAt) + '.json',
            JSON.stringify({ exportedAt: d.exportedAt, data: d.data }, null, 1), 'application/json');
        }).withFailureHandler(function() { get.disabled = false; toast('ดาวน์โหลดไม่สำเร็จ', 'error'); }).adminGetBackup(b.id);
      });
      get.setAttribute('aria-label', 'ดาวน์โหลดข้อมูลสำรอง ' + info.firstChild.textContent);
      row.appendChild(info); row.appendChild(get); list.appendChild(row);
    });
  }).withFailureHandler(function() { list.textContent = 'โหลดไม่สำเร็จ'; }).adminListBackups();
}

// ════════════════════════════════
// ORDER LISTS (Combined with Overview)
// ════════════════════════════════
function renderOrderLists() {
  setTopbar('ภาพรวม', allLists.length + ' รายการ');
  el('topbarActions').innerHTML = '';
  // Last number shrinks to an icon first when the bar runs out of room
  var nb = tbBtn('btn btn-primary btn-sm', '&#x2B;', 'สร้างรายการใหม่', 4, openCreateOrderListModal);
  var ob = tbBtn('btn btn-ghost btn-sm', uiIcon('cart'), 'เปิดหน้าสั่งซื้อ', 3, function() {
    google.script.run.withSuccessHandler(function(url) {
      window.open(url, '_blank'); 
    }).getWebAppUrl();
  });
  var rb = tbBtn('btn btn-ghost btn-sm', uiIcon('refresh'), 'รีเฟรช', 2, function() { loadAllLists(renderOrderLists); });
  rb.style.marginLeft = '6px';
  var bb = tbBtn('btn btn-ghost btn-sm', uiIcon('save'), 'สำรองข้อมูล', 1, openBackupsModal);
  bb.title = 'สำรองข้อมูล — สำรองอัตโนมัติทุกคืน · สำรองตอนนี้ · ดาวน์โหลด';
  el('topbarActions').appendChild(nb); el('topbarActions').appendChild(ob); el('topbarActions').appendChild(rb); el('topbarActions').appendChild(bb);
 
  var wrap = document.createElement('div');
 
  // --- 1. STATS ROW ---
  var openCount = 0;
  for (var i = 0; i < allLists.length; i++) if (allLists[i].status === 'Open') openCount++;
  var closedCount = allLists.length - openCount;
 
  var statRow = div('stat-row');
  statRow.appendChild(makeStat('รายการทั้งหมด', allLists.length, ''));
  statRow.appendChild(makeStat('เปิดรับอยู่', openCount, 'success'));
  statRow.appendChild(makeStat('ปิดรับแล้ว', closedCount, ''));
  wrap.appendChild(statRow);
 
  // --- 2. ORDER LIST GRID ---
  if (!allLists.length) {
    var empty = div('state-empty', uiIcon('folder') + ' ยังไม่มีรายการค่ะ');
    var cb = makeBtn('btn btn-primary', '&#x2B; สร้างรายการแรก', openCreateOrderListModal);
    cb.style.marginTop = '12px'; empty.appendChild(cb);
    wrap.appendChild(empty);
    el('content').innerHTML = ''; el('content').appendChild(wrap);
    return;
  }
 
  // Two sections: lists shown in the shop (open first, then closed) and hidden ones
  function listHidden(l) { return ['hidden','hide','false','no'].indexOf(String(l.display).toLowerCase()) !== -1; }
  var byStatus = function(a, b) { return a.status === b.status ? 0 : (a.status === 'Open' ? -1 : 1); };
  var shownLists = allLists.filter(function(l) { return !listHidden(l); }).sort(byStatus);
  var hiddenLists = allLists.filter(listHidden).sort(byStatus);
  var sections = [
    { title: uiIcon('store') + ' แสดงในร้าน <span class="ol-section-sub">เปิด / ปิดรับ</span>', lists: shownLists, empty: 'ไม่มีรายการที่แสดงในร้าน' },
    { title: uiIcon('eyeOff') + ' ซ่อนจากร้าน', lists: hiddenLists, empty: 'ไม่มีรายการที่ซ่อนอยู่' }
  ];
  sections.forEach(function(sec) {
    var head = div('ol-section-title', sec.title + ' <span class="ol-section-count">' + sec.lists.length + '</span>');
    wrap.appendChild(head);
    sec.grid = div('ol-grid');
    if (!sec.lists.length) sec.grid.appendChild(div('ol-section-empty', sec.empty));
    wrap.appendChild(sec.grid);
  });

  for (var i = 0; i < allLists.length; i++) {
    var item = i < shownLists.length ? shownLists[i] : hiddenLists[i - shownLists.length];
    var grid = i < shownLists.length ? sections[0].grid : sections[1].grid;
    var isOpen = item.status === 'Open';
    var isHidden = listHidden(item);
 
    var card = div('ol-card'); card.setAttribute('data-row', item.rowIndex);
    if (isHidden) card.classList.add('ol-card-hidden');
 
    var img = document.createElement('img');
    img.src = cdnThumb(item.cover || item.image, 600) || PLACEHOLDER; img.className = 'ol-card-img';
    img.loading = 'lazy'; img.decoding = 'async'; // covers further down (old, hidden rounds) load only when scrolled to
    img.onerror = function() { this.src = PLACEHOLDER; };
    card.appendChild(img);
 
    var body = div('ol-card-body');
    var name = div('ol-card-name'); name.textContent = item.name; body.appendChild(name);
    var desc = document.createElement('div');
    desc.style.cssText = 'font-size:0.74rem;color:var(--text-3);margin-bottom:2px;';
    desc.textContent = item.desc || 'ไม่มีคำอธิบาย'; body.appendChild(desc);
 
    var navRow = document.createElement('div');
    navRow.style.cssText = 'display:flex;flex-direction:column;gap:6px;margin-top:12px;margin-bottom:12px;';
 
    var posBtn = makeBtn('btn btn-primary btn-sm', uiIcon('monitor') + ' เปิดโหมด POS', (function(it) {
      return function() { openPOSMode(it); };
    })(item));
    posBtn.style.cssText = 'justify-content:center;width:100%;';
    navRow.appendChild(posBtn);
 
    var subRow = document.createElement('div');
    subRow.style.cssText = 'display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;';
 
    var prodBtn = makeBtn('btn btn-ghost btn-sm', uiIcon('box') + ' ดูสินค้า', (function(it) {
      return function() { selectedSheetId = it.sheetId; selectedSheetName = it.name; switchPanel('products'); };
    })(item));
    prodBtn.style.cssText = 'justify-content:center;min-width:0;width:100%;';
 
    var orderBtn = makeBtn('btn btn-ghost btn-sm', uiIcon('clipboard') + ' คำสั่งซื้อ', (function(it) {
      return function() { selectedSheetId = it.sheetId; selectedSheetName = it.name; switchPanel('orders'); };
    })(item));
    orderBtn.style.cssText = 'justify-content:center;min-width:0;width:100%;';
 
    var shopBtn = makeBtn('btn btn-ghost btn-sm', uiIcon('link') + ' เปิดชีต', (function(it) {
      return function() { if (!it.url) { toast('ไม่พบลิงก์ร้านค้า', 'error'); return; } window.open(it.url, '_blank'); };
    })(item));
    shopBtn.style.cssText = 'justify-content:center;min-width:0;width:100%;';
 
    subRow.appendChild(prodBtn);
    subRow.appendChild(orderBtn);
    subRow.appendChild(shopBtn);
    navRow.appendChild(subRow);

    // Sync button — only for lists that were imported from a Google Sheet
    var syncBtn = null;
    if (item.sourceSpreadsheetId) {
      syncBtn = makeBtn('btn-icon', uiIcon('refresh'), (function(it) {
        return function() { openSyncSheetModal(it); };
      })(item));
      syncBtn.title = 'ซิงก์สินค้าจากชีต'; syncBtn.setAttribute('aria-label', 'ซิงก์สินค้าจากชีต');
    }
    body.appendChild(navRow);
 
    // Bottom Row: Toggle + icon buttons
    var row = div('ol-card-row');
    row.style.borderTop = '1px dashed var(--border)';
    row.style.paddingTop = '12px';
 
    var tw = div('toggle-wrap');
    var lbl = document.createElement('span'); lbl.className = 'tlbl'; lbl.textContent = isOpen ? 'เปิดรับ' : 'ปิดรับ';
    var tLabel = document.createElement('label'); tLabel.className = 'toggle';
    var chk = document.createElement('input'); chk.type = 'checkbox'; chk.className = 'ol-tog';
    chk.setAttribute('data-row', item.rowIndex); if (isOpen) chk.checked = true;
    var slider = document.createElement('span'); slider.className = 'toggle-slider';
    tLabel.appendChild(chk); tLabel.appendChild(slider);
    tw.appendChild(lbl); tw.appendChild(tLabel); row.appendChild(tw);
 
    var btnWrap = document.createElement('div'); btnWrap.style.cssText = 'display:flex;gap:5px;';
 
    var hideBtn = makeBtn('btn-icon ol-hide', isHidden ? uiIcon('eye') : uiIcon('eyeOff'));
    hideBtn.title = isHidden ? 'เลิกซ่อน (แสดง)' : 'ซ่อนรายการ';
    hideBtn.setAttribute('data-row', item.rowIndex);
    if (isHidden) hideBtn.style.cssText = 'color:var(--warning);border-color:var(--warning);';
 
    var editBtn = makeBtn('btn-icon ol-edit', SVG_EDIT); editBtn.title = 'แก้ไข'; editBtn.setAttribute('data-row', item.rowIndex);
    var dupBtn = makeBtn('btn-icon ol-dup', uiIcon('copy')); dupBtn.title = 'เปิดรอบใหม่ (คัดลอกรายการนี้ ไม่รวมคำสั่งซื้อ)'; dupBtn.setAttribute('data-row', item.rowIndex);
    dupBtn.setAttribute('aria-label', 'เปิดรอบใหม่');
    var delBtn  = makeBtn('btn-icon ol-del',  SVG_TRASH); delBtn.title  = 'ลบ';   delBtn.setAttribute('data-row',  item.rowIndex);
    delBtn.style.cssText = 'color:var(--error);border-color:var(--error);';
 
    if (syncBtn) btnWrap.appendChild(syncBtn);
    btnWrap.appendChild(hideBtn); btnWrap.appendChild(dupBtn); btnWrap.appendChild(editBtn); btnWrap.appendChild(delBtn);
    row.appendChild(btnWrap); body.appendChild(row); card.appendChild(body);
    grid.appendChild(card);
  }
 
  el('content').innerHTML = ''; el('content').appendChild(wrap);

  // Order of the cards = order customers see on the shop page. Each section is
  // reordered on its own; the saved order is always shown lists, then hidden.
  var rowsOf = function(ls) { return ls.map(function(l) { return l.rowIndex; }); };
  sections.forEach(function(sec, si) {
    if (!sec.lists.length) return;
    enableReorder(sec.grid.children, rowsOf(sec.lists), function(order) {
      var full = si === 0 ? order.concat(rowsOf(hiddenLists)) : rowsOf(shownLists).concat(order);
      wrap.classList.add('busy');
      apiCall('adminReorderOrderLists', full).then(function(res) {
        wrap.classList.remove('busy');
        if (res.status !== 'Success') { toast(res.message || 'จัดลำดับไม่สำเร็จ', 'error'); return; }
        toast('บันทึกลำดับแล้ว', 'success'); loadAllLists(renderOrderLists);
      });
    });
  });

  wrap.onchange = function(e) {
    var tog = e.target.closest('.ol-tog'); if (!tog) return;
    var row = parseInt(tog.getAttribute('data-row'), 10);
    var lbl2 = tog.closest('.toggle-wrap').querySelector('.tlbl');
    toggleListStatus(row, tog, lbl2);
  };
  wrap.onclick = function(e) {
    var hb = e.target.closest('.ol-hide');
    if (hb) {
      var row = parseInt(hb.getAttribute('data-row'), 10);
      hb.disabled = true; hb.style.opacity = '0.5';
      google.script.run.withSuccessHandler(function(r) {
        try {
          var res = JSON.parse(r);
          if (res.status === 'Success') { toast('อัปเดตการแสดงผลแล้ว', 'success'); loadAllLists(renderOrderLists); }
          else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); hb.disabled = false; hb.style.opacity = '1'; }
        } catch(ex) { toast('เกิดข้อผิดพลาด', 'error'); hb.disabled = false; hb.style.opacity = '1'; }
      }).adminToggleDisplay(row);
      return;
    }
    var eb = e.target.closest('.ol-edit');
    if (eb) {
      var row = parseInt(eb.getAttribute('data-row'), 10);
      for (var j = 0; j < allLists.length; j++) { if (allLists[j].rowIndex === row) { editOrderListRow(allLists[j]); break; } }
      return;
    }
    var ub = e.target.closest('.ol-dup');
    if (ub) {
      var row = parseInt(ub.getAttribute('data-row'), 10);
      for (var j = 0; j < allLists.length; j++) { if (allLists[j].rowIndex === row) { duplicateOrderList(allLists[j]); break; } }
      return;
    }
    var db = e.target.closest('.ol-del');
    if (db) {
      var row = parseInt(db.getAttribute('data-row'), 10);
      for (var j = 0; j < allLists.length; j++) { if (allLists[j].rowIndex === row) { confirmDeleteOrderList(allLists[j]); break; } }
    }
  };
}

function toggleListStatus(rowIndex, checkbox, lbl) {
  google.script.run.withSuccessHandler(function(r) {
    try {
      var res = JSON.parse(r);
      if (res.status === 'Success') {
        var isOpen = res.newStatus === 'Open';
        if (lbl) lbl.textContent = isOpen ? 'เปิดรับ' : 'ปิดรับ';
        for (var i = 0; i < allLists.length; i++) {
          if (allLists[i].rowIndex === rowIndex) { allLists[i].status = res.newStatus; break; }
        }
        toast(isOpen ? 'เปิดรับออเดอร์แล้ว' : 'ปิดรับออเดอร์แล้ว', 'success');
      } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); checkbox.checked = !checkbox.checked; }
    } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); checkbox.checked = !checkbox.checked; }
  }).adminToggleStatus(rowIndex);
}

// ── Free-gift editor for one order list ──
//   (●) ได้ทุกชิ้นที่ถึง  ( ) ได้ 1 ชิ้นที่ดีที่สุด
//   [Sticker        ] [¥▼][ 188 ][ ∞ ] ×
//   [Poster         ] [¥▼][ 288 ][ 20 ] ×
//   + เพิ่มของแถม
// Returns { el, rules(), mode(), changed(), error() }.
function buildGiftEditor(item) {
  var rules = (item.giftRules || []).map(function(g) { return { id: g.id, name: g.name, min: g.min, currency: g.currency, stock: g.stock, every: g.every === true }; });
  var mode = item.giftMode === 'best' ? 'best' : 'all';
  var start = JSON.stringify([rules, mode]);
  var box = fkMore('ของแถมตามยอดซื้อ' + (rules.length ? ' · ' + rules.length + ' รายการ' : ''), rules.length > 0);
  box.classList.add('gift-ed');
  var body = div('gift-ed-body'); box.appendChild(body);

  function draw() {
    body.innerHTML = '';
    if (!item.giftsReady) {
      body.appendChild(div('gift-ed-note warn', 'ต้องอัปเดตฐานข้อมูลก่อน: รันไฟล์ supabase/schema.sql ใน Supabase → SQL Editor แล้วรีเฟรชหน้านี้'));
      return;
    }
    var seg = div('ord-seg');
    [['all', 'ได้ทุกชิ้นที่ถึง'], ['best', 'ได้ 1 ชิ้นที่ดีที่สุด']].forEach(function(m) {
      var b = makeBtn('ord-seg-btn' + (mode === m[0] ? ' on' : ''), m[1], function() { mode = m[0]; draw(); });
      b.type = 'button'; b.setAttribute('aria-pressed', mode === m[0] ? 'true' : 'false'); seg.appendChild(b);
    });
    body.appendChild(seg);
    body.appendChild(div('gift-ed-note', mode === 'best'
      ? 'ลูกค้าได้ของแถม 1 ชิ้น: ข้อที่อยู่ล่างสุดที่ยอดถึง (เรียงจากยอดน้อยไปมาก)'
      : 'ลูกค้าได้ของแถมทุกข้อที่ยอดซื้อรวมของรอบนี้ถึง (สั่งหลายครั้งนับรวมกัน)'));
    body.appendChild(div('gift-ed-note', 'ติ๊ก "ทุก ๆ ยอดนี้" = ได้ 1 ชิ้นต่อทุก ๆ ยอดนั้น เช่น ¥66 ซื้อ ¥1591 ได้ 24 ชิ้น · ไม่ติ๊ก = ได้ 1 ชิ้นเมื่อยอดถึง'));
    rules.forEach(function(g, i) {
      var row = div('gift-ed-row');
      var nm = fkInput('', 'text', g.name, 'ชื่อของแถม เช่น สติกเกอร์'); nm.removeAttribute('id');
      nm.setAttribute('aria-label', 'ชื่อของแถมข้อ ' + (i + 1)); nm.oninput = function() { g.name = nm.value; };
      row.appendChild(nm);
      var line = div('gift-ed-line');
      var cur = document.createElement('select'); cur.className = 'bcard-input gift-ed-cur'; cur.setAttribute('aria-label', 'สกุลเงิน');
      cur.innerHTML = '<option value="CNY">¥ หยวน</option><option value="THB">฿ บาท</option>'; cur.value = g.currency === 'CNY' ? 'CNY' : 'THB';
      cur.onchange = function() { g.currency = cur.value; };
      var mn = fkInput('', 'number', g.min, 'ยอดขั้นต่ำ'); mn.removeAttribute('id'); mn.setAttribute('aria-label', 'ยอดขั้นต่ำข้อ ' + (i + 1));
      mn.oninput = function() { g.min = mn.value; };
      var sk = fkInput('', 'number', g.stock === null || g.stock === undefined ? '' : g.stock, '∞ จำนวน'); sk.removeAttribute('id'); sk.inputMode = 'numeric';
      sk.setAttribute('aria-label', 'จำนวนของแถมข้อ ' + (i + 1) + ' (ว่าง = ไม่จำกัด)');
      sk.oninput = function() { g.stock = sk.value === '' ? null : sk.value; };
      var del = makeBtn('bopt-del', '&#x2715;', function() { rules.splice(i, 1); draw(); }); del.type = 'button'; del.setAttribute('aria-label', 'ลบของแถมข้อ ' + (i + 1));
      line.appendChild(cur); line.appendChild(mn); line.appendChild(sk); line.appendChild(del);
      row.appendChild(line);
      var ev = document.createElement('label'); ev.className = 'gift-ed-every';
      var evc = document.createElement('input'); evc.type = 'checkbox'; evc.checked = g.every === true;
      evc.onchange = function() { g.every = evc.checked; };
      ev.appendChild(evc); ev.appendChild(document.createTextNode(' ทุก ๆ ยอดนี้ (ได้หลายชิ้น)'));
      row.appendChild(ev);
      body.appendChild(row);
    });
    var add = makeBtn('bopt-add', '+ เพิ่มของแถม', function() {
      var last = rules[rules.length - 1];
      rules.push({ id: '', name: '', min: '', currency: last ? last.currency : 'CNY', stock: null, every: last ? last.every === true : false }); draw();
      var inputs = body.querySelectorAll('.gift-ed-row input[type=text]'); if (inputs.length) inputs[inputs.length - 1].focus();
    });
    add.type = 'button'; body.appendChild(add);
  }
  draw();
  return {
    el: box,
    rules: function() { return rules; },
    mode: function() { return mode; },
    changed: function() { return JSON.stringify([rules, mode]) !== start; },
    error: function() {
      for (var i = 0; i < rules.length; i++) {
        if (!String(rules[i].name || '').trim()) return 'ของแถมข้อ ' + (i + 1) + ': กรุณาใส่ชื่อ';
        if (!(Number(rules[i].min) > 0)) return 'ของแถมข้อ ' + (i + 1) + ': กรุณาใส่ยอดขั้นต่ำ';
        if (rules[i].stock !== null && rules[i].stock !== '' && !(Number(rules[i].stock) >= 0)) return 'ของแถมข้อ ' + (i + 1) + ': จำนวนไม่ถูกต้อง';
      }
      return '';
    }
  };
}

// A round's closing date in Thailand time for <input type="datetime-local"> ('YYYY-MM-DDTHH:mm'),
// whatever time zone this device is set to; and back to a full time with the +07:00 offset
function bkkLocal(iso) {
  var t = Date.parse(iso || '');
  return isNaN(t) ? '' : new Date(t + 7 * 3600000).toISOString().slice(0, 16);
}
function bkkIso(local) { return local ? local + ':00+07:00' : ''; }

function editOrderListRow(item) {
  // Same language as the product editors:
  //   [ wide cover photo — tap to change ]
  //   ชื่อรายการ [……………]   (read-only for lists linked to a Google Sheet)
  //   คำอธิบาย  [……………]
  //   ▸ ของแถมตามยอดซื้อ
  el('modalBody').innerHTML = '';
  var form = div('epform'); el('modalBody').appendChild(form);
  var canRename = !String(item.sourceSpreadsheetId || '').trim();

  // Cover: a picked file waits in pendingImg.mImage (uploaded on save by
  // resolveImage); a picked URL goes into the hidden #mImage
  delete pendingImg.mImage; // a photo picked in a cancelled edit must not upload here
  var coverUrl = document.createElement('input'); coverUrl.type = 'hidden'; coverUrl.id = 'mImage'; coverUrl.value = item.image || '';
  var cover = makeBulkImgBox('mImage', item.image || '', function(v) { if (!/^__pending__/.test(v)) coverUrl.value = v; });
  cover.el.classList.add('cover-img'); cover.el.title = 'แตะเพื่อเปลี่ยนรูปปก (กล้อง / ไฟล์ / ลิงก์)';
  var coverField = fkField('รูปปก', cover.el); coverField.appendChild(coverUrl);
  form.appendChild(coverField);

  // Lists created in the web app own their name; imported lists keep the
  // spreadsheet title as their source of truth, so it is read-only here
  var ni = fkInput('mName', 'text', item.name || '', 'ชื่อรายการ');
  var nameField = fkField('ชื่อรายการ', ni, 'mName');
  if (!canRename) {
    ni.readOnly = true; ni.classList.add('is-locked'); ni.title = 'ชื่อรายการนี้มาจาก Google Sheet';
    nameField.appendChild(div('ep-hint', 'เชื่อมกับ Google Sheet — เปลี่ยนชื่อที่ชีตต้นทาง'));
  }
  form.appendChild(nameField);
  form.appendChild(fkField('คำอธิบาย', fkInput('mDesc', 'text', item.desc || '', 'เช่น รับถึงวันศุกร์นี้ค่ะ'), 'mDesc'));

  // Optional closing date: shown on the round's card only; the round is still closed by hand
  var closesWas = bkkLocal(item.closesAt);
  var closesIn = fkInput('mCloses', 'datetime-local', closesWas);
  var closesRow = div('ep-closes'); closesRow.appendChild(closesIn);
  var closesClear = document.createElement('button'); closesClear.type = 'button'; closesClear.className = 'btn-ghost ep-closes-clear'; closesClear.textContent = 'ล้าง';
  closesClear.onclick = function() { closesIn.value = ''; };
  closesRow.appendChild(closesClear);
  var closesField = fkField('วันปิดรับ (ไม่บังคับ)', closesRow, 'mCloses');
  closesField.appendChild(div('ep-hint', item.closesReady === false
    ? 'ยังใช้ไม่ได้: ต้องรัน supabase/migrations/2026-12-18-round-close-date.sql ใน SQL Editor ก่อน'
    : 'เวลาไทย · แสดงบนการ์ดในหน้าสั่งซื้อเท่านั้น ระบบไม่ปิดรับให้อัตโนมัติ'));
  if (item.closesReady === false) { closesIn.disabled = true; closesClear.disabled = true; }
  form.appendChild(closesField);

  // Free gifts by spend
  var gifts = buildGiftEditor(item);
  form.appendChild(gifts.el);

  openModal(uiIcon('edit') + ' แก้ไขรายการสั่งซื้อ', '', function() {
    var giftErr = gifts.error();
    if (giftErr) { toast(giftErr, 'error'); return; }
    var newName = canRename ? el('mName').value.trim() : null;
    if (canRename && !newName) { toast('กรุณากรอกชื่อรายการ', 'error'); el('mName').focus(); return; }
    var d = el('mDesc').value;
    var closesNow = el('mCloses').value;
    var closes = closesNow === closesWas ? undefined : bkkIso(closesNow); // sent only when changed
    var saveBtn = el('modalSave'); saveBtn.disabled = true; saveBtn.textContent = 'กำลังบันทึก...';
    resolveImage('mImage', function(imgUrl) {
      var finalImage = imgUrl || item.image || '';
      google.script.run.withSuccessHandler(function(r) {
        saveBtn.disabled = false; saveBtn.textContent = 'บันทึก';
        try {
          var res = JSON.parse(r);
          if (res.status === 'Success') {
            for (var i = 0; i < allLists.length; i++) {
              if (allLists[i].rowIndex === item.rowIndex) {
                if (newName !== null) allLists[i].name = newName;
                allLists[i].desc = d; allLists[i].image = finalImage;
                if (closes !== undefined) allLists[i].closesAt = closes;
                break;
              }
            }
            var finish = function(msg, type) { closeModal(); toast(msg, type || 'success'); renderOrderLists(); };
            if (!item.giftsReady || !gifts.changed()) { finish('บันทึกแล้ว'); return; }
            google.script.run.withSuccessHandler(function(r2) {
              var g2; try { g2 = JSON.parse(r2); } catch (e2) { g2 = {}; }
              if (g2.status !== 'Success') { saveBtn.disabled = false; toast(g2.message || 'บันทึกของแถมไม่สำเร็จ', 'error'); return; }
              item.giftRules = gifts.rules(); item.giftMode = gifts.mode();
              finish('บันทึกแล้ว (ของแถม ' + item.giftRules.length + ' รายการ)');
            }).withFailureHandler(function() { saveBtn.disabled = false; toast('บันทึกของแถมไม่สำเร็จ', 'error'); })
              .adminSaveListGifts(item.rowIndex, gifts.rules(), gifts.mode());
          } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
        } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
      }).adminUpdateOrderListRow(item.rowIndex, d, finalImage, newName, closes);
    });
  }, 'บันทึก');
  el('modal').classList.add('open');
}

// "Name" → "Name (รอบ 2)"; "Name (รอบ 2)" → "Name (รอบ 3)"
function nextRoundName(name) {
  name = String(name || '').trim();
  var m = name.match(/^(.*?)\s*\(รอบ\s*(\d+)\)$/);
  return m ? m[1] + ' (รอบ ' + (Number(m[2]) + 1) + ')' : name + ' (รอบ 2)';
}
// A new round: same settings, cover, gifts and products; its orders start empty
function duplicateOrderList(item) {
  el('modalBody').innerHTML = '';
  var f = div('modal-field');
  var lb = document.createElement('label'); lb.textContent = 'ชื่อรอบใหม่'; lb.htmlFor = 'dupName'; f.appendChild(lb);
  var inp = document.createElement('input'); inp.type = 'text'; inp.id = 'dupName'; inp.value = nextRoundName(item.name); f.appendChild(inp);
  el('modalBody').appendChild(f);
  el('modalBody').appendChild(div('addi-note', 'คัดลอกรูปปก คำอธิบาย ของแถม และสินค้าทั้งหมดจาก <strong>' + escapeHtml(item.name) + '</strong> — คำสั่งซื้อและสลิปไม่ถูกคัดลอก รอบใหม่จะเปิดรับทันที · สินค้าที่ดึงจากคลังจะเริ่มที่ 0 ชิ้น (ดึงสต็อกใหม่อีกครั้ง)'));
  var errEl = div('disc-err', ''); el('modalBody').appendChild(errEl);
  openModal(uiIcon('copy') + ' เปิดรอบใหม่', '', function() {
    var name = inp.value.trim();
    if (!name) { errEl.textContent = 'กรุณากรอกชื่อรายการ'; return; }
    var save = el('modalSave'); save.disabled = true; save.textContent = 'กำลังคัดลอก...';
    apiCall('adminDuplicateOrderList', item.rowIndex, name).then(function(res) {
      save.disabled = false; save.textContent = 'สร้างรอบใหม่';
      if (res.status !== 'Success') { errEl.textContent = res.message || 'คัดลอกไม่สำเร็จ'; return; }
      closeModal();
      toast('สร้าง "' + res.name + '" แล้ว · สินค้า ' + res.products + ' รายการ' + (res.linked ? ' (ดึงสต็อกจากคลังใหม่ ' + res.linked + ' รายการ)' : ''), 'success');
      loadAllLists(renderOrderLists);
    });
  }, 'สร้างรอบใหม่');
  el('modal').classList.add('open');
  setTimeout(function() { inp.focus(); inp.select(); }, 50);
}

function confirmDeleteOrderList(item) {
  el('modalBody').innerHTML = '';
  var wrap = div(''); wrap.style.textAlign = 'center'; wrap.style.padding = '8px 0';
  var icon = document.createElement('div'); icon.style.cssText = 'font-size:2.5rem;margin-bottom:12px;'; icon.innerHTML = uiIcon('warn');
  var title2 = document.createElement('div'); title2.style.cssText = 'font-weight:700;font-size:0.95rem;margin-bottom:8px;'; title2.textContent = 'ยืนยันการลบ?';
  var msg = document.createElement('div'); msg.style.cssText = 'font-size:0.85rem;color:var(--text-2);';
  msg.innerHTML = 'ลบ <strong>' + escapeHtml(item.name) + '</strong> ออกจากระบบ';
  var note = document.createElement('div'); note.style.cssText = 'font-size:0.78rem;color:var(--error);margin-top:6px;'; note.innerHTML = uiIcon('warn') + ' สินค้าและคำสั่งซื้อทั้งหมดในรายการนี้จะถูกลบถาวรด้วย';
  wrap.appendChild(icon); wrap.appendChild(title2); wrap.appendChild(msg); wrap.appendChild(note);
  el('modalBody').appendChild(wrap);

  openModal(uiIcon('trash') + ' ลบรายการสั่งซื้อ', '', function() {
    var saveBtn = el('modalSave'); saveBtn.disabled = true; saveBtn.textContent = 'กำลังลบ...';
    google.script.run.withSuccessHandler(function(r) {
      saveBtn.disabled = false;
      try {
        var res = JSON.parse(r);
        if (res.status === 'Success') { closeModal(); toast('ลบรายการแล้ว', 'success'); loadAllLists(renderOrderLists); }
        else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
      } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
    }).adminDeleteOrderList(item.rowIndex);
  }, 'ลบ');
  el('modalSave').className = 'btn btn-danger';
  el('modal').classList.add('open');
}

function openSyncSheetModal(item) {
  el('modalBody').innerHTML = '';

  var info = document.createElement('div');
  info.style.cssText = 'font-size:0.85rem;color:var(--text-2);line-height:1.6;margin-bottom:12px;';
  info.innerHTML = uiIcon('refresh') + ' ดึงข้อมูลสินค้าล่าสุดจากชีต <strong>' + escapeHtml(item.name) + '</strong><br>' +
    '&#x2022; สินค้าที่รหัสตรงกันจะถูก<strong>อัปเดต</strong> (ชื่อ ราคา มัดจำ หยวน รูป ตัวเลือก สถานะ)<br>' +
    '&#x2022; สินค้าใหม่ในชีตจะถูก<strong>เพิ่ม</strong><br>' +
    '&#x2022; สินค้าที่หายไปจากชีต<strong>จะไม่ถูกลบ</strong> ออกจากเว็บ';
  el('modalBody').appendChild(info);

  var stockWrap = document.createElement('label');
  stockWrap.style.cssText = 'display:flex;align-items:flex-start;gap:8px;padding:10px 12px;background:var(--warning-light);border:1.5px solid var(--warning);border-radius:var(--radius-sm);font-size:0.8rem;color:#7A5000;cursor:pointer;';
  var stockChk = document.createElement('input');
  stockChk.type = 'checkbox'; stockChk.id = 'syncStockChk';
  stockChk.style.cssText = 'margin-top:2px;accent-color:var(--warning);cursor:pointer;';
  var stockTxt = document.createElement('span');
  stockTxt.innerHTML = '<strong>อัปเดตสต็อกคงเหลือจากชีตด้วย</strong><br>ระวัง: จะทับยอดสต็อกที่เว็บตัดไว้จากออเดอร์ที่ลูกค้าสั่งบนเว็บ';
  stockWrap.appendChild(stockChk); stockWrap.appendChild(stockTxt);
  el('modalBody').appendChild(stockWrap);

  openModal(uiIcon('refresh') + ' ซิงก์สินค้าจากชีต', '', function() {
    var saveBtn = el('modalSave'); saveBtn.disabled = true; saveBtn.textContent = 'กำลังซิงก์...';
    google.script.run.withSuccessHandler(function(r) {
      saveBtn.disabled = false; saveBtn.textContent = 'ซิงก์';
      try {
        var res = JSON.parse(r);
        if (res.status === 'Success') {
          closeModal();
          toast('ซิงก์แล้ว: อัปเดต ' + res.updated + ' / เพิ่มใหม่ ' + res.added + ' รายการ', 'success');
          if (currentPanel === 'products' && currentProductsSheetId === item.sheetId) loadProducts(item.sheetId);
        } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
      } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
    }).withFailureHandler(function(e) {
      saveBtn.disabled = false; saveBtn.textContent = 'ซิงก์';
      toast('เกิดข้อผิดพลาด: ' + (e && e.message || ''), 'error');
    }).adminSyncProductsFromSheet(item.rowIndex, el('syncStockChk').checked);
  }, 'ซิงก์');
  el('modal').classList.add('open');
}

// ════════════════════════════════
// ORDERS
// ════════════════════════════════
function renderOrdersPanel() {
  var visibleLists = getVisibleLists();
  
  // DEFAULT LOGIC: Force "ALL" if nothing is selected
  if (!selectedSheetId || (!visibleLists.find(function(l){ return l.sheetId === selectedSheetId; }) && selectedSheetId !== 'ALL')) {
    selectedSheetId = 'ALL';
    selectedSheetName = 'รวมทุกรายการ';
  }

  setTopbar('คำสั่งซื้อ', selectedSheetName ? 'จาก: ' + selectedSheetName : 'เลือกรายการก่อน');

  // The view + date-range section sits at the top of the page (where the old
  // "ตารางคำสั่งซื้อ / สร้างสรุปยอด" button was); the per-customer summary
  // message is made from each bill in จัดการสถานะ → ถึงไทย / ส่งบิล
  el('topbarActions').innerHTML = '';

  var wrap = document.createElement('div');
  // Phones: date range, round picker and the money box fold into one line, so the
  // orders start near the top; a tap opens them. Desktop always shows them.
  var fold = document.createElement('details'); fold.className = 'ord-fold'; fold.id = 'ordFold';
  fold.open = _ordFoldOpen || window.matchMedia('(min-width: 851px)').matches;
  fold.addEventListener('toggle', function() { if (!window.matchMedia('(min-width: 851px)').matches) _ordFoldOpen = fold.open; });
  var fsum = document.createElement('summary'); fsum.className = 'ord-fold-sum';
  fsum.innerHTML = '<span class="ord-fold-what" id="ordFoldWhat"></span><span class="ord-fold-money" id="ordFoldMoney"></span>' + uiIcon('settings');
  fold.appendChild(fsum); wrap.appendChild(fold);
  var ctlSlot = document.createElement('div'); fold.appendChild(ctlSlot);
  renderOrdersControls(ctlSlot);

  // List picker: a button that opens a search box and the lists as cards
  var pickerCard = div('section-card list-pick-card');
  var pickHead = div('section-card-header');
  pickHead.appendChild(div('section-card-title', uiIcon('clipboard') + ' เลือกรายการสั่งซื้อ'));
  pickHead.appendChild(listPicker([{ id: '', name: 'ทุกรายการ (รวม)' }].concat(visibleLists.map(function(l) {
    return { id: l.sheetId, name: l.name + (l.status === 'Open' ? '' : ' (ปิดรับ)') };
  })), selectedSheetId === 'ALL' ? '' : selectedSheetId, function(id) {
    if (!id) { selectedSheetId = 'ALL'; selectedSheetName = 'รวมทุกรายการ'; }
    else { selectedSheetId = id; selectedSheetName = (visibleLists.filter(function(l) { return l.sheetId === id; })[0] || {}).name || ''; }
    setTopbar('คำสั่งซื้อ', 'จาก: ' + (id ? selectedSheetName : 'ทุกรายการ')); renderOrdersPanel();
  }));
  pickerCard.appendChild(pickHead); fold.appendChild(pickerCard);
  var moneySlot = document.createElement('div'); moneySlot.id = 'ordMoneySlot'; fold.appendChild(moneySlot);

  var tableHolder = document.createElement('div'); tableHolder.id = 'ordersTable';
  if (!selectedSheetId) tableHolder.appendChild(div('state-empty', uiIcon('pin') + ' เลือกรายการด้านบนเพื่อดูคำสั่งซื้อ'));
  else tableHolder.appendChild(makeSpinner());
  
  wrap.appendChild(tableHolder); el('content').innerHTML = ''; el('content').appendChild(wrap); ordFoldWhat();
  
  if (selectedSheetId === 'ALL') loadAllOrders();
  else if (selectedSheetId) loadOrders(selectedSheetId);
}

function loadAllOrders() {
  var holder = el('ordersTable'); if (!holder) return;
  holder.innerHTML = ''; holder.appendChild(makeSpinner());
  _paidBills = null; loadPaidBills();
  google.script.run.withSuccessHandler(function(r) {
    try {
      var res = JSON.parse(r);
      if (res.status !== 'Success') {
        holder.innerHTML = '';
        holder.appendChild(div('state-empty', uiIcon('warn') + ' ' + escapeHtml(res.message)));
        return;
      }
      if (res.truncated) toast('แสดงคำสั่งซื้อล่าสุด 10,000 รายการ', 'error');
      _ordPayments = res.payments || [];
      renderOrdersTable(res.orders || [], holder, true);
    } catch(e) {
      holder.innerHTML = '';
      holder.appendChild(div('state-empty', 'เกิดข้อผิดพลาด'));
    }
  }).withFailureHandler(function() {
    holder.innerHTML = '';
    holder.appendChild(div('state-empty', 'ไม่สามารถโหลดคำสั่งซื้อได้'));
  }).adminGetAllOrders();
}

function loadOrders(sheetId) {
  var holder = el('ordersTable'); if (!holder) return;
  holder.innerHTML = ''; holder.appendChild(makeSpinner());
  google.script.run.withSuccessHandler(function(r) {
    try {
      var res = JSON.parse(r);
      if (res.status !== 'Success') { holder.innerHTML = ''; holder.appendChild(div('state-empty', uiIcon('warn') + ' ' + escapeHtml(res.message))); return; }
      _ordPayments = res.payments || []; _paidBills = null; loadPaidBills(); renderOrdersTable(res.orders, holder, false);
    } catch(e) { holder.innerHTML = ''; holder.appendChild(div('state-empty', 'เกิดข้อผิดพลาด')); }
  }).adminGetOrders(sheetId);
}

// ── Orders: date range + view (order cards / per-item sales summary) ──
var _ordRange = { preset: 'all', from: '', to: '' };
var _ordFoldOpen = false; // phones: the folded filters stay open once opened
// The folded line: "ทุกวัน · ทุกรายการ" (+ the money, set by renderOrdersTable)
function ordFoldWhat() {
  var w = el('ordFoldWhat'); if (!w) return;
  var r = { today: 'วันนี้', '7d': '7 วัน', month: 'เดือนนี้', all: 'ทุกวัน' }[_ordRange.preset] ||
    ((_ordRange.from || '…') + ' – ' + (_ordRange.to || '…'));
  w.textContent = r + ' · ' + (selectedSheetId && selectedSheetId !== 'ALL' ? selectedSheetName : 'ทุกรายการ');
}
var _ordView = 'orders'; // 'orders' | 'items'
function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function setOrdPreset(p) {
  var t = new Date(), from = '';
  if (p === 'today') from = ymd(t);
  else if (p === '7d') { var s = new Date(t); s.setDate(t.getDate() - 6); from = ymd(s); }
  else if (p === 'month') from = ymd(new Date(t.getFullYear(), t.getMonth(), 1));
  _ordRange = { preset: p, from: p === 'all' ? '' : from, to: p === 'all' ? '' : ymd(t) };
}
// Compares by the shop's local calendar day, both ends inclusive
function ordersInRange(list) {
  if (!_ordRange.from && !_ordRange.to) return list;
  return list.filter(function(o) {
    var d = new Date(o.timestamp); if (isNaN(d.getTime())) return false;
    var k = ymd(d);
    return (!_ordRange.from || k >= _ordRange.from) && (!_ordRange.to || k <= _ordRange.to);
  });
}
var _ordLast = null; // last render args, so the section can redraw the list without reloading
// (Re)draw the view + range section; any change redraws it and the current orders
function renderOrdersControls(slot) {
  slot.innerHTML = ''; ordFoldWhat();
  slot.appendChild(buildOrdersControls(function() {
    renderOrdersControls(slot);
    if (_ordLast && document.body.contains(_ordLast.holder)) renderOrdersTable(_ordLast.orders, _ordLast.holder, _ordLast.isAllView);
  }));
}
function buildOrdersControls(onChange) {
  var box = div('ord-ctl');
  var view = div('ord-seg'); view.setAttribute('role', 'group'); view.setAttribute('aria-label', 'มุมมองคำสั่งซื้อ');
  [['orders', 'คำสั่งซื้อ'], ['items', 'สรุปตามสินค้า']].forEach(function(v) {
    var b = makeBtn('ord-seg-btn' + (_ordView === v[0] ? ' on' : ''), v[1], function() { _ordView = v[0]; onChange(); });
    b.type = 'button'; b.setAttribute('aria-pressed', _ordView === v[0] ? 'true' : 'false');
    view.appendChild(b);
  });
  box.appendChild(view);
  var chips = div('ord-chips');
  [['today', 'วันนี้'], ['7d', '7 วัน'], ['month', 'เดือนนี้'], ['all', 'ทั้งหมด']].forEach(function(p) {
    var b = makeBtn('price-chip' + (_ordRange.preset === p[0] ? ' active' : ''), p[1], function() { setOrdPreset(p[0]); onChange(); });
    b.type = 'button'; chips.appendChild(b);
  });
  box.appendChild(chips);
  var dates = div('ord-dates');
  function dateInp(key, label) {
    var w = document.createElement('label'); w.className = 'ord-date';
    w.appendChild(document.createTextNode(label));
    var i = document.createElement('input'); i.type = 'date'; i.value = _ordRange[key];
    i.onchange = function() { _ordRange[key] = i.value; _ordRange.preset = 'custom'; onChange(); };
    w.appendChild(i); return w;
  }
  dates.appendChild(dateInp('from', 'ตั้งแต่')); dates.appendChild(dateInp('to', 'ถึง'));
  box.appendChild(dates);
  return box;
}

// Per-item sales for the chosen range, one card per product:
//   1  Photocard LADS                         6 ชิ้น
//      ราคาหยวน ¥20      รวมราคาหยวน ¥120
//      ราคา Full ฿150    Total Full ฿900
//      · ราฟาเอล ซองจดหมาย   5 ชิ้น · ¥100 · ฿750
// "Product (Variant)" orders are grouped under their product; most pieces first.
// The copy button writes tab-separated rows that paste into Sheets/Excel as columns.
// Products of each list, in their order, for the sales summary (loaded once per list)
var _sumProducts = {};
function sumProductRank(groups) {
  var need = {};
  groups.forEach(function(g) { if (g.listId && !_sumProducts[g.listId]) need[g.listId] = true; });
  Object.keys(need).forEach(function(id) {
    _sumProducts[id] = { loading: true, list: [] };
    apiCall('adminGetProducts', id).then(function(r) {
      _sumProducts[id] = { list: r.status === 'Success' ? r.products || [] : [] };
      if (r.status === 'Success' && currentPanel === 'orders' && _ordView === 'items' && _ordLast && document.body.contains(_ordLast.holder)) {
        renderOrdersTable(_ordLast.orders, _ordLast.holder, _ordLast.isAllView);
      }
    });
  });
  var listAt = {};
  allLists.forEach(function(l, i) { listAt[l.sheetId] = i; });
  function idx(g) {
    var ps = (_sumProducts[g.listId] || {}).list || [];
    for (var i = 0; i < ps.length; i++) if (String(ps[i].name || '').trim() === g.name) return i;
    return -1;
  }
  return {
    of: function(g) {
      var i = idx(g);
      return i === -1 ? 1e9 : (listAt[g.listId] || 0) * 10000 + i;
    },
    opt: function(g, name) {
      var i = idx(g); if (i === -1) return 1e9;
      var p = _sumProducts[g.listId].list[i];
      var opts = String(p.options || '').split(',').map(function(x) { return x.split(':')[0].trim(); });
      var at = opts.indexOf(name);
      return at === -1 ? 1e9 : at;
    }
  };
}
function buildItemSummary(orders) {
  function lineYuan(o) { return Number(o.totalYuan) || (Number(o.yuan) || 0) * (Number(o.qty) || 0); }
  function lineFull(o) { return Number(o.totalFull) || (Number(o.fullPrice) || 0) * (Number(o.qty) || 0); }
  function bucket(name) { return { name: name, qty: 0, yuan: 0, full: 0, dep: 0, yu: {}, fu: {} }; }
  function add(b, o) {
    var q = Number(o.qty) || 0;
    b.qty += q; b.yuan += lineYuan(o); b.full += lineFull(o);
    if (o.payType === 'Deposit') b.dep += q;
    b.yu[Number(o.yuan) || 0] = true; b.fu[Number(o.fullPrice) || 0] = true;
  }
  // Unit price; a range when it changed during the period
  function unit(set, sym) {
    var v = Object.keys(set).map(Number).sort(function(a, b) { return a - b; });
    var f = function(n) { return sym + n.toLocaleString('th-TH', { maximumFractionDigits: 2 }); };
    return v.length > 1 ? f(v[0]) + '–' + f(v[v.length - 1]) : f(v[0] || 0);
  }
  var yen = function(n) { return '¥' + (Number(n) || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 }); };

  var groups = {}, list = [];
  orders.forEach(function(o) {
    var label = String(o.product || '').trim(), base = label, variant = '';
    var m = label.match(/^(.*) \(([^()]*)\)$/);
    if (m) { base = m[1].trim(); variant = m[2].split(':')[0].trim(); }
    var g = groups[base];
    if (!g) { g = groups[base] = bucket(base); g.variants = {}; g.listId = o.listId; list.push(g); }
    add(g, o);
    if (variant) add(g.variants[variant] || (g.variants[variant] = bucket(variant)), o);
  });
  // Same order as the products in the list (then the list's options); gifts and products
  // no longer in the list come after, most sold first
  var rank = sumProductRank(list);
  list.sort(function(a, b) { return rank.of(a) - rank.of(b) || b.qty - a.qty || b.full - a.full; });

  var wrap = div('isum'); wrap.id = 'ordersDataTable';
  var grid = div('isum-grid'); wrap.appendChild(grid);
  var sumQty = 0, sumYuan = 0, sumFull = 0;
  list.forEach(function(g, i) {
    sumQty += g.qty; sumYuan += g.yuan; sumFull += g.full;
    var vs = Object.keys(g.variants).map(function(k) { return g.variants[k]; }).sort(function(a, b) { return rank.opt(g, a.name) - rank.opt(g, b.name) || b.qty - a.qty; });
    var row = div('isum-row');
    row.setAttribute('data-search', (g.name + ' ' + vs.map(function(v) { return v.name; }).join(' ') + ' ' + tagSearchWords(g.name, '')).toLowerCase());
    var top = div('isum-top');
    top.appendChild(div('isum-rank', String(i + 1)));
    var nm = div('isum-name'); nm.textContent = g.name; nm.title = g.name; top.appendChild(nm);
    top.appendChild(div('isum-qty', '<strong>' + g.qty + '</strong> ชิ้น'));
    row.appendChild(top);
    var nums = div('isum-nums');
    [['ราคา (หยวน)', unit(g.yu, '¥')], ['รวม (หยวน)', yen(g.yuan)], ['ราคาเต็ม', unit(g.fu, '฿')], ['รวมราคาเต็ม', baht(g.full)]].forEach(function(n, j) {
      var c = div('isum-num' + (j % 2 ? ' total' : ''));
      c.appendChild(div('isum-num-l', n[0])); var v = div('isum-num-v'); v.textContent = n[1]; c.appendChild(v);
      nums.appendChild(c);
    });
    row.appendChild(nums);
    if (g.dep) row.appendChild(div('isum-sub', '<span class="badge badge-deposit">มัดจำ ' + g.dep + ' ชิ้น</span>'));
    if (vs.length) {
      var vl = div('isum-vars');
      vs.forEach(function(v) {
        var vr = div('isum-var');
        var vn = document.createElement('span'); vn.textContent = v.name; vr.appendChild(vn);
        vr.appendChild(div('isum-var-n', v.qty + ' ชิ้น · ' + escapeHtml(yen(v.yuan)) + ' · ' + escapeHtml(baht(v.full))));
        vl.appendChild(vr);
      });
      row.appendChild(vl);
    }
    grid.appendChild(row);
  });

  var foot = div('isum-foot');
  foot.appendChild(div('isum-foot-t', list.length + ' สินค้า · <strong>' + sumQty + '</strong> ชิ้น · <strong>' + escapeHtml(yen(sumYuan)) + '</strong> · <strong>' + escapeHtml(baht(sumFull)) + '</strong>'));
  foot.appendChild(makeBtn('btn btn-ghost btn-sm', uiIcon('clipboard') + ' คัดลอกเป็นตาราง', function() {
    // One row per variant (or per product without variants), plus a total row
    var plain = function(n) { return String(Math.round((Number(n) || 0) * 100) / 100); };
    var unitPlain = function(set) { var v = Object.keys(set).map(Number).sort(function(a, b) { return a - b; }); return v.length > 1 ? v[0] + '-' + v[v.length - 1] : plain(v[0]); };
    var cell = function(t) { return String(t).replace(/[\t\n\r]+/g, ' '); };
    var rows = [['สินค้า', 'จำนวน', 'ราคาหยวน', 'รวมราคาหยวน', 'ราคา Full (THB)', 'Total Full']];
    list.forEach(function(g) {
      var vs = Object.keys(g.variants);
      if (!vs.length) rows.push([g.name, g.qty, unitPlain(g.yu), plain(g.yuan), unitPlain(g.fu), plain(g.full)]);
      else vs.forEach(function(k) {
        var v = g.variants[k];
        rows.push([g.name + ' (' + k + ')', v.qty, unitPlain(v.yu), plain(v.yuan), unitPlain(v.fu), plain(v.full)]);
      });
    });
    rows.push(['รวม', sumQty, '', plain(sumYuan), '', plain(sumFull)]);
    var text = rows.map(function(r) { return r.map(cell).join('\t'); }).join('\n');
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
      .then(function() { toast('คัดลอกแล้ว — วางใน Google Sheets / Excel ได้เลย', 'success'); }, function() { toast('คัดลอกไม่สำเร็จ', 'error'); });
  }));
  wrap.appendChild(foot);
  return wrap;
}

// Order counts + money at a glance: one bar of collected vs still to collect
function orderMoneyCard(m) {
  var box = div('ostat');
  var counts = div('ostat-counts');
  [[m.orders, 'คำสั่งซื้อ'], [m.customers, 'ลูกค้า'], [m.pieces, 'ชิ้น']].forEach(function(c) {
    var s = document.createElement('span');
    var b = document.createElement('b'); b.textContent = Number(c[0]).toLocaleString('en-US'); s.appendChild(b);
    s.appendChild(document.createTextNode(' ' + c[1])); counts.appendChild(s);
  });
  box.appendChild(counts);

  var got = m.total - (m.known ? m.owed : 0);
  var pct = m.total > 0 ? Math.round(got / m.total * 100) : 100;
  var top = div('ostat-money');
  var tl = div('ostat-total');
  tl.appendChild(div('ostat-label', 'ยอดรวมทั้งหมด'));
  var tv = div('ostat-big'); tv.textContent = fmt(m.total); tl.appendChild(tv);
  top.appendChild(tl);
  var pc = div('ostat-pct'); pc.textContent = m.known ? 'เก็บแล้ว ' + pct + '%' : '…'; top.appendChild(pc);
  box.appendChild(top);

  var bar = div('ostat-bar'); bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', 'เก็บแล้ว ' + pct + '%');
  var fill = div('ostat-fill'); fill.style.width = (m.known ? pct : 0) + '%'; bar.appendChild(fill);
  box.appendChild(bar);

  var leg = div('ostat-legend');
  function item(cls, label, val, sub) {
    var it = div('ostat-item ' + cls);
    it.appendChild(div('ostat-label', '<i></i>' + label));
    var v = div('ostat-val'); v.textContent = val; it.appendChild(v);
    if (sub) it.appendChild(div('ostat-sub', sub));
    leg.appendChild(it);
  }
  item('got', 'ได้รับแล้ว', m.known ? fmt(got) : '…', m.depSum > 0 ? 'มัดจำ ' + escapeHtml(fmt(m.depSum)) : '');
  if (m.depSum > 0 || m.owed > 0) {
    var sub = !m.known ? '' : m.owed <= 0 ? 'เก็บครบแล้ว' :
      'ยังไม่ออกบิล ' + escapeHtml(fmt(m.owed - m.owedBilled)) + (m.owedBilled > 0 ? ' · รอโอน ' + escapeHtml(fmt(m.owedBilled)) : '');
    item('owe', 'ยังไม่เก็บ', m.known ? fmt(m.owed) : '…', sub);
  }
  box.appendChild(leg);
  return box;
}

// Paid shipping bills, for what deposits still owe; fetched again each time orders load
var _paidBills = null, _paidBillsLoading = false;
function loadPaidBills() {
  if (_paidBills || _paidBillsLoading) return;
  _paidBillsLoading = true;
  apiCall('adminGetPaidBillIds').then(function(r) {
    _paidBillsLoading = false;
    var m = {};
    if (r.status === 'Success') (r.ids || []).forEach(function(id) { m[id] = true; });
    _paidBills = m;
    if (currentPanel === 'orders' && _ordLast && document.body.contains(_ordLast.holder)) renderOrdersTable(_ordLast.orders, _ordLast.holder, _ordLast.isAllView);
  });
}

function renderOrdersTable(orders, holder, isAllView) {
  holder.innerHTML = ''; _ordSearch = null;
  var moneySlot = el('ordMoneySlot'), foldMoney = el('ordFoldMoney');
  if (moneySlot) moneySlot.innerHTML = ''; if (foldMoney) foldMoney.textContent = '';
  if (!orders || !orders.length) { holder.appendChild(div('state-empty', uiIcon('inbox') + ' ยังไม่มีคำสั่งซื้อค่ะ')); return; }

  // Sort by timestamp descending so newest are at the top
  orders.sort(function(a, b) { return new Date(b.timestamp) - new Date(a.timestamp); });

  // Range + view controls; everything below (stats, cards, summary) uses the range
  var allOrders = orders;
  _ordLast = { orders: allOrders, holder: holder, isAllView: isAllView };
  orders = ordersInRange(allOrders);
  if (!orders.length) { holder.appendChild(div('state-empty', 'ไม่มีคำสั่งซื้อในช่วงวันที่นี้')); return; }

  loadPaidBills();
  var totalRev = 0, uCust = {}, totalItems = 0, depSum = 0, depRest = 0, depOwed = 0, owedBilled = 0;
  for (var i = 0; i < orders.length; i++) {
    var oi = orders[i];
    if (oi.status !== 'ยกเลิก') { // cancelled orders aren't money in or owed
      totalRev += Number(oi.total) || 0;
      if (oi.payType === 'Deposit') { // deposits taken, and what is still to come on them
        depSum += Number(oi.total) || 0;
        var dFull = Number(oi.totalFull) || (Number(oi.fullPrice) || 0) * (Number(oi.qty) || 0);
        var rest = dFull > Number(oi.total) ? dFull - Number(oi.total) : 0;
        depRest += rest;
        // The rest is collected with the shipping bill: paid bill or already shipped = not owed
        if (!oi.shippedAt && !(oi.deliveryId && _paidBills && _paidBills[oi.deliveryId])) {
          depOwed += rest;
          if (oi.deliveryId) owedBilled += rest; // on a bill sent to the customer, waiting for the transfer
        }
      }
    }
    uCust[orders[i].customer] = true;
    if (orders[i].payType !== 'Gift') totalItems += Number(orders[i].qty) || 0; // gifts aren't sold pieces
  }

  var money = { orders: orders.length, customers: Object.keys(uCust).length, pieces: totalItems,
    total: totalRev + depRest, owed: depOwed, owedBilled: owedBilled, depSum: depSum, known: !!_paidBills };
  (moneySlot || holder).appendChild(orderMoneyCard(money));
  if (foldMoney) {
    var gotPct = money.total > 0 ? Math.round((money.total - money.owed) / money.total * 100) : 100;
    foldMoney.textContent = baht(money.total) + (money.known ? ' · เก็บแล้ว ' + gotPct + '%' : '');
  }

  var card = div('section-card');
  var hdr = div('section-card-header');
  hdr.appendChild(div('section-card-title', _ordView === 'items' ? uiIcon('chart') + ' สรุปยอดขายตามสินค้า' : uiIcon('receipt') + ' รายการคำสั่งซื้อ'));

  var rightWrap = document.createElement('div');
  rightWrap.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:flex-end;';

  var openShopBtn = makeBtn('btn btn-ghost btn-sm', uiIcon('link') + ' เปิดชีต', function() {
    var targetUrl = '';

    if (isAllView) {
      if (!selectedSheetId || selectedSheetId === 'ALL') {
        toast('กรุณาเลือกร้านค้าก่อน', 'error');
        return;
      }
      for (var i = 0; i < allLists.length; i++) {
        if (allLists[i].sheetId === selectedSheetId) {
          targetUrl = allLists[i].url || '';
          break;
        }
      }
    } else {
      for (var j = 0; j < allLists.length; j++) {
        if (allLists[j].sheetId === selectedSheetId) {
          targetUrl = allLists[j].url || '';
          break;
        }
      }
    }

    if (!targetUrl) {
      toast('ไม่พบลิงก์ร้านค้า', 'error');
      return;
    }

    window.open(toMainSheetUrl(targetUrl), '_blank');
  });

  var searchWrap = div('search-row');
  searchWrap.innerHTML = SVG_SEARCH;
  var searchInp = document.createElement('input');
  searchInp.placeholder = 'ค้นหาลูกค้า / เบอร์ / สินค้า / แท็ก';
  searchInp.oninput = function() { filterOrderRows(this.value); };
  searchWrap.appendChild(searchInp);

  // Multi-select delete — only in single-list view (rowIndex maps to that list's orders)
  var delSelBtn = null;
  if (!isAllView) {
    delSelBtn = makeBtn('btn btn-danger btn-sm', uiIcon('trash') + ' ลบที่เลือก', function() { confirmDeleteSelectedOrders(); });
    delSelBtn.id = 'orderDelSelBtn';
  }
  // เปิดชีต only when the picked list has a sheet linked (never in the all-lists view)
  var hasSheet = selectedSheetId && selectedSheetId !== 'ALL' && allLists.some(function(l) { return l.sheetId === selectedSheetId && l.url; });
  if (hasSheet) rightWrap.appendChild(openShopBtn);
  var stick = div('ord-stick'); stick.appendChild(searchWrap);

  hdr.appendChild(rightWrap);
  card.appendChild(hdr);
  card.appendChild(stick);

  if (_ordView === 'items') { card.appendChild(buildItemSummary(orders)); holder.appendChild(card); return; }

  // ── One card per checkout (Shopee-cart style) ──
  //   ☐ @customer · 08x…                 9 ส.ค. 17:28
  //   ☐ สุ่มโปสการ์ด …                 ×2      ฿240
  //   ☐ การ์ดฟิล์ม … [มัดจำ]            ×1      ฿30
  //   2 รายการ · 3 ชิ้น   ค้างชำระ ฿90    รวม ฿270
  function formatDate(dStr) {
    if (!dStr) return '—';
    var d = new Date(dStr);
    if (isNaN(d.getTime())) return dStr;
    return d.toLocaleDateString('th-TH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function statusKey(o) { return o.shippedAt ? 'S|' + o.shippedAt + '|' + o.tracking : 'T|' + (o.status || ''); }
  function statusText(o) {
    if (o.shippedAt) return 'ส่งแล้ว ' + formatDate(o.shippedAt) + (o.tracking ? ' · ' + o.tracking : '');
    return o.status === 'ยกเลิก' ? '✕ ยกเลิก' : o.status ? '• ' + o.status : '';
  }
  function statusClass(o) { return o.shippedAt ? '' : o.status === 'ยกเลิก' ? ' cancel' : o.status ? ' custom' : ''; }
  // Items of one checkout share checkout_id; older rows fall back to same list + customer + minute
  var groups = [], byKey = {};
  orders.forEach(function(o) {
    var key = o.checkoutId ? 'c:' + o.checkoutId : 't:' + (o.shopName || '') + '|' + o.customer + '|' + String(o.timestamp || '').slice(0, 16);
    if (!byKey[key]) { byKey[key] = { first: o, items: [] }; groups.push(byKey[key]); }
    byKey[key].items.push(o);
  });

  // Move items into another customer's checkout of the same list
  function canMove(items, tg) {
    var o0 = tg.items[0];
    if (o0.remark === 'POS' || items.some(function(o) { return o.remark === 'POS'; })) { toast('ย้ายรายการหน้าร้าน (POS) ไม่ได้', 'error'); return false; }
    if (items.some(function(o) { return o.listId !== o0.listId; })) { toast('ย้ายได้เฉพาะภายในรายการสั่งซื้อเดียวกัน', 'error'); return false; }
    return true;
  }
  function moveItems(items, tg) {
    if (!canMove(items, tg)) return;
    var to = tg.items[0];
    askConfirm('ย้าย ' + items.length + ' รายการไปเป็นของ ' + to.customer + '?\n(สลิปที่ส่งมาแล้วยังอยู่กับลูกค้าเดิม)', 'ย้าย').then(function(ok) {
      if (ok) moveNow(items, to);
    });
  }
  function moveNow(items, to) {
    apiCall('adminMoveOrderItems', items.map(function(o) { return o.id; }), to.id).then(function(res) {
      if (res.status !== 'Success') { toast(res.message || 'ย้ายไม่สำเร็จ', 'error'); return; }
      items.forEach(function(o) {
        o.customer = res.customer; o.remark = res.remark; o.checkoutId = res.checkoutId; o.timestamp = res.timestamp; o.deliveryId = '';
      });
      toast('ย้ายแล้ว ' + res.moved + ' รายการ', 'success');
      renderOrdersTable(_ordLast.orders, _ordLast.holder, _ordLast.isAllView);
    });
  }
  // Tap version: pick items and the order to move them to
  function openMoveModal(g) {
    var targets = groups.filter(function(x) {
      return x !== g && x.first.listId === g.first.listId && x.first.remark !== 'POS';
    });
    if (!targets.length) { toast('ไม่มีออเดอร์อื่นในรายการนี้', 'error'); return; }
    el('modalBody').innerHTML = '';
    var pf = div('modal-field'); var pl = document.createElement('label'); pl.textContent = 'สินค้าที่จะย้าย'; pf.appendChild(pl);
    var boxes = g.items.map(function(o) {
      var row = document.createElement('label'); row.className = 'ship-pick';
      var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = true; row.appendChild(cb);
      var t = document.createElement('span'); t.textContent = o.product + ' ×' + o.qty; row.appendChild(t);
      pf.appendChild(row); return cb;
    });
    el('modalBody').appendChild(pf);
    var tf = div('modal-field'); var tl = document.createElement('label'); tl.htmlFor = 'moveTarget'; tl.textContent = 'ย้ายไปออเดอร์ของ'; tf.appendChild(tl);
    var sel = document.createElement('select'); sel.id = 'moveTarget';
    targets.forEach(function(x, i) {
      var e = document.createElement('option'); e.value = i;
      e.textContent = x.first.customer + ' · ' + new Date(x.first.timestamp).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) + ' · ' + x.items.length + ' รายการ';
      sel.appendChild(e);
    });
    tf.appendChild(sel); el('modalBody').appendChild(tf);
    openModal('&#x21C4; ย้ายสินค้า · ' + escapeHtml(g.first.customer), '', function() {
      var chosen = g.items.filter(function(o, i) { return boxes[i].checked; });
      if (!chosen.length) { toast('กรุณาเลือกอย่างน้อย 1 รายการ', 'error'); return; }
      closeModal(); moveItems(chosen, targets[Number(sel.value)]);
    }, 'ย้าย');
  }

  var list = div('olist'); list.id = 'ordersDataTable';
  masonry(list);
  // Which order this card is for its customer in that round: first, or added later (2nd, 3rd …),
  // and which bill (gift count) it's on when they have more than one
  var seqOf = null;
  function orderSeq(o0) {
    if (!seqOf) {
      seqOf = {};
      var by = {};
      ((_ordLast && _ordLast.orders) || []).forEach(function(o) {
        if (o.remark === 'POS') return;
        var k = o.listId + '|' + normCust(o.customer), ck = o.checkoutId || ('t:' + String(o.timestamp || '').slice(0, 16));
        var c = (by[k] = by[k] || {})[ck];
        if (!c) c = by[k][ck] = { ck: ck, at: String(o.timestamp || ''), bill: o.billNo || 1 };
        if (String(o.timestamp || '') < c.at) c.at = String(o.timestamp || '');
      });
      Object.keys(by).forEach(function(k) {
        var list = Object.keys(by[k]).map(function(c) { return by[k][c]; }).sort(function(a, b) { return a.at.localeCompare(b.at); });
        var bills = {}; list.forEach(function(c) { bills[c.bill] = true; });
        list.forEach(function(c, i) { seqOf[k + '|' + c.ck] = { n: i + 1, of: list.length, first: list[0].at, bill: c.bill, bills: Object.keys(bills).length }; });
      });
    }
    return seqOf[o0.listId + '|' + normCust(o0.customer) + '|' + (o0.checkoutId || ('t:' + String(o0.timestamp || '').slice(0, 16)))];
  }
  // Paid or not, per order: slips pay oldest first (js/paid.js); marked paid / arrived /
  // billed / shipped counts too. POS sales are paid at the till.
  var paidSet = null, creditSet = null;
  // Leftover slip money for one customer in one round, until it goes on a delivery bill
  function creditChip(o0, items) {
    if (!window.Paid || !_ordPayments) return null;
    if (!creditSet) creditSet = Paid.state((_ordLast && _ordLast.orders) || [], _ordPayments).credit;
    var c = creditSet[o0.listId + '|' + Paid.key(o0.customer)] || 0;
    if (c <= 0 || items.some(function(o) { return o.deliveryId; })) return null;
    var ch = document.createElement('span'); ch.className = 'ocard-credit';
    ch.textContent = 'เครดิต ' + baht(c);
    ch.title = 'เงินที่โอนเกินมา (เช่น มัดจำของออเดอร์ที่ยกเลิก) — หักจากบิลส่วนที่เหลือ + ค่าส่งให้อัตโนมัติเมื่อส่งบิล';
    return ch;
  }
  function orderPaid(o) {
    if (!paidSet) paidSet = window.Paid ? Paid.paidOrders((_ordLast && _ordLast.orders) || [], _ordPayments) : {};
    return !!(paidSet[o.id] || PAID_RE.test(o.status || '') || o.shippedAt || o.deliveryId);
  }
  // In one round the round's name in front of every product says nothing: "… - สุ่มโปสการ์ด Box" → "สุ่มโปสการ์ด Box"
  function shortProduct(o) {
    var n = String(o.product || '');
    if (o.payType === 'Gift') return n.replace(/^ของแถม\s*:\s*/, '');
    var r = isAllView ? '' : String(o.shopName || selectedSheetName || '').trim();
    if (r && n.toLowerCase().indexOf(r.toLowerCase()) === 0) n = n.slice(r.length).replace(/^[\s\-–:]+/, '') || n;
    return n;
  }
  function drawCard(g) {
    var o0 = g.first, sum = 0, pcs = 0, owed = 0, fullSum = 0, gifts = 0, lines = 0, anyDep = false;
    var gc = div('ocard');

    var head = div('ocard-head');
    if (!isAllView) {
      var gSel = document.createElement('input'); gSel.type = 'checkbox'; gSel.className = 'ocard-sel';
      gSel.setAttribute('aria-label', 'เลือกคำสั่งซื้อทั้งหมดของ ' + o0.customer);
      head.appendChild(selHit(gSel));
    }
    var who = div('ocard-who');
    var nm = document.createElement('span'); nm.className = 'ocard-name'; nm.textContent = o0.customer || '—'; who.appendChild(nameRow(nm, o0.customer));
    var sub = div('ocard-sub');
    if (isAllView && o0.shopName) { var shop = document.createElement('span'); shop.className = 'ocard-shop'; shop.textContent = o0.shopName; sub.appendChild(shop); }
    if (o0.remark) {
      var tel = String(o0.remark).replace(/[^\d+]/g, '');
      var ph = document.createElement(tel.length >= 9 ? 'a' : 'span'); ph.className = 'ocard-phone'; ph.textContent = o0.remark;
      if (tel.length >= 9) ph.href = 'tel:' + tel;
      sub.appendChild(ph);
    }
    var seq = o0.remark !== 'POS' ? orderSeq(o0) : null;
    if (seq && seq.of > 1) {
      var tag = document.createElement('span');
      tag.className = 'ocard-seq' + (seq.n > 1 ? ' added' : '');
      tag.textContent = seq.n > 1 ? '＋ สั่งเพิ่ม · ครั้งที่ ' + seq.n : 'สั่งครั้งแรก';
      if (seq.n > 1) tag.title = 'สั่งเพิ่มหลังออเดอร์แรก (' + formatDate(seq.first) + ')';
      sub.appendChild(tag);
      if (seq.n > 1) gc.classList.add('ocard-added');
    }
    if (seq && seq.bills > 1) {
      var bt = document.createElement('span'); bt.className = 'ocard-bill'; bt.textContent = 'บิล ' + seq.bill;
      bt.title = 'ของแถมนับแยกตามบิล'; sub.appendChild(bt);
    }
    if (o0.remark !== 'POS') {
      var payable = g.items.filter(function(o) { return o.payType !== 'Gift' && o.status !== 'ยกเลิก'; });
      var nPaid = payable.filter(orderPaid).length;
      if (payable.length) {
        var pp = document.createElement('span');
        pp.className = 'ocard-pay ' + (nPaid === payable.length ? 'paid' : nPaid ? 'part' : 'wait');
        pp.textContent = nPaid === payable.length ? '✓ ชำระแล้ว' : nPaid ? 'ชำระบางส่วน' : 'รอชำระ';
        sub.appendChild(pp);
      }
    }
    if (sub.childNodes.length) who.appendChild(sub);
    head.appendChild(who);
    var time = div('ocard-time'); time.textContent = formatDate(o0.timestamp); head.appendChild(time);
    gc.appendChild(head);

    // Each item has one status (shipped + tracking, cancelled, a custom
    // label, or waiting). When all items share one, the card shows it once.
    var stKeys = {};
    g.items.forEach(function(o) { stKeys[statusKey(o)] = true; });
    var oneStatus = Object.keys(stKeys).length === 1;

    var items = div('ocard-items');
    g.items.forEach(function(o) {
      var isDep = o.payType === 'Deposit', isGift = o.payType === 'Gift', live = o.status !== 'ยกเลิก';
      // cancelled lines stay listed (crossed out) but count for nothing
      if (live) sum += Number(o.total) || 0;
      if (isGift) { if (live) gifts += Number(o.qty) || 0; }
      else if (live) { pcs += Number(o.qty) || 0; lines++; fullSum += Math.max(Number(o.totalFull) || 0, Number(o.total) || 0); }
      if (isDep) anyDep = true;
      if (live && isDep && Number(o.totalFull) > Number(o.total)) owed += Number(o.totalFull) - Number(o.total);
      var it = div('oitem');
      if (!isAllView) {
        var sel = document.createElement('input'); sel.type = 'checkbox'; sel.className = 'order-sel';
        sel.setAttribute('data-row', o.rowIndex); sel.setAttribute('aria-label', 'เลือก ' + o.product);
        sel._order = o; // for อัปเดตสถานะ on the selected items
        it.appendChild(selHit(sel));
      }
      var info = div('oitem-info');
      var pn = div('oitem-name'); pn.textContent = shortProduct(o); pn.title = o.product; info.appendChild(pn);
      if (!isGift) {
        var tg = Object.assign({}, itemTags(o.product, o.listId));
        if (!isAllView) delete tg.series; // the round is already chosen
        var oTags = tagMinis(tg); if (oTags) info.appendChild(oTags);
      }
      // Every item says how it was paid: deposit (with its full price) or full
      info.appendChild(isDep
        ? div('oitem-sub', '<span class="badge badge-deposit">มัดจำ</span> ราคาเต็ม ' + escapeHtml(baht(o.totalFull || o.fullPrice * o.qty)))
        : o.payType === 'Gift'
          ? div('oitem-sub', '<span class="badge badge-gift">ของแถม</span>')
          : div('oitem-sub', '<span class="badge badge-full">จ่ายเต็ม</span>'));
      if (!oneStatus && statusText(o)) {
        var os = div('oitem-ship' + statusClass(o)); os.textContent = statusText(o);
        info.appendChild(os);
      }
      it.appendChild(info);
      var qty = div('oitem-qty'); qty.textContent = '×' + o.qty; it.appendChild(qty);
      var pr = div('oitem-price'); pr.textContent = baht(o.total); it.appendChild(pr);
      if (o.remark !== 'POS') dragSource(it, function() { return { move: [o], from: g }; });
      items.appendChild(it);
    });
    gc.appendChild(items);
    var nt = noteLine(g.items); if (nt) gc.appendChild(nt);
    if (o0.remark !== 'POS') {
      dragSource(gc, function() { return { move: g.items, from: g }; });
      dropZone(gc, function(d) { if (d.move && d.from !== g) moveItems(d.move, g); });
    }

    var foot = div('ocard-foot');
    var cnt = div('ocard-count'); cnt.textContent = lines + ' รายการ · ' + pcs + ' ชิ้น' + (gifts ? ' · ของแถม ' + gifts : ''); foot.appendChild(cnt);
    if (owed > 0) { var ow = div('ocard-owed'); ow.textContent = 'ค้าง ' + baht(owed); ow.title = 'ส่วนที่เหลือของสินค้ามัดจำ (ชำระเมื่อของถึงไทย)'; foot.appendChild(ow); }
    if (!g.inBox) { var cr1 = creditChip(o0, g.items); if (cr1) foot.appendChild(cr1); }
    var tot = div('ocard-total');
    tot.innerHTML = (anyDep ? 'มัดจำ' : 'รวม') + ' <strong>' + escapeHtml(baht(sum)) + '</strong>' +
      (anyDep && fullSum > sum ? '<small class="ocard-full">ยอดเต็ม ' + escapeHtml(baht(fullSum)) + '</small>' : '');
    foot.appendChild(tot);
    gc.appendChild(foot);

    var shippedN = g.items.filter(function(o) { return o.shippedAt; }).length;
    var waiting = g.items.filter(isWaiting).length;
    var allCancelled = oneStatus && !g.items[0].shippedAt && g.items[0].status === 'ยกเลิก';
    var ship = div('ocard-ship' + (allCancelled ? ' cancel' : !waiting ? ' done' : waiting < g.items.length ? ' part' : ''));
    var stText = oneStatus ? statusText(g.items[0]) : shippedN ? 'ส่งแล้ว ' + shippedN + '/' + g.items.length + ' รายการ' : 'หลายสถานะ';
    if (stText) { var st = div('ocard-ship-info'); st.textContent = stText; ship.appendChild(st); }
    var row = div('ocard-acts'); ship.appendChild(row);
    // Slips this customer sent for this list
    var pays = _ordPayments.filter(function(p) { return p.listId === o0.listId && normCust(p.customer) === normCust(o0.customer); });
    if (pays.length) {
      row.appendChild(makeBtn('btn btn-ghost btn-sm', uiIcon('receipt') + ' สลิป (' + pays.length + ')',
        (function(ps, who) { return function() { openPaymentsModal(ps, who); }; })(pays, o0.customer)));
    }
    if (o0.remark !== 'POS') {
      var mvBtn = makeBtn('btn btn-ghost btn-sm touch-only', '&#x21C4; ย้าย', (function(gr) { return function() { openMoveModal(gr); }; })(g));
      mvBtn.title = 'ย้ายสินค้าไปออเดอร์ของลูกค้าคนอื่น (หรือลากสินค้าไปวางบนการ์ดอื่น)';
      row.appendChild(mvBtn);
      var addBtn = makeBtn('btn btn-ghost btn-sm', '&#x2B; เพิ่มสินค้า', (function(gr) { return function() { openAddItemsModal(gr.items[0], gr.items[0].billNo || 1); }; })(g));
      addBtn.title = 'เพิ่มสินค้าให้ลูกค้าคนนี้ ของแถมนับรวมกับบิลนี้ แล้วแจ้งยอดที่ต้องโอนเพิ่ม';
      row.appendChild(addBtn);
      // ลบบิล sits behind ⋯, away from the everyday buttons
      var moreBtn = makeBtn('btn btn-ghost btn-sm ocard-more', uiIcon('more'), (function(items, who, paid) { return function() { openOrderCardMenu(items, who, paid); }; })(g.items, o0.customer, pays.length));
      moreBtn.type = 'button'; moreBtn.title = 'เพิ่มเติม'; moreBtn.setAttribute('aria-label', 'เพิ่มเติม: ลบบิล ' + (o0.customer || ''));
      row.appendChild(moreBtn);
    }
    if (!row.childNodes.length) row.remove();
    ship.appendChild(makeBtn('btn btn-sm ocard-main ' + (waiting ? 'btn-primary' : 'btn-ghost'), waiting ? uiIcon('box') + ' อัปเดตสถานะ' : uiIcon('edit') + ' แก้ไขสถานะ',
      (function(items) { return function() { openStatusModal(items); }; })(g.items)));
    gc.appendChild(ship);

    return gc;
  }
  // Cards are drawn ORD_PAGE at a time (a thousand at once is slow on phones):
  // the next lot is added when the bottom comes near, or on a tap. Search looks
  // through every order, drawn or not, then draws the matches the same way.
  function groupSearch(g) {
    if (g.search) return g.search;
    var s = [g.first.customer, g.first.remark, g.first.shopName || ''];
    g.items.forEach(function(o) { s.push(o.tracking || '', o.status || '', o.product, tagSearchWords(o.product, o.listId)); });
    return (g.search = s.join(' ').toLowerCase());
  }
  // One box per customer per round: their orders together, first order on top, the box
  // placed where their newest order falls in the list. A single order is just its card.
  function boxes(gs) {
    var out = [], at = {};
    gs.forEach(function(g) {
      var o = g.first, k = o.remark === 'POS' ? 'pos|' + out.length : o.listId + '|' + normCust(o.customer);
      if (at[k] === undefined) { at[k] = out.length; out.push([]); }
      out[at[k]].push(g);
    });
    out.forEach(function(b) { b.sort(function(x, y) { return String(x.first.timestamp || '').localeCompare(String(y.first.timestamp || '')); }); });
    return out;
  }
  function drawBox(b) {
    if (b.length === 1) return drawCard(b[0]);
    b.forEach(function(g) { g.inBox = true; });
    var box = div('ogroup'), o0 = b[0].first, total = 0, owed = 0, dep = false;
    b.forEach(function(g) { g.items.forEach(function(o) {
      if (o.status === 'ยกเลิก') return; // cancelled: not owed, not paid for
      total += Number(o.total) || 0; if (o.payType === 'Deposit') dep = true;
      // same as each card's ค้างชำระ: the rest of deposit items
      if (o.payType === 'Deposit' && Number(o.totalFull) > Number(o.total)) owed += Number(o.totalFull) - Number(o.total);
    }); });
    var head = div('ogroup-head');
    var nm = document.createElement('span'); nm.className = 'ogroup-name'; nm.textContent = o0.customer || '—'; head.appendChild(nameRow(nm, o0.customer));
    var info = document.createElement('span'); info.className = 'ogroup-info';
    info.textContent = b.length + ' ออเดอร์' + (isAllView && o0.shopName ? ' · ' + o0.shopName : '') + ' · ' + (dep ? 'มัดจำ ' : 'รวม ') + baht(total);
    head.appendChild(info);
    if (owed > 0) { var ow = document.createElement('span'); ow.className = 'ogroup-owed'; ow.textContent = 'ค้าง ' + baht(owed); head.appendChild(ow); }
    var cr = creditChip(o0, [].concat.apply([], b.map(function(g) { return g.items; }))); if (cr) head.appendChild(cr);
    box.appendChild(head);
    b.forEach(function(g) { box.appendChild(drawCard(g)); });
    return box;
  }
  var shown = boxes(groups), drawn = 0, refreshDelBtn = null;
  var more = makeBtn('btn btn-ghost olist-more', '', function() { drawMore(); });
  function drawMore(all) {
    var end = all ? shown.length : Math.min(shown.length, drawn + ORD_PAGE), frag = document.createDocumentFragment();
    for (; drawn < end; drawn++) frag.appendChild(drawBox(shown[drawn]));
    list.appendChild(frag);
    var left = 0; for (var i = drawn; i < shown.length; i++) left += shown[i].length;
    more.style.display = left || !shown.length ? '' : 'none';
    more.disabled = !left;
    more.textContent = left ? 'แสดงอีก · เหลือ ' + left + ' คำสั่งซื้อ' : 'ไม่พบคำสั่งซื้อที่ค้นหา';
  }
  _ordSearch = function(term) {
    term = String(term || '').toLowerCase().trim();
    shown = boxes(term ? groups.filter(function(g) { return groupSearch(g).indexOf(term) !== -1; }) : groups);
    drawn = 0; list.innerHTML = ''; drawMore();
    if (refreshDelBtn) refreshDelBtn();
  };
  drawMore();
  card.appendChild(list);
  card.appendChild(more);
  if (window.IntersectionObserver) {
    new IntersectionObserver(function(en) { if (en[0].isIntersecting && drawn < shown.length) drawMore(); }, { rootMargin: '800px' }).observe(more);
  }

  // Toolbar under the heading (single list only — delete addresses that list's
  // rows): เลือกทั้งหมด · tags · อัปเดตสถานะ · ลบ. Every item has a tick box, so single
  // items can be picked too; the two actions work on whatever is ticked.
  if (!isAllView) {
    list.classList.add('selecting');
    var acts = div('otool-row'); stick.appendChild(acts);
    var allBtn = makeBtn('btn btn-ghost btn-sm obar-toggle', '', function() {
      var every = allTicked();
      // Select-all covers every order matching the current search, so the rest are drawn first
      // ponytail: draws them all at once; fine for a rare bulk action, slow past a few thousand
      if (!every) drawMore(true);
      list.querySelectorAll('.order-sel').forEach(function(cb) { cb.checked = !every; });
      refreshDelBtn();
    });
    allBtn.type = 'button';
    delSelBtn.style.display = '';
    delSelBtn.className = 'btn btn-danger btn-sm obar-toggle';
    var stBtn = makeBtn('btn btn-primary btn-sm obar-toggle', '', function() {
      var items = [].map.call(list.querySelectorAll('.order-sel:checked'), function(cb) { return cb._order; }).filter(Boolean);
      if (!items.length) { toast('ยังไม่ได้เลือกคำสั่งซื้อ', 'error'); return; }
      openStatusModal(items, { bulk: true });
    });
    stBtn.type = 'button';
    acts.appendChild(allBtn); acts.appendChild(stBtn); acts.appendChild(delSelBtn);
  }
  holder.appendChild(card);

  if (!isAllView) {
    var allTicked = function() {
      var boxes = list.querySelectorAll('.order-sel');
      return drawn >= shown.length && boxes.length > 0 && list.querySelectorAll('.order-sel:checked').length === boxes.length;
    };
    refreshDelBtn = function() {
      var n = list.querySelectorAll('.order-sel:checked').length, c = n ? ' (' + n + ')' : '';
      delSelBtn.disabled = !n; stBtn.disabled = !n;
      delSelBtn.innerHTML = uiIcon('trash') + ' ลบ' + c;
      stBtn.innerHTML = uiIcon('box') + ' อัปเดต<span class="obar-long">สถานะ</span>' + c;
      var every = allTicked();
      allBtn.innerHTML = every ? '&#x2715; ไม่เลือก' : uiIcon('checkAll') + ' <span class="obar-long">เลือก</span>ทั้งหมด';
      allBtn.className = 'btn btn-sm obar-toggle ' + (every ? 'btn-primary' : 'btn-ghost');
      // A card's box mirrors its items: all → checked, some → dash
      list.querySelectorAll('.ocard').forEach(function(c) {
        var all = c.querySelectorAll('.order-sel'), on = c.querySelectorAll('.order-sel:checked').length;
        var gs = c.querySelector('.ocard-sel'); gs.checked = on === all.length; gs.indeterminate = on > 0 && on < all.length;
      });
    };
    // Tag chips after the toolbar buttons (scroll sideways): tap "พวงกุญแจ" to tick every
    // keychain in this list, then ลบ / อัปเดตสถานะ in the top bar; tap again to untick.
    // Types first, then characters and series, each by how many items have it.
    var tagChips = [];
    if (_tagM) {
      var tagOf = function(o) { return o._tags || (o._tags = itemTags(o.product, o.listId)); };
      var seen = {};
      ['type', 'char', 'series'].forEach(function(k) {
        var cnt = {};
        orders.forEach(function(o) { (tagOf(o)[k] || []).forEach(function(t) { cnt[t] = (cnt[t] || 0) + 1; }); });
        Object.keys(cnt).sort(function(a, b) { return cnt[b] - cnt[a] || a.localeCompare(b); }).forEach(function(t) {
          if (seen[k + '|' + t]) return; seen[k + '|' + t] = true;
          tagChips.push({ kind: k, tag: t, n: cnt[t] });
        });
      });
    }
    if (tagChips.length) {
      var tagRow = div('slider-wrap otag-row');
      tagChips.forEach(function(c) {
        var has = function(o) { return (tagOf(o)[c.kind] || []).indexOf(c.tag) !== -1; };
        c.boxes = function() { return [].filter.call(list.querySelectorAll('.order-sel'), function(cb) { return cb._order && has(cb._order); }); };
        c.btn = makeBtn('btn btn-ghost btn-sm otag otag-' + c.kind, '', function() {
          var on = !c.btn.classList.contains('on');
          if (on) drawMore(true);
          c.boxes().forEach(function(cb) { cb.checked = on; });
          refreshDelBtn();
        });
        c.btn.type = 'button';
        c.btn.innerHTML = escapeHtml(c.tag) + ' <span class="otag-n">' + c.n + '</span>';
        tagRow.appendChild(c.btn);
      });
      // เลือกทั้งหมด · tags · อัปเดตสถานะ · ลบ
      acts.insertBefore(tagRow, stBtn);
      // Mouse wheel scrolls the chips sideways (their scrollbar is hidden to keep the row level)
      tagRow.addEventListener('wheel', function(ev) {
        if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX) && tagRow.scrollWidth > tagRow.clientWidth) { tagRow.scrollLeft += ev.deltaY; ev.preventDefault(); }
      }, { passive: false });
    }
    var baseRefresh = refreshDelBtn;
    refreshDelBtn = function() {
      baseRefresh();
      // A chip is lit while all its items are ticked
      tagChips.forEach(function(c) {
        var b = c.boxes(), on = drawn >= shown.length && b.length > 0 && b.every(function(cb) { return cb.checked; });
        c.btn.classList.toggle('on', on);
        c.btn.classList.toggle('btn-primary', on); c.btn.classList.toggle('btn-ghost', !on);
      });
    };
    refreshDelBtn();
    card.addEventListener('change', function(e) {
      if (e.target.classList.contains('ocard-sel')) {
        e.target.closest('.ocard').querySelectorAll('.order-sel').forEach(function(cb) { cb.checked = e.target.checked; });
      } else if (!e.target.classList.contains('order-sel')) return;
      refreshDelBtn();
    });
  }
}

// ⋯ on an order card: the rare, destructive actions
// A tick box inside a 44px label, so a thumb that lands near it still ticks it
// The tracking box with a camera button that reads the barcode on the parcel label
function trackScanRow(inp) {
  var row = div('trk-row'); row.appendChild(inp);
  var b = makeBtn('bcard-scan trk-scan', uiIcon('camera'), function() { scanBarcodeInto(inp, b); });
  b.type = 'button'; b.title = 'สแกนเลขพัสดุจากใบปะหน้า'; b.setAttribute('aria-label', b.title);
  row.appendChild(b); return row;
}
function selHit(cb) { var l = document.createElement('label'); l.className = 'osel-hit'; l.appendChild(cb); return l; }
function openOrderCardMenu(items, who, paid) {
  var body = el('modalBody'); body.innerHTML = '';
  var box = div('wh-more');
  var del = makeBtn('wh-more-item danger', '<span class="wh-more-ic" aria-hidden="true">' + uiIcon('trash', 22) + '</span><span><strong>ลบบิล</strong><small>ลบออเดอร์นี้ทั้งบิล (เช่น ลูกค้าไม่โอน) และคืนสต็อก · ถามก่อนลบ</small></span>',
    function() { closeModal(); confirmRemoveOrder(items, who, paid); });
  del.type = 'button'; box.appendChild(del);
  body.appendChild(box);
  openModal(escapeHtml(who || 'คำสั่งซื้อ'), '', null);
}

// A customer name with a small copy button after it (paste into chat / shipping)
var SVG_COPY = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
function nameRow(nameEl, name) {
  var row = document.createElement('span'); row.className = 'oname-row';
  row.appendChild(nameEl);
  name = String(name || '').trim();
  if (!name) return row;
  var b = document.createElement('button'); b.type = 'button'; b.className = 'oname-copy';
  b.title = 'คัดลอกชื่อ'; b.setAttribute('aria-label', 'คัดลอกชื่อ ' + name); b.innerHTML = SVG_COPY;
  b.onclick = function(e) {
    e.preventDefault(); e.stopPropagation(); // not a tap on the card
    // Fallback for browsers without the clipboard API: copy from a hidden textarea
    var legacy = function() {
      var ta = document.createElement('textarea'); ta.value = name; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0;'; document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (er) {}
      ta.remove(); return ok ? Promise.resolve() : Promise.reject();
    };
    (navigator.clipboard ? navigator.clipboard.writeText(name).catch(legacy) : legacy()).then(function() {
      b.classList.add('done'); b.innerHTML = '&#x2713;';
      setTimeout(function() { b.classList.remove('done'); b.innerHTML = SVG_COPY; }, 1200);
      toast('คัดลอกชื่อแล้ว: ' + name, 'success');
    }, function() { toast('คัดลอกไม่ได้ เลือกข้อความแล้วคัดลอกเองนะคะ', 'error'); });
  };
  row.appendChild(b);
  return row;
}

// Order-list picker for long lists: a button that opens a panel with a search
// box and the lists as cards (with a count each), instead of a plain <select>.
// items: [{ id, name, count }] — id '' is "all". onChange(id) after a pick.
function listCover(id) {
  for (var i = 0; i < allLists.length; i++) if (allLists[i].sheetId === id) return allLists[i].cover || allLists[i].image || '';
  return '';
}
function listPicker(items, value, onChange, label, placeholder) {
  var wrap = div('lp');
  // placeholder: shown while nothing is picked (no "all" choice, e.g. import target)
  var cur = items.filter(function(x) { return x.id === value; })[0] || (placeholder ? null : items[0]);
  var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'lp-btn';
  btn.setAttribute('aria-haspopup', 'true'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-label', label || 'รายการสั่งซื้อ');
  var bt = document.createElement('span'); bt.className = 'lp-btn-text' + (cur ? '' : ' lp-placeholder'); bt.textContent = cur ? cur.name : (placeholder || ''); btn.appendChild(bt);
  btn.appendChild(div('lp-caret', '&#x25BE;'));
  wrap.appendChild(btn);
  var panel = div('lp-panel'); panel.hidden = true;
  var sr = div('search-row'); sr.innerHTML = SVG_SEARCH;
  var inp = document.createElement('input'); inp.type = 'search'; inp.placeholder = 'ค้นหารายการสั่งซื้อ (' + items.filter(function(x) { return x.id !== ''; }).length + ' รายการ)';
  sr.appendChild(inp); panel.appendChild(sr);
  var grid = div('lp-grid'); panel.appendChild(grid);
  var none = div('lp-none', 'ไม่พบรายการที่ค้นหา'); none.hidden = true; panel.appendChild(none);
  var cards = items.map(function(x) {
    var c = document.createElement('button'); c.type = 'button';
    c.className = 'lp-card' + (x.id === '' ? ' lp-all' : '') + (cur && x.id === cur.id ? ' on' : '');
    // Lists get their cover like the shop's cards; "all" stays a plain bar
    if (x.id !== '') {
      var pic = div('lp-pic');
      var cover = listCover(x.id);
      if (cover) { var im = document.createElement('img'); im.src = cover; im.alt = ''; im.loading = 'lazy'; im.onerror = function() { im.remove(); }; pic.appendChild(im); }
      c.appendChild(pic);
      if (x.count !== undefined) { var bn = document.createElement('span'); bn.className = 'lp-count'; bn.textContent = x.count; pic.appendChild(bn); }
    }
    var nm = document.createElement('span'); nm.className = 'lp-name'; nm.textContent = x.name; c.appendChild(nm);
    if (x.id === '' && x.count !== undefined) { var n = document.createElement('span'); n.className = 'lp-count'; n.textContent = x.count; c.appendChild(n); }
    c.onclick = function() { close(); if (x.id !== (cur && cur.id)) onChange(x.id); };
    c._find = String(x.name || '').toLowerCase(); c._all = x.id === '';
    grid.appendChild(c); return c;
  });
  function filter() {
    var t = inp.value.toLowerCase().trim(), n = 0;
    cards.forEach(function(c) { var on = !t || c._all || c._find.indexOf(t) !== -1; c.hidden = !on; if (on && !c._all) n++; });
    none.hidden = !!n || !t;
  }
  inp.oninput = filter;
  inp.onkeydown = function(e) {
    if (e.key === 'Enter') { var first = cards.filter(function(c) { return !c.hidden && !c._all; })[0]; if (first) first.click(); }
    if (e.key === 'Escape') { close(); btn.focus(); }
  };
  wrap.appendChild(panel);
  function outside(e) { if (!wrap.contains(e.target)) close(); }
  function open() {
    panel.hidden = false; btn.setAttribute('aria-expanded', 'true'); wrap.classList.add('open');
    // Open toward the side with room: a picker near the right edge lines its panel up
    // with its own right side, so the panel never runs off the page (which made the
    // whole page slide sideways)
    panel.style.left = ''; panel.style.right = '';
    var r = wrap.getBoundingClientRect(), pw = panel.offsetWidth, vw = document.documentElement.clientWidth;
    if (r.left + pw > vw - 12) {
      if (r.right - pw >= 12) { panel.style.left = 'auto'; panel.style.right = '0'; }
      else { panel.style.left = (12 - r.left) + 'px'; panel.style.right = 'auto'; } // as far left as fits
    }
    inp.value = ''; filter(); setTimeout(function() { inp.focus(); }, 0);
    document.addEventListener('pointerdown', outside, true);
  }
  function close() {
    panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); wrap.classList.remove('open');
    document.removeEventListener('pointerdown', outside, true);
  }
  btn.onclick = function() { panel.hidden ? open() : close(); };
  panel.addEventListener('keydown', function(e) { if (e.key === 'Escape') { close(); btn.focus(); } });
  return wrap;
}

// Admin's own note on a checkout / bill: the first one its rows carry
function noteOf(items) { for (var i = 0; i < items.length; i++) if (items[i].adminNote) return items[i].adminNote; return ''; }
function noteLine(items) {
  var t = noteOf(items); if (!t) return null;
  var n = div('admin-note'); n.innerHTML = uiIcon('note') + ' ' + escapeHtml(t); n.title = 'โน้ตของแอดมิน (ลูกค้าไม่เห็น)'; return n;
}
// Edit a sent parcel or finished checkout: tracking number + courier (when
// something in it has shipped) and admin's own note. bill: the delivery bill
// that carries the number (iShip), if any. after(): redraw.
function openShipEdit(items, bill, after) {
  var shipped = items.filter(function(o) { return o.shippedAt; });
  var curTrk = (bill && bill.tracking) || (shipped[0] && shipped[0].tracking) || '';
  var curCourier = (bill && bill.tracking && bill.courier) || (shipped[0] && shipped[0].courier) || '';
  el('modalBody').innerHTML = '';
  var tf = null, inp = null, cs = null;
  if (shipped.length || (bill && bill.tracking)) {
    tf = div('modal-field');
    var lbl = document.createElement('label'); lbl.htmlFor = 'editTracking'; lbl.textContent = 'เลขพัสดุ'; tf.appendChild(lbl);
    inp = document.createElement('input'); inp.id = 'editTracking'; inp.autocomplete = 'off'; inp.value = curTrk; inp.placeholder = 'เช่น TH1234567890';
    tf.appendChild(trackScanRow(inp));
    cs = document.createElement('select'); cs.setAttribute('aria-label', 'ขนส่ง'); cs.style.marginTop = '8px';
    [['', 'ขนส่ง (ไม่ระบุ — เดาจากเลขพัสดุ)']].concat(Couriers.list.map(function(c) { return [c.code, c.name]; }))
      .forEach(function(op) { var e = document.createElement('option'); e.value = op[0]; e.textContent = op[1]; cs.appendChild(e); });
    if (curCourier && ![].some.call(cs.options, function(o) { return o.value === curCourier; })) {
      var ex = document.createElement('option'); ex.value = curCourier; ex.textContent = Couriers.name(curCourier); cs.appendChild(ex);
    }
    cs.value = curCourier;
    tf.appendChild(cs);
    if (bill && bill.tracking) tf.appendChild(div('slip-meta', 'เลขนี้จองผ่าน iShip — ถ้าเปลี่ยน สถานะพัสดุเดิมจะถูกล้าง'));
    el('modalBody').appendChild(tf);
  }
  var nf = div('modal-field');
  var nl = document.createElement('label'); nl.htmlFor = 'editNote'; nl.textContent = 'โน้ตถึงตัวเอง (ลูกค้าไม่เห็น)'; nf.appendChild(nl);
  var ta = document.createElement('textarea'); ta.id = 'editNote'; ta.rows = 3; ta.maxLength = 500; ta.value = noteOf(items);
  ta.placeholder = 'เช่น ตีกลับ ส่งใหม่วันที่ 10 · ลูกค้าขอเปลี่ยนที่อยู่';
  nf.appendChild(ta);
  el('modalBody').appendChild(nf);
  openModal(uiIcon('edit') + ' แก้ไขการจัดส่ง · ' + escapeHtml(items[0].customer || ''), '', function() {
    var trk = inp ? inp.value.trim() : null, cr = cs ? cs.value : '';
    if (inp && !trk) { toast('กรุณากรอกเลขพัสดุ', 'error'); inp.focus(); return; }
    var note = ta.value.trim();
    var saveBtn = el('modalSave'); saveBtn.disabled = true;
    apiCall('adminSetShipInfo', items.map(function(o) { return o.id; }), shipped.map(function(o) { return o.id; }),
      bill && bill.tracking ? bill.id : null, trk, cr, note).then(function(res) {
      saveBtn.disabled = false;
      if (res.status !== 'Success') { toast(res.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
      items.forEach(function(o) { o.adminNote = note; });
      if (trk !== null) {
        shipped.forEach(function(o) { o.tracking = trk; o.courier = cr; });
        if (bill && bill.tracking && bill.tracking !== trk) { bill.tracking = trk; bill.courier = cr; bill.ishipStatus = ''; bill.ishipCode = ''; bill.ishipStatusAt = ''; }
      }
      closeModal(); toast('บันทึกแล้ว', 'success');
      if (after) after();
    });
  }, 'บันทึก');
  el('modal').classList.add('open');
  setTimeout(function() { (inp || ta).focus(); }, 50);
}

var _ordPayments = []; // slips for the loaded orders (no photos), set by loadOrders / loadAllOrders
function normCust(n) { return String(n || '').trim().toLowerCase().replace(/^@+/, ''); }
// Still to do: not shipped and not cancelled (custom labels count as waiting)
function isWaiting(o) { return !o.shippedAt && o.status !== 'ยกเลิก'; }
var SLIP_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/]+=*$/;

// Set the status of some or all items of one checkout. Choices are
// shipped / waiting / cancelled, plus custom labels already in use and
// "+ new". Ticks the items still waiting; when none, ticks all.
// opts (status manager): noPick — apply to all items without a checklist;
// api — server call (old-sheet rows use adminSetLegacyStatus); labels —
// custom labels to offer; after — redraw instead of the order cards.
var STATUS_FIXED = { 'จัดส่งแล้ว': 1, 'กำลังมาไทย': 1, 'ถึงไทยแล้ว': 1, 'ฝากของ': 1, 'คืนเงิน': 1, 'มีปัญหา': 1, 'ยกเลิก': 1 };
// ── Admin: add items to a customer's bill ──
// Gifts are counted per bill: once a bill is paid, the customer's own next order starts a new
// bill with its own gift count. Only here can items join an earlier bill (open or closed
// round); its gifts are recounted, and the customer is told what to transfer.
function openAddItemsModal(o0, bill) {
  var listId = o0.listId, who = o0.customer;
  var mine = ((_ordLast && _ordLast.orders) || []).filter(function(o) { return o.listId === listId && normCust(o.customer) === normCust(who) && o.remark !== 'POS'; });
  var bills = {}; mine.forEach(function(o) { bills[o.billNo || 1] = true; });
  var billNos = Object.keys(bills).map(Number).sort(function(a, b) { return a - b; });
  if (billNos.indexOf(bill) === -1) billNos.push(bill);
  openModal('&#x2B; เพิ่มสินค้าให้ลูกค้า', '<div class="addi" id="addiBody">' + '<div class="state-loading"><div class="spinner"></div> กำลังโหลดสินค้า...</div></div>', saveAdd, 'เพิ่มสินค้า');
  el('modalSave').disabled = true;
  var picks = {}; // 'productId|option' → { id, p, option, qty }
  var products = [], depOf = {};
  apiCall('adminGetProducts', listId).then(function(res) {
    var body = el('addiBody'); if (!body) return;
    if (res.status !== 'Success') { body.innerHTML = ''; body.appendChild(div('disc-err', escapeHtml(res.message || 'โหลดสินค้าไม่สำเร็จ'))); return; }
    products = res.products || [];
    body.innerHTML = '';
    var top = div('addi-top');
    var whoEl = document.createElement('div'); whoEl.className = 'addi-who'; whoEl.textContent = who + ' · ' + (o0.shopName || selectedSheetName || '');
    top.appendChild(whoEl);
    if (billNos.length > 1) {
      var sel = document.createElement('select'); sel.id = 'addiBill'; sel.className = 'team-select';
      billNos.forEach(function(n) { var op = document.createElement('option'); op.value = n; op.textContent = 'บิล ' + n; if (n === bill) op.selected = true; sel.appendChild(op); });
      top.appendChild(sel);
    }
    body.appendChild(top);
    body.appendChild(div('addi-note', 'ของแถมจะนับรวมกับสินค้าเดิมในบิลที่เลือก · ลูกค้าโอนเพิ่มจากหน้าเช็คสถานะได้เหมือนเดิม'));
    var search = document.createElement('input'); search.type = 'search'; search.className = 'addi-search'; search.placeholder = 'ค้นหาสินค้า / ตัวละคร / ตัวเลือก…';
    body.appendChild(search);
    var tagBar = div('addi-tags'); body.appendChild(tagBar);
    var list = div('addi-list'); body.appendChild(list);
    var picked = div('addi-picked'); body.appendChild(picked);
    var sumEl = div('addi-sum'); body.appendChild(sumEl);
    body.appendChild(div('disc-err', '')); body.lastChild.id = 'addiErr';
    // Pay the deposit by default when this customer already pays deposits in this round
    var depDefault = mine.some(function(o) { return o.payType === 'Deposit'; });
    var round = o0.shopName || selectedSheetName || '';
    function shortName(n) {
      n = String(n || '');
      return round && n.indexOf(round + ' - ') === 0 ? n.slice(round.length + 3) : n;
    }
    var qtyEls = {}; // pick key → [qty span, line]
    function priceOf(p) { return depOf[p.id] ? Number(p.deposit) : Number(p.price); }
    function refresh() {
      var n = 0, total = 0;
      picked.innerHTML = '';
      Object.keys(picks).forEach(function(k) {
        var x = picks[k]; if (!(x.qty > 0)) return;
        n += x.qty; total += x.qty * priceOf(x.p);
        var chip = document.createElement('button'); chip.type = 'button'; chip.className = 'addi-chip';
        chip.textContent = shortName(x.p.name) + (x.option ? ' (' + x.option.split(':')[0] + ')' : '') + ' ×' + x.qty;
        chip.title = 'กดเพื่อลดทีละ 1';
        chip.onclick = function() { setQty(k, x.p, x.option, x.qty - 1); };
        picked.appendChild(chip);
      });
      picked.hidden = !n;
      sumEl.textContent = n ? 'เพิ่ม ' + n + ' ชิ้น · ' + baht(total) : 'ยังไม่ได้เลือกสินค้า';
      el('modalSave').disabled = !n;
    }
    function setQty(k, p, option, q) {
      var x = picks[k] || (picks[k] = { id: p.id, p: p, option: option, qty: 0 });
      x.qty = Math.max(0, Math.min(100, q));
      var e = qtyEls[k];
      if (e) { e[0].textContent = x.qty; e[1].classList.toggle('on', x.qty > 0); }
      var row = e && e[1].closest('.addi-row');
      if (row) row.classList.toggle('on', !!row.querySelector('.addi-line.on'));
      refresh();
    }
    function stepper(k, p, option, line) {
      var step = div('addi-step');
      var minus = makeBtn('pstep', '&#x2212;'), qty = document.createElement('span'), plus = makeBtn('pstep', '+');
      minus.type = plus.type = 'button'; qty.className = 'addi-qty'; qty.textContent = '0';
      minus.setAttribute('aria-label', 'ลด'); plus.setAttribute('aria-label', 'เพิ่ม');
      minus.onclick = function(ev) { ev.stopPropagation(); setQty(k, p, option, ((picks[k] || {}).qty || 0) - 1); };
      plus.onclick = function(ev) { ev.stopPropagation(); setQty(k, p, option, ((picks[k] || {}).qty || 0) + 1); };
      qtyEls[k] = [qty, line];
      step.appendChild(minus); step.appendChild(qty); step.appendChild(plus);
      return step;
    }
    function thumb(src, alt) {
      var t = div('addi-img');
      if (src) { var im = document.createElement('img'); im.src = src; im.alt = alt || ''; im.loading = 'lazy'; im.onerror = function() { t.innerHTML = uiIcon('bag'); }; t.appendChild(im); }
      else t.innerHTML = uiIcon('bag');
      return t;
    }
    var tagCount = {}, rowTags = [];
    products.forEach(function(p) {
      var opts = String(p.options || '').split(',').map(function(s) { return s.trim(); }).filter(Boolean);
      var details = p.optionDetails || [];
      var tags = itemTags(String(p.name || '') + ' ' + opts.join(' '), listId), keys = [];
      ['char', 'type'].forEach(function(kind) { (tags[kind] || []).forEach(function(t) { var key = kind + ':' + t; keys.push(key); tagCount[key] = (tagCount[key] || 0) + 1; }); });
      var row = div('addi-row' + (p.status !== 'Open' ? ' closed' : ''));
      row.setAttribute('data-q', (String(p.name || '') + ' ' + opts.join(' ') + ' ' + tagSearchWords(String(p.name || ''), listId)).toLowerCase());
      row.setAttribute('data-tags', '|' + keys.join('|') + '|');
      rowTags.push(row);
      var head = div('addi-head');
      head.appendChild(thumb(p.image, p.name));
      var info = div('addi-info');
      var nm = document.createElement('div'); nm.className = 'addi-name'; nm.textContent = shortName(p.name); nm.title = p.name; info.appendChild(nm);
      var meta = document.createElement('div'); meta.className = 'addi-meta';
      meta.textContent = (p.remaining !== null && p.remaining !== undefined && p.remaining !== '' ? 'เหลือ ' + p.remaining : '') + (p.status !== 'Open' ? (p.remaining !== null && p.remaining !== undefined && p.remaining !== '' ? ' · ' : '') + 'ปิดขาย' : '');
      if (meta.textContent) info.appendChild(meta);
      // Price: full / deposit as two buttons (one tap, no tiny checkbox)
      depOf[p.id] = depDefault && Number(p.deposit) > 0;
      if (Number(p.deposit) > 0) {
        var seg = div('addi-pay');
        [[false, 'ราคาเต็ม ' + baht(p.price)], [true, 'มัดจำ ' + baht(p.deposit)]].forEach(function(o) {
          var bt = document.createElement('button'); bt.type = 'button'; bt.textContent = o[1];
          bt.setAttribute('aria-pressed', depOf[p.id] === o[0] ? 'true' : 'false');
          bt.onclick = function(ev) {
            ev.stopPropagation(); // the row itself adds one
            depOf[p.id] = o[0];
            seg.querySelectorAll('button').forEach(function(x) { x.setAttribute('aria-pressed', x === bt ? 'true' : 'false'); });
            refresh();
          };
          seg.appendChild(bt);
        });
        info.appendChild(seg);
      } else {
        var pr = document.createElement('div'); pr.className = 'addi-price'; pr.textContent = baht(p.price); info.appendChild(pr);
      }
      head.appendChild(info);
      row.appendChild(head);
      if (!opts.length) {
        var k0 = p.id + '|';
        head.appendChild(stepper(k0, p, '', row));
        head.classList.add('addi-line');
        qtyEls[k0][1] = head;
        head.onclick = function() { setQty(k0, p, '', ((picks[k0] || {}).qty || 0) + 1); };
      } else {
        // Every option on its own line with its own photo and count
        var lines = div('addi-lines');
        opts.forEach(function(op) {
          var label = op.split(':')[0].trim(), k = p.id + '|' + op;
          var d = details.filter(function(x) { return x.name === label || x.name === op; })[0] || {};
          var line = div('addi-line addi-optline');
          if (d.image) line.appendChild(thumb(d.image, label));
          var ln = document.createElement('span'); ln.className = 'addi-optname'; ln.textContent = label; line.appendChild(ln);
          if (d.remaining !== null && d.remaining !== undefined) { var lr = document.createElement('small'); lr.textContent = 'เหลือ ' + d.remaining; line.appendChild(lr); }
          line.appendChild(stepper(k, p, op, line));
          line.onclick = function() { setQty(k, p, op, ((picks[k] || {}).qty || 0) + 1); };
          lines.appendChild(line);
        });
        row.appendChild(lines);
      }
      list.appendChild(row);
    });
    // Tag chips: characters first, then item types (a tag every product has filters nothing)
    var activeTag = '';
    var chips = Object.keys(tagCount).filter(function(c) { return tagCount[c] < products.length; }).sort(function(x, y) {
      var kx = x.indexOf('char:') === 0 ? 0 : 1, ky = y.indexOf('char:') === 0 ? 0 : 1;
      return kx - ky || tagCount[y] - tagCount[x];
    }).slice(0, 30);
    function filter() {
      var t = search.value.trim().toLowerCase();
      rowTags.forEach(function(r) {
        r.hidden = (t && r.getAttribute('data-q').indexOf(t) === -1) || (activeTag && r.getAttribute('data-tags').indexOf('|' + activeTag + '|') === -1);
      });
    }
    if (chips.length >= 2) {
      [''].concat(chips).forEach(function(key) {
        var bt = document.createElement('button'); bt.type = 'button';
        bt.className = 'tag-filter-chip' + (key ? ' tag-' + key.slice(0, key.indexOf(':')) : '');
        bt.textContent = key ? key.slice(key.indexOf(':') + 1) : 'ทั้งหมด';
        if (key) { var sm = document.createElement('small'); sm.textContent = tagCount[key]; bt.appendChild(sm); }
        bt.setAttribute('aria-pressed', key === activeTag ? 'true' : 'false');
        bt.onclick = function() {
          activeTag = activeTag === key ? '' : key;
          tagBar.querySelectorAll('button').forEach(function(x, i) { x.setAttribute('aria-pressed', (i === 0 ? '' : chips[i - 1]) === activeTag ? 'true' : 'false'); });
          filter();
        };
        tagBar.appendChild(bt);
      });
    } else tagBar.hidden = true;
    search.oninput = filter;
    refresh();
    setTimeout(function() { search.focus(); }, 50);
  });
  function saveAdd() {
    var items = Object.keys(picks).map(function(k) { return picks[k]; }).filter(function(x) { return x.qty > 0; })
      .map(function(x) { return { id: x.id, quantity: x.qty, isDeposit: !!depOf[x.id], selectedOption: x.option }; });
    if (!items.length) return;
    var b = el('addiBill') ? Number(el('addiBill').value) : bill;
    el('modalSave').disabled = true; el('addiErr').textContent = '';
    apiCall('adminAddItems', listId, who, b, items).then(function(r) {
      if (r.status !== 'Success') { el('modalSave').disabled = false; el('addiErr').textContent = r.message || 'เพิ่มสินค้าไม่สำเร็จ'; return; }
      closeModal();
      addItemsDone(r, listId, o0.shopName || selectedSheetName || '');
      if (typeof renderOrdersPanel === 'function' && currentPanel === 'orders') renderOrdersPanel();
    });
  }
}
// Links sent to people: on the live site use the short address (status.kagayakushop.cc …,
// Cloudflare redirect rules forward it to the page and keep the ?…); elsewhere the page itself
function shareUrl(sub, page) {
  return new URL(location.hostname === 'kagayakushop.cc' ? 'https://' + sub + '.kagayakushop.cc/' : page, location.href);
}
// After adding: what to tell the customer, ready to copy
function addItemsDone(r, listId, roundName) {
  var link = shareUrl('status', 'status.html');
  link.searchParams.set('name', r.customer); link.searchParams.set('pay', listId);
  var msg = r.customer + ' แอดมินเพิ่มสินค้าให้แล้วค่ะ' + (roundName ? ' (รอบ ' + roundName + ')' : '') +
    '\nยอดที่เพิ่ม ' + baht(r.added) + (r.gifts && r.gifts.length ? '\nได้ของแถมเพิ่ม: ' + r.gifts.join(', ') : '') +
    '\nยอดที่ต้องโอนเพิ่ม ' + baht(r.owed) +
    '\nส่งสลิปได้ที่ ' + link.href;
  openModal(uiIcon('done') + ' เพิ่มสินค้าแล้ว',
    '<div class="team-form"><div class="addi-owed">ลูกค้าต้องโอนเพิ่ม <b></b></div>' +
    '<p class="team-done">ส่งข้อความนี้ให้ลูกค้า ลูกค้าส่งสลิปจากลิงก์ได้เลย</p><pre class="team-login" id="addiMsg"></pre>' +
    '<button type="button" class="btn btn-primary btn-sm" id="addiCopy">คัดลอกข้อความ</button></div>', null);
  el('modalBody').querySelector('.addi-owed b').textContent = baht(r.owed);
  el('addiMsg').textContent = msg;
  el('addiCopy').onclick = function() {
    (navigator.clipboard ? navigator.clipboard.writeText(msg) : Promise.reject()).then(function() { toast('คัดลอกแล้ว', 'success'); }, function() { toast('คัดลอกไม่ได้ เลือกข้อความแล้วคัดลอกเองนะคะ', 'error'); });
  };
}

function openStatusModal(items, opts) {
  opts = opts || {};
  var pending = items.filter(isWaiting);
  var picked = pending.length ? pending : items;
  el('modalBody').innerHTML = '';

  var boxes = [];
  if (opts.bulk) {
    // Ticked from the order list: preview them first, grouped by customer, all
    // ticked; untick any that shouldn't change. Items are reordered by customer
    // so boxes[i] still lines up with items[i] in save().
    var firstAt = {};
    items.forEach(function(o, i) { var k = normCust(o.customer); if (firstAt[k] === undefined) firstAt[k] = i; });
    items = items.map(function(o, i) { return { o: o, i: i }; }).sort(function(a, b) {
      return firstAt[normCust(a.o.customer)] - firstAt[normCust(b.o.customer)] || a.i - b.i;
    }).map(function(x) { return x.o; });
    picked = items;
    var bf = div('modal-field');
    var bl = document.createElement('label'); bf.appendChild(bl);
    var box = div('ship-pick-list'), lastCust = null;
    items.forEach(function(o) {
      if (normCust(o.customer) !== lastCust) {
        lastCust = normCust(o.customer);
        box.appendChild(div('ship-pick-cust', escapeHtml(o.customer || '—')));
      }
      var row = document.createElement('label'); row.className = 'ship-pick';
      var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = true;
      boxes.push(cb); row.appendChild(cb);
      var t = document.createElement('span'); t.textContent = o.product + ' ×' + o.qty; row.appendChild(t);
      var cur = o.shippedAt ? (o.tracking || 'ส่งแล้ว') : o.status;
      if (cur) { var st = document.createElement('small'); st.textContent = cur; row.appendChild(st); }
      box.appendChild(row);
    });
    var count = function() { bl.textContent = 'รายการที่จะเปลี่ยน ' + boxes.filter(function(b) { return b.checked; }).length + ' / ' + items.length + ' รายการ'; };
    box.addEventListener('change', count); count();
    bf.appendChild(box);
    el('modalBody').appendChild(bf);
  } else if (opts.noPick) {
    el('modalBody').appendChild(div('modal-field', '<label>เปลี่ยนสถานะ ' + items.length + ' รายการ</label>'));
  } else if (items.length > 1) {
    var pickField = div('modal-field');
    var pl = document.createElement('label'); pl.textContent = 'รายการที่จะอัปเดต'; pickField.appendChild(pl);
    items.forEach(function(o) {
      var row = document.createElement('label'); row.className = 'ship-pick';
      var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = picked.indexOf(o) !== -1;
      boxes.push(cb); row.appendChild(cb);
      var t = document.createElement('span'); t.textContent = o.product + ' ×' + o.qty; row.appendChild(t);
      var cur = o.shippedAt ? (o.tracking || 'ส่งแล้ว') : o.status;
      if (cur) { var st = document.createElement('small'); st.textContent = cur; row.appendChild(st); }
      pickField.appendChild(row);
    });
    el('modalBody').appendChild(pickField);
  }

  var custom = {};
  (opts.labels || ((_ordLast && _ordLast.orders) || []).map(function(o) { return o.status; }))
    .concat(picked.map(function(o) { return o.status; }))
    .forEach(function(l) { var g = statusGroup(l); if (g && g !== 'รอจัดส่ง' && !STATUS_FIXED[g]) custom[g] = true; });
  var sf = div('modal-field');
  var sl = document.createElement('label'); sl.htmlFor = 'stSelect'; sl.textContent = 'สถานะ'; sf.appendChild(sl);
  var sel = document.createElement('select'); sel.id = 'stSelect';
  [['shipped', '📦 จัดส่งแล้ว'], ['', 'ยังไม่ส่ง'], ['กำลังมาไทย', '✈️ กำลังมาไทย'], [ARRIVED_LABEL, '🇹🇭 ' + ARRIVED_LABEL], ['ฝากของ', '🗃️ ฝากของ'],
   ['คืนเงิน', '💸 คืนเงิน'], ['มีปัญหา', '⚠️ มีปัญหา'], ['ยกเลิก', '✕ ยกเลิก']]
    .concat(Object.keys(custom).sort().map(function(c) { return [c, c]; }))
    .concat([['__new', '+ เพิ่มสถานะใหม่…']])
    .forEach(function(op) { var e = document.createElement('option'); e.value = op[0]; e.textContent = op[1]; sel.appendChild(e); });
  // Items still waiting → suggest "shipped"; otherwise show what they share
  var p0 = picked[0];
  var same = picked.every(function(o) { return !!o.shippedAt === !!p0.shippedAt && o.status === p0.status; });
  var g0 = statusGroup(p0.status);
  sel.value = pending.length && !g0 ? 'shipped' : same ? (p0.shippedAt || g0 === 'จัดส่งแล้ว' ? 'shipped' : g0) : 'shipped';
  if (opts.preset !== undefined) sel.value = opts.preset; // e.g. the 📦 ship buttons
  sf.appendChild(sel);
  var newInp = document.createElement('input'); newInp.placeholder = 'เช่น ถึงไทย'; newInp.maxLength = 40;
  newInp.style.marginTop = '8px'; newInp.setAttribute('aria-label', 'ชื่อสถานะใหม่');
  sf.appendChild(newInp);
  el('modalBody').appendChild(sf);

  var tf = div('modal-field');
  var lbl = document.createElement('label'); lbl.htmlFor = 'shipTracking'; lbl.textContent = 'เลขพัสดุ (ไม่บังคับ)';
  var inp = document.createElement('input'); inp.id = 'shipTracking';
  inp.placeholder = 'เช่น TH1234567890'; inp.autocomplete = 'off';
  // Prefill only when every ticked item already shares one tracking number
  var trk = picked.map(function(o) { return o.tracking || ''; });
  inp.value = trk.every(function(t) { return t === trk[0]; }) ? trk[0] : '';
  inp.onkeydown = function(e) { if (e.key === 'Enter') save(); };
  tf.appendChild(lbl); tf.appendChild(trackScanRow(inp));
  // Courier → the customer gets the right tracking link
  var cs = document.createElement('select'); cs.id = 'shipCourier'; cs.setAttribute('aria-label', 'ขนส่ง');
  cs.style.marginTop = '8px';
  [['', 'ขนส่ง (ไม่ระบุ — เดาจากเลขพัสดุ)']].concat(Couriers.list.map(function(c) { return [c.code, c.name]; }))
    .forEach(function(op) { var e = document.createElement('option'); e.value = op[0]; e.textContent = op[1]; cs.appendChild(e); });
  var cur = picked.map(function(o) { return o.courier || ''; });
  if (cur[0] && cur.every(function(c) { return c === cur[0]; })) {
    if (![].some.call(cs.options, function(o) { return o.value === cur[0]; })) {
      var extra = document.createElement('option'); extra.value = cur[0]; extra.textContent = Couriers.name(cur[0]); cs.appendChild(extra);
    }
    cs.value = cur[0];
  }
  if (opts.api === 'adminSetLegacyStatus') cs.hidden = true; // old sheet rows have no courier
  tf.appendChild(cs);
  el('modalBody').appendChild(tf);

  function sync() { tf.hidden = sel.value !== 'shipped'; newInp.hidden = sel.value !== '__new'; }
  sel.onchange = function() { sync(); (sel.value === '__new' ? newInp : inp).focus(); };
  sync();

  function save() {
    var chosen = boxes.length ? items.filter(function(o, i) { return boxes[i].checked; }) : items;
    if (!chosen.length) { toast('กรุณาเลือกอย่างน้อย 1 รายการ', 'error'); return; }
    var status = sel.value === '__new' ? newInp.value.trim() : sel.value;
    if (sel.value === '__new' && (!status || status === 'shipped')) { toast('กรุณาพิมพ์ชื่อสถานะ', 'error'); newInp.focus(); return; }
    var saveBtn = el('modalSave'); saveBtn.disabled = true;
    google.script.run.withSuccessHandler(function(r) {
      saveBtn.disabled = false;
      var res; try { res = JSON.parse(r); } catch (e) { toast('เกิดข้อผิดพลาด', 'error'); return; }
      if (res.status !== 'Success') { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); return; }
      // Update the loaded orders in place and redraw — no reload needed
      chosen.forEach(function(o) { o.shippedAt = res.shippedAt || ''; o.tracking = res.tracking || ''; o.status = res.orderStatus || ''; o.courier = res.courier || ''; });
      closeModal();
      toast('อัปเดตสถานะแล้ว ' + chosen.length + ' รายการ', 'success', null, res.shippedAt ? 'orderShipped' : 'yes');
      if (opts.after) opts.after();
      else if (_ordLast && document.body.contains(_ordLast.holder)) renderOrdersTable(_ordLast.orders, _ordLast.holder, _ordLast.isAllView);
    }).withFailureHandler(function() {
      saveBtn.disabled = false; toast('บันทึกไม่สำเร็จ', 'error');
    })[opts.api || 'adminSetOrderStatus'](chosen.map(function(o) { return o.id; }).filter(Boolean), status, inp.value, cs.value);
  }

  openModal(uiIcon('box') + ' ' + (opts.noPick || opts.bulk ? 'เปลี่ยนสถานะ' : escapeHtml(items[0].customer || 'สถานะ')), '', save, 'บันทึก');
  el('modal').classList.add('open');
}

// Slips + delivery address a customer sent for one list. Photos load on
// demand and are gone once everything in the list is shipped.
function openPaymentsModal(pays, who) {
  function when(d) { return d ? new Date(d).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'; }
  el('modalBody').innerHTML = '';
  pays.forEach(function(p) {
    var box = div('pay-card');
    var top = div('pay-top');
    var amt = document.createElement('strong'); amt.textContent = baht(p.amount); top.appendChild(amt);
    if (PAY_KIND[p.kind]) top.appendChild(payKindTag(p.kind));
    if (p.unchecked) top.appendChild(uncheckedTag(p));
    var at = document.createElement('span'); at.textContent = 'โอน ' + when(p.paidAt); top.appendChild(at);
    box.appendChild(top);
    if (p.bankRef) { var ref = div('pay-line'); ref.textContent = 'เลขอ้างอิง ' + p.bankRef; box.appendChild(ref); }
    // Order slips don't carry an address any more; only flag a missing one on bill slips
    if (p.address || p.deliveryId) {
      var addr = div('pay-addr' + (p.address ? '' : ' muted'));
      addr.textContent = p.address || 'ไม่ได้แนบที่อยู่';
      box.appendChild(addr);
    }
    if (p.address) {
      box.appendChild(makeBtn('btn btn-ghost btn-sm', 'คัดลอกที่อยู่', function() {
        (navigator.clipboard ? navigator.clipboard.writeText(p.address) : Promise.reject())
          .then(function() { toast('คัดลอกแล้ว', 'success'); }, function() { toast('คัดลอกไม่สำเร็จ', 'error'); });
      }));
    }
    var sent = div('pay-line muted'); sent.textContent = 'ส่งเมื่อ ' + when(p.createdAt); box.appendChild(sent);
    var slip = div('pay-slip');
    if (p.hasSlip) {
      slip.textContent = 'กำลังโหลดสลิป...';
      google.script.run.withSuccessHandler(function(r) {
        var res; try { res = JSON.parse(r); } catch (e) { res = {}; }
        if (res.status !== 'Success' || !SLIP_RE.test(res.slip || '')) { slip.textContent = 'โหลดสลิปไม่ได้'; return; }
        slip.textContent = '';
        var img = document.createElement('img'); img.src = res.slip; img.alt = 'สลิปของ ' + who;
        img.title = 'แตะเพื่อขยาย'; img.onclick = function() { slip.classList.toggle('zoom'); };
        slip.appendChild(img);
      }).withFailureHandler(function() { slip.textContent = 'โหลดสลิปไม่ได้'; }).adminGetPaymentSlip(p.id);
    } else {
      slip.className += ' muted'; slip.textContent = 'ลบรูปสลิปแล้ว (จัดส่งครบ)';
    }
    box.appendChild(slip);
    el('modalBody').appendChild(box);
  });
  openModal(uiIcon('receipt') + ' ' + escapeHtml(who), '', null);
  el('modal').classList.add('open');
}

// What a slip paid for (set when the customer sends it)
var PAY_KIND = { deposit: 'มัดจำ', full: 'จ่ายเต็ม', balance: 'ส่วนที่เหลือ + ค่าส่ง' };
// A slip let through while SlipOK's package was used up: the shop checks it by eye,
// then taps ตรวจแล้ว to clear the flag
function uncheckedTag(p, onDone) {
  var t = document.createElement('button'); t.type = 'button';
  t.className = 'pay-kind unchecked'; t.textContent = '\u26A0 ยังไม่ได้ตรวจ';
  t.title = 'ระบบตรวจสลิปอัตโนมัติไม่พร้อมตอนส่ง (โควต้า SlipOK หมด) — ดูสลิปแล้วกดเพื่อยืนยันว่าตรวจแล้ว';
  t.onclick = function(e) {
    e.stopPropagation();
    askConfirm('ตรวจสลิปของ ' + p.customer + ' ' + baht(p.amount) + ' แล้วใช่ไหม?\nเช็คยอด เวลา และบัญชีปลายทางในรูปสลิปก่อนกดยืนยัน', 'ตรวจแล้ว').then(function(ok) {
      if (!ok) return;
      t.disabled = true;
      apiCall('adminMarkSlipChecked', p.id).then(function(res) {
        if (res.status !== 'Success') { t.disabled = false; toast(res.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
        p.unchecked = false; t.remove(); toast('บันทึกว่าตรวจแล้ว', 'success');
        if (onDone) onDone();
      });
    });
  };
  return t;
}

function payKindTag(kind) {
  var t = document.createElement('span'); t.className = 'pay-kind ' + kind; t.textContent = PAY_KIND[kind];
  return t;
}

// ════════════════════════════════
// SLIPS / ADDRESSES — every slip customers sent, across all lists
// ════════════════════════════════
// cat: 'order' = slips for goods (step 1, รอชำระเงิน) · 'bill' = slips for delivery bills (step 3)
var _slipView = { cat: 'order', list: '', filter: 'all', q: '' };
function slipCat(p) { return p.deliveryId ? 'bill' : 'order'; }
function renderSlipsPanel() {
  setTopbar('สลิป / ที่อยู่', 'หลักฐานการโอนและที่อยู่จากลูกค้า');
  el('topbarActions').innerHTML = '';
  // SlipOK checks left; tap to read it again
  var qb = tbBtn('btn btn-ghost btn-sm slip-quota', uiIcon('receipt'), 'โควต้าตรวจสลิป …', 1, loadSlipQuota);
  qb.id = 'slipQuotaBtn';
  el('topbarActions').appendChild(qb);
  el('topbarActions').appendChild(makeBtn('btn btn-ghost btn-sm', uiIcon('refresh') + ' รีเฟรช', renderSlipsPanel));
  loadSlipQuota();
  el('content').innerHTML = ''; el('content').appendChild(makeSpinner());
  google.script.run.withSuccessHandler(function(r) {
    var res; try { res = JSON.parse(r); } catch (e) { res = { message: 'เกิดข้อผิดพลาด' }; }
    el('content').innerHTML = '';
    if (res.status !== 'Success') { el('content').appendChild(div('state-empty', uiIcon('warn') + ' ' + escapeHtml(res.message || 'โหลดไม่สำเร็จ'))); return; }
    drawSlips(res.payments || []);
  }).withFailureHandler(function() {
    el('content').innerHTML = ''; el('content').appendChild(div('state-empty', 'โหลดสลิปไม่สำเร็จ'));
  }).adminGetPayments();
}

var SLIP_QUOTA_LOW = 20; // amber at or under this many checks left
function loadSlipQuota() {
  var b = el('slipQuotaBtn'); if (!b) return;
  var lb = b.querySelector('.tb-lb');
  b.classList.remove('low', 'out', 'bad');
  lb.textContent = 'โควต้าตรวจสลิป …';
  apiCall('adminSlipQuota').then(function(r) {
    b = el('slipQuotaBtn'); if (!b) return;
    lb = b.querySelector('.tb-lb');
    var text, tip;
    if (r.status !== 'Success') {
      b.classList.add('bad'); text = 'โควต้า ?'; tip = r.message || 'อ่านโควต้าไม่สำเร็จ';
    } else {
      var left = Number(r.quota) || 0, over = Number(r.overQuota) || 0;
      text = over > 0 ? 'เกินโควต้า ' + over.toLocaleString('en-US') + ' ครั้ง' : 'ตรวจสลิปเหลือ ' + left.toLocaleString('en-US') + ' ครั้ง';
      tip = 'SlipOK: เหลือ ' + left + ' ครั้ง' + (over ? ' · ใช้เกิน ' + over + ' ครั้ง' : '') + ' — แตะเพื่ออัปเดต';
      if (over > 0 || left <= 0) b.classList.add('out'); else if (left <= SLIP_QUOTA_LOW) b.classList.add('low');
      b.setAttribute('data-n', over > 0 ? '!' : left > 999 ? '999+' : left);
    }
    lb.textContent = text; b.title = tip; b.setAttribute('aria-label', text);
    fitTopbar();
  });
}

function drawSlips(pays) {
  var names = {};
  allLists.forEach(function(l) { names[l.sheetId] = l.name; });
  var wrap = document.createElement('div');

  // Controls: category tabs, list, filter chips, search
  var ctl = div('section-card slip-ctl');
  var n = { order: 0, bill: 0 }; pays.forEach(function(p) { n[slipCat(p)]++; });
  var tabs = div('stg-tabs slip-cats'); tabs.setAttribute('role', 'tablist');
  // The step-3 bill holds what's left of the price plus the delivery fee, and is where the address comes in
  [['order', 'ตอนสั่งซื้อ', 'สลิปตอนสั่งซื้อ (มัดจำ / จ่ายเต็ม)'],
   ['bill', 'ส่วนที่เหลือ + ค่าส่ง', 'สลิปที่ลูกค้าโอนตามบิล (ส่วนที่เหลือ + ค่าส่ง) พร้อมที่อยู่']].forEach(function(c) {
    var t = makeBtn('stg-tab' + (_slipView.cat === c[0] ? ' on' : ''), uiIcon(c[0] === 'order' ? 'cart' : 'receipt') + ' ' + escapeHtml(c[1]) + '<span class="stg-count">' + n[c[0]] + '</span>', function() {
      _slipView.cat = c[0];
      tabs.querySelectorAll('.stg-tab').forEach(function(x) { x.classList.toggle('on', x === t); x.setAttribute('aria-selected', x === t); });
      syncChips(); closeMove(); draw();
    });
    t.type = 'button'; t.title = c[2]; t.setAttribute('role', 'tab'); t.setAttribute('aria-selected', _slipView.cat === c[0]);
    tabs.appendChild(t);
  });
  ctl.appendChild(tabs);
  var used = {}; pays.forEach(function(p) { used[p.listId] = (used[p.listId] || 0) + 1; });
  if (!used[_slipView.list]) _slipView.list = '';
  // Re-made on each pick so its button shows the chosen list
  var lpSlot = div('lp-slot'); ctl.appendChild(lpSlot);
  (function drawPicker() {
    lpSlot.innerHTML = '';
    lpSlot.appendChild(listPicker([{ id: '', name: 'ทุกรายการ', count: pays.length }].concat(Object.keys(used).map(function(id) {
      return { id: id, name: names[id] || '(รายการที่ลบแล้ว)', count: used[id] };
    }).sort(function(a, b) { return a.name.localeCompare(b.name, 'th'); })), _slipView.list, function(id) { _slipView.list = id; drawPicker(); draw(); }));
  })();
  var chips = div('ord-chips');
  [['all', 'ทั้งหมด'], ['addr', 'มีที่อยู่'], ['noaddr', 'ไม่มีที่อยู่'], ['photo', 'ยังมีรูปสลิป']].forEach(function(c) {
    var b = makeBtn('price-chip' + (/addr/.test(c[0]) ? ' addr-chip' : ''), c[1], function() {
      _slipView.filter = c[0]; syncChips(); draw();
    });
    b.type = 'button'; b.dataset.f = c[0]; chips.appendChild(b);
  });
  ctl.appendChild(chips);
  // Order slips no longer carry an address, so the address chips belong to the bill tab only
  function syncChips() {
    if (_slipView.cat === 'order' && /addr/.test(_slipView.filter)) _slipView.filter = 'all';
    chips.querySelectorAll('.price-chip').forEach(function(x) {
      x.classList.toggle('active', x.dataset.f === _slipView.filter);
      if (x.classList.contains('addr-chip')) x.hidden = _slipView.cat === 'order';
    });
  }
  syncChips();
  var sw = div('search-row'); sw.innerHTML = SVG_SEARCH;
  var si = document.createElement('input'); si.placeholder = 'ค้นหาชื่อ / ที่อยู่ / เลขอ้างอิง'; si.value = _slipView.q;
  si.oninput = function() { _slipView.q = si.value; draw(); };
  sw.appendChild(si); ctl.appendChild(sw);
  wrap.appendChild(ctl);

  var stats = div('stat-row'); wrap.appendChild(stats);
  // The "move slip" panel is a repair tool: hidden until a slip's "ย้าย" is pressed (or a slip is dragged)
  var lay = div('slip-layout');
  var listBox = div('section-card'); lay.appendChild(listBox);
  var panel = div('section-card slip-targets'); panel.hidden = true; lay.appendChild(panel);
  wrap.appendChild(lay);
  el('content').appendChild(wrap);
  var ctx = { picked: null, who: '', onChange: function() { draw(); drawSlipTargets(panel, ctx); }, close: closeMove };
  function pick(p) {
    ctx.picked = p; ctx.who = p.customer;
    panel.hidden = false; lay.classList.add('moving');
    drawSlipTargets(panel, ctx);
  }
  function closeMove() {
    ctx.picked = null; panel.hidden = true; lay.classList.remove('moving');
    listBox.querySelectorAll('.slip-row.picked').forEach(function(x) { x.classList.remove('picked'); });
  }

  function when(d) { return d ? new Date(d).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'; }
  function draw() {
    var q = _slipView.q.trim().toLowerCase();
    var shown = pays.filter(function(p) {
      if (slipCat(p) !== _slipView.cat) return false;
      if (_slipView.list && p.listId !== _slipView.list) return false;
      if (_slipView.filter === 'addr' && !p.address) return false;
      if (_slipView.filter === 'noaddr' && p.address) return false;
      if (_slipView.filter === 'photo' && !p.hasSlip) return false;
      return !q || (p.customer + ' ' + p.address + ' ' + p.bankRef + ' ' + (names[p.listId] || '')).toLowerCase().indexOf(q) !== -1;
    });
    var total = 0, cust = {};
    shown.forEach(function(p) { total += Number(p.amount) || 0; cust[normCust(p.customer)] = true; });
    stats.innerHTML = '';
    stats.appendChild(makeStat('สลิป', shown.length, 'primary'));
    stats.appendChild(makeStat('ลูกค้า', Object.keys(cust).length, ''));
    stats.appendChild(makeStat('ยอดโอนรวม', fmt(total), 'success'));

    listBox.innerHTML = '';
    if (!shown.length) {
      var any = pays.some(function(p) { return slipCat(p) === _slipView.cat; });
      listBox.appendChild(div('state-empty', any ? 'ไม่พบสลิปตามที่ค้นหา'
        : _slipView.cat === 'bill' ? uiIcon('inbox') + ' ยังไม่มีลูกค้าโอนบิลส่วนที่เหลือ + ค่าส่ง' : uiIcon('inbox') + ' ยังไม่มีลูกค้าส่งสลิป'));
      return;
    }
    shown.forEach(function(p) {
      // Not a <button>: it holds the "ย้าย" button, and buttons can't nest
      var row = div('slip-row' + (ctx.picked === p ? ' picked' : ''));
      row.setAttribute('role', 'button'); row.tabIndex = 0;
      row.setAttribute('aria-label', 'ดูสลิปของ ' + p.customer);
      var main = div('slip-main');
      var top = div('slip-top');
      var nm = document.createElement('strong'); nm.textContent = p.customer; top.appendChild(nameRow(nm, p.customer));
      if (PAY_KIND[p.kind]) top.appendChild(payKindTag(p.kind));
      if (p.unchecked) top.appendChild(uncheckedTag(p));
      var ln = document.createElement('span'); ln.className = 'slip-listname'; ln.textContent = names[p.listId] || ''; top.appendChild(ln);
      main.appendChild(top);
      // Only bill slips are expected to carry the address
      if (p.address || p.deliveryId) {
        var addr = div('slip-addr' + (p.address ? '' : ' muted'));
        addr.textContent = p.address ? p.address.replace(/\s*\n\s*/g, ' · ') : 'ไม่ได้แนบที่อยู่';
        main.appendChild(addr);
      }
      var meta = div('slip-meta');
      meta.textContent = 'โอน ' + when(p.paidAt) + (p.bankRef ? ' · อ้างอิง ' + p.bankRef : '') + (p.hasSlip ? ' · มีรูป' : '');
      main.appendChild(meta);
      row.appendChild(main);
      var side = div('slip-side');
      var amt = div('slip-amt'); amt.textContent = baht(p.amount); side.appendChild(amt);
      var mv = makeBtn('btn btn-ghost btn-sm', 'ย้าย', function(e) {
        e.stopPropagation(); pick(p);
        listBox.querySelectorAll('.slip-row.picked').forEach(function(x) { x.classList.remove('picked'); });
        row.classList.add('picked');
      });
      mv.type = 'button'; mv.title = 'ย้ายสลิปไปรายการ/บิลอื่น'; side.appendChild(mv);
      var rm = makeBtn('btn btn-ghost btn-sm slip-del', 'ลบ', function(e) {
        e.stopPropagation();
        askConfirm('ลบสลิปของ ' + p.customer + ' ' + baht(p.amount) + '?\nกู้คืนไม่ได้ · ถ้าเป็นสลิปเดียวของรายการนี้ ออเดอร์จะกลับไปขั้นรอชำระเงิน', 'ลบสลิป').then(function(ok) {
          if (!ok) return;
          rm.disabled = true;
          apiCall('adminDeletePayment', p.id).then(function(res) {
            if (res.status !== 'Success') { rm.disabled = false; toast(res.message || 'ลบไม่สำเร็จ', 'error'); return; }
            toast('ลบสลิปแล้ว', 'success'); _slipTargets = null; renderSlipsPanel();
          });
        });
      });
      rm.type = 'button'; rm.title = 'ลบสลิปนี้'; side.appendChild(rm);
      row.appendChild(side);
      row.onclick = function() { openPaymentsModal([p], p.customer); };
      row.onkeydown = function(e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); row.onclick(); } };
      dragSource(row, function() { pick(p); return { slip: p }; });
      listBox.appendChild(row);
    });
  }
  draw();
}

// ════════════════════════════════
// STATUS MANAGER — bulk status for web orders and imported old-sheet rows
// ════════════════════════════════
var _stm = { stage: 'pay', list: '', shipSel: null, round: '', cat: '', q: '', legacy: null, bills: null };
var STM_CAP = 400; // rows drawn at once; filters narrow the rest

// Shipped / waiting / cancelled / custom label
function stmCat(o) {
  if (o.shippedAt) return 'จัดส่งแล้ว';
  return statusGroup(o.status) || 'รอจัดส่ง';
}

// The sheet's many hand-typed labels, summed up for the status lists and filters.
// Only the lists use this: each order keeps its own wording until its status is changed.
// A label that fits no group (a new one typed by the shop) stays as itself.
var STATUS_GROUPS = [
  ['จัดส่งแล้ว', /จัดส่งแล้ว/],
  ['', /สั่งซื้อแล้ว|^พรี$|รอจัดส่ง/],
  ['ถึงไทยแล้ว', /^ถึ+งไทย/],
  ['คืนเงิน', /คืน|หมด|ไม่มีของ/],
  ['ยกเลิก', /ยกเลิก|cancel|cancle|ยึดมัดจำ/i],
  ['ฝากของ', /ฝากของ/],
  ['กำลังมาไทย', /กำลังมาไทย|ส่งเรือ|ถึงโกดัง|หิ้ว|แอค.*บิน|ติดด่าน|ตรุษจีน/],
  ['มีปัญหา', /หาแอคไม่เจอ|ส่งผิด/]
];
function statusGroup(label) {
  var v = String(label || '').trim();
  for (var i = 0; i < STATUS_GROUPS.length; i++) if (STATUS_GROUPS[i][1].test(v)) return STATUS_GROUPS[i][0];
  return v;
}

// Sheet history → website orders: pair each web order with its sheet row by
// customer + product (repeats pair oldest with oldest) and list what would change.
// Never touches POS orders, orders on a delivery bill, or ones already shipped/cancelled.
function planStatusFromSheet(orders, rows) {
  function norm(v) { return String(v || '').toLowerCase().replace(/\s+/g, ''); }
  function key(o) { return norm(o.customer) + '|' + norm(o.product); }
  var byKey = {};
  rows.slice().sort(function(a, b) { return (a.sort || 0) - (b.sort || 0); }).forEach(function(r) {
    (byKey[key(r)] = byKey[key(r)] || []).push(r);
  });
  var plan = { groups: {}, total: 0, noMatch: 0, done: 0, onBill: 0, same: 0 };
  orders.filter(function(o) { return o.remark !== 'POS'; })
    .sort(function(a, b) { return String(a.timestamp).localeCompare(String(b.timestamp)); })
    .forEach(function(o) {
      var list = byKey[key(o)], r = list && list.shift();
      if (!r) { plan.noMatch++; return; }
      if (o.shippedAt || o.status === 'ยกเลิก') { plan.done++; return; }
      if (o.deliveryId) { plan.onBill++; return; }
      var st = String(r.status || '').trim();
      var shipped = /^จัดส่งแล้ว/.test(st);
      // Every spelling of "arrived" in the sheet goes to the one ถึงไทย tab
      var label = shipped ? 'จัดส่งแล้ว' : /^ถึ+งไทย/.test(st) ? ARRIVED_LABEL : st;
      // Blank, "ordered" and "waiting" are what an unshipped web order already means
      if (!st || st === 'สั่งซื้อแล้ว' || st === 'รอจัดส่ง' || (!shipped && label === o.status)) { plan.same++; return; }
      var g = plan.groups[label] = plan.groups[label] || { label: label, shipped: shipped, items: [] };
      g.items.push({ id: o.id, customer: o.customer, product: o.product, from: o.status, tracking: shipped ? String(r.tracking || '').trim() : '' });
      plan.total++;
    });
  return plan;
}

function openStatusFromSheet() {
  var body = el('modalBody'); body.innerHTML = ''; body.appendChild(makeSpinner());
  openModal(uiIcon('refresh') + ' อัปเดตสถานะเว็บจากชีต', '', null);
  Promise.all([apiCall('adminGetAllOrders'), apiCall('adminGetLegacy')]).then(function(r) {
    if (r[0].status !== 'Success' || r[1].status !== 'Success') {
      body.innerHTML = ''; body.appendChild(div('state-empty', escapeHtml(r[0].message || r[1].message || 'โหลดไม่สำเร็จ'))); return;
    }
    drawStatusFromSheet(planStatusFromSheet(r[0].orders || [], r[1].rows || []));
  });
}

function drawStatusFromSheet(plan) {
  var body = el('modalBody'); body.innerHTML = '';
  var groups = Object.keys(plan.groups).map(function(k) { return plan.groups[k]; })
    .sort(function(a, b) { return b.items.length - a.items.length; });
  if (!groups.length) body.appendChild(div('state-empty', 'สถานะตรงกับชีตแล้ว ไม่มีอะไรต้องอัปเดตค่ะ'));
  else body.appendChild(div('slip-meta', 'ยังไม่มีอะไรเปลี่ยนจนกว่าจะกดอัปเดต · เอาเครื่องหมายออกจากกลุ่มที่ไม่ต้องการได้ · ' +
    'รายการ "จัดส่งแล้ว" จะขึ้นวันที่ส่งเป็นวันนี้ เพราะชีตไม่มีวันที่ส่ง'));
  groups.forEach(function(g) {
    var box = div('sfs-group');
    var head = document.createElement('label'); head.className = 'sfs-head';
    var chk = document.createElement('input'); chk.type = 'checkbox'; chk.checked = true;
    chk.onchange = function() { g.off = !chk.checked; refresh(); };
    head.appendChild(chk);
    var name = document.createElement('span'); name.textContent = g.label; head.appendChild(name);
    var n = document.createElement('b'); n.textContent = g.items.length + ' รายการ'; head.appendChild(n);
    box.appendChild(head);
    var more = document.createElement('details');
    var sum = document.createElement('summary'); sum.textContent = 'ดูรายการ'; more.appendChild(sum);
    more.addEventListener('toggle', function() {
      if (!more.open || more.querySelector('.sfs-items')) return;
      var ul = div('sfs-items');
      g.items.forEach(function(it) {
        var line = div('sfs-item');
        line.textContent = it.customer + ' · ' + it.product + (it.from ? ' (เดิม: ' + it.from + ')' : '') + (it.tracking ? ' → ' + it.tracking : '');
        ul.appendChild(line);
      });
      more.appendChild(ul);
    });
    box.appendChild(more);
    body.appendChild(box);
  });
  body.appendChild(div('slip-meta', 'ข้าม: ไม่พบในชีต ' + plan.noMatch + ' · ส่งแล้ว/ยกเลิกแล้ว ' + plan.done +
    ' · อยู่ในบิลค่าส่ง ' + plan.onBill + ' · ชีตว่างหรือตรงกันอยู่แล้ว ' + plan.same));
  if (!groups.length) return;
  var save = el('modalSave');
  function picked() { return groups.filter(function(g) { return !g.off; }); }
  function refresh() {
    var n = picked().reduce(function(t, g) { return t + g.items.length; }, 0);
    save.textContent = 'อัปเดต ' + n + ' รายการ'; save.disabled = !n; return n;
  }
  openModal(uiIcon('refresh') + ' อัปเดตสถานะเว็บจากชีต', '', function() {
    var n = refresh(); if (!n) return;
    askConfirm('อัปเดตสถานะออเดอร์เว็บ ' + n + ' รายการตามชีต?', 'อัปเดต').then(function(yes) {
      if (yes) applyStatusFromSheet(picked(), n);
    });
  });
  refresh();
}

// One call per distinct status + tracking; four at a time
function applyStatusFromSheet(groups, total) {
  var save = el('modalSave'), jobs = {}, done = 0, failed = 0, firstError = '';
  groups.forEach(function(g) {
    g.items.forEach(function(it) {
      var k = g.label + '|' + it.tracking;
      (jobs[k] = jobs[k] || { shipped: g.shipped, label: g.label, tracking: it.tracking, ids: [] }).ids.push(it.id);
    });
  });
  var queue = Object.keys(jobs).map(function(k) { return jobs[k]; });
  save.disabled = true; el('modalCancel').disabled = true;
  function next() {
    var j = queue.shift();
    if (!j) return Promise.resolve();
    var call = j.shipped ? apiCall('adminSetOrderStatus', j.ids, 'shipped', j.tracking, '') : apiCall('adminSetOrderStatus', j.ids, j.label, '', '');
    return call.then(function(res) {
      if (res.status === 'Success') done += j.ids.length;
      else { failed += j.ids.length; firstError = firstError || res.message || ''; }
      save.textContent = 'กำลังอัปเดต ' + (done + failed) + '/' + total;
      return next();
    });
  }
  Promise.all([next(), next(), next(), next()]).then(function() {
    el('modalCancel').disabled = false;
    closeModal();
    if (failed) toast('อัปเดตแล้ว ' + done + ' · ไม่สำเร็จ ' + failed + (firstError ? ' — ' + firstError : ''), 'error');
    else toast('อัปเดตสถานะแล้ว ' + done + ' รายการ', 'success', null, groups.some(function(g) { return g.shipped; }) ? 'orderShipped' : 'yes');
  });
}

// Website orders → the status Google Sheet (supabase/functions/sheets-sync): runs
// every 15 minutes by itself; this shows the last run and runs it now
function openSheetsSync() {
  var body = el('modalBody'); body.innerHTML = '';
  body.appendChild(div('slip-meta', 'เขียนออเดอร์จากเว็บลงชีตสถานะ แท็บละ 3 เดือนตามวันที่สั่ง (ขึ้นไตรมาสใหม่จะสร้างแท็บใหม่ให้) พร้อมสถานะและเลขพัสดุล่าสุด · ' +
    'ออเดอร์ที่พิมพ์ไว้ในชีตแล้ว (ชื่อแอค + สินค้าตรงกัน) จะจับคู่กับแถวเดิม ไม่เพิ่มแถวซ้ำ และคงข้อความเดิมไว้ · แถวที่ระบบเพิ่มเอง ถ้าแก้ในชีตจะถูกเขียนทับรอบถัดไป · ระบบอัปเดตเองทุก 15 นาที'));
  var sheet = div('slip-meta', ''); body.appendChild(sheet);
  var last = div('sync-last', 'กำลังโหลด...'); body.appendChild(last);
  var ff = div('modal-field');
  var fl = document.createElement('label'); fl.htmlFor = 'syncFrom'; fl.textContent = 'ส่งเฉพาะออเดอร์ที่สั่งตั้งแต่วันที่ (ว่าง = ทั้งหมด)'; ff.appendChild(fl);
  var from = document.createElement('input'); from.type = 'date'; from.id = 'syncFrom'; ff.appendChild(from);
  ff.appendChild(div('slip-meta', 'ใช้กันออเดอร์เก่าที่เคยพิมพ์ลงชีตเองไว้แล้วซ้ำ'));
  body.appendChild(ff);
  var pv = makeBtn('btn btn-ghost btn-sm', uiIcon('eye') + ' ดูตัวอย่างก่อน (ยังไม่เขียนลงชีต)', function() {
    pv.disabled = true; out.innerHTML = ''; out.appendChild(makeSpinner());
    apiCall('adminSaveSetting', 'sheets', Object.assign({}, saved, { from: from.value })).then(function(s) {
      if (s.status !== 'Success') throw new Error(s.message);
      saved.from = from.value;
      return apiCall('adminSheetsSync', 'preview');
    }).then(function(res) {
      pv.disabled = false; out.innerHTML = '';
      if (res.status !== 'Success') { out.appendChild(div('sync-bad', escapeHtml(res.message || 'ดูตัวอย่างไม่สำเร็จ'))); return; }
      drawSyncPreview(out, res);
    }).catch(function(e) { pv.disabled = false; out.innerHTML = ''; out.appendChild(div('sync-bad', escapeHtml(e.message || 'บันทึกไม่สำเร็จ'))); });
  });
  pv.type = 'button'; body.appendChild(pv);
  var out = div('sync-preview'); body.appendChild(out);
  var saved = {};
  Promise.all([apiCall('adminGetSetting', 'sheets'), apiCall('adminGetSetting', 'sheets_last')]).then(function(r) {
    saved = r[0].value || {};
    from.value = saved.from || '';
    if (saved.url) sheet.innerHTML = 'ชีต: <a href="' + escapeHtml(saved.url) + '" target="_blank" rel="noopener">เปิดชีตสถานะ</a> · เปลี่ยนชีตได้ที่ ' + uiIcon('download') + ' นำเข้าจากชีต';
    var v = r[1].value || {};
    last.innerHTML = !v.at ? 'ยังไม่เคยอัปเดตชีต'
      : 'อัปเดตล่าสุด ' + escapeHtml(new Date(v.at).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) +
        (v.by === 'auto' ? ' (อัตโนมัติ)' : '') + ' · ' +
        (v.error ? '<span class="sync-bad">' + escapeHtml(v.error) + '</span>' : 'เพิ่ม ' + v.added + ' · จับคู่ ' + (v.matched || 0) + ' · แก้ ' + v.updated + ' แถว' + (v.shipped ? ' · จัดส่งตามชีต ' + v.shipped : '') + (v.created && v.created.length ? ' · แท็บใหม่ ' + escapeHtml(v.created.join(', ')) : ''));
  });
  openModal(uiIcon('upload') + ' อัปเดตชีตสถานะ', '', function() {
    el('modalSave').disabled = true; el('modalSave').textContent = 'กำลังอัปเดต...';
    // Keep the sheet link saved with it
    apiCall('adminSaveSetting', 'sheets', Object.assign({}, saved, { from: from.value })).then(function(s) {
      if (s.status !== 'Success') throw new Error(s.message);
      return apiCall('adminSheetsSync');
    }).then(function(res) {
      el('modalSave').disabled = false; el('modalSave').textContent = 'อัปเดตชีตตอนนี้';
      if (res.status !== 'Success') { toast(res.message || 'อัปเดตชีตไม่สำเร็จ', 'error'); return; }
      closeModal();
      toast('อัปเดตชีตแล้ว · เพิ่ม ' + res.added + ' · จับคู่ ' + (res.matched || 0) + ' · แก้ ' + res.updated + ' แถว' + (res.shipped ? ' · จัดส่งตามชีต ' + res.shipped + ' รายการ' : '') + (res.created && res.created.length ? ' · แท็บใหม่ ' + res.created.join(', ') : ''), 'success');
    }).catch(function(e) {
      el('modalSave').disabled = false; el('modalSave').textContent = 'อัปเดตชีตตอนนี้';
      toast(e.message || 'บันทึกไม่สำเร็จ', 'error');
    });
  }, 'อัปเดตชีตตอนนี้');
}

// What "อัปเดตชีตตอนนี้" would do: new tabs, rows to add, cells to change
function drawSyncPreview(out, res) {
  var p = res.preview || { rows: [], cells: [], headers: [] };
  out.appendChild(div('sync-sum', 'จะ<strong>เพิ่ม ' + res.added + ' แถว</strong> · <strong>จับคู่แถวเดิม ' + (res.matched || 0) + ' แถว</strong> · <strong>แก้ ' + res.updated + ' แถว</strong>' +
    (res.created && res.created.length ? ' · สร้างแท็บใหม่ <strong>' + escapeHtml(res.created.join(', ')) + '</strong>' : '') +
    ' (จากออเดอร์เว็บ ' + (res.orders || 0) + ' ชิ้น)'));
  // Per tab first (newest quarter on top), so every quarter is visible even when the rows are many
  if (p.tabs && p.tabs.length) {
    table('แยกตามแท็บ', [['tab', 'แท็บ'], ['state', ''], ['orders', 'ออเดอร์เว็บ'], ['added', 'เพิ่ม'], ['matched', 'จับคู่'], ['updated', 'แก้']],
      p.tabs.map(function(t) { return { tab: t.tab, state: t.isNew ? 'แท็บใหม่' : '', orders: String(t.orders), added: String(t.added), matched: String(t.matched || 0), updated: String(t.updated) }; }), p.tabs.length);
  }
  // Sheet → website: rows the shop marked shipped (จัดส่งแล้ว or a parcel number) for orders still open here
  var ships = p.ships || [];
  if (ships.length) out.appendChild(div('sync-sum', 'ชีตบอกว่าส่งแล้ว: จะทำเครื่องหมาย<strong>จัดส่งแล้วบนเว็บ ' + ships.length + ' รายการ</strong> (วันที่ส่ง = วันนี้)'));
  table('ออเดอร์ที่จะเป็น "จัดส่งแล้ว" บนเว็บตามชีต', [['tab', 'แท็บ'], ['row', 'แถว'], ['name', 'ชื่อแอค'], ['product', 'สินค้า'], ['tracking', 'เลขพัสดุ']], ships, ships.length);
  if (!res.added && !res.updated && !res.matched) { if (!ships.length) out.appendChild(div('slip-meta', '✓ ชีตตรงกับเว็บแล้ว ไม่มีอะไรต้องอัปเดต')); return; }
  if (p.headers.length) out.appendChild(div('slip-meta', 'เพิ่มหัวคอลัมน์: ' + escapeHtml(p.headers.join(' · '))));
  function table(title, heads, rows, total) {
    if (!rows.length) return;
    out.appendChild(div('sync-h', escapeHtml(title) + (total > rows.length ? ' (แสดง ' + rows.length + ' จาก ' + total + ')' : '')));
    var wrap = div('sync-table-wrap'), t = document.createElement('table'); t.className = 'sync-table';
    var tr = document.createElement('tr');
    heads.forEach(function(h) { var th = document.createElement('th'); th.textContent = h[1]; tr.appendChild(th); });
    t.appendChild(tr);
    rows.forEach(function(r) {
      var row = document.createElement('tr');
      heads.forEach(function(h) { var td = document.createElement('td'); td.textContent = r[h[0]] || ''; if (h[2]) td.className = h[2]; row.appendChild(td); });
      t.appendChild(row);
    });
    wrap.appendChild(t); out.appendChild(wrap);
  }
  table('แถวที่จะเพิ่ม', [['tab', 'แท็บ'], ['row', 'แถว'], ['name', 'ชื่อแอค'], ['product', 'สินค้า'], ['qty', 'จำนวน'], ['pay', 'ชำระ'], ['status', 'สถานะ'], ['tracking', 'เลขพัสดุ']], p.rows, res.added);
  table('แถวเดิมที่จะจับคู่ (ไม่เพิ่มแถวใหม่)', [['tab', 'แท็บ'], ['row', 'แถว'], ['name', 'ชื่อแอค'], ['product', 'สินค้า']], p.matched || [], res.matched || 0);
  table('ช่องที่จะแก้', [['tab', 'แท็บ'], ['row', 'แถว'], ['name', 'ชื่อแอค'], ['field', 'คอลัมน์'], ['from', 'เดิม', 'sync-from'], ['to', 'ใหม่', 'sync-to']], p.cells, p.cells.length);
}

// ════════════════════════════════
// PURCHASE ORDERS LOG — what the shop bought from suppliers. The Google Sheet is the
// record: this reads it fresh, adds and edits rows in it, and shows where each parcel
// is at iCargo (supabase/functions/sheets-sync).
// ════════════════════════════════
var _po = { data: null, pics: null, tab: '', q: '', stage: '' };
var PO_STAGES = [
  { id: 'none', label: 'ยังไม่มีเลขพัสดุ' },
  { id: 'waiting', label: 'รอเข้าโกดังจีน' },
  { id: 'china', label: 'ถึงโกดังจีน' },
  { id: 'onway', label: 'กำลังมาไทย' },
  { id: 'thai', label: 'ถึงไทยแล้ว' }
];

function poNum(v) { var n = Number(String(v || '').replace(/,/g, '')); return isFinite(n) ? n : 0; }
function poYuan(v) { return '¥' + poNum(v).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function poTabName(t) { return String(t || '').replace(/\s+/g, ' '); }
// iCargo's record of this row's tracking number, if it has one
function poTrackOf(r) { return (_po.data && _po.data.tracking && r.tracking && _po.data.tracking[r.tracking]) || null; }
function poStage(r) {
  if (!r.tracking) return 'none';
  var t = poTrackOf(r), tr = (t && t.trace) || {};
  return tr.thai ? 'thai' : tr.outchina ? 'onway' : tr.warehouse ? 'china' : 'waiting';
}
function poPicture(r) { return r.picture || (_po.pics && _po.pics[r.tab + '|' + r.row]) || ''; }
// "26 Oct 2026" (how the sheet writes dates) → "2026-10-26" for a date field
function poIsoDate(s) {
  var d = new Date(s);
  if (!s || isNaN(d)) return '';
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}

function renderPoPanel() {
  setTopbar('Purchase Orders LOG', 'บันทึกการสั่งซื้อจากร้านค้า · ข้อมูลอยู่ใน Google Sheet');
  el('topbarActions').innerHTML = '';
  el('topbarActions').appendChild(makeBtn('btn btn-primary btn-sm', '&#x2B; เพิ่มรายการ', function() { openPoForm(null); }));
  var ck = makeBtn('btn btn-ghost btn-sm', uiIcon('box') + ' เช็คสถานะ iCargo', function() { poCheckTracking(ck); });
  el('topbarActions').appendChild(ck);
  el('topbarActions').appendChild(makeBtn('btn btn-ghost btn-sm', uiIcon('refresh') + ' รีเฟรช', function() { _po.data = null; renderPoPanel(); }));
  if (_po.data) { drawPoPanel(); return; }
  el('content').innerHTML = ''; el('content').appendChild(makeSpinner());
  apiCall('adminPurchaseOrders', 'list').then(function(res) {
    if (currentPanel !== 'po') return;
    // No rows in the answer: the function online is older than this page
    if (res.status !== 'Success' || !res.rows) {
      el('content').innerHTML = ''; el('content').appendChild(div('state-empty', uiIcon('warn') + ' ' + escapeHtml(res.status !== 'Success' && res.message || 'ยังไม่ได้ deploy ฟังก์ชัน sheets-sync เวอร์ชันใหม่')));
      return;
    }
    _po.data = res;
    drawPoPanel();
    poLoadPictures();
  });
}

// Pictures pasted into sheet cells come separately: finding them means downloading the whole sheet
function poLoadPictures() {
  apiCall('adminPurchaseOrders', 'pictures').then(function(res) {
    if (res.status !== 'Success' || !res.pictures) return;
    _po.pics = res.pictures;
    if (currentPanel === 'po' && _po.data) drawPoPanel();
  });
}

function poCheckTracking(btn) {
  btn.disabled = true; btn.textContent = 'กำลังเช็ค iCargo...';
  apiCall('adminPurchaseOrders', 'track').then(function(res) {
    btn.disabled = false; btn.innerHTML = uiIcon('box') + ' เช็คสถานะ iCargo';
    if (res.status !== 'Success') { toast(res.message || 'เช็คสถานะไม่สำเร็จ', 'error'); return; }
    if (_po.data) {
      if (res.rows) _po.data.rows = res.rows; // Status changed in the sheet
      _po.data.tracking = res.tracking || {};
    }
    toast('เช็คแล้ว ' + (res.checked || 0) + ' รายการ' + (res.arrived && res.arrived.length ? ' · ถึงไทยใหม่ ' + res.arrived.length : '') + (res.statusWrites ? ' · อัปเดตสถานะในชีต ' + res.statusWrites + ' แถว' : ''), 'success');
    if (currentPanel === 'po' && _po.data) drawPoPanel();
  });
}

function drawPoPanel() {
  var d = _po.data, wrap = document.createElement('div');
  if (d.tabs.indexOf(_po.tab) === -1) _po.tab = '';
  var inTab = d.rows.filter(function(r) { return !_po.tab || r.tab === _po.tab; });

  var total = 0, counts = {};
  inTab.forEach(function(r) { total += poNum(r.total); var s = poStage(r); counts[s] = (counts[s] || 0) + 1; });
  var stats = div('stat-row');
  stats.appendChild(makeStat('รายการสั่งซื้อ', inTab.length, ''));
  stats.appendChild(makeStat('ยอดสั่งซื้อรวม', poYuan(total), ''));
  stats.appendChild(makeStat('กำลังมาไทย', (counts.waiting || 0) + (counts.china || 0) + (counts.onway || 0), ''));
  stats.appendChild(makeStat('ถึงไทยแล้ว', counts.thai || 0, 'success'));
  wrap.appendChild(stats);

  var ctl = div('section-card slip-ctl');
  if (d.tabs.length > 1) {
    var sel = document.createElement('select'); sel.className = 'slip-list'; sel.setAttribute('aria-label', 'แท็บในชีต');
    [''].concat(d.tabs).forEach(function(t) {
      var o = document.createElement('option'); o.value = t; o.textContent = poTabName(t) || 'ทุกแท็บ'; sel.appendChild(o);
    });
    sel.value = _po.tab; sel.onchange = function() { _po.tab = sel.value; drawPoPanel(); };
    ctl.appendChild(sel);
  }
  var sw = div('search-row'); sw.innerHTML = SVG_SEARCH;
  var si = document.createElement('input'); si.placeholder = 'ค้นหาสินค้า / ร้าน / เลขพัสดุ / สถานะ'; si.value = _po.q;
  si.setAttribute('aria-label', 'ค้นหารายการสั่งซื้อ');
  sw.appendChild(si); ctl.appendChild(sw);
  var chips = div('po-chips');
  [{ id: '', label: 'ทั้งหมด' }].concat(PO_STAGES).forEach(function(s) {
    var n = s.id ? counts[s.id] || 0 : inTab.length;
    if (s.id && !n) return;
    var c = makeBtn('po-chip' + (_po.stage === s.id ? ' on' : ''), escapeHtml(s.label) + ' <span>' + n + '</span>', function() { _po.stage = s.id; drawPoPanel(); });
    c.type = 'button'; c.setAttribute('aria-pressed', _po.stage === s.id ? 'true' : 'false');
    chips.appendChild(c);
  });
  ctl.appendChild(chips);
  wrap.appendChild(ctl);

  var list = document.createElement('div');
  wrap.appendChild(list);
  function drawList() {
    var q = _po.q.trim().toLowerCase();
    var shown = inTab.filter(function(r) {
      if (_po.stage && poStage(r) !== _po.stage) return false;
      return !q || [r.product, r.supplier, r.category, r.tracking, r.status, r.note].join(' ').toLowerCase().indexOf(q) !== -1;
    });
    list.innerHTML = '';
    if (!shown.length) { list.appendChild(div('state-empty', inTab.length ? 'ไม่พบรายการที่ค้นหา' : 'ยังไม่มีรายการสั่งซื้อ — กด "+ เพิ่มรายการ" ด้านบน')); return; }
    var grid = div('po-grid');
    shown.forEach(function(r) { grid.appendChild(poCard(r)); });
    list.appendChild(grid);
  }
  si.oninput = function() { _po.q = si.value; drawList(); };
  drawList();
  el('content').innerHTML = ''; el('content').appendChild(wrap);
}

function poStageBadge(r) {
  var s = poStage(r), st = PO_STAGES.filter(function(x) { return x.id === s; })[0];
  var b = document.createElement('span'); b.className = 'po-stage po-stage-' + s; b.textContent = st.label;
  return b;
}

function poCard(r) {
  var card = document.createElement('button'); card.type = 'button'; card.className = 'po-card';
  card.onclick = function() { openPoDetail(r); };
  var pic = poPicture(r);
  var thumb = div('po-thumb');
  if (pic) {
    var img = document.createElement('img'); img.alt = ''; img.loading = 'lazy';
    img.src = cdnThumb(pic, 240); img.onerror = function() { this.remove(); };
    thumb.appendChild(img);
  } else thumb.innerHTML = uiIcon('bag');
  card.appendChild(thumb);
  var main = div('po-main');
  var name = div('po-name'); name.textContent = r.product; main.appendChild(name);
  var sub = div('po-sub'); sub.textContent = [r.supplier, r.category].filter(Boolean).join(' · ') || '—'; main.appendChild(sub);
  var nums = div('po-nums');
  var qty = document.createElement('span');
  qty.textContent = (r.amount ? r.amount + ' ชิ้น' : '') + (r.price ? ' × ' + poYuan(r.price) : '');
  nums.appendChild(qty);
  var tot = document.createElement('strong'); tot.textContent = r.total ? poYuan(r.total) : ''; nums.appendChild(tot);
  main.appendChild(nums);
  var foot = div('po-foot');
  foot.appendChild(poStageBadge(r));
  var when = document.createElement('span'); when.className = 'po-date'; when.textContent = r.orderDate || ''; foot.appendChild(when);
  main.appendChild(foot);
  card.appendChild(main);
  return card;
}

// The parcel's steps at iCargo, with the date of each one reached
function poTimeline(r) {
  var t = poTrackOf(r), tr = (t && t.trace) || {};
  var box = div('po-steps');
  [['warehouse', 'ถึงโกดังจีน'], ['outchina', 'ออกจากจีน'], ['thai', 'ถึงโกดังไทย']].forEach(function(s) {
    var step = div('po-step' + (tr[s[0]] ? ' done' : ''));
    var l = div('po-step-l'); l.textContent = s[1]; step.appendChild(l);
    var v = div('po-step-v'); v.textContent = tr[s[0]] ? new Date(tr[s[0]]).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '—';
    step.appendChild(v);
    box.appendChild(step);
  });
  return box;
}

function openPoDetail(r) {
  var body = el('modalBody'); body.innerHTML = '';
  var hero = div('po-hero');
  if (poPicture(r)) {
    var a = document.createElement('a'); a.href = poPicture(r); a.target = '_blank'; a.rel = 'noopener'; a.className = 'po-hero-img';
    var img = document.createElement('img'); img.alt = 'รูปสินค้า'; img.src = cdnThumb(poPicture(r), 900);
    a.appendChild(img); hero.appendChild(a);
  }
  var side = div('po-hero-side');
  side.appendChild(poStageBadge(r));
  var big = div('po-hero-total'); big.textContent = r.total ? poYuan(r.total) : '—'; side.appendChild(big);
  var s2 = div('po-sub'); s2.textContent = (r.amount ? r.amount + ' ชิ้น' : '') + (r.price ? ' × ' + poYuan(r.price) : ''); side.appendChild(s2);
  if (r.tracking) {
    var t = div('po-track'); t.innerHTML = uiIcon('box') + ' ' + escapeHtml(r.tracking); side.appendChild(t);
    var info = poTrackOf(r);
    if (info && info.statusTxt) { var st = div('po-sub'); st.textContent = 'iCargo: ' + info.statusTxt; side.appendChild(st); }
  }
  // Screenshots stay private in the shop's Drive, so this opens there instead of showing here
  if (r.orderShot) {
    var shot = document.createElement('a'); shot.className = 'po-sheet-link'; shot.href = r.orderShot; shot.target = '_blank'; shot.rel = 'noopener';
    shot.innerHTML = uiIcon('receipt') + ' ดูภาพคำสั่งซื้อใน Drive'; side.appendChild(shot);
  }
  hero.appendChild(side);
  body.appendChild(hero);
  if (r.tracking) body.appendChild(poTimeline(r));
  [['สั่งซื้อ', [['Category', r.category], ['Supplier', r.supplier]]],
   ['การจัดส่ง', [['Order Date', r.orderDate], ['Ship Date', r.shipDate], ['Status', r.status], ['Note', r.note]]],
   ['ต้นทุน', [['Exch. Rate (THB)', r.rate], ['Import Fee (THB)', r.importFee], ['Total Cost (THB)', r.totalCost], ['Cost per Unit', r.costUnit], ['Cost per Box', r.costBox]]],
   ['ราคาขาย', [['Sale Price (Unit)', r.saleUnit], ['Sale Price (Box)', r.saleBox], ['Sale on Shopee (Unit)', r.saleShopee]]]
  ].forEach(function(sec) {
    body.appendChild(div('sync-h', escapeHtml(sec[0])));
    var dl = div('po-detail');
    sec[1].forEach(function(p) {
      var k = div('po-k'); k.textContent = p[0]; dl.appendChild(k);
      var v = div('po-v' + (p[1] ? '' : ' empty')); v.textContent = p[1] || '—'; dl.appendChild(v);
    });
    body.appendChild(dl);
  });
  var link = document.createElement('a'); link.className = 'po-sheet-link'; link.target = '_blank'; link.rel = 'noopener';
  link.href = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(_po.data.sheetId) + '/edit#gid=' + encodeURIComponent(r.sheetId) + '&range=A' + encodeURIComponent(r.row);
  link.textContent = 'เปิดแถวนี้ในชีต (' + poTabName(r.tab) + ' แถว ' + r.row + ')';
  body.appendChild(link);
  openModal(escapeHtml(r.product), '', function() { openPoForm(r); }, 'แก้ไข');
}

// A picture box: click then Ctrl+V like a sheet cell, or choose a file
function poImageZone(parent, id, label, current, linkOnly) {
  var f = div('modal-field'), l = document.createElement('label');
  l.textContent = label; f.appendChild(l);
  var zone = { id: id, photo: null, current: current, box: div('po-zone') };
  var box = zone.box; box.tabIndex = 0; box.setAttribute('role', 'button');
  box.setAttribute('aria-label', label + ' — กดแล้ววางรูป (Ctrl+V) หรือเลือกไฟล์');
  var showing = current && !linkOnly; // A Drive file is private: it can't be shown here
  var img = document.createElement('img'); img.alt = ''; img.hidden = !showing;
  if (showing) img.src = cdnThumb(current, 500);
  box.appendChild(img);
  var hint = div('po-zone-hint', current ? (linkOnly ? 'มีภาพใน Drive แล้ว · ' : '') + 'วางรูปใหม่เพื่อเปลี่ยน (Ctrl+V)' : 'กดตรงนี้แล้ววางรูป (Ctrl+V)'); box.appendChild(hint);
  var pick = makeBtn('btn btn-ghost btn-sm', 'เลือกไฟล์'); pick.type = 'button';
  var file = document.createElement('input'); file.type = 'file'; file.accept = 'image/*'; file.hidden = true;
  pick.onclick = function(e) { e.stopPropagation(); file.click(); };
  box.appendChild(pick); box.appendChild(file);
  box.onclick = function() { box.focus(); };
  // Screenshots can be many MB as PNG: shrunk here, long enough to still read the small print
  zone.read = function(blob) {
    var rd = new FileReader();
    rd.onload = function(e) {
      shrinkImage(e.target.result, linkOnly ? 2600 : 1600, function(small) {
        zone.photo = small; img.src = small; img.hidden = false; hint.textContent = 'รูปใหม่ · ยังไม่ได้บันทึก';
      });
    };
    rd.readAsDataURL(blob);
  };
  file.onchange = function() { if (file.files && file.files[0]) zone.read(file.files[0]); };
  f.appendChild(box); parent.appendChild(f);
  return zone;
}

// r: the row to edit; null adds a new one. Editing writes only the cells that changed.
function openPoForm(r) {
  var body = el('modalBody'); body.innerHTML = '';
  var rows = (_po.data && _po.data.rows) || [], inputs = {};
  function uniq(key) {
    var seen = {};
    rows.forEach(function(x) { if (x[key]) seen[x[key]] = true; });
    return Object.keys(seen).sort();
  }
  function field(parent, id, label, type, opts) {
    var f = div('modal-field'), l = document.createElement('label');
    l.htmlFor = 'po_' + id; l.textContent = label; f.appendChild(l);
    var i = document.createElement(type === 'textarea' ? 'textarea' : 'input');
    i.id = 'po_' + id;
    if (type !== 'textarea') i.type = type === 'number' ? 'number' : type === 'date' ? 'date' : 'text';
    if (type === 'number') { i.step = 'any'; i.inputMode = 'decimal'; }
    if (opts && opts.length) {
      var dl = document.createElement('datalist'); dl.id = 'po_' + id + '_list';
      opts.forEach(function(o) { var e = document.createElement('option'); e.value = o; dl.appendChild(e); });
      f.appendChild(dl); i.setAttribute('list', dl.id);
    }
    if (r) {
      var was = r[id] || '';
      i.value = type === 'date' ? poIsoDate(was) : type === 'number' ? String(was).replace(/,/g, '') : was;
    }
    f.appendChild(i); parent.appendChild(f); inputs[id] = i;
    return i;
  }
  var grid = function(parent) { var g = div('po-form-grid'); parent.appendChild(g); return g; };
  field(body, 'product', 'Product Name *', 'text');
  var g1 = grid(body);
  field(g1, 'category', 'Category', 'text', uniq('category'));
  field(g1, 'supplier', 'Supplier', 'text', uniq('supplier'));
  field(g1, 'amount', 'Amount', 'number');
  field(g1, 'price', 'Price (Yuan)', 'number');
  field(g1, 'total', 'Total Price (คิดให้จาก Amount × Price)', 'number');
  var od = field(g1, 'orderDate', 'Order Date', 'date');
  if (!r) od.value = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
  field(g1, 'shipDate', 'Ship Date', 'date');
  field(g1, 'status', 'Status', 'text', uniq('status'));
  field(g1, 'tracking', 'Tracking Number', 'text');
  field(g1, 'rate', 'Exch. Rate (THB)', 'number');

  // Pasted or chosen. The product picture is uploaded like product photos and shown in the
  // sheet with =IMAGE(); the order screenshot goes to the shop's Drive, the sheet keeps its link.
  var g3 = div('po-pic-grid'); body.appendChild(g3);
  var zones = [
    poImageZone(g3, 'picture', 'Picture รูปสินค้า', r ? poPicture(r) : ''),
    poImageZone(g3, 'orderShot', 'ภาพคำสั่งซื้อ (แคปหน้าจอ) · เก็บใน Google Drive', r ? r.orderShot : '', true)
  ];
  // Ctrl+V anywhere in this form: the box last clicked, else the first still empty
  body.onpaste = function(e) {
    var items = (e.clipboardData && e.clipboardData.items) || [], blob = null;
    for (var i = 0; i < items.length && !blob; i++) if (items[i].type.indexOf('image/') === 0) blob = items[i].getAsFile();
    if (!blob || !document.body.contains(zones[0].box)) return;
    e.preventDefault();
    var target = zones.filter(function(z) { return z.box === document.activeElement; })[0] || zones.filter(function(z) { return !z.photo && !z.current; })[0] || zones[0];
    target.read(blob);
  };

  field(body, 'note', 'Note', 'textarea');
  var more = document.createElement('details'); more.className = 'po-more';
  if (r && (r.importFee || r.totalCost || r.costUnit || r.costBox || r.saleUnit || r.saleBox || r.saleShopee)) more.open = true;
  var sum = document.createElement('summary'); sum.textContent = 'ต้นทุนและราคาขาย (ไม่บังคับ)'; more.appendChild(sum);
  var g2 = grid(more);
  [['importFee', 'Import Fee (THB)'], ['totalCost', 'Total Cost (THB)'], ['costUnit', 'Cost per Unit'], ['costBox', 'Cost per Box'],
   ['saleUnit', 'Sale Price (Unit)'], ['saleBox', 'Sale Price (Box)'], ['saleShopee', 'Sale on Shopee (Unit)']]
    .forEach(function(p) { field(g2, p[0], p[1], 'number'); });
  body.appendChild(more);

  var totalEdited = !!(r && r.total);
  inputs.total.oninput = function() { totalEdited = inputs.total.value !== ''; };
  function autoTotal() {
    if (totalEdited) return;
    var t = poNum(inputs.amount.value) * poNum(inputs.price.value);
    inputs.total.value = t ? Math.round(t * 100) / 100 : '';
  }
  inputs.amount.oninput = autoTotal; inputs.price.oninput = autoTotal;

  var saveLabel = r ? 'บันทึกลงชีต' : 'เพิ่มลงชีต';
  // Each field as it opened, so an edit sends only what the admin changed
  var opened = {};
  Object.keys(inputs).forEach(function(k) { opened[k] = inputs[k].value.trim(); });
  function save() {
    var po = {}, changed = 0;
    Object.keys(inputs).forEach(function(k) {
      var v = inputs[k].value.trim();
      if (!r) po[k] = v;
      else if (v !== opened[k]) { po[k] = v; changed++; }
    });
    if (!inputs.product.value.trim()) { toast('กรุณากรอกชื่อสินค้า', 'error'); inputs.product.focus(); return; }
    var photos = zones.filter(function(z) { return z.photo; });
    if (r && !changed && !photos.length) { closeModal(); return; }
    var btn = el('modalSave'); btn.disabled = true; btn.textContent = 'กำลังบันทึก...';
    function fail(msg) { btn.disabled = false; btn.textContent = saveLabel; toast(msg, 'error'); }
    // A dropped connection gets one more try; the error says which step failed
    function upload(z, again) {
      var call = z.id === 'orderShot'
        ? apiCall('adminPurchaseOrders', 'shot', { image: z.photo, orderDate: inputs.orderDate.value, product: inputs.product.value.trim() })
        : apiCall('adminUploadImage', z.photo);
      return call.then(function(res) {
        if (res.status !== 'Success' && again && /fetch/i.test(res.message || '')) return upload(z, false);
        if (res.status !== 'Success') res.message = (z.id === 'orderShot' ? 'อัปโหลดภาพคำสั่งซื้อไม่สำเร็จ: ' : 'อัปโหลดรูปสินค้าไม่สำเร็จ: ') + (res.message || '');
        return res;
      });
    }
    Promise.all(photos.map(function(z) { return upload(z, true); })).then(function(ups) {
      var bad = ups.filter(function(u) { return u.status !== 'Success'; })[0];
      if (bad) { fail(bad.message); return; }
      ups.forEach(function(u, i) { po[photos[i].id] = u.url; });
      var call = r ? apiCall('adminPurchaseOrders', 'update', { tab: r.tab, row: r.row, product: r.product, changes: po })
                   : apiCall('adminPurchaseOrders', 'add', po);
      return call.then(function(res) {
        if (res.status !== 'Success') { fail('บันทึกลงชีตไม่สำเร็จ: ' + (res.message || '')); return; }
        _po.data = res;
        closeModal();
        toast(r ? 'บันทึกลงชีตแล้ว' : 'เพิ่มลงชีตแล้ว · ' + poTabName(res.added.tab) + ' แถว ' + res.added.row, 'success');
        if (currentPanel === 'po') drawPoPanel();
        if (po.picture) poLoadPictures();
      });
    });
  }
  openModal(r ? uiIcon('edit') + ' แก้ไขรายการสั่งซื้อ' : '&#x2B; เพิ่มรายการสั่งซื้อ', '', save, saveLabel);
  inputs.product.focus();
}

// ════════════════════════════════
// TAGS — what each product is about (series, character, item type, brand, how it's
// sold), read from names with a dictionary of spellings (js/tags.js, tag_terms).
// Shows what sells by tag, finds every product under one tag, and edits the dictionary.
// ════════════════════════════════
var _tg = { terms: null, orders: null, kind: 'char', open: '', q: '', more: false };

// The compiled dictionary, shared by every panel: search boxes find items by any
// spelling of their tags, and rows show their tags. Null until it has loaded.
var _tagM = null;
function loadTagMatcher() {
  apiCall('adminGetTagTerms').then(function(r) {
    if (r.status !== 'Success') return;
    _tg.terms = r.terms || []; _tagM = Tags.compile(_tg.terms);
    // Rows drawn before the dictionary arrived get their tags now
    if (currentPanel === 'orders' && _ordLast && document.body.contains(_ordLast.holder)) renderOrdersTable(_ordLast.orders, _ordLast.holder, _ordLast.isAllView);
    else if (currentPanel === 'products' && currentProductsSheetId && !document.querySelector('.modal.open')) loadProducts(currentProductsSheetId);
  });
}
function tagTermsChanged() { _tagM = Tags.compile(_tg.terms || []); }
function tagListName(listId) {
  for (var i = 0; i < allLists.length; i++) if (allLists[i].sheetId === listId) return allLists[i].name;
  return '';
}
function itemTags(text, listId) { return _tagM ? Tags.tagsOfItem(text, tagListName(listId), _tagM) : {}; }
// Every spelling of an item's tags, lower case, for data-search
function tagSearchWords(text, listId) { return _tagM ? Tags.words(itemTags(text, listId), _tagM) : ''; }
// Small chips for a row: series, character and type (the rest is noise in a list)
function tagMinis(tags) {
  var row = null;
  ['series', 'char', 'type'].forEach(function(k) {
    (tags[k] || []).forEach(function(tag) {
      if (!row) row = div('tag-minis');
      var s = document.createElement('span'); s.className = 'tag-mini tag-' + k; s.textContent = tag; row.appendChild(s);
    });
  });
  return row;
}

// ── Discounts (price maths in js/discount.js). A discounted product keeps its normal
// price in priceBefore; price is what customers pay, so orders, POS and totals just work. ──
// "฿150 ฿120": the normal price struck through, then the price now
function fillPrice(node, p, money) {
  if (window.Discount && Discount.isOn(p)) {
    var was = document.createElement('s'); was.className = 'was-price'; was.textContent = money(p.priceBefore);
    node.appendChild(was); node.appendChild(document.createTextNode(' '));
    var now = document.createElement('span'); now.className = 'sale-price'; now.textContent = money(p.price);
    node.appendChild(now);
  } else node.appendChild(document.createTextNode(money(p.price)));
}
// The red "ลด 20%" chip, first among a product's tags
function withSaleTag(row, p) {
  var text = window.Discount ? Discount.label(p) : '';
  if (!text) return row;
  if (!row) row = div('tag-minis');
  var s = document.createElement('span'); s.className = 'tag-mini tag-sale'; s.textContent = text;
  row.insertBefore(s, row.firstChild);
  return row;
}
function discountBtn(p) {
  var on = window.Discount && Discount.isOn(p);
  var b = makeBtn('btn-icon prod-disc' + (on ? ' on' : ''), '%');
  b.type = 'button'; b.setAttribute('data-row', p.rowIndex);
  b.title = on ? 'แก้ส่วนลด (' + Discount.label(p) + ')' : 'ลดราคา';
  b.setAttribute('aria-label', (on ? 'แก้ส่วนลด ' : 'ลดราคา ') + p.name);
  return b;
}
// Type the price you want OR the percent off; the other one fills itself in
function openDiscountModal(sheetId, row) {
  var p = (currentProductsCache || []).filter(function(x) { return x.rowIndex === row; })[0];
  if (!p || !window.Discount) return;
  var on = Discount.isOn(p), base = on ? Number(p.priceBefore) : Number(p.price);
  var body = div('disc-form');
  body.innerHTML =
    '<div class="disc-name"></div>' +
    '<div class="disc-base">ราคาปกติ <strong></strong></div>' +
    '<div class="disc-grid">' +
      '<label class="field"><span>ราคาหลังลด (฿)</span><input type="number" id="discPrice" min="0" step="1" inputmode="decimal"></label>' +
      '<label class="field"><span>หรือ ลด (%)</span><input type="number" id="discPct" min="0" max="100" step="1" inputmode="decimal"></label>' +
    '</div>' +
    '<div class="disc-quick"></div>' +
    '<div class="disc-preview" id="discPreview" role="status"></div>' +
    '<div class="disc-err" id="discErr" role="alert"></div>';
  body.querySelector('.disc-name').textContent = p.name;
  body.querySelector('.disc-base strong').textContent = baht(base);
  openModal(uiIcon('tag') + ' ลดราคา', '', saveDiscount, on ? 'บันทึกส่วนลด' : 'ลดราคา');
  el('modalBody').innerHTML = ''; el('modalBody').appendChild(body);
  var priceIn = el('discPrice'), pctIn = el('discPct');
  function show() {
    var price = priceIn.value === '' ? NaN : Number(priceIn.value);
    var bad = priceIn.value === '' ? '' : Discount.problem(base, price);
    el('discErr').textContent = bad;
    var dep = Number(p.deposit) || 0;
    el('discPreview').textContent = priceIn.value === '' || bad ? '' :
      baht(base) + ' → ' + baht(price) + ' (' + Discount.label({ price: price, priceBefore: base }) + ')' +
      (dep > price ? ' · มัดจำจะลดเป็น ' + baht(price) : '');
  }
  priceIn.addEventListener('input', function() {
    pctIn.value = priceIn.value === '' ? '' : Discount.percentOff(base, priceIn.value) || '';
    show();
  });
  pctIn.addEventListener('input', function() {
    priceIn.value = pctIn.value === '' ? '' : Discount.priceFromPercent(base, pctIn.value);
    show();
  });
  // Common amounts in one tap
  [10, 15, 20, 30, 50].forEach(function(n) {
    var q = makeBtn('price-chip', n + '%', function() { pctIn.value = n; pctIn.dispatchEvent(new Event('input')); });
    q.type = 'button'; body.querySelector('.disc-quick').appendChild(q);
  });
  if (on) {
    priceIn.value = p.price; pctIn.value = Discount.percentOff(base, p.price);
    var off = makeBtn('btn btn-ghost btn-sm disc-off', 'ยกเลิกส่วนลด (กลับเป็น ' + baht(base) + ')', function() { send(base, null); });
    off.type = 'button'; body.appendChild(off);
  }
  show();
  setTimeout(function() { priceIn.focus(); priceIn.select(); }, 50);
  function saveDiscount() {
    var price = Number(priceIn.value), bad = priceIn.value === '' ? 'กรุณาใส่ราคาหลังลด หรือ % ที่ลด' : Discount.problem(base, price);
    if (bad) { el('discErr').textContent = bad; priceIn.focus(); return; }
    send(price, base);
  }
  function send(price, before) {
    el('modalSave').disabled = true;
    apiCall('adminSetDiscount', sheetId, row, price, before, before === null ? undefined : Math.min(Number(p.deposit) || 0, price)).then(function(res) {
      el('modalSave').disabled = false;
      if (res.status !== 'Success') { el('discErr').textContent = res.message || 'บันทึกไม่สำเร็จ'; return; }
      closeModal();
      toast(before === null ? 'ยกเลิกส่วนลดแล้ว' : 'ลดราคาแล้ว · ' + Discount.label({ price: price, priceBefore: before }), 'success');
      loadProducts(sheetId);
    });
  }
}

// ════════════════════════════════
// TEAM — who can sign in, and how far: "admin" sees everything, "pos" only the POS
// screen. Logins look like staff@kagashop.admin (typed as just "staff" at sign-in).
// Created and changed by the staff-users function; the database enforces the roles.
// ════════════════════════════════
var TEAM_ROLES = { admin: 'แอดมิน · ทุกหน้า', pos: 'POS · ขายหน้าร้านอย่างเดียว' };
function teamDomain() { return window.ADMIN_USERNAME_DOMAIN || '@orderhub.local'; }
function teamId(email) { var d = teamDomain(); return email.slice(-d.length) === d ? email.slice(0, -d.length) : email; }
function renderTeamPanel() {
  setTopbar('ทีมงาน', 'ใครเข้าระบบได้ และเข้าได้แค่ไหน');
  el('topbarActions').innerHTML = '';
  el('topbarActions').appendChild(makeBtn('btn btn-primary btn-sm', '&#x2B; เพิ่มทีมงาน', openTeamAdd));
  el('content').innerHTML = ''; el('content').appendChild(makeSpinner());
  Promise.all([apiCall('adminStaff', 'list'), new Promise(function(done) { if (allLists.length) done(); else loadAllLists(done); })]).then(function(all) {
    var res = all[0];
    if (currentPanel !== 'team') return;
    el('content').innerHTML = '';
    if (res.status !== 'Success') { el('content').appendChild(div('state-empty', uiIcon('warn') + ' ' + escapeHtml(res.message || 'โหลดไม่สำเร็จ'))); return; }
    var card = div('section-card team-card');
    card.appendChild(div('section-card-header', '<div class="section-card-title">' + uiIcon('users') + ' ทีมงาน</div>'));
    var note = div('team-note');
    note.innerHTML = '<span class="team-role admin">แอดมิน</span> ใช้ได้ทุกหน้า ทุกรอบ &nbsp; <span class="team-role pos">POS</span> เข้าได้แค่หน้าขายหน้าร้าน เฉพาะรอบที่เลือกให้ (ขาย ดูยอดขาย POS) แก้สินค้า ดูออเดอร์ สลิป หรือข้อมูลลูกค้าไม่ได้';
    card.appendChild(note);
    var list = div('team-list');
    var pics = res.profiles || {}; // email → { displayName, avatarUrl } (staff-users reads each login's profile)
    (res.owners || []).forEach(function(e) { list.appendChild(teamRow(e, 'admin', true, res.me, null, pics[e])); });
    (res.staff || []).forEach(function(s) { list.appendChild(teamRow(s.email, s.role, false, res.me, s.listIds || [], pics[s.email])); });
    if (!(res.staff || []).length) list.appendChild(div('team-empty', 'ยังไม่มีทีมงาน กด “+ เพิ่มทีมงาน” เพื่อสร้างชื่อผู้ใช้ เช่น staff'));
    card.appendChild(list);
    el('content').appendChild(card);
  });
}
function teamRow(email, role, owner, me, listIds, prof) {
  var row = div('team-row');
  var shown = (prof && window.KagaProfileRules && KagaProfileRules.name(prof.displayName)) || '';
  var face = div('team-face');
  if (window.KagaProfile) face.appendChild(KagaProfile.avatar({ displayName: shown, username: teamId(email), avatarUrl: prof && prof.avatarUrl }, 40));
  row.appendChild(face);
  var who = div('team-who');
  var id = document.createElement('strong'); id.textContent = shown || teamId(email); who.appendChild(id);
  var full = document.createElement('span'); full.className = 'team-email'; full.textContent = email; who.appendChild(full);
  row.appendChild(who);
  if (owner) {
    row.appendChild(div('team-role admin', 'แอดมินหลัก'));
    return row;
  }
  var sel = document.createElement('select'); sel.className = 'team-select'; sel.setAttribute('aria-label', 'สิทธิ์ของ ' + email);
  Object.keys(TEAM_ROLES).forEach(function(k) { var o = document.createElement('option'); o.value = k; o.textContent = TEAM_ROLES[k]; if (k === role) o.selected = true; sel.appendChild(o); });
  sel.disabled = email === me;
  sel.onchange = function() {
    sel.disabled = true;
    apiCall('adminStaff', 'role', { email: email, role: sel.value }).then(function(r) {
      sel.disabled = false;
      if (r.status !== 'Success') { toast(r.message || 'เปลี่ยนสิทธิ์ไม่สำเร็จ', 'error'); sel.value = role; return; }
      role = sel.value; toast('เปลี่ยนสิทธิ์ ' + teamId(email) + ' แล้ว', 'success'); renderTeamPanel();
    });
  };
  row.appendChild(sel);
  var acts = div('team-acts');
  if (role === 'pos') {
    // Which rounds this POS login may sell from
    var names = (listIds || []).map(function(id) { var l = allLists.filter(function(x) { return x.sheetId === id; })[0]; return l ? l.name : ''; }).filter(Boolean);
    var rinfo = div('team-rounds-info' + (names.length ? '' : ' none'));
    rinfo.textContent = names.length ? 'ขายได้ ' + names.length + ' รอบ: ' + names.join(', ') : 'ยังไม่ได้เลือกรอบ (ขายไม่ได้)';
    rinfo.title = rinfo.textContent;
    row.appendChild(rinfo);
    var rb = makeBtn('btn btn-ghost btn-sm', 'เลือกรอบ', function() { openTeamRounds(email, listIds || []); }); rb.type = 'button';
    acts.appendChild(rb);
  }
  var pw = makeBtn('btn btn-ghost btn-sm', 'เปลี่ยนรหัสผ่าน', function() { openTeamPassword(email); }); pw.type = 'button';
  acts.appendChild(pw);
  if (email !== me) {
    var del = makeBtn('btn btn-ghost btn-sm team-del', 'ลบ', function() {
      askConfirm('ลบ ' + teamId(email) + ' ออกจากทีม? บัญชีนี้จะเข้าระบบไม่ได้อีก (ลบแล้วกู้คืนไม่ได้ ต้องสร้างใหม่)', 'ลบ').then(function(yes) {
        if (!yes) return;
        apiCall('adminStaff', 'remove', { email: email }).then(function(r) {
          if (r.status !== 'Success') { toast(r.message || 'ลบไม่สำเร็จ', 'error'); return; }
          toast('ลบ ' + teamId(email) + ' แล้ว', 'success'); renderTeamPanel();
        });
      });
    });
    del.type = 'button'; acts.appendChild(del);
  }
  row.appendChild(acts);
  return row;
}
// Tick boxes for every round (open ones first). Returns { el, read() → [listIds] }
function teamRoundsBox(selected) {
  var on = {}; (selected || []).forEach(function(id) { on[id] = true; });
  var wrap = div('team-rounds');
  var tools = div('team-rounds-tools');
  var list = div('team-rounds-list');
  var rows = allLists.slice().sort(function(a, b) { return (a.status === 'Open' ? 0 : 1) - (b.status === 'Open' ? 0 : 1); });
  if (!rows.length) list.appendChild(div('team-empty', 'ยังไม่มีรอบ'));
  rows.forEach(function(l) {
    var lab = document.createElement('label'); lab.className = 'team-round' + (l.status === 'Open' ? '' : ' closed');
    var cb = document.createElement('input'); cb.type = 'checkbox'; cb.value = l.sheetId; cb.checked = !!on[l.sheetId];
    var t = document.createElement('span'); t.textContent = l.name;
    lab.appendChild(cb); lab.appendChild(t);
    if (l.status !== 'Open') { var c = document.createElement('small'); c.textContent = 'ปิดรับ'; lab.appendChild(c); }
    list.appendChild(lab);
  });
  var setAll = function(v, onlyOpen) { list.querySelectorAll('input').forEach(function(cb) { if (!onlyOpen || !cb.parentNode.classList.contains('closed')) cb.checked = v; }); };
  var bAll = makeBtn('btn btn-ghost btn-sm', 'ทุกรอบที่เปิด', function() { setAll(false); setAll(true, true); }); bAll.type = 'button';
  var bNone = makeBtn('btn btn-ghost btn-sm', 'ล้าง', function() { setAll(false); }); bNone.type = 'button';
  tools.appendChild(bAll); tools.appendChild(bNone);
  wrap.appendChild(tools); wrap.appendChild(list);
  return { el: wrap, read: function() { return Array.prototype.map.call(list.querySelectorAll('input:checked'), function(cb) { return cb.value; }); } };
}
function openTeamRounds(email, listIds) {
  openModal(uiIcon('clipboard') + ' รอบที่ ' + escapeHtml(teamId(email)) + ' ขายได้', '<div class="team-form"><div id="teamRoundsSlot"></div><div class="team-err" id="teamErr3" role="alert"></div></div>', function() {
    el('modalSave').disabled = true;
    apiCall('adminStaff', 'rounds', { email: email, listIds: box.read() }).then(function(r) {
      el('modalSave').disabled = false;
      if (r.status !== 'Success') { el('teamErr3').textContent = r.message || 'บันทึกไม่สำเร็จ'; return; }
      closeModal(); toast('บันทึกรอบของ ' + teamId(email) + ' แล้ว', 'success'); renderTeamPanel();
    });
  }, 'บันทึก');
  var box = teamRoundsBox(listIds);
  el('teamRoundsSlot').appendChild(box.el);
}
// A readable password: 10 characters without look-alikes (0/O, 1/l)
function teamPassword() {
  var c = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', out = '', b = new Uint32Array(10);
  (window.crypto || window.msCrypto).getRandomValues(b);
  for (var i = 0; i < 10; i++) out += c.charAt(b[i] % c.length);
  return out;
}
function teamPwField(id) {
  return '<label class="team-field"><span>รหัสผ่าน (อย่างน้อย 8 ตัว)</span><span class="team-pw"><input type="text" id="' + id + '" autocomplete="new-password" minlength="8" maxlength="72" spellcheck="false">' +
    '<button type="button" class="btn btn-ghost btn-sm" id="' + id + 'Gen">สุ่ม</button></span></label>';
}
function openTeamAdd() {
  openModal(uiIcon('users') + ' เพิ่มทีมงาน',
    '<div class="team-form">' +
    '<label class="team-field"><span>ชื่อผู้ใช้</span><span class="team-idwrap"><input type="text" id="teamId" placeholder="staff" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="40"><span class="team-domain"></span></span></label>' +
    teamPwField('teamPw') +
    '<div class="team-field"><span>สิทธิ์</span><div class="team-roles">' +
      '<label><input type="radio" name="teamRole" value="pos" checked> <b>POS</b> — ขายหน้าร้านอย่างเดียว</label>' +
      '<label><input type="radio" name="teamRole" value="admin"> <b>แอดมิน</b> — ใช้ได้ทุกหน้า</label>' +
    '</div></div>' +
    '<div class="team-field" id="teamRoundsField"><span>รอบที่ขายได้ (POS)</span></div>' +
    '<div class="team-err" id="teamErr" role="alert"></div></div>', saveTeamAdd, 'สร้างบัญชี');
  el('modalBody').querySelector('.team-domain').textContent = teamDomain();
  var rf = el('teamRoundsField'), box = teamRoundsBox([]);
  rf.appendChild(box.el); rf._read = box.read;
  document.querySelectorAll('input[name=teamRole]').forEach(function(r) {
    r.onchange = function() { rf.hidden = (document.querySelector('input[name=teamRole]:checked') || {}).value !== 'pos'; };
  });
  if (!allLists.length) loadAllLists(function() { var b2 = teamRoundsBox([]); rf.replaceChild(b2.el, rf.lastChild); rf._read = b2.read; });
  el('teamPwGen').onclick = function() { el('teamPw').value = teamPassword(); };
  el('teamPw').value = teamPassword();
  setTimeout(function() { el('teamId').focus(); }, 50);
}
function saveTeamAdd() {
  var id = el('teamId').value.trim().toLowerCase(), pw = el('teamPw').value, role = (document.querySelector('input[name=teamRole]:checked') || {}).value;
  if (!/^[a-z0-9._-]{2,40}$/.test(id)) { el('teamErr').textContent = 'ชื่อผู้ใช้ใช้ได้แค่ a-z 0-9 . _ - (2–40 ตัว)'; return; }
  if (pw.length < 8) { el('teamErr').textContent = 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว'; return; }
  el('modalSave').disabled = true; el('teamErr').textContent = '';
  var rounds = role === 'pos' ? el('teamRoundsField')._read() : [];
  apiCall('adminStaff', 'create', { email: id, password: pw, role: role, listIds: rounds }).then(function(r) {
    el('modalSave').disabled = false;
    if (r.status !== 'Success') { el('teamErr').textContent = r.message || 'สร้างไม่สำเร็จ'; return; }
    closeModal();
    teamShowLogin(id, pw, role);
    renderTeamPanel();
  });
}
// After creating or resetting: show the sign-in details once, ready to copy and send
function teamShowLogin(id, pw, role) {
  var text = 'เข้าระบบที่: ' + shareUrl('admin', 'admin-login.html').href + '\nชื่อผู้ใช้: ' + id + '\nรหัสผ่าน: ' + pw;
  openModal(uiIcon('done') + ' บัญชีพร้อมใช้',
    '<div class="team-form"><p class="team-done">ส่งข้อมูลนี้ให้ทีมงานได้เลย' + (role ? ' (สิทธิ์: ' + escapeHtml(TEAM_ROLES[role] || role) + ')' : '') + ' รหัสผ่านจะไม่แสดงอีก</p>' +
    '<pre class="team-login" id="teamLogin"></pre>' +
    '<button type="button" class="btn btn-primary btn-sm" id="teamCopy">คัดลอก</button></div>', null);
  el('teamLogin').textContent = text;
  el('teamCopy').onclick = function() {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function() { toast('คัดลอกแล้ว', 'success'); }, function() { toast('คัดลอกไม่ได้ เลือกข้อความแล้วคัดลอกเองนะคะ', 'error'); });
  };
}
function openTeamPassword(email) {
  openModal(uiIcon('key') + ' เปลี่ยนรหัสผ่าน · ' + escapeHtml(teamId(email)),
    '<div class="team-form">' + teamPwField('teamPw2') + '<div class="team-err" id="teamErr2" role="alert"></div></div>', function() {
      var pw = el('teamPw2').value;
      if (pw.length < 8) { el('teamErr2').textContent = 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว'; return; }
      el('modalSave').disabled = true;
      apiCall('adminStaff', 'password', { email: email, password: pw }).then(function(r) {
        el('modalSave').disabled = false;
        if (r.status !== 'Success') { el('teamErr2').textContent = r.message || 'เปลี่ยนไม่สำเร็จ'; return; }
        closeModal(); teamShowLogin(teamId(email), pw, '');
      });
    }, 'บันทึกรหัสใหม่');
  el('teamPw2Gen').onclick = function() { el('teamPw2').value = teamPassword(); };
  el('teamPw2').value = teamPassword();
}

function renderTagsPanel() {
  setTopbar('แท็ก', 'จัดกลุ่มสินค้าตามเรื่อง ตัวละคร และประเภท');
  el('topbarActions').innerHTML = '';
  el('topbarActions').appendChild(makeBtn('btn btn-primary btn-sm', '&#x2B; เพิ่มคำ', function() { openTagTermModal(null); }));
  el('topbarActions').appendChild(makeBtn('btn btn-ghost btn-sm', uiIcon('refresh') + ' รีเฟรช', function() { _tg.terms = null; _tg.orders = null; renderTagsPanel(); }));
  if (_tg.terms && _tg.orders) { drawTagsPanel(); return; }
  el('content').innerHTML = ''; el('content').appendChild(makeSpinner());
  Promise.all([apiCall('adminGetTagTerms'), _tg.orders ? Promise.resolve({ status: 'Success', orders: _tg.orders }) : apiCall('adminGetAllOrders')]).then(function(r) {
    if (currentPanel !== 'tags') return;
    var bad = r[0].status !== 'Success' ? r[0] : r[1].status !== 'Success' ? r[1] : null;
    if (bad) { el('content').innerHTML = ''; el('content').appendChild(div('state-empty', uiIcon('warn') + ' ' + escapeHtml(bad.message || 'โหลดไม่สำเร็จ'))); return; }
    _tg.terms = r[0].terms || []; tagTermsChanged();
    _tg.orders = r[1].orders || [];
    drawTagsPanel();
  });
}

// Each order's text is its list's name + the product: the list usually names the series
function tagOrderText(o) {
  return (tagListName(o.listId) || o.shopName || '') + ' ' + o.product;
}

function drawTagsPanel() {
  var matcher = Tags.compile(_tg.terms), wrap = document.createElement('div');
  var orders = _tg.orders.filter(function(o) { return o.remark !== 'POS' && o.status !== 'ยกเลิก'; });
  // Totals per tag of the chosen kind, and the words in names that no term explains
  var byTag = {}, rest = {};
  orders.forEach(function(o) {
    var n = Number(o.qty) || 1;
    var t = Tags.tagsOfItem(o.product, tagListName(o.listId) || o.shopName || '', matcher);
    (t[_tg.kind] || []).forEach(function(tag) {
      var b = byTag[tag] = byTag[tag] || { qty: 0, orders: 0, products: {} };
      b.qty += n; b.orders++; b.products[o.product] = (b.products[o.product] || 0) + n;
    });
    Tags.explain(o.product, matcher).rest.forEach(function(w) {
      var r = rest[w] = rest[w] || { n: 0, ex: o.product, kind: !t.series ? 'series' : !t.type ? 'type' : 'char' };
      r.n += n;
    });
  });

  // Try any text: what would it be tagged as?
  var tryCard = div('section-card');
  tryCard.appendChild(div('section-card-title', uiIcon('search') + ' ลองพิมพ์ชื่อสินค้า'));
  var sw = div('search-row'); sw.innerHTML = SVG_SEARCH;
  var inp = document.createElement('input'); inp.placeholder = 'เช่น LND Mar26 โปสเตอร์ (ซาเวีย)'; inp.value = _tg.q;
  inp.setAttribute('aria-label', 'ลองพิมพ์ชื่อสินค้า'); sw.appendChild(inp); tryCard.appendChild(sw);
  var shown = div('tag-row'); tryCard.appendChild(shown);
  function showTry() {
    shown.innerHTML = '';
    var e = Tags.explain(inp.value, matcher);
    Tags.KINDS.forEach(function(k) { (e.tags[k.id] || []).forEach(function(tag) { shown.appendChild(tagChip(k, tag)); }); });
    if (inp.value.trim() && !shown.children.length) shown.appendChild(div('slip-meta', 'ยังไม่มีคำในพจนานุกรมที่ตรงกับชื่อนี้'));
    if (e.rest.length) shown.appendChild(div('slip-meta', 'คำที่ยังไม่รู้จัก: ' + escapeHtml(e.rest.join(' · '))));
  }
  inp.oninput = function() { _tg.q = inp.value; showTry(); };
  showTry();
  wrap.appendChild(tryCard);

  // Words the dictionary doesn't know, most sold first: one tap to teach each
  var words = Object.keys(rest).sort(function(a, b) { return rest[b].n - rest[a].n; });
  if (words.length) {
    var mc = div('section-card');
    mc.appendChild(div('section-card-title', uiIcon('help') + ' คำที่ยังไม่รู้จัก (' + words.length + ') <span class="slip-meta">เรียงตามจำนวนที่ขาย</span>'));
    mc.appendChild(div('slip-meta', 'กด + แท็ก เพื่อสอนคำนี้ · กด = เพื่อรวมเป็นคำสะกดอื่นของแท็กที่มีอยู่ · กด ข้าม ถ้าคำนี้ไม่ใช่แท็ก'));
    var ml = div('tag-words');
    words.slice(0, _tg.more ? 200 : 15).forEach(function(w) {
      var r = rest[w], line = div('tag-word'), info = div('tag-word-info');
      var nm = document.createElement('b'); nm.textContent = w; info.appendChild(nm);
      var cnt = document.createElement('span'); cnt.className = 'tag-word-n'; cnt.textContent = r.n + ' ชิ้น'; info.appendChild(cnt);
      var ex = div('tag-word-ex'); ex.textContent = r.ex; info.appendChild(ex);
      line.appendChild(info);
      var acts = div('tag-word-acts');
      var like = Tags.near(w, matcher);
      if (like) {
        var same = makeBtn('btn btn-ghost btn-sm', '= ' + escapeHtml(like.tag), function() { addTagAlias(like, w, same); });
        same.title = 'เพิ่ม "' + w + '" เป็นคำสะกดอื่นของ ' + like.tag; acts.appendChild(same);
      }
      acts.appendChild(makeBtn('btn btn-primary btn-sm', '&#x2B; แท็ก', function() { openTagTermModal(null, { tag: w, kind: r.kind }); }));
      var skip = makeBtn('btn btn-ghost btn-sm', 'ข้าม', function() {
        skip.disabled = true;
        apiCall('adminSaveTagTerm', { id: '', kind: 'skip', tag: w, aliases: [], minus: [] }).then(function(res) {
          if (res.status !== 'Success') { skip.disabled = false; toast(res.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
          _tg.terms.push(res.term); tagTermsChanged(); drawTagsPanel();
        });
      });
      skip.title = 'คำนี้ไม่ใช่แท็ก ไม่ต้องแสดงอีก'; acts.appendChild(skip);
      line.appendChild(acts); ml.appendChild(line);
    });
    mc.appendChild(ml);
    if (words.length > 15) {
      var moreBtn = makeBtn('btn btn-ghost btn-sm', _tg.more ? 'แสดงน้อยลง' : 'แสดงทั้งหมด (' + words.length + ')', function() { _tg.more = !_tg.more; drawTagsPanel(); });
      moreBtn.style.marginTop = '8px'; mc.appendChild(moreBtn);
    }
    wrap.appendChild(mc);
  }

  // What sells, by the chosen kind of tag
  var sales = div('section-card');
  sales.appendChild(div('section-card-title', uiIcon('chart') + ' ยอดขายตามแท็ก <span class="slip-meta">ไม่รวม POS และรายการที่ยกเลิก</span>'));
  var kinds = div('po-chips');
  Tags.KINDS.forEach(function(k) {
    var b = makeBtn('po-chip' + (_tg.kind === k.id ? ' on' : ''), escapeHtml(k.label), function() { _tg.kind = k.id; _tg.open = ''; drawTagsPanel(); });
    b.type = 'button'; b.setAttribute('aria-pressed', _tg.kind === k.id ? 'true' : 'false'); kinds.appendChild(b);
  });
  sales.appendChild(kinds);
  var tags = Object.keys(byTag).sort(function(a, b) { return byTag[b].qty - byTag[a].qty; });
  if (!tags.length) sales.appendChild(div('state-empty', 'ยังไม่มีออเดอร์ที่เข้ากับแท็กประเภทนี้'));
  var top = tags.length ? byTag[tags[0]].qty : 1;
  tags.forEach(function(tag) {
    var b = byTag[tag], row = document.createElement('button'); row.type = 'button'; row.className = 'tag-bar' + (_tg.open === tag ? ' open' : '');
    row.setAttribute('aria-expanded', _tg.open === tag ? 'true' : 'false');
    var name = document.createElement('span'); name.className = 'tag-bar-name'; name.textContent = tag; row.appendChild(name);
    var track = document.createElement('span'); track.className = 'tag-bar-track';
    var fill = document.createElement('span'); fill.className = 'tag-bar-fill'; fill.style.width = Math.max(4, Math.round(b.qty / top * 100)) + '%';
    track.appendChild(fill); row.appendChild(track);
    var n = document.createElement('span'); n.className = 'tag-bar-n'; n.textContent = b.qty + ' ชิ้น'; row.appendChild(n);
    row.onclick = function() { _tg.open = _tg.open === tag ? '' : tag; drawTagsPanel(); };
    sales.appendChild(row);
    if (_tg.open === tag) {
      var list = div('tag-products');
      Object.keys(b.products).sort(function(x, y) { return b.products[y] - b.products[x]; }).forEach(function(p) {
        var line = div('tag-product'); var nm = document.createElement('span'); nm.textContent = p; line.appendChild(nm);
        var q = document.createElement('b'); q.textContent = '×' + b.products[p]; line.appendChild(q); list.appendChild(line);
      });
      sales.appendChild(list);
    }
  });
  wrap.appendChild(sales);

  // The dictionary itself
  var dict = div('section-card');
  dict.appendChild(div('section-card-title', uiIcon('book') + ' พจนานุกรมแท็ก <span class="slip-meta">กดคำเพื่อแก้ชื่อเรียกอื่น</span>'));
  Tags.KINDS.concat([Tags.SKIP]).forEach(function(k) {
    var mine = _tg.terms.filter(function(t) { return t.kind === k.id; }).sort(function(a, b) { return a.tag.localeCompare(b.tag, 'th'); });
    if (k.id === 'skip' && !mine.length) return;
    dict.appendChild(div('sync-h', escapeHtml(k.label) + ' (' + mine.length + ')'));
    var row = div('tag-row');
    mine.forEach(function(t) {
      var c = tagChip(k, t.tag, t.aliases.length ? '+' + t.aliases.length : ''); c.title = t.aliases.join(', ');
      c.onclick = function() { openTagTermModal(t); }; row.appendChild(c);
    });
    dict.appendChild(row);
  });
  wrap.appendChild(dict);

  el('content').innerHTML = ''; el('content').appendChild(wrap);
  if (document.activeElement === document.body && _tg.q) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
}

function tagChip(kind, tag, extra) {
  var c = document.createElement('button'); c.type = 'button'; c.className = 'tag-chip tag-' + kind.id;
  c.textContent = tag + (extra ? ' ' + extra : ''); c.setAttribute('aria-label', kind.label + ': ' + tag);
  return c;
}

// Add a word as another spelling of an existing term ({ kind, tag })
function addTagAlias(target, word, btn) {
  var term = null;
  _tg.terms.forEach(function(t) { if (t.kind === target.kind && t.tag === target.tag) term = t; });
  if (!term) { toast('ไม่พบแท็กนี้แล้ว กรุณารีเฟรช', 'error'); return Promise.resolve(false); }
  if (btn) btn.disabled = true;
  var aliases = term.aliases.slice();
  String(word).split(',').forEach(function(w) { w = w.trim(); if (w && aliases.indexOf(w) === -1) aliases.push(w); });
  return apiCall('adminSaveTagTerm', { id: term.id, kind: term.kind, tag: term.tag, aliases: aliases, minus: term.minus || [] }).then(function(res) {
    if (btn) btn.disabled = false;
    if (res.status !== 'Success') { toast(res.message || 'บันทึกไม่สำเร็จ', 'error'); return false; }
    _tg.terms = _tg.terms.filter(function(x) { return x.id !== res.term.id; }).concat([res.term]); tagTermsChanged();
    toast('เพิ่ม "' + word + '" เข้าแท็ก ' + term.tag + ' แล้ว', 'success');
    if (currentPanel === 'tags') drawTagsPanel();
    return true;
  });
}

// t: the term to edit; null adds one. seed: { tag, kind } to start a new one from
// a word found in a name.
function openTagTermModal(t, seed) {
  seed = seed || {};
  var body = el('modalBody'); body.innerHTML = '';
  function field(id, label, value, hint) {
    var f = div('modal-field'), l = document.createElement('label'); l.htmlFor = 'tg_' + id; l.textContent = label; f.appendChild(l);
    var i = document.createElement(id === 'kind' || id === 'into' ? 'select' : 'input'); i.id = 'tg_' + id;
    if (id === 'kind') Tags.KINDS.concat([Tags.SKIP]).forEach(function(k) { var o = document.createElement('option'); o.value = k.id; o.textContent = k.label; i.appendChild(o); });
    if (id === 'into') {
      var o0 = document.createElement('option'); o0.value = ''; o0.textContent = '— สร้างเป็นแท็กใหม่ —'; i.appendChild(o0);
      Tags.KINDS.forEach(function(k) {
        var g = document.createElement('optgroup'); g.label = k.label;
        _tg.terms.filter(function(x) { return x.kind === k.id; }).sort(function(a, b) { return a.tag.localeCompare(b.tag, 'th'); })
          .forEach(function(x) { var o = document.createElement('option'); o.value = x.id; o.textContent = x.tag; g.appendChild(o); });
        if (g.children.length) i.appendChild(g);
      });
    }
    i.value = value; f.appendChild(i);
    if (hint) f.appendChild(div('slip-meta', hint));
    body.appendChild(f); return i;
  }
  var tag = field('tag', t ? 'ชื่อแท็ก (ชื่อหลักที่จะแสดง)' : 'คำ / ชื่อแท็ก', t ? t.tag : seed.tag || '');
  // A new word is often just another spelling of a tag that already exists
  var like = !t && seed.tag ? Tags.near(seed.tag, Tags.compile(_tg.terms)) : null, likeId = '';
  if (like) _tg.terms.forEach(function(x) { if (x.kind === like.kind && x.tag === like.tag) likeId = x.id; });
  var into = t ? null : field('into', 'เป็นคำสะกดอื่นของแท็กที่มีอยู่? (ไม่บังคับ)', likeId, 'เลือกแท็ก ถ้าคำนี้คือชื่อเรียกอีกแบบของแท็กเดิม');
  var kind = field('kind', 'ประเภทแท็ก', t ? t.kind : seed.kind || _tg.kind);
  var aliases = field('aliases', 'ชื่อเรียกอื่น / คำสะกดอื่น (คั่นด้วย ,)', t ? t.aliases.join(', ') : '', 'เช่น ซาเวีย, เซเวียร์, Xavier · ตัวพิมพ์เล็กใหญ่และเว้นวรรคไม่มีผล');
  var minus = field('minus', 'คำที่มีชื่อนี้อยู่ข้างในแต่ไม่ใช่ (ไม่บังคับ)', t ? (t.minus || []).join(', ') : '', 'เช่น แท็ก เซน ไม่นับใน "เซนย่า"');
  var test = div('tag-row'); body.appendChild(test);
  function split(s) { return String(s).split(',').map(function(x) { return x.trim(); }).filter(Boolean); }
  function preview() {
    // Joining an existing tag: only the word and its spellings matter
    var joining = !!(into && into.value);
    [kind, minus].forEach(function(i) { i.closest('.modal-field').style.display = joining ? 'none' : ''; });
    var m = Tags.compile([{ kind: kind.value, tag: tag.value.trim(), aliases: split(aliases.value), minus: joining ? [] : split(minus.value) }]);
    var hits = 0;
    (_tg.orders || []).forEach(function(o) { if (Tags.hits(tagOrderText(o), m)) hits++; });
    test.innerHTML = ''; test.appendChild(div('slip-meta', tag.value.trim() ? 'ตรงกับออเดอร์ ' + hits + ' รายการ' : ''));
  }
  [tag, aliases, minus].forEach(function(i) { i.oninput = preview; }); kind.onchange = preview; if (into) into.onchange = preview; preview();
  if (t) {
    var del = makeBtn('btn btn-ghost btn-sm', uiIcon('trash') + ' ลบคำนี้', function() {
      askConfirm('ลบแท็ก "' + t.tag + '" ออกจากพจนานุกรม?', 'ลบ').then(function(ok) {
        if (!ok) return;
        apiCall('adminDeleteTagTerm', t.id).then(function(res) {
          if (res.status !== 'Success') { toast(res.message || 'ลบไม่สำเร็จ', 'error'); return; }
          _tg.terms = _tg.terms.filter(function(x) { return x.id !== t.id; }); tagTermsChanged(); closeModal(); toast('ลบแล้ว', 'success'); drawTagsPanel();
        });
      });
    });
    del.type = 'button'; del.style.color = 'var(--error)'; body.appendChild(del);
  }
  openModal(t ? uiIcon('edit') + ' แก้แท็ก' : '&#x2B; เพิ่มแท็ก', '', function() {
    if (!tag.value.trim()) { toast('กรุณาใส่ชื่อแท็ก', 'error'); tag.focus(); return; }
    var btn = el('modalSave'); btn.disabled = true;
    if (into && into.value) {
      var target = null;
      _tg.terms.forEach(function(x) { if (x.id === into.value) target = x; });
      addTagAlias(target || {}, [tag.value.trim()].concat(split(aliases.value)).join(', ')).then(function(done) { btn.disabled = false; if (done) closeModal(); });
      return;
    }
    apiCall('adminSaveTagTerm', { id: t ? t.id : '', kind: kind.value, tag: tag.value.trim(), aliases: split(aliases.value), minus: split(minus.value) }).then(function(res) {
      btn.disabled = false;
      if (res.status !== 'Success') { toast(res.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
      _tg.terms = _tg.terms.filter(function(x) { return x.id !== res.term.id; }).concat([res.term]); tagTermsChanged();
      closeModal(); toast('บันทึกแล้ว', 'success'); drawTagsPanel();
    });
  }, 'บันทึก');
  tag.focus();
}

// Old orders imported from the status sheet, with bulk status changes
function renderHistoryPanel() {
  setTopbar('ประวัติจากชีต', 'สถานะออเดอร์เก่าที่นำเข้าจาก Google Sheet');
  el('topbarActions').innerHTML = '';
  el('topbarActions').appendChild(makeBtn('btn btn-ghost btn-sm', uiIcon('download') + ' นำเข้าจากชีต', openImportStatusSheet));
  el('topbarActions').appendChild(makeBtn('btn btn-ghost btn-sm', uiIcon('refresh') + ' สถานะเว็บจากชีต', openStatusFromSheet));
  el('topbarActions').appendChild(makeBtn('btn btn-primary btn-sm', uiIcon('upload') + ' อัปเดตชีต', openSheetsSync));
  el('content').innerHTML = ''; el('content').appendChild(makeSpinner());
  if (_stm.legacy) { drawStatusManager(); return; }
  apiCall('adminGetLegacy').then(function(res) {
    if (currentPanel !== 'history') return;
    if (res.status !== 'Success') { el('content').innerHTML = ''; el('content').appendChild(div('state-empty', uiIcon('warn') + ' ' + escapeHtml(res.message || 'โหลดไม่สำเร็จ'))); return; }
    _stm.legacy = (res.rows || []).map(function(o) { o.shippedAt = ''; return o; });
    _stm.legacyMissing = !!res.missing;
    drawStatusManager();
  });
}

function drawStatusManager() {
  var items = _stm.legacy || [];
  el('content').innerHTML = '';
  var wrap = document.createElement('div');

  var ctl = div('section-card slip-ctl');

  if (!items.length) {
    wrap.appendChild(ctl);
    var empty = 'ยังไม่ได้นำเข้าชีตสถานะ — กด "📥 นำเข้าจากชีต" ด้านบน' + (_stm.legacyMissing ? '<br><small>(ต้องรัน supabase/migrations/2026-10-29b-legacy-status.sql ก่อน)</small>' : '');
    wrap.appendChild(div('state-empty', empty));
    el('content').appendChild(wrap); return;
  }

  // Round + status dropdowns (old sheet has ~30 labels, too many for chips)
  var rounds = [], seenR = {}, cats = {};
  items.forEach(function(o) {
    if (!seenR[o.round]) { seenR[o.round] = true; rounds.push(o.round); }
    var c = stmCat(o); cats[c] = (cats[c] || 0) + 1;
  });
  function select(label, opts, val, onChange) {
    var s = document.createElement('select'); s.className = 'slip-list'; s.setAttribute('aria-label', label);
    opts.forEach(function(o) { var e = document.createElement('option'); e.value = o[0]; e.textContent = o[1]; s.appendChild(e); });
    s.value = val; s.onchange = function() { onChange(s.value); };
    return s;
  }
  if (!seenR[_stm.round]) _stm.round = '';
  if (!cats[_stm.cat]) _stm.cat = '';
  ctl.appendChild(select('รอบ', [['', 'ทุกรอบ']].concat(rounds.map(function(r) { return [r, r || '(ไม่มีชื่อ)']; })), _stm.round,
    function(v) { _stm.round = v; draw(); }));
  var order = ['รอจัดส่ง', 'จัดส่งแล้ว', 'ยกเลิก'];
  var catKeys = Object.keys(cats).sort(function(a, b) {
    var ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib) || cats[b] - cats[a];
  });
  ctl.appendChild(select('สถานะ', [['', 'ทุกสถานะ (' + items.length + ')']].concat(catKeys.map(function(c) { return [c, c.replace(/\s+/g, ' ') + ' (' + cats[c] + ')']; })), _stm.cat,
    function(v) { _stm.cat = v; draw(); }));
  var sw = div('search-row'); sw.innerHTML = SVG_SEARCH;
  var si = document.createElement('input'); si.placeholder = 'ค้นหาชื่อ / สินค้า / เลขพัสดุ'; si.value = _stm.q;
  si.oninput = function() { _stm.q = si.value; draw(); };
  sw.appendChild(si); ctl.appendChild(sw);
  wrap.appendChild(ctl);

  var stats = div('stat-row'); wrap.appendChild(stats);
  var card = div('section-card');
  var list = div('stm-list'); card.appendChild(list);
  var bar = div('sticky-save-bar obar');
  var allLbl = document.createElement('label'); allLbl.className = 'obar-all';
  var allChk = document.createElement('input'); allChk.type = 'checkbox';
  allLbl.appendChild(allChk); allLbl.appendChild(document.createTextNode(' ทั้งหมด'));
  bar.appendChild(allLbl);
  var selInfo = document.createElement('span'); selInfo.className = 'save-count'; bar.appendChild(selInfo);
  var applyBtn = makeBtn('btn btn-primary btn-sm', uiIcon('box') + ' เปลี่ยนสถานะ', function() {
    var chosen = shown.filter(function(o) { return picked[o.id]; });
    if (!chosen.length) return;
    openStatusModal(chosen, {
      noPick: true,
      api: 'adminSetLegacyStatus',
      labels: Object.keys(cats).filter(function(c) { return order.indexOf(c) === -1; }),
      after: function() { picked = {}; drawStatusManager(); }
    });
  });
  bar.appendChild(applyBtn);
  card.appendChild(bar);
  wrap.appendChild(card);
  el('content').appendChild(wrap);

  var picked = {}, shown = [];
  function refreshBar() {
    var n = shown.filter(function(o) { return picked[o.id]; }).length;
    selInfo.textContent = n ? 'เลือก ' + n + ' รายการ' : 'ยังไม่ได้เลือก';
    selInfo.className = 'save-count' + (n ? ' has-changes' : '');
    applyBtn.disabled = !n;
    allChk.checked = n > 0 && n === shown.length; allChk.indeterminate = n > 0 && n < shown.length;
  }
  allChk.onchange = function() {
    shown.forEach(function(o) { picked[o.id] = allChk.checked; });
    list.querySelectorAll('input[type=checkbox]').forEach(function(cb) { cb.checked = allChk.checked; cb.indeterminate = false; });
    refreshBar();
  };

  function stmStatus(o) {
    var c = stmCat(o);
    var st = div('oitem-ship' + (c === 'จัดส่งแล้ว' ? '' : c === 'ยกเลิก' ? ' cancel' : c === 'รอจัดส่ง' ? ' waiting' : ' custom'));
    st.textContent = (o.shippedAt ? 'ส่งแล้ว' : o.status || 'รอจัดส่ง') + (o.tracking ? ' · ' + o.tracking : '');
    return st;
  }

  function draw() {
    var q = _stm.q.trim().toLowerCase();
    shown = items.filter(function(o) {
      if (_stm.round && o.round !== _stm.round) return false;
      if (_stm.cat && stmCat(o) !== _stm.cat) return false;
      return !q || (o.customer + ' ' + o.product + ' ' + (o.tracking || '') + ' ' + (o.status || '')).toLowerCase().indexOf(q) !== -1;
    });
    var cust = {}, waiting = 0;
    shown.forEach(function(o) { cust[normCust(o.customer)] = true; if (stmCat(o) === 'รอจัดส่ง') waiting++; });
    stats.innerHTML = '';
    stats.appendChild(makeStat('รายการ', shown.length, 'primary'));
    stats.appendChild(makeStat('ลูกค้า', Object.keys(cust).length, ''));
    stats.appendChild(makeStat('รอจัดส่ง', waiting, ''));

    list.innerHTML = '';
    if (!shown.length) { list.appendChild(div('state-empty', 'ไม่พบรายการตามที่กรอง')); refreshBar(); return; }
    var rows = shown.slice(0, STM_CAP);
    rows.forEach(function(o) {
      var row = document.createElement('label'); row.className = 'stm-row';
      var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!picked[o.id];
      cb.onchange = function() { picked[o.id] = cb.checked; refreshBar(); };
      row.appendChild(cb);
      var main = div('stm-main');
      var top = div('slip-top');
      var nm = document.createElement('strong'); nm.textContent = o.customer.replace(/\s*\n\s*/g, ' '); top.appendChild(nm);
      var rn = document.createElement('span'); rn.className = 'slip-listname'; rn.textContent = o.round; top.appendChild(rn);
      main.appendChild(top);
      var pr = div('stm-product'); pr.textContent = o.product + ' ×' + o.qty; main.appendChild(pr);
      main.appendChild(stmStatus(o));
      row.appendChild(main);
      list.appendChild(row);
    });
    if (shown.length > STM_CAP) list.appendChild(div('state-empty', 'แสดง ' + STM_CAP + ' จาก ' + shown.length + ' รายการ — เลือก "ทั้งหมด" จะเลือกครบทุกรายการที่กรองไว้ หรือกรองให้แคบลง'));
    refreshBar();
  }
  draw();
}

// ════════════════════════════════
// STATUS STAGES — the same steps the customer sees on the status page:
// waiting for payment → arrived / send the bill → waiting to ship (iShip
// books the parcel) → tracking → complete. POS sales never show here.
// ════════════════════════════════
var ARRIVED_LABEL = 'ถึงไทยแล้ว';
var ARRIVED_RE = /ถึงไทย/;
// Paid another way (no slip): the admin marks it, and it counts like a slip for step 2.
// Arrived items count too. Same rule on the customer page (status.js webStage).
var PAID_LABEL = 'ชำระแล้ว';
var PAID_RE = /ชำระแล้ว|ถึงไทย/;
var _billDrag = null; // { ids, cust, from: 'left' | 'wait' | 'bill', key, bill }
var STAGES = [
  { id: 'pay', label: 'รอชำระเงิน', empty: 'ไม่มีออเดอร์ที่รอชำระเงิน' },
  { id: 'arrive', label: 'ถึงไทย / ส่งบิล', empty: '' },
  { id: 'ship', label: 'รอจัดส่ง', empty: 'ไม่มีบิลที่รอจัดส่ง — บิลจะย้ายมาที่นี่เมื่อลูกค้าโอนค่าบิลแล้ว' },
  { id: 'track', label: 'ติดตามพัสดุ', empty: 'ไม่มีพัสดุที่กำลังจัดส่ง' },
  { id: 'done', label: 'สำเร็จแล้ว', empty: 'ยังไม่มีรายการที่สำเร็จ' }
];
var STAGE_CAP = 60; // cards drawn at once; search narrows the rest

// iShip's last step says the parcel reached the customer
function isDelivered(b) {
  return !!b.deliveredAt || /^(delivered|complete|completed|signed|success_delivery)$/i.test(b.ishipCode || '') ||
    /นำจ่ายสำเร็จ|จัดส่งสำเร็จ|ส่งสำเร็จ|ผู้รับได้รับ|เซ็นรับ/.test(b.ishipStatus || '');
}

function stageOf(o, B) {
  if (o.status === 'ยกเลิก') return 'done';
  var b = o.deliveryId ? B.billById[o.deliveryId] : null;
  // A bill's parcel stays in tracking until delivered: iShip reports that for parcels it
  // booked (a hand-typed number on another bill shares the report); the rest use ✓ ส่งสำเร็จ.
  if (o.shippedAt) {
    var tr = b && (b.tracking || o.tracking);
    return tr && !isDelivered(b) && !isDelivered(B.billByTracking[tr] || b) ? 'track' : 'done';
  }
  // A sent bill waits in step 2 until the customer pays it
  if (b) return b.sentAt && B.billPaid[b.id] ? 'ship' : 'arrive';
  return B.paidOrder[o.id] || PAID_RE.test(o.status || '') ? 'arrive' : 'pay';
}

function renderStatusPanel() {
  setTopbar('จัดการสถานะ', 'ขั้นตอนเดียวกับหน้าสถานะของลูกค้า');
  el('topbarActions').innerHTML = '';
  el('content').innerHTML = ''; el('content').appendChild(makeSpinner());
  // Bill settings are optional: a failed load just means the built-in message and no default fee
  Promise.all([apiCall('adminGetAllOrders'), apiCall('adminGetDeliveries'), loadBillSettings()]).then(function(r) {
    if (currentPanel !== 'status') return;
    var bad = r[0].status !== 'Success' ? r[0] : r[1].status !== 'Success' ? r[1] : null;
    if (bad) { el('content').innerHTML = ''; el('content').appendChild(div('state-empty', uiIcon('warn') + ' ' + escapeHtml(bad.message || 'โหลดไม่สำเร็จ'))); return; }
    _stm.bills = {
      // POS sales are handed over at the counter: nothing to ship or track
      orders: (r[0].orders || []).filter(function(o) { return o.remark !== 'POS'; }),
      payments: r[0].payments || [], deliveries: r[1].deliveries || [], missing: !!r[1].missing
    };
    _slipTargets = null;
    drawStages();
  });
}

function drawStages() {
  var B = _stm.bills;
  el('content').innerHTML = '';
  var wrap = document.createElement('div');
  el('content').appendChild(wrap);
  if (B.missing) {
    wrap.appendChild(div('state-empty', 'ต้องรันไฟล์ supabase/migrations/2026-10-29c-delivery-bills.sql ใน SQL Editor ก่อน'));
    return;
  }
  B.billById = {}; B.billByTracking = {};
  B.deliveries.forEach(function(b) { B.billById[b.id] = b; if (b.tracking) B.billByTracking[b.tracking] = b; });
  B.billPaid = {};
  B.payments.forEach(function(p) { if (p.deliveryId) B.billPaid[p.deliveryId] = true; });
  // Slips pay each customer's orders oldest first (js/paid.js, same rule as the status page):
  // what they order after paying, or what admin adds later, waits in รอชำระเงิน
  B.paidOrder = window.Paid ? Paid.paidOrders(B.orders, B.payments) : {};
  // Marked paid by the shop (no slip) counts the same
  B.deliveries.forEach(function(b) { if (b.paidMarkAt) B.billPaid[b.id] = true; });
  // Leftover slip money per customer (js/paid.js), and bills its credit already covers
  B.slipCredit = window.Paid ? Paid.state(B.orders, B.payments).credit : {};
  B.deliveries.forEach(function(b) {
    if (b.sentAt && b.fee !== null && Number(b.credit) > 0 &&
        Number(b.credit) >= billRestOf(B.orders.filter(function(o) { return o.deliveryId === b.id; })) + Number(b.fee) - 0.009) B.billPaid[b.id] = true;
  });
  var listName = {};
  B.orders.forEach(function(o) { listName[o.listId] = o.shopName; });
  // Order-list filter: narrows every step and its count
  if (_stm.list && !listName[_stm.list]) _stm.list = '';
  function inList(o) { return !_stm.list || o.listId === _stm.list; }
  var S = {};
  STAGES.forEach(function(s) { S[s.id] = []; });
  B.orders.filter(inList).forEach(function(o) { S[stageOf(o, B)].push(o); });

  function ckKey(o) { return o.checkoutId ? 'c:' + o.checkoutId : 't:' + o.listId + '|' + o.customer + '|' + String(o.timestamp || '').slice(0, 16); }
  function checkouts(rows) {
    var out = [], by = {};
    rows.forEach(function(o) { var k = ckKey(o); if (!by[k]) { by[k] = []; out.push(by[k]); } by[k].push(o); });
    return out.sort(function(a, b) { return String(b[0].shippedAt || b[0].timestamp).localeCompare(String(a[0].shippedAt || a[0].timestamp)); });
  }
  function billsOf(rows) {
    var seen = {}, out = [];
    rows.forEach(function(o) { if (!seen[o.deliveryId]) { seen[o.deliveryId] = true; out.push(B.billById[o.deliveryId]); } });
    return out.map(billCtx);
  }
  function billCtx(b) {
    return { b: b, items: B.orders.filter(function(o) { return o.deliveryId === b.id; }),
             pays: B.payments.filter(function(p) { return p.deliveryId === b.id; }) };
  }
  function drafts() {
    return B.deliveries.filter(function(b) { return !b.sentAt && !b.tracking; }).map(billCtx)
      .filter(function(x) { return !_stm.list || x.items.some(inList); });
  }
  // Sent, not paid yet, still something to ship
  function unpaid() { return billsOf(S.arrive.filter(function(o) { return o.deliveryId && B.billById[o.deliveryId].sentAt; })); }
  function count(id) {
    if (id === 'ship' || id === 'track') return billsOf(S[id]).length;
    if (id === 'arrive') return checkouts(S.arrive.filter(function(o) { return !o.deliveryId; })).length + drafts().length + unpaid().length;
    return checkouts(S[id]).length;
  }

  // Step tabs, with how many checkouts / bills sit in each
  var ctl = div('section-card slip-ctl');
  var tabs = div('stg-tabs'); tabs.setAttribute('role', 'tablist');
  STAGES.forEach(function(s, i) {
    var b = makeBtn('stg-tab' + (s.id === _stm.stage ? ' on' : ''),
      '<span class="stg-num">' + (i + 1) + '</span><span>' + escapeHtml(s.label) + '</span><span class="stg-count">' + count(s.id) + '</span>',
      function() { if (_stm.stage !== s.id) { _stm.stage = s.id; _stm.shipSel = null; _stm.paySel = null; drawStages(); } });
    b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', s.id === _stm.stage ? 'true' : 'false');
    tabs.appendChild(b);
  });
  ctl.appendChild(tabs);
  // Each list's count = its orders in the step that's open
  var inStage = {}, stageAll = 0;
  B.orders.forEach(function(o) { if (stageOf(o, B) === _stm.stage) { inStage[o.listId] = (inStage[o.listId] || 0) + 1; stageAll++; } });
  ctl.appendChild(listPicker([{ id: '', name: 'ทุกรายการสั่งซื้อ', count: stageAll }].concat(Object.keys(listName).map(function(id) {
    return { id: id, name: listName[id] || '(ไม่มีชื่อ)', count: inStage[id] || 0 };
  }).sort(function(a, b) { return (b.count > 0) - (a.count > 0) || a.name.localeCompare(b.name, 'th'); })), _stm.list || '', function(id) { _stm.list = id; drawStages(); }));
  var sw = div('search-row'); sw.innerHTML = SVG_SEARCH;
  var si = document.createElement('input'); si.placeholder = 'ค้นหาชื่อลูกค้า / สินค้า / เลขพัสดุ'; si.value = _stm.q;
  si.oninput = function() { _stm.q = si.value; draw(); };
  sw.appendChild(si); ctl.appendChild(sw);
  wrap.appendChild(ctl);
  var body = div('stg-body'); wrap.appendChild(body);

  function q() { return _stm.q.trim().toLowerCase(); }
  function hit(o) {
    var t = q();
    return !t || (o.customer + ' ' + o.product + ' ' + (o.tracking || '') + ' ' + (listName[o.listId] || '')).toLowerCase().indexOf(t) !== -1;
  }
  function custName(items) { return items[0].customer.replace(/\s*\n\s*/g, ' '); }
  function ids(items) { return items.map(function(o) { return o.id; }); }
  function unique(a) { return a.filter(function(v, i) { return a.indexOf(v) === i; }); }
  function when(d) { return d ? new Date(d).toLocaleDateString('th-TH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; }
  function more(n) { if (n > STAGE_CAP) body.appendChild(div('slip-meta', 'แสดง ' + STAGE_CAP + ' จาก ' + n + ' — ค้นหาให้แคบลง')); }
  function empty(text) { body.appendChild(div('state-empty', q() ? 'ไม่พบรายการตามที่ค้นหา' : text)); }

  function itemStatus(o) {
    var b = o.deliveryId ? B.billById[o.deliveryId] : null;
    if (o.status === 'ยกเลิก') return div('oitem-ship cancel', 'ยกเลิก');
    if (o.shippedAt) {
      var t = (b && (isDelivered(b) || isDelivered(B.billByTracking[o.tracking] || b)) ? '✓ ส่งถึงแล้ว' : 'ส่งแล้ว') + (o.tracking ? ' · ' + (o.courier ? Couriers.name(o.courier) + ' ' : '') + o.tracking : '');
      var s = div('oitem-ship'); s.textContent = t; return s;
    }
    var w = div('oitem-ship ' + (o.status ? 'custom' : 'waiting')); w.textContent = o.status || 'รอสินค้า'; return w;
  }
  function payTag(o) {
    return o.payType === 'Deposit'
      ? '<span class="badge badge-deposit">มัดจำ</span> ราคาเต็ม ' + escapeHtml(baht(o.totalFull || o.fullPrice * o.qty))
      : o.payType === 'Gift' ? '<span class="badge badge-gift">ของแถม</span>' : '<span class="badge badge-full">จ่ายเต็ม</span>';
  }
  // One checkout as a card, like the orders page
  function orderCard(g) {
    var o0 = g[0], sum = 0, pcs = 0;
    var c = div('ocard');
    var head = div('ocard-head');
    var who = div('ocard-who');
    var nm = document.createElement('span'); nm.className = 'ocard-name'; nm.textContent = custName(g); who.appendChild(nameRow(nm, custName(g)));
    var sub = div('ocard-sub');
    var shop = document.createElement('span'); shop.className = 'ocard-shop'; shop.textContent = listName[o0.listId] || ''; sub.appendChild(shop);
    who.appendChild(sub); head.appendChild(who);
    head.appendChild(div('ocard-time', escapeHtml(when(o0.timestamp))));
    c.appendChild(head);
    var box = div('ocard-items');
    g.forEach(function(o) {
      sum += Number(o.total) || 0; if (o.payType !== 'Gift') pcs += Number(o.qty) || 0;
      var it = div('oitem');
      var info = div('oitem-info');
      var pn = div('oitem-name'); pn.textContent = o.product; info.appendChild(pn);
      info.appendChild(div('oitem-sub', payTag(o)));
      info.appendChild(itemStatus(o));
      it.appendChild(info);
      it.appendChild(div('oitem-qty', '×' + escapeHtml(String(o.qty))));
      it.appendChild(div('oitem-price', escapeHtml(baht(o.total))));
      box.appendChild(it);
    });
    c.appendChild(box);
    var nt = noteLine(g); if (nt) c.appendChild(nt);
    var foot = div('ocard-foot');
    foot.appendChild(div('ocard-count', g.length + ' รายการ · ' + pcs + ' ชิ้น'));
    foot.appendChild(div('ocard-total', 'รวม <strong>' + escapeHtml(baht(sum)) + '</strong>'));
    c.appendChild(foot);
    return c;
  }
  // One compact row: product (without the list name the card already shows), qty, and a tag
  // only when something is still owed or it's a gift — "paid in full" is the norm
  function itemLine(o) {
    var row = div('bill-item');
    var name = String(o.product || ''), ln = listName[o.listId] || '';
    if (ln && name.indexOf(ln) === 0 && name.length > ln.length) name = name.slice(ln.length).replace(/^[\s\-–·:|]+/, '');
    var t = div('bill-item-name'); t.textContent = name; t.title = o.product; row.appendChild(t);
    var qn = document.createElement('span'); qn.className = 'bill-item-qty'; qn.textContent = '×' + o.qty; row.appendChild(qn);
    if (o.payType === 'Deposit' || o.payType === 'Gift') {
      var m = document.createElement('span'); m.className = 'bill-item-tag ' + o.payType.toLowerCase();
      m.textContent = o.payType === 'Gift' ? 'ของแถม' : 'มัดจำ · เหลือ ' + baht(Math.max(0, o.totalFull - o.total));
      row.appendChild(m);
    }
    return row;
  }
  // Long bills show the first few items; the rest open on tap
  var ITEMS_SHOWN = 4;
  function itemList(card, items, drag) {
    var box = div('bill-items');
    items.forEach(function(o, i) {
      var line = itemLine(o);
      if (drag) drag(line, o);
      if (i >= ITEMS_SHOWN && items.length > ITEMS_SHOWN + 1) line.hidden = true;
      box.appendChild(line);
    });
    card.appendChild(box);
    var hidden = box.querySelectorAll('.bill-item[hidden]');
    if (!hidden.length) return;
    var more = makeBtn('bill-more', '+ อีก ' + hidden.length + ' รายการ', function() {
      hidden.forEach(function(l) { l.hidden = false; }); more.remove();
    });
    more.type = 'button'; card.appendChild(more);
  }
  // Items, rest of the price + fee; the fee is editable only while the bill is a draft
  function billSum(x) {
    var b = x.b, rest = 0, pcs = 0;
    x.items.forEach(function(o) {
      if (o.payType === 'Deposit') rest += Math.max(0, o.totalFull - o.total);
      if (o.payType !== 'Gift') pcs += Number(o.qty) || 0;
    });
    var sum = div('bill-sum');
    var r1 = div('bill-sum-row');
    r1.appendChild(document.createTextNode(pcs + ' ชิ้น · ส่วนที่เหลือ'));
    var rv = document.createElement('span'); rv.textContent = baht(rest); r1.appendChild(rv);
    sum.appendChild(r1);
    var r2 = div('bill-sum-row');
    var fl = document.createElement('label'); fl.textContent = 'ค่าส่ง'; fl.htmlFor = 'fee-' + b.id; r2.appendChild(fl);
    if (!b.sentAt) {
      var fee = document.createElement('input'); fee.type = 'number'; fee.min = '0'; fee.step = '1'; fee.inputMode = 'decimal';
      fee.id = 'fee-' + b.id; fee.className = 'bill-fee'; fee.placeholder = 'ยังไม่ระบุ';
      fee.value = b.fee === null ? '' : b.fee;
      fee.onchange = function() {
        var v = fee.value.trim() === '' ? null : Number(fee.value);
        apiCall('adminSetDeliveryFee', b.id, v).then(function(res) {
          if (res.status !== 'Success') { toast(res.message || 'บันทึกค่าส่งไม่สำเร็จ', 'error'); fee.value = b.fee === null ? '' : b.fee; return; }
          b.fee = res.fee; toast('บันทึกค่าส่งแล้ว', 'success'); draw();
        });
      };
      r2.appendChild(fee);
    } else {
      var fv = document.createElement('span'); fv.textContent = baht(b.fee); r2.appendChild(fv);
    }
    sum.appendChild(r2);
    // Leftover slip money comes off: stored when the bill is sent, previewed on a draft
    var gross = rest + (Number(b.fee) || 0), credit = 0, free = billCreditFree(B, b);
    if (b.sentAt) credit = Math.min(Number(b.credit) || 0, gross);
    else if (b.fee !== null) credit = Math.min(free, gross);
    if (credit > 0) {
      var rc = div('bill-sum-row credit');
      rc.appendChild(document.createTextNode(b.sentAt ? 'หักเครดิต' : 'หักเครดิต (เมื่อส่งบิล)'));
      var cv = document.createElement('span'); cv.textContent = '−' + baht(credit); rc.appendChild(cv);
      rc.title = 'เงินที่ลูกค้าโอนเกินมาก่อนหน้า เช่น มัดจำของออเดอร์ที่ยกเลิก';
      sum.appendChild(rc);
    } else if (b.sentAt && b.fee !== null && free > 0 && !x.pays.length && !b.paidMarkAt) {
      // Sent before credit existed: take it off now
      var use = Math.min(free, gross);
      var ab = makeBtn('btn btn-ghost btn-sm bill-credit-btn', uiIcon('coins') + ' หักเครดิต ' + escapeHtml(baht(use)), function() {
        ab.disabled = true;
        apiCall('adminSetBillCredit', b.id, use).then(function(res) {
          if (res.status !== 'Success') { ab.disabled = false; toast(res.message || 'หักเครดิตไม่สำเร็จ', 'error'); return; }
          b.credit = res.credit; toast('หักเครดิต ' + baht(res.credit) + ' แล้ว', 'success'); drawStages();
        });
      });
      ab.type = 'button'; ab.title = 'ลูกค้ามีเงินโอนเกินมา ' + baht(free) + ' — หักจากบิลนี้';
      sum.appendChild(ab);
    }
    var r3 = div('bill-sum-row total');
    r3.appendChild(document.createTextNode('ลูกค้าต้องโอน'));
    var tv = document.createElement('strong'); tv.textContent = b.fee === null ? 'รอใส่ค่าส่ง' : baht(Math.max(0, gross - credit)); r3.appendChild(tv);
    sum.appendChild(r3);
    return sum;
  }
  function paidButton(x) {
    var paid = 0; x.pays.forEach(function(p) { paid += Number(p.amount) || 0; });
    var label = x.pays.length ? '✓ โอนแล้ว ' + baht(paid) + ' · ดูสลิป'
      : x.b.paidMarkAt ? '✓ ร้านบันทึกว่าชำระแล้ว (ไม่มีสลิป)' : 'รอลูกค้าโอน';
    var ps = makeBtn('bill-paid' + (x.pays.length || x.b.paidMarkAt ? ' ok' : ''), escapeHtml(label), null);
    ps.type = 'button';
    if (x.pays.length) ps.onclick = function() { openPaymentsModal(x.pays, x.items.length ? custName(x.items) : x.b.customer); };
    else ps.disabled = true;
    return ps;
  }
  // Paid another way (cash, another transfer): like "✓ ชำระแล้ว" in step 1, the bill moves on to รอจัดส่ง
  function markBillPaid(b, x) {
    askConfirm('ยังไม่ได้รับสลิปค่าบิลของ ' + billTitle(x) + ' — ถือว่าชำระแล้ว และย้ายไปรอจัดส่ง?', 'ชำระแล้ว').then(function(ok) {
      if (!ok) return;
      body.classList.add('busy');
      apiCall('adminMarkDeliveryPaid', b.id, true).then(function(res) {
        body.classList.remove('busy');
        if (res.status !== 'Success') { toast(res.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
        b.paidMarkAt = res.paidMarkAt;
        toast('ย้ายไปแท็บ "รอจัดส่ง" แล้ว', 'success');
        drawStages();
      });
    });
  }
  // Chat message for the bill: items, rest + fee, how to pay, delivery rounds
  function summaryBtn(x, cls) {
    var s = makeBtn(cls, uiIcon('message') + ' ข้อความสรุปยอด', function() {
      openBillSummary(x.items, x.b.fee, x.items.length ? custName(x.items) : '@' + x.b.customer);
    });
    s.type = 'button';
    if (x.b.fee === null) { s.disabled = true; s.title = 'ใส่ค่าส่งก่อน'; }
    return s;
  }
  // Just the customer, for the copy-name button
  function billCust(x) { return x.items.length ? custName(x.items) : '@' + x.b.customer; }
  function billTitle(x) {
    var names = unique(x.items.map(function(o) { return listName[o.listId] || ''; })).filter(Boolean);
    return (x.items.length ? custName(x.items) : '@' + x.b.customer) + (names.length ? ' · ' + names.join(', ') : '');
  }
  function tools() {
    var t = div('bill-tools');
    [[uiIcon('settings') + ' ตั้งค่าผู้ส่ง iShip', openIshipSettings], [uiIcon('truck') + ' เรียกรถเข้ารับ', openPickupModal]].forEach(function(a) {
      var b = makeBtn('btn btn-ghost btn-sm', a[0], a[1]); b.type = 'button'; t.appendChild(b);
    });
    // iShip's API has no credit balance, so these open iShip's own pages (signed in to iShip there)
    [[uiIcon('card') + ' เครดิต iShip &#x2197;', 'https://app.iship.cloud/hold-credit', 'ดูเครดิตคงเหลือบนเว็บ iShip'],
     [uiIcon('plus') + ' เติมเครดิต &#x2197;', 'https://app.iship.cloud/topup', 'แจ้งเติมเงินบนเว็บ iShip']].forEach(function(a) {
      var l = document.createElement('a'); l.className = 'btn btn-ghost btn-sm'; l.innerHTML = a[0];
      l.href = a[1]; l.target = '_blank'; l.rel = 'noopener'; l.title = a[2]; t.appendChild(l);
    });
    return t;
  }

  // ── 1. Waiting for payment: no slip for the list yet ──
  // "☑ เลือกหลายรายการ" turns on select mode: tap cards (or select all after
  // filtering by order list), then mark them all paid in one go
  function drawPay() {
    var gs = checkouts(S.pay.filter(hit));
    if (!gs.length) { _stm.paySel = null; return empty(STAGES[0].empty); }
    var sel = _stm.paySel; // null = normal mode, else { checkoutKey: true }
    var bar0 = div('bill-tools');
    var pick = makeBtn('btn btn-sm ' + (sel ? 'btn-primary' : 'btn-ghost'), sel ? '&#x2715; ออกจากโหมดเลือก' : uiIcon('checkAll') + ' เลือกหลายรายการ', function() {
      _stm.paySel = sel ? null : {}; drawStages();
    });
    pick.type = 'button'; pick.title = 'เลือกหลายออเดอร์เพื่อบันทึกว่าชำระแล้วพร้อมกัน';
    bar0.appendChild(pick); body.appendChild(bar0);
    if (sel) body.appendChild(div('slip-meta bill-help', 'แตะการ์ดเพื่อเลือก · เลือกรายการสั่งซื้อด้านบนแล้วกด "เลือกทั้งหมด" เพื่อบันทึกทั้งรอบ'));
    var grid = div('stg-grid');
    var bar = sel ? div('obar ship-sel-bar') : null;
    function refreshBar() {
      var n = gs.filter(function(g) { return sel[ckKey(g[0])]; });
      bar.innerHTML = '';
      bar.appendChild(div('ship-sel-count', n.length ? 'เลือก ' + n.length + ' ออเดอร์' : 'แตะการ์ดเพื่อเลือก'));
      var allOn = n.length === gs.length;
      var all = makeBtn('btn btn-ghost btn-sm', allOn ? 'ยกเลิกเลือกทั้งหมด' : 'เลือกทั้งหมด (' + gs.length + ')', function() {
        gs.forEach(function(g) { if (allOn) delete sel[ckKey(g[0])]; else sel[ckKey(g[0])] = true; });
        grid.querySelectorAll('.ocard').forEach(function(c) { mark(c, !allOn); });
        refreshBar();
      });
      all.type = 'button'; bar.appendChild(all);
      var go = makeBtn('btn btn-primary btn-sm', '&#x2713; ชำระแล้ว' + (n.length ? ' (' + n.length + ')' : ''), function() {
        markPaid([].concat.apply([], n), n.length);
      });
      go.type = 'button'; go.disabled = !n.length; bar.appendChild(go);
    }
    function mark(c, on) {
      c.classList.toggle('picked', on); c.setAttribute('aria-checked', on ? 'true' : 'false');
      c.querySelector('.pick-box').innerHTML = on ? '&#x2713;' : '';
    }
    gs.slice(0, STAGE_CAP).forEach(function(g) {
      var c = orderCard(g);
      if (sel) {
        // Select mode: the whole card is the checkbox; toggled in place so the page doesn't jump
        var key = ckKey(g[0]);
        c.classList.add('pickable');
        c.querySelector('.ocard-head').insertBefore(div('pick-box'), c.querySelector('.ocard-head').firstChild);
        c.setAttribute('role', 'checkbox'); c.tabIndex = 0;
        mark(c, !!sel[key]);
        c.onclick = function() { if (sel[key]) delete sel[key]; else sel[key] = true; mark(c, !!sel[key]); refreshBar(); };
        c.onkeydown = function(e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); c.onclick(); } };
        grid.appendChild(c);
        return;
      }
      var act = div('ocard-ship');
      act.appendChild(div('ocard-ship-info stg-wait', 'ยังไม่ได้รับสลิป'));
      var ed = makeBtn('btn btn-ghost btn-sm', 'แก้ไขสถานะ', function() { openStatusModal(g, { after: renderStatusPanel }); });
      ed.type = 'button'; act.appendChild(ed);
      // e.g. paid in cash or by another transfer the customer didn't upload
      var paid = makeBtn('btn btn-primary btn-sm', '&#x2713; ชำระแล้ว &#x2192;', function() { markPaid(g); });
      paid.type = 'button'; paid.title = 'ย้ายไปขั้น "ถึงไทย / ส่งบิล" โดยไม่ต้องรอสลิป'; act.appendChild(paid);
      c.appendChild(act);
      grid.appendChild(c);
    });
    body.appendChild(grid); more(gs.length);
    if (sel) { refreshBar(); body.appendChild(bar); }
  }

  // ── 2. Paid: mark arrival, build bills by drag and drop, send them ──
  function drawArrive() {
    var bar = div('bill-tools stg-arrive-bar');
    bar.appendChild(div('slip-meta bill-help mouse-only',
      'ลากออเดอร์ (หรือทีละชิ้น) ไปทางขวาเพื่อทำบิล · วางบนบิลเพื่อรวม · ลากกลับมาทางซ้ายเพื่อนำออก'));
    var set = makeBtn('btn btn-ghost btn-sm', uiIcon('settings') + ' ตั้งค่าบิล · ค่าส่ง ' + escapeHtml(baht(billFee())),
      function() { openBillSettings(drawStages); });
    set.type = 'button'; set.title = 'ค่าส่งเริ่มต้น และข้อความสรุปยอด'; bar.appendChild(set);
    body.appendChild(bar);
    var board = div('bill-board');
    var left = div('bill-col'), right = div('bill-col bill-col-right');
    board.appendChild(left); board.appendChild(right);
    body.appendChild(board);

    function byCustomer(rows) {
      var custs = [], by = {};
      rows.forEach(function(o) {
        var c = normCust(o.customer);
        if (!by[c]) { by[c] = { keys: [], byKey: {} }; custs.push(c); }
        var key = o.checkoutId || o.listId + '|' + o.timestamp;
        if (!by[c].byKey[key]) { by[c].byKey[key] = []; by[c].keys.push(key); }
        by[c].byKey[key].push(o);
      });
      return custs.sort().map(function(c) { return { c: c, g: by[c] }; });
    }
    function orderBlock(host, c, key, items, from) {
      var card = div('bill-order' + (from === 'wait' ? ' stg-notyet' : ''));
      var top = div('bill-order-top');
      var nm = document.createElement('strong');
      nm.textContent = (listName[items[0].listId] || 'ออเดอร์') + ' · ' +
        new Date(items[0].timestamp).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
      top.appendChild(nm);
      if (from === 'wait') {
        var ar = makeBtn('btn btn-ghost btn-sm', '&#x2713; ถึงไทยแล้ว', function() { markArrived(items, 'อัปเดตเป็นถึงไทยแล้ว'); });
        ar.type = 'button'; top.appendChild(ar);
      } else {
        // Tap fallback for touch screens, where drag and drop doesn't work
        var go = makeBtn('btn btn-ghost btn-sm touch-only', 'สร้างบิล &#x2192;', function() { setBill(ids(items), null, true, c); });
        go.type = 'button'; go.title = 'ย้ายทั้งออเดอร์ไปเป็นบิลใหม่'; top.appendChild(go);
      }
      card.appendChild(top);
      itemList(card, items, function(line, o) {
        dragSource(line, function() { return { ids: [o.id], cust: c, from: from, key: key + '#' + o.id }; });
      });
      dragSource(card, function() { return { ids: ids(items), cust: c, from: from, key: key }; });
      // Another order dropped on this one → both become one bill
      if (from === 'left') dropZone(card, function(d) {
        if (d.from === 'bill') { setBill(d.ids, null, false, d.cust); return; }
        if (d.key === key || d.key.indexOf(key + '#') === 0) return;
        if (d.cust !== c) { toast('รวมบิลได้เฉพาะสินค้าของลูกค้าคนเดียวกัน', 'error'); return; }
        setBill(unique(d.ids.concat(ids(items))), null, true, c);
      });
      host.appendChild(card);
    }
    function column(host, rows, from) {
      byCustomer(rows).forEach(function(x) {
        var box = div('bill-cust');
        var h = div('bill-cust-name'); h.textContent = custName(x.g.byKey[x.g.keys[0]]); box.appendChild(h);
        x.g.keys.forEach(function(key) { orderBlock(box, x.c, key, x.g.byKey[key], from); });
        host.appendChild(box);
      });
    }

    var open = S.arrive.filter(function(o) { return !o.deliveryId && hit(o); });
    var arrived = open.filter(function(o) { return ARRIVED_RE.test(o.status || ''); });
    var notYet = open.filter(function(o) { return !ARRIVED_RE.test(o.status || ''); });
    left.appendChild(div('bill-col-title', uiIcon('box') + ' ถึงไทยแล้ว · ยังไม่มีบิล'));
    var arrivedBox = div('stg-drop');
    if (!arrived.length) arrivedBox.appendChild(div('state-empty', q() ? 'ไม่พบรายการตามที่ค้นหา' : 'ยังไม่มีสินค้าที่ถึงไทยและรอทำบิล'));
    column(arrivedBox, arrived, 'left');
    left.appendChild(arrivedBox);
    // Dropping a not-yet-arrived order here marks it arrived
    dropZone(arrivedBox, function(d) {
      if (d.from === 'wait') markArrived(B.orders.filter(function(o) { return d.ids.indexOf(o.id) !== -1; }), 'อัปเดตเป็นถึงไทยแล้ว');
    });
    if (notYet.length) {
      left.appendChild(div('bill-col-title stg-sub', uiIcon('clock') + ' ชำระแล้ว · รอสินค้าถึงไทย (' + checkouts(notYet).length + ')'));
      column(left, notYet, 'wait');
    }

    right.appendChild(div('bill-col-title', uiIcon('receipt') + ' บิลร่าง · ลูกค้าเห็นบิลเมื่อกด "ส่งบิลให้ลูกค้า"'));
    var t = q();
    var bills = drafts().filter(function(x) { return !t || x.items.some(hit) || x.b.customer.indexOf(t) !== -1; });
    if (!bills.length) right.appendChild(div('state-empty', 'ลากออเดอร์จากทางซ้ายมาวางที่นี่เพื่อสร้างบิล'));
    var n = {};
    bills.sort(function(a, b) { return a.b.customer < b.b.customer ? -1 : a.b.customer > b.b.customer ? 1 : 0; }).forEach(function(x) {
      var b = x.b; n[b.customer] = (n[b.customer] || 0) + 1;
      var card = div('bill-card draft');
      var top = div('bill-order-top');
      var nm = document.createElement('strong');
      // List names in the title, since item rows leave them out
      nm.textContent = billTitle(x) + (n[b.customer] > 1 ? ' · บิล ' + n[b.customer] : '');
      top.appendChild(nameRow(nm, billCust(x)));
      card.appendChild(top);
      itemList(card, x.items, function(line, o) {
        dragSource(line, function() { return { ids: [o.id], cust: b.customer, from: 'bill', bill: b.id }; });
      });
      dragSource(card, function() { return { ids: ids(x.items), cust: b.customer, from: 'bill', bill: b.id }; });
      card.appendChild(billSum(x));
      card.appendChild(div('slip-meta bill-state', 'ร่าง · ลูกค้ายังไม่เห็นบิลนี้'));
      var send = makeBtn('btn btn-primary btn-sm bill-send', uiIcon('send') + ' ส่งบิลให้ลูกค้า', function() { sendBill(b, true); });
      send.type = 'button';
      if (b.fee === null) { send.disabled = true; send.title = 'ใส่ค่าส่งก่อน'; }
      card.appendChild(send);
      card.appendChild(summaryBtn(x, 'btn btn-ghost btn-sm bill-send'));
      dropZone(card, function(d) {
        if (d.bill === b.id) return;
        if (d.cust !== b.customer) { toast('รวมบิลได้เฉพาะสินค้าของลูกค้าคนเดียวกัน', 'error'); return; }
        setBill(d.ids, b.id, false, d.cust);
      });
      right.appendChild(card);
    });

    // Sent bills stay in this step until the customer sends the slip; then they move to "รอจัดส่ง".
    // Full width under the board: nothing is dragged here
    var waiting = unpaid().filter(function(x) { return !t || x.items.some(hit) || x.b.customer.indexOf(t) !== -1; });
    if (waiting.length) {
      body.appendChild(div('stg-section-title', uiIcon('send') + ' ส่งบิลแล้ว · รอลูกค้าโอน <span class="stg-count">' + waiting.length + '</span>'));
      var grid = div('stg-grid');
      body.appendChild(grid);
      waiting.forEach(function(x) {
        var b = x.b;
        var card = div('bill-card stg-bill');
        var top = div('bill-order-top');
        var nm = document.createElement('strong'); nm.textContent = billTitle(x); top.appendChild(nameRow(nm, billCust(x)));
        top.appendChild(div('slip-meta', escapeHtml('ส่งบิล ' + when(b.sentAt))));
        card.appendChild(top);
        itemList(card, x.items);
        card.appendChild(billSum(x));
        card.appendChild(paidButton(x));
        card.appendChild(summaryBtn(x, 'btn btn-ghost btn-sm bill-send'));
        var act = div('stg-actions');
        var un = makeBtn('btn btn-ghost btn-sm', 'ถอนบิล', function() { sendBill(b, false); });
        un.type = 'button'; un.title = 'ซ่อนบิลจากลูกค้า กลับเป็นร่าง'; act.appendChild(un);
        // e.g. paid in cash or another way
        var go = makeBtn('btn btn-primary btn-sm', '&#x2713; ชำระแล้ว &#x2192;', function() { markBillPaid(b, x); });
        go.type = 'button'; go.title = 'ย้ายไป "รอจัดส่ง" โดยไม่ต้องรอสลิป'; act.appendChild(go);
        card.appendChild(act);
        grid.appendChild(card);
      });
    }

    // Empty space on the right → new bill; on the left → out of its bill
    dropZone(right, function(d) { setBill(d.ids, null, true, d.cust); });
    dropZone(left, function(d) { if (d.from === 'bill') setBill(d.ids, null, false, d.cust); });
  }

  // ── 3. Bill sent: the one action is "deliver", which books iShip ──
  // One list of paid bills. Held bills (⏸: the customer will add their next order,
  // no second fee) come after the rest. "☑ เลือกหลายบิล" turns on select mode: tick
  // bills, then a bar sends them as one parcel (same customer), holds or releases them.
  function drawShip() {
    var bar0 = tools();
    var sel = _stm.shipSel; // null = normal mode, else { billId: true }
    var pick = makeBtn('btn btn-sm ' + (sel ? 'btn-primary' : 'btn-ghost'), sel ? '&#x2715; ออกจากโหมดเลือก' : uiIcon('checkAll') + ' เลือกหลายบิล', function() {
      _stm.shipSel = sel ? null : {}; drawStages();
    });
    pick.type = 'button'; pick.title = 'เลือกหลายบิลเพื่อส่งรวมกล่องเดียว หรือพัก/ปล่อยพร้อมกัน';
    bar0.insertBefore(pick, bar0.firstChild);
    body.appendChild(bar0);
    var t = q();
    var bills = billsOf(S.ship).filter(function(x) { return !t || x.items.some(hit); });
    if (!bills.length) { _stm.shipSel = null; return empty(STAGES[2].empty); }
    var active = bills.filter(function(x) { return !x.b.holdAt; }), held = bills.filter(function(x) { return x.b.holdAt; });
    if (sel) body.appendChild(div('slip-meta bill-help', 'แตะบิลเพื่อเลือก · รวมกล่องเดียวได้เฉพาะบิลของลูกค้าคนเดียวกัน'));
    var grid = div('stg-grid');
    active.slice(0, STAGE_CAP).forEach(function(x) { grid.appendChild(shipCard(x, false)); });
    body.appendChild(grid); more(active.length);
    if (held.length) {
      body.appendChild(div('stg-section-title', uiIcon('pause') + ' พักไว้ · รอส่งพร้อมออเดอร์ถัดไป <span class="stg-count">' + held.length + '</span>'));
      var hg = div('stg-grid');
      held.forEach(function(x) { hg.appendChild(shipCard(x, true)); });
      body.appendChild(hg);
    }
    if (sel) body.appendChild(selectBar(bills));
  }
  function shipCard(x, held) {
    var b = x.b, sel = _stm.shipSel;
    var card = div('bill-card stg-bill' + (held ? ' held' : '') + (sel ? ' pickable' : '') + (sel && sel[b.id] ? ' picked' : ''));
    var top = div('bill-order-top');
    if (sel) top.appendChild(div('pick-box', sel[b.id] ? '&#x2713;' : ''));
    var nm = document.createElement('strong'); nm.textContent = billTitle(x); top.appendChild(nameRow(nm, billCust(x)));
    top.appendChild(div('slip-meta', escapeHtml(held ? 'พักไว้ ' + when(b.holdAt) : 'ส่งบิล ' + when(b.sentAt))));
    card.appendChild(top);
    var pl = !sel && window.packingLabel ? packingLabel(b, x.items) : '';
    if (pl) card.appendChild(div('pk-badge' + (pl.charAt(0) === '✅' ? ' full' : ''), escapeHtml(pl)));
    itemList(card, x.items);
    card.appendChild(billSum(x));
    card.appendChild(paidButton(x));
    var extra = owedMore(x);
    if (extra > 0) card.appendChild(div('bill-owed', 'ลูกค้าต้องโอนเพิ่ม ' + escapeHtml(baht(extra)) + ' (มีสินค้าที่เพิ่มเข้ามาทีหลัง)'));
    if (sel) {
      // Select mode: the whole card is the checkbox
      card.setAttribute('role', 'checkbox'); card.setAttribute('aria-checked', sel[b.id] ? 'true' : 'false'); card.tabIndex = 0;
      card.onclick = function(e) {
        if (e.target.closest('.bill-paid, .bill-more')) return; // slip viewer and "more items" still work
        if (sel[b.id]) delete sel[b.id]; else sel[b.id] = true;
        drawStages();
      };
      card.onkeydown = function(e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); card.onclick(e); } };
      return card;
    }
    var act = div('stg-actions');
    if (held) {
      var go1 = makeBtn('btn btn-primary btn-sm', '&#x25B6; พร้อมส่งแล้ว', function() { holdBill(b, false); });
      go1.type = 'button'; go1.title = 'ย้ายกลับไปรอจัดส่ง'; act.appendChild(go1);
    } else {
      var hold = makeBtn('btn btn-ghost btn-sm', uiIcon('pause') + ' รอรวมส่ง', function() { holdBill(b, true); });
      hold.type = 'button'; hold.title = 'ลูกค้าขอรอส่งพร้อมออเดอร์ถัดไป (ไม่ต้องจ่ายค่าส่งซ้ำ)'; act.appendChild(hold);
      var pack = makeBtn('btn btn-ghost btn-sm', uiIcon('box') + ' แพ็คของ', function() { openPacking(b, x.items, billTitle(x), drawStages); });
      pack.type = 'button'; pack.title = 'สแกนหรือเลือกสินค้าที่ใส่กล่องแล้ว'; act.appendChild(pack);
      var go = makeBtn('btn btn-primary btn-sm', uiIcon('truck') + ' จัดส่ง', function() { openIshipModal(b, x, renderStatusPanel); });
      go.type = 'button'; act.appendChild(go);
    }
    card.appendChild(act);
    return card;
  }
  // Bottom bar of select mode: what to do with the ticked bills
  function selectBar(bills) {
    var picked = bills.filter(function(x) { return _stm.shipSel[x.b.id]; });
    var custs = unique(picked.map(function(x) { return x.b.customer; }));
    var bar = div('obar ship-sel-bar');
    bar.appendChild(div('ship-sel-count', picked.length ? 'เลือก ' + picked.length + ' บิล' : 'แตะบิลเพื่อเลือก'));
    var hold = makeBtn('btn btn-ghost btn-sm', uiIcon('pause') + ' พักไว้', function() { holdMany(picked, true); });
    hold.type = 'button'; hold.disabled = !picked.some(function(x) { return !x.b.holdAt; });
    var rel = makeBtn('btn btn-ghost btn-sm', '&#x25B6; พร้อมส่ง', function() { holdMany(picked, false); });
    rel.type = 'button'; rel.disabled = !picked.some(function(x) { return x.b.holdAt; });
    var join = makeBtn('btn btn-primary btn-sm', uiIcon('box') + ' ส่งรวมกล่องเดียว', function() { combineBills(picked); });
    join.type = 'button';
    join.disabled = picked.length < 2 || custs.length > 1;
    join.title = custs.length > 1 ? 'รวมได้เฉพาะบิลของลูกค้าคนเดียวกัน' : 'รวมสินค้าทุกบิลที่เลือกเป็นพัสดุเดียว';
    bar.appendChild(hold); bar.appendChild(rel); bar.appendChild(join);
    if (custs.length > 1) bar.appendChild(div('ship-sel-note', 'เลือกบิลของหลายลูกค้า — รวมกล่องเดียวไม่ได้'));
    return bar;
  }
  // Ticked bills of one customer → the oldest bill keeps them all (one parcel, one fee).
  // A bill that moves in had its own fee; if the customer paid it, the shop settles it.
  function combineBills(picked) {
    var list = picked.slice().sort(function(a, b) { return String(a.b.sentAt).localeCompare(String(b.b.sentAt)); });
    var target = list[0], rest = list.slice(1);
    var paidFees = rest.filter(function(x) { return x.pays.length; }).reduce(function(s, x) { return s + (Number(x.b.fee) || 0); }, 0);
    var n = rest.reduce(function(s, x) { return s + x.items.length; }, target.items.length);
    askConfirm('รวม ' + list.length + ' บิลของ ' + billTitle(target) + ' เป็นพัสดุเดียว (' + n + ' รายการ) — ใช้ค่าส่งของบิลแรก' +
      (paidFees > 0 ? '\nบิลที่ถูกรวมมีค่าส่งที่ลูกค้าโอนแล้ว รวม ฿' + paidFees + ' — คืนเงินหรือหักให้ลูกค้าเอง' : ''), 'รวมบิล').then(function(ok) {
      if (!ok) return;
      body.classList.add('busy');
      var chain = Promise.resolve({ status: 'Success' });
      rest.forEach(function(x) {
        chain = chain.then(function(r) {
          if (r.status !== 'Success') return r;
          return apiCall('adminSetDelivery', ids(x.items), target.b.id, false);
        });
      });
      chain.then(function(r) {
        body.classList.remove('busy');
        if (r.status !== 'Success') toast(r.message || 'รวมบิลไม่สำเร็จ', 'error');
        else toast('รวมเป็นพัสดุเดียวแล้ว', 'success');
        _stm.shipSel = null;
        renderStatusPanel();
      });
    });
  }
  function holdMany(picked, on) {
    var todo = picked.filter(function(x) { return !!x.b.holdAt !== on; });
    body.classList.add('busy');
    var chain = Promise.resolve({ status: 'Success' });
    todo.forEach(function(x) {
      chain = chain.then(function(r) {
        if (r.status !== 'Success') return r;
        return apiCall('adminSetDeliveryHold', x.b.id, on).then(function(res) { if (res.status === 'Success') x.b.holdAt = res.holdAt; return res; });
      });
    });
    chain.then(function(r) {
      body.classList.remove('busy');
      if (r.status !== 'Success') { toast(r.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
      toast(on ? 'พักบิลไว้แล้ว ' + todo.length + ' บิล' : 'ย้ายไปพร้อมส่งแล้ว ' + todo.length + ' บิล', 'success');
      _stm.shipSel = {};
      drawStages();
    });
  }
  // What the customer still owes on a bill: items added after they paid
  function owedMore(x) {
    var rest = 0, paid = 0;
    x.items.forEach(function(o) { if (o.payType === 'Deposit') rest += Math.max(0, o.totalFull - o.total); });
    x.pays.forEach(function(p) { paid += Number(p.amount) || 0; });
    return x.pays.length ? Math.round((rest + (Number(x.b.fee) || 0) - (Number(x.b.credit) || 0) - paid) * 100) / 100 : 0;
  }
  function holdBill(b, on) {
    body.classList.add('busy');
    apiCall('adminSetDeliveryHold', b.id, on).then(function(res) {
      body.classList.remove('busy');
      if (res.status !== 'Success') { toast(res.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
      b.holdAt = res.holdAt;
      toast(on ? 'พักบิลไว้แล้ว — รอส่งพร้อมออเดอร์ถัดไป' : 'ย้ายกลับไปรอจัดส่งแล้ว', 'success');
      drawStages();
    });
  }

  // ── 4. Booked with iShip, not delivered yet ──
  function drawTrack() {
    var t = q();
    var bills = billsOf(S.track).filter(function(x) { return !t || x.items.some(hit) || parcelOf(x).tracking.toLowerCase().indexOf(t) !== -1; });
    if (!bills.length) return empty(STAGES[3].empty);
    var bar = div('bill-tools');
    // iShip only knows the parcels it booked; two bills can share one parcel
    var known = {};
    bills.forEach(function(x) { var p = parcelOf(x); if (p.main) known[p.tracking] = true; });
    var numbers = Object.keys(known);
    if (numbers.length) {
      var all = makeBtn('btn btn-ghost btn-sm', uiIcon('refresh') + ' เช็คสถานะทั้งหมด (' + numbers.length + ')', function() { refreshAll(numbers, all); });
      all.type = 'button'; bar.appendChild(all);
    }
    var pk = makeBtn('btn btn-ghost btn-sm', uiIcon('truck') + ' เรียกรถเข้ารับ', openPickupModal); pk.type = 'button'; bar.appendChild(pk);
    body.appendChild(bar);
    var grid = div('stg-grid');
    bills.slice(0, STAGE_CAP).forEach(function(x) {
      var p = parcelOf(x), b = p.main;
      var card = div('bill-card stg-bill');
      var top = div('bill-order-top');
      var nm = document.createElement('strong'); nm.textContent = billTitle(x); top.appendChild(nameRow(nm, billCust(x)));
      card.appendChild(top);
      var tr = div('stg-track');
      var a = document.createElement('a'); a.href = Couriers.trackUrl(p.courier, p.tracking); a.target = '_blank'; a.rel = 'noopener';
      a.textContent = (Couriers.name(p.courier) ? Couriers.name(p.courier) + ' · ' : '') + p.tracking; tr.appendChild(a);
      var st = div('stg-track-st' + (b && /cancel|return|fail/i.test(b.ishipCode || '') ? ' bad' : ''));
      st.textContent = b ? (b.ishipStatus || 'รอเข้ารับพัสดุ') + (b.ishipStatusAt ? ' · ' + when(b.ishipStatusAt) : '') : 'กรอกเลขพัสดุเอง — iShip ไม่ได้ติดตาม';
      tr.appendChild(st);
      card.appendChild(tr);
      var nt = noteLine(x.items); if (nt) card.appendChild(nt);
      itemList(card, x.items);
      var act = div('stg-actions');
      (b ? [[uiIcon('printer') + ' ใบปะหน้า', function() { openIshipLabel(p.tracking); }],
            [uiIcon('pin') + ' เช็คสถานะ', function() { openIshipTrace(p.tracking, p.courier, renderStatusPanel); }]]
         : [['&#x2713; ส่งสำเร็จ', function() { markDelivered(x); }]]).forEach(function(pair) {
        var bt = makeBtn('btn btn-ghost btn-sm', pair[0], pair[1]); bt.type = 'button'; act.appendChild(bt);
      });
      var ed = makeBtn('btn btn-ghost btn-sm', uiIcon('edit') + ' แก้ไข', function() { openShipEdit(x.items, x.b.tracking ? x.b : null, drawStages); });
      ed.type = 'button'; ed.title = 'แก้เลขพัสดุ / ขนส่ง และเขียนโน้ตถึงตัวเอง'; act.insertBefore(ed, act.firstChild);
      card.appendChild(act);
      grid.appendChild(card);
    });
    body.appendChild(grid); more(bills.length);
  }
  // Asks iShip for each parcel's latest step (saved by the function), then reloads
  function refreshAll(numbers, btn) {
    btn.disabled = true;
    var i = 0;
    (function next() {
      if (i >= numbers.length) { toast('อัปเดตสถานะพัสดุแล้ว', 'success'); renderStatusPanel(); return; }
      btn.innerHTML = uiIcon('refresh') + ' กำลังเช็ค ' + (i + 1) + '/' + numbers.length;
      apiCall('adminIship', 'trace', { tracking: numbers[i++] }).then(next);
    })();
  }
  // The number on the bill, or the one typed by hand on its shipped items.
  // main: the bill iShip reports on for that number, if any.
  function parcelOf(x) {
    var shipped = x.items.filter(function(o) { return o.shippedAt && o.tracking; })[0];
    var tracking = x.b.tracking || (shipped ? shipped.tracking : '');
    var main = B.billByTracking[tracking] || null;
    return { tracking: tracking, main: main, courier: (main && main.courier) || x.b.courier || (shipped ? shipped.courier : '') };
  }
  function markDelivered(x) {
    askConfirm('พัสดุของ ' + billTitle(x) + ' ถึงลูกค้าแล้ว — ย้ายไปขั้น "สำเร็จแล้ว"?', 'ส่งสำเร็จ').then(function(ok) {
      if (!ok) return;
      body.classList.add('busy');
      apiCall('adminSetDeliveryDelivered', x.b.id).then(function(res) {
        body.classList.remove('busy');
        if (res.status !== 'Success') { toast(res.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
        x.b.deliveredAt = res.deliveredAt;
        toast('ย้ายไป "สำเร็จแล้ว" แล้ว', 'success');
        drawStages();
      });
    });
  }

  // ── 5. Delivered, shipped outside iShip, or cancelled ──
  function drawDone() {
    var gs = checkouts(S.done.filter(hit));
    if (!gs.length) return empty(STAGES[4].empty);
    var grid = div('stg-grid');
    gs.slice(0, STAGE_CAP).forEach(function(g) {
      var c = orderCard(g);
      // The bill that booked the parcel (iShip), when its number is the one shown
      var sh = g.filter(function(o) { return o.shippedAt; })[0];
      var bill = sh && sh.deliveryId && B.billById[sh.deliveryId];
      if (bill && (!bill.tracking || bill.tracking !== sh.tracking)) bill = null;
      var act = div('ocard-ship');
      var ed = makeBtn('btn btn-ghost btn-sm', uiIcon('edit') + ' แก้ไข', function() { openShipEdit(g, bill, drawStages); });
      ed.type = 'button'; ed.title = 'แก้เลขพัสดุ / ขนส่ง และเขียนโน้ตถึงตัวเอง';
      act.appendChild(ed); c.appendChild(act);
      grid.appendChild(c);
    });
    body.appendChild(grid); more(gs.length);
  }

  // n: how many checkouts (select mode); one checkout names its customer
  function markPaid(items, n) {
    var custs = unique(items.map(function(o) { return normCust(o.customer); })).length;
    var who = n > 1 ? n + ' ออเดอร์ (' + custs + ' ลูกค้า)' : custName(items);
    askConfirm('ยังไม่ได้รับสลิปของ ' + who + ' — ถือว่าชำระแล้ว และย้ายไปขั้น "ถึงไทย / ส่งบิล"?', 'ชำระแล้ว').then(function(ok) {
      if (!ok) return;
      body.classList.add('busy');
      // Batches of 100 ids keep each request short; a failed batch stops the rest
      var chain = Promise.resolve({ status: 'Success' }), done = [];
      for (var i = 0; i < items.length; i += 100) (function(part) {
        chain = chain.then(function(r) {
          if (r.status !== 'Success') return r;
          return apiCall('adminSetOrderStatus', ids(part), PAID_LABEL, '').then(function(res) {
            if (res.status === 'Success') part.forEach(function(o) { o.status = res.orderStatus || PAID_LABEL; done.push(o); });
            return res;
          });
        });
      })(items.slice(i, i + 100));
      chain.then(function(res) {
        body.classList.remove('busy');
        if (res.status !== 'Success') {
          toast((done.length ? 'บันทึกได้ ' + done.length + '/' + items.length + ' รายการ — ' : '') + (res.message || 'บันทึกไม่สำเร็จ'), 'error');
          drawStages(); return;
        }
        _stm.paySel = null;
        toast((n > 1 ? 'บันทึก ' + n + ' ออเดอร์แล้ว — ' : '') + 'ย้ายไปขั้น "ถึงไทย / ส่งบิล" แล้ว', 'success');
        drawStages();
      });
    });
  }

  function markArrived(items, msg) {
    var need = items.filter(function(o) { return !o.shippedAt && !ARRIVED_RE.test(o.status || ''); });
    if (!need.length) { drawStages(); return Promise.resolve(); }
    body.classList.add('busy');
    return apiCall('adminSetOrderStatus', ids(need), ARRIVED_LABEL, '').then(function(res) {
      body.classList.remove('busy');
      if (res.status !== 'Success') { toast(res.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
      need.forEach(function(o) { o.status = res.orderStatus || ARRIVED_LABEL; });
      if (msg) toast(msg, 'success');
      drawStages();
    });
  }

  function sendBill(b, send) {
    if (send) { sendBillNow(b, true); return; }
    askConfirm('ถอนบิลนี้กลับเป็นร่าง? ลูกค้าจะไม่เห็นบิลจนกว่าจะส่งใหม่', 'ถอนบิล').then(function(ok) {
      if (ok) sendBillNow(b, false);
    });
  }
  function sendBillNow(b, send) {
    body.classList.add('busy');
    var credit = 0;
    if (send && b.fee !== null) {
      credit = Math.min(billCreditFree(B, b), billRestOf(B.orders.filter(function(o) { return o.deliveryId === b.id; })) + Number(b.fee));
    }
    apiCall('adminSendDelivery', b.id, send, credit).then(function(res) {
      body.classList.remove('busy');
      if (res.status !== 'Success') { toast(res.message || 'ส่งบิลไม่สำเร็จ', 'error'); return; }
      b.sentAt = res.sentAt || ''; b.credit = res.credit || 0;
      toast(send ? 'ส่งบิลแล้ว — รอลูกค้าโอน แล้วบิลจะย้ายไปแท็บ "รอจัดส่ง"' : 'ถอนบิลแล้ว — กลับเป็นบิลร่าง', 'success');
      drawStages();
    });
  }

  function setBill(orderIds, deliveryId, isNew, cust) {
    if (!orderIds.length) return;
    var leavingPaid = B.orders.some(function(o) {
      return orderIds.indexOf(o.id) !== -1 && o.deliveryId && o.deliveryId !== deliveryId &&
        B.payments.some(function(p) { return p.deliveryId === o.deliveryId; });
    });
    if (!leavingPaid) { setBillNow(orderIds, deliveryId, isNew, cust); return; }
    askConfirm('ลูกค้าโอนค่าบิลเดิมของสินค้านี้แล้ว — ย้ายออกจากบิลนั้นจริงไหม?', 'ย้าย').then(function(ok) {
      if (ok) setBillNow(orderIds, deliveryId, isNew, cust);
    });
  }
  function setBillNow(orderIds, deliveryId, isNew, cust) {
    body.classList.add('busy');
    apiCall('adminSetDelivery', orderIds, deliveryId, isNew).then(function(res) {
      body.classList.remove('busy');
      if (res.status !== 'Success') { toast(res.message || 'ย้ายไม่สำเร็จ', 'error'); return; }
      var target = res.deliveryId || '';
      if (isNew && target) {
        var nb = { id: target, customer: cust, fee: null, createdAt: new Date().toISOString(), sentAt: '' };
        B.deliveries.push(nb);
        // New bills start with the default fee (⚙️ ตั้งค่าบิล, else ฿40); still editable on the draft
        apiCall('adminSetDeliveryFee', target, billFee()).then(function(f) {
          if (f.status === 'Success') { nb.fee = f.fee; drawStages(); }
        });
      }
      var moved = B.orders.filter(function(o) { return orderIds.indexOf(o.id) !== -1; });
      moved.forEach(function(o) { o.deliveryId = target; });
      // Mirror the database: bills with no items and no payments are gone
      B.deliveries = B.deliveries.filter(function(b) {
        return B.orders.some(function(o) { return o.deliveryId === b.id; }) || B.payments.some(function(p) { return p.deliveryId === b.id; });
      });
      toast(isNew ? 'สร้างบิลแล้ว' : target ? 'รวมเข้าบิลแล้ว' : 'นำออกจากบิลแล้ว', 'success');
      // Billing an order that hadn't been marked yet means it has arrived
      if (target) markArrived(moved); else drawStages();
    });
  }

  function draw() {
    body.innerHTML = '';
    ({ pay: drawPay, arrive: drawArrive, ship: drawShip, track: drawTrack, done: drawDone })[_stm.stage]();
  }
  draw();
}

function dragSource(node, getData) {
  node.draggable = true;
  node.addEventListener('dragstart', function(e) {
    e.stopPropagation(); // an item inside an order drags on its own
    _billDrag = getData();
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', 'bill'); } catch (x) {}
    node.classList.add('dragging');
  });
  node.addEventListener('dragend', function() {
    node.classList.remove('dragging'); _billDrag = null;
    document.querySelectorAll('.drop-on').forEach(function(n) { n.classList.remove('drop-on'); });
  });
  touchDragSource(node, getData);
}

// ── Touch screens: phones don't run the mouse drag above, so a long press picks
// the row up, it follows the finger, and lifting over a drop zone drops it.
// Every dragSource / dropZone pair gets this for free.
var TOUCH_SKIP = 'input,button,a,select,textarea,label,.toggle,[contenteditable=true]';
var _touchDrag = null; // { node, getData, x, y, timer, live, ghost, zone, native }
function touchDragSource(node, getData) {
  node.classList.add('drag-src');
  node.addEventListener('touchstart', function(e) {
    // The innermost source wins (an item inside an order drags on its own)
    if (e._dragClaimed || e.touches.length !== 1 || e.target.closest(TOUCH_SKIP)) return;
    e._dragClaimed = true;
    touchDragEnd(false);
    var t = e.touches[0];
    // The browser's own long-press drag would fight this one
    _touchDrag = { node: node, getData: getData, x: t.clientX, y: t.clientY, native: node.draggable };
    node.draggable = false;
    _touchDrag.timer = setTimeout(touchDragBegin, 380);
  }, { passive: true });
}
function touchDragBegin() {
  var s = _touchDrag; if (!s || !document.body.contains(s.node)) { touchDragEnd(false); return; }
  s.live = true; _billDrag = s.getData();
  var r = s.node.getBoundingClientRect();
  var g = s.node.cloneNode(true); g.classList.add('touch-ghost'); g.removeAttribute('id');
  g.style.width = r.width + 'px'; g.style.height = r.height + 'px';
  s.dx = s.x - r.left; s.dy = s.y - r.top;
  if (s.node.tagName === 'TR') { // a bare <tr> can't sit in <body>: wrap it in its own table
    var tb = document.createElement('table'); tb.className = 'touch-ghost'; tb.style.width = r.width + 'px';
    g.classList.remove('touch-ghost'); g.style.width = ''; tb.appendChild(document.createElement('tbody')).appendChild(g); g = tb;
  }
  s.ghost = g; document.body.appendChild(g);
  s.node.classList.add('dragging'); document.body.classList.add('touch-dragging');
  touchDragMove(s.x, s.y);
  try { if (navigator.vibrate) navigator.vibrate(12); } catch (x) {}
}
function touchDropZoneAt(x, y) {
  for (var n = document.elementFromPoint(x, y); n; n = n.parentNode) if (n._onDrop) return n;
  return null;
}
function touchDragMove(x, y) {
  var s = _touchDrag;
  s.x = x; s.y = y;
  s.ghost.style.transform = 'translate(' + (x - s.dx) + 'px,' + (y - s.dy) + 'px)';
  var zone = touchDropZoneAt(x, y);
  if (zone === s.node) zone = null;
  if (zone !== s.zone) {
    if (s.zone) s.zone.classList.remove('drop-on');
    if (zone) zone.classList.add('drop-on');
    s.zone = zone;
  }
}
// Near the top or bottom edge, scroll whatever scrolls under the finger
function touchDragAutoScroll() {
  var s = _touchDrag; if (!s || !s.live) return;
  var edge = 70, v = s.y < edge ? -1 : s.y > window.innerHeight - edge ? 1 : 0;
  if (v) {
    for (var n = document.elementFromPoint(s.x, s.y); n && n !== document.documentElement; n = n.parentNode) {
      if (n.scrollHeight > n.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(n).overflowY)) { n.scrollTop += v * 14; break; }
    }
    if (!n || n === document.documentElement) window.scrollBy(0, v * 14);
    touchDragMove(s.x, s.y);
  }
  s.raf = requestAnimationFrame(touchDragAutoScroll);
}
function touchDragEnd(drop) {
  var s = _touchDrag; if (!s) return;
  _touchDrag = null;
  clearTimeout(s.timer); cancelAnimationFrame(s.raf);
  s.node.draggable = s.native;
  if (!s.live) return;
  if (s.ghost) s.ghost.remove();
  s.node.classList.remove('dragging'); document.body.classList.remove('touch-dragging');
  if (s.zone) s.zone.classList.remove('drop-on');
  var d = _billDrag; _billDrag = null;
  if (drop && s.zone && d) s.zone._onDrop(d);
}
document.addEventListener('touchmove', function(e) {
  var s = _touchDrag; if (!s) return;
  var t = e.touches[0];
  if (!s.live) { // moved before the long press finished: the user is scrolling
    if (Math.abs(t.clientX - s.x) > 8 || Math.abs(t.clientY - s.y) > 8) touchDragEnd(false);
    return;
  }
  if (e.cancelable) e.preventDefault();
  touchDragMove(t.clientX, t.clientY);
  if (!s.raf) s.raf = requestAnimationFrame(touchDragAutoScroll);
}, { passive: false });
document.addEventListener('touchend', function(e) {
  if (!_touchDrag) return;
  var live = _touchDrag.live;
  touchDragEnd(true);
  if (live && e.cancelable) e.preventDefault(); // no click on whatever is under the finger
});
document.addEventListener('touchcancel', function() { touchDragEnd(false); });
// A long press also opens the image / text menu — not while a row is being picked up
document.addEventListener('contextmenu', function(e) { if (_touchDrag) e.preventDefault(); });

function dropZone(node, onDrop) {
  node._onDrop = onDrop;
  node.addEventListener('dragover', function(e) {
    if (!_billDrag) return;
    e.preventDefault(); e.stopPropagation();
    document.querySelectorAll('.drop-on').forEach(function(n) { if (n !== node) n.classList.remove('drop-on'); });
    node.classList.add('drop-on');
  });
  node.addEventListener('dragleave', function(e) { if (!node.contains(e.relatedTarget)) node.classList.remove('drop-on'); });
  node.addEventListener('drop', function(e) {
    e.preventDefault(); e.stopPropagation();
    node.classList.remove('drop-on');
    var d = _billDrag; _billDrag = null;
    if (d) onDrop(d);
  });
}

// Promise wrapper for a google.script.run call; resolves to the parsed result
function apiCall(fn) {
  var args = Array.prototype.slice.call(arguments, 1);
  return new Promise(function(resolve) {
    var run = google.script.run.withSuccessHandler(function(r) {
      var res; try { res = JSON.parse(r); } catch (e) { res = { status: 'Error', message: 'เกิดข้อผิดพลาด' }; }
      resolve(res);
    }).withFailureHandler(function(e) { resolve({ status: 'Error', message: (e && e.message) || 'เชื่อมต่อไม่ได้' }); });
    run[fn].apply(run, args);
  });
}

// ════════════════════════════════
// REORDER — drag a row/card by its empty space onto another to take its place
// (long press on touch screens). save(newKeys) gets every key in the new order.
// ════════════════════════════════
function enableReorder(nodes, keys, save) {
  var group = 'r' + Math.random().toString(36).slice(2);
  Array.prototype.forEach.call(nodes, function(node, i) {
    node.classList.add('reorder-item');
    dragSource(node, function() { return { reorder: group, from: i }; });
    node.draggable = false; // armed per press (below), so inputs inside stay usable
    dropZone(node, function(d) {
      if (d.reorder !== group || d.from === i) return;
      var order = keys.slice(); order.splice(i, 0, order.splice(d.from, 1)[0]);
      save(order);
    });
    // No handle: a press on empty space (or plain text / the picture) arms the drag,
    // a press on a control does not. Touch screens start the drag after a long press.
    node.title = 'กดค้างที่พื้นที่ว่างแล้วลาก เพื่อจัดลำดับ';
    Array.prototype.forEach.call(node.querySelectorAll('img'), function(im) { im.draggable = false; });
    node.addEventListener('mousedown', function(e) { node.draggable = !e.target.closest(REORDER_SKIP); });
  });
}
var REORDER_SKIP = 'input,button,a,select,textarea,label,.toggle,[contenteditable=true]';

// ════════════════════════════════
// SLIP MATCHING — drag a slip (or pick it with "ย้าย") onto one of the
// customer's order lists or delivery bills to re-file it there.
// ════════════════════════════════
var _slipTargets = null; // { orders, deliveries } loaded on first use
function loadSlipTargets(cb) {
  if (_slipTargets) { cb(); return; }
  Promise.all([apiCall('adminGetAllOrders'), apiCall('adminGetDeliveries')]).then(function(r) {
    if (r[0].status !== 'Success') { toast(r[0].message || 'โหลดคำสั่งซื้อไม่สำเร็จ', 'error'); return; }
    _slipTargets = { orders: (r[0].orders || []).filter(function(o) { return o.remark !== 'POS'; }), deliveries: r[1].deliveries || [] };
    cb();
  });
}

function drawSlipTargets(panel, ctx) {
  panel.innerHTML = '';
  var head = div('slip-targets-head');
  head.appendChild(div('bill-col-title', uiIcon('target') + ' ย้ายสลิปไปที่'));
  if (ctx.close) {
    var x = makeBtn('btn btn-ghost btn-sm', '&#x2715;', ctx.close);
    x.type = 'button'; x.title = 'ปิด'; x.setAttribute('aria-label', 'ปิดแผงย้ายสลิป'); head.appendChild(x);
  }
  panel.appendChild(head);
  var sw = div('search-row'); sw.innerHTML = SVG_SEARCH;
  var si = document.createElement('input'); si.placeholder = 'ชื่อลูกค้า (@)'; si.value = ctx.who || '';
  sw.appendChild(si); panel.appendChild(sw);
  var box = div('slip-target-list'); panel.appendChild(box);
  var p = ctx.picked;
  panel.appendChild(div('slip-meta', p
    ? 'สลิปที่เลือก: ' + escapeHtml(p.customer) + ' · ' + escapeHtml(baht(p.amount)) + ' — ลากสลิปมาวาง หรือแตะปลายทาง'
    : 'ลากสลิปจากรายการทางซ้ายมาวางบนรายการ/บิลของลูกค้า หรือกด "ย้าย" ที่สลิป'));
  si.oninput = function() { ctx.who = si.value; fill(); };

  function fill() {
    box.innerHTML = '';
    var who = normCust(si.value);
    if (who.length < 2) { box.appendChild(div('state-empty', 'พิมพ์ชื่อลูกค้า หรือเลือกสลิป')); return; }
    if (!_slipTargets) { box.appendChild(makeSpinner()); loadSlipTargets(fill); return; }
    var mine = _slipTargets.orders.filter(function(o) { return normCust(o.customer) === who; });
    if (!mine.length) { box.appendChild(div('state-empty', 'ไม่พบคำสั่งซื้อของ @' + escapeHtml(who))); return; }
    var raw = mine[0].customer;
    var lists = [], byList = {};
    mine.forEach(function(o) {
      if (!byList[o.listId]) { byList[o.listId] = { id: o.listId, name: o.shopName, items: [] }; lists.push(byList[o.listId]); }
      byList[o.listId].items.push(o);
    });
    lists.forEach(function(l) {
      var dep = l.items.some(function(o) { return o.payType === 'Deposit'; });
      var t = target((l.name || 'รายการสั่งซื้อ'), l.items.length + ' รายการ · ' + (dep ? 'มัดจำ' : 'จ่ายเต็ม'),
        p && p.listId === l.id && !p.deliveryId);
      hook(t, { listId: l.id, deliveryId: '', customer: raw, label: l.name });
    });
    _slipTargets.deliveries.filter(function(b) { return b.customer === who; }).forEach(function(b, i) {
      var items = mine.filter(function(o) { return o.deliveryId === b.id; });
      if (!items.length) return;
      var t = target('บิล ' + (i + 1) + ' · ส่วนที่เหลือ + ค่าส่ง', items.length + ' รายการ' + (b.sentAt ? ' · ส่งบิลแล้ว' : ' · ร่าง'), p && p.deliveryId === b.id);
      hook(t, { listId: '', deliveryId: b.id, customer: raw, label: 'บิล ' + (i + 1) });
    });
  }
  function target(title, sub, current) {
    var t = document.createElement('button'); t.type = 'button'; t.className = 'slip-target' + (current ? ' current' : '');
    var a = document.createElement('strong'); a.textContent = title; t.appendChild(a);
    var b = document.createElement('span'); b.textContent = current ? sub + ' · อยู่ที่นี่' : sub; t.appendChild(b);
    box.appendChild(t);
    return t;
  }
  function hook(t, dest) {
    t.onclick = function() { if (ctx.picked) link(ctx.picked, dest); else toast('เลือกสลิปก่อน (กด "ย้าย" ที่สลิป)', 'error'); };
    dropZone(t, function(d) { if (d.slip) link(d.slip, dest); });
  }
  function link(pay, dest) {
    var sameCust = normCust(pay.customer) === normCust(dest.customer);
    if (sameCust && (dest.deliveryId ? pay.deliveryId === dest.deliveryId : pay.listId === dest.listId && !pay.deliveryId)) return;
    if (sameCust) { linkNow(pay, dest); return; }
    askConfirm('ย้ายสลิปของ ' + pay.customer + ' ไปเป็นของ ' + dest.customer + '?', 'ย้ายสลิป').then(function(ok) {
      if (ok) linkNow(pay, dest);
    });
  }
  function linkNow(pay, dest) {
    apiCall('adminLinkPayment', pay.id, dest.listId, dest.deliveryId, dest.customer).then(function(res) {
      if (res.status !== 'Success') { toast(res.message || 'ย้ายสลิปไม่สำเร็จ', 'error'); return; }
      pay.listId = res.listId; pay.deliveryId = res.deliveryId; pay.kind = res.kind; pay.customer = res.customer;
      toast('ย้ายสลิปไปที่ ' + (dest.label || 'ปลายทาง') + ' แล้ว', 'success');
      ctx.onChange();
    });
  }
  fill();
}

// ════════════════════════════════
// IMAGE DROP — drop an image file on any photo picker to upload it, as if
// it had been chosen with the file dialog.
// ════════════════════════════════
function imageDropInput(node) {
  for (var depth = 0; node && node !== document.body && depth < 6; depth++, node = node.parentElement) {
    var inp = node.querySelector && node.querySelector(':scope > input[type=file][accept^="image"]:not([capture]), :scope > * > input[type=file][accept^="image"]:not([capture])');
    if (inp) return { zone: node, input: inp };
  }
  return null;
}
(function() {
  var lit = null;
  function hasFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') !== -1; }
  function light(z) { if (lit && lit !== z) lit.classList.remove('img-drop-on'); lit = z; if (z) z.classList.add('img-drop-on'); }
  document.addEventListener('dragover', function(e) {
    if (!hasFiles(e)) return;
    e.preventDefault(); // also stops the browser opening a stray dropped file
    var t = imageDropInput(e.target);
    e.dataTransfer.dropEffect = t ? 'copy' : 'none';
    light(t ? t.zone : null);
  });
  document.addEventListener('dragleave', function(e) { if (!e.relatedTarget) light(null); });
  document.addEventListener('drop', function(e) {
    if (!hasFiles(e)) return;
    e.preventDefault(); light(null);
    var t = imageDropInput(e.target);
    if (!t) return;
    var files = Array.prototype.filter.call(e.dataTransfer.files, function(f) { return /^image\//.test(f.type); });
    if (!files.length) { toast('วางได้เฉพาะไฟล์รูปภาพ', 'error'); return; }
    var dt = new DataTransfer();
    (t.input.multiple ? files : files.slice(0, 1)).forEach(function(f) { dt.items.add(f); });
    t.input.files = dt.files;
    t.input.dispatchEvent(new Event('change', { bubbles: true }));
  });
})();

// ════════════════════════════════
// iSHIP — book a delivery bill with iShip (tracking number + label), track
// parcels, call a courier for pickup. Calls go through the "iship" Edge
// Function; the sender address lives in app_settings ('iship').
// ════════════════════════════════
var ISHIP_CATEGORIES = [[99, 'อื่นๆ'], [0, 'เอกสาร'], [1, 'อาหารแห้ง'], [2, 'ของใช้'], [3, 'อุปกรณ์ไอที'], [4, 'เสื้อผ้า'],
  [5, 'สื่อบันเทิง'], [6, 'อะไหล่รถยนต์'], [7, 'รองเท้า/กระเป๋า'], [8, 'อุปกรณ์กีฬา'], [9, 'เครื่องสำอางค์'], [10, 'เฟอร์นิเจอร์'], [11, 'ผลไม้']];

// Name / phone / address + subdistrict, district, province, postcode with
// autocomplete, and a "paste the whole address" helper. get() → parts.
function makeAddressFields(parts, idPrefix, nameLabel) {
  parts = parts || {};
  var wrap = div('addr-fields');
  var paste = div('addr-paste');
  var pt = document.createElement('textarea'); pt.rows = 2; pt.placeholder = 'วางที่อยู่ทั้งหมดที่นี่ แล้วกด "แยกที่อยู่" (ชื่อ เบอร์ บ้านเลขที่ ตำบล อำเภอ จังหวัด รหัสไปรษณีย์)';
  pt.setAttribute('aria-label', 'วางที่อยู่ทั้งหมด');
  var pb = makeBtn('btn btn-ghost btn-sm', 'แยกที่อยู่', function() {
    ThaiAddress.load().then(function() {
      var p = ThaiAddress.parse(pt.value);
      Object.keys(p).forEach(function(k) { if (p[k] && inputs[k]) inputs[k].value = p[k]; });
      toast(p.district ? 'แยกที่อยู่แล้ว ตรวจสอบอีกครั้ง' : 'หาตำบล/อำเภอไม่เจอ กรุณาเลือกเอง', p.district ? 'success' : 'error');
    }, function() { toast('โหลดข้อมูลที่อยู่ไม่สำเร็จ', 'error'); });
  });
  pb.type = 'button';
  paste.appendChild(pt); paste.appendChild(pb); wrap.appendChild(paste);
  var grid = div('addr-grid');
  var inputs = {};
  [['name', nameLabel || 'ชื่อผู้รับ', 'full'], ['phone', 'เบอร์โทร', ''], ['zipcode', 'รหัสไปรษณีย์', ''], ['address', 'บ้านเลขที่ / หมู่ / ซอย / ถนน', 'full'],
   ['district', 'ตำบล / แขวง', ''], ['amphoe', 'อำเภอ / เขต', ''], ['province', 'จังหวัด', 'full']].forEach(function(f) {
    var lab = document.createElement('label'); lab.className = 'addr-field' + (f[2] ? ' ' + f[2] : '');
    var sp = document.createElement('span'); sp.textContent = f[1]; lab.appendChild(sp);
    var inp = document.createElement('input'); inp.value = parts[f[0]] || ''; inp.id = (idPrefix || 'ad') + '-' + f[0];
    if (f[0] === 'phone') { inp.inputMode = 'tel'; inp.maxLength = 12; }
    if (f[0] === 'zipcode') { inp.inputMode = 'numeric'; inp.maxLength = 5; }
    lab.appendChild(inp); grid.appendChild(lab); inputs[f[0]] = inp;
  });
  wrap.appendChild(grid);
  wrap.appendChild(div('slip-meta', 'พิมพ์ตำบล อำเภอ หรือรหัสไปรษณีย์ แล้วเลือกจากรายการ — ข้อมูลจะเติมให้ครบ'));
  ThaiAddress.attach({ district: inputs.district, amphoe: inputs.amphoe, province: inputs.province, zipcode: inputs.zipcode });
  return {
    node: wrap,
    get: function() { var o = {}; Object.keys(inputs).forEach(function(k) { o[k] = inputs[k].value.trim(); }); return o; },
    set: function(p) { Object.keys(inputs).forEach(function(k) { inputs[k].value = (p && p[k]) || ''; }); }
  };
}
function addressProblem(p) {
  var miss = ['name', 'phone', 'address', 'district', 'amphoe', 'province', 'zipcode'].filter(function(k) { return !p[k]; });
  if (miss.length) return 'กรุณากรอกที่อยู่ให้ครบ';
  if (!/^0\d{8,9}$/.test(p.phone.replace(/[\s-]/g, ''))) return 'เบอร์โทรไม่ถูกต้อง';
  if (!ThaiAddress.valid(p)) return 'ตำบล / อำเภอ / จังหวัด / รหัสไปรษณีย์ไม่ตรงกัน — กรุณาเลือกจากรายการ';
  return '';
}

function openIshipSettings() {
  apiCall('adminGetSetting', 'iship').then(function(res) {
    if (res.status !== 'Success') { toast(res.message || 'โหลดการตั้งค่าไม่สำเร็จ', 'error'); return; }
    var v = res.value || {};
    el('modalBody').innerHTML = '';
    el('modalBody').appendChild(div('iship-sec', '1. ที่อยู่ผู้ส่ง <small>พิมพ์บนใบปะหน้าทุกกล่อง</small>'));
    var addr = makeAddressFields(v, 'isf', 'ชื่อผู้ส่ง / ชื่อร้าน');
    el('modalBody').appendChild(addr.node);
    // The product category couriers ask for (weight and size aren't sent: iShip doesn't need them)
    el('modalBody').appendChild(div('iship-sec', '2. ประเภทสินค้า <small>แจ้งขนส่งว่าในกล่องคืออะไร</small>'));
    var cf = div('modal-field'); var cl = document.createElement('label'); cl.htmlFor = 'isfCat'; cl.textContent = 'ประเภทสินค้า (แจ้งขนส่ง)'; cf.appendChild(cl);
    var cat = document.createElement('select'); cat.id = 'isfCat';
    ISHIP_CATEGORIES.forEach(function(c) { var o = document.createElement('option'); o.value = c[0]; o.textContent = c[1]; cat.appendChild(o); });
    cat.value = v.category_id === undefined ? 99 : v.category_id; cf.appendChild(cat); el('modalBody').appendChild(cf);
    openModal(uiIcon('settings') + ' ตั้งค่าผู้ส่ง iShip', '', function() {
      var p = addr.get();
      var bad = addressProblem(p);
      if (bad) { toast(bad, 'error'); return; }
      var value = Object.assign(p, { category_id: Number(cat.value) });
      el('modalSave').disabled = true;
      apiCall('adminSaveSetting', 'iship', value).then(function(r) {
        el('modalSave').disabled = false;
        if (r.status !== 'Success') { toast(r.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
        closeModal(); toast('บันทึกการตั้งค่าผู้ส่งแล้ว', 'success');
      });
    }, 'บันทึก');
  });
}

// The rest of a bill's deposit items
function billRestOf(items) {
  var rest = 0;
  items.forEach(function(o) { if (o.payType === 'Deposit' && o.status !== 'ยกเลิก') rest += Math.max(0, (Number(o.totalFull) || 0) - (Number(o.total) || 0)); });
  return Math.round(rest * 100) / 100;
}
// Credit a bill may take: leftover slip money of the rounds its items come from only
// (js/paid.js), less what other bills of those rounds already took
function billCreditFree(B, b) {
  return window.Paid ? Paid.billCredit(B.slipCredit || {}, B.orders, B.deliveries, b.id) : 0;
}

// What's still owed on a bill: the rest of deposit items + fee, minus credit and slips.
// Marked paid by the shop (no slip) counts as settled.
function billOwed(b, x) {
  if (b.paidMarkAt && !x.pays.length) return 0;
  var due = (Number(b.fee) || 0) - (Number(b.credit) || 0), paid = 0;
  x.items.forEach(function(o) { if (o.payType === 'Deposit') due += Math.max(0, o.totalFull - o.total); });
  x.pays.forEach(function(p) { paid += Number(p.amount) || 0; });
  return Math.round((due - paid) * 100) / 100;
}

// Book one delivery bill: recipient, courier prices → tracking number.
// Asks first when the bill isn't fully paid, so nothing ships on credit by accident.
function openIshipModal(b, x, after) {
  var owed = billOwed(b, x);
  if (owed > 0) {
    var none = !x.pays.length && !b.paidMarkAt;
    var paid = x.pays.reduce(function(s, p) { return s + (Number(p.amount) || 0); }, 0);
    askConfirm((none ? 'บิลนี้ยังไม่ได้รับชำระ' : 'บิลนี้ยังขาดอีก ' + baht(owed)) +
      ' (ยอดบิล ' + baht(owed + paid) + ')\nจัดส่งเลยไหม?', 'จัดส่งเลย')
      .then(function(ok) { if (ok) openIshipModalNow(b, x, after); });
    return;
  }
  openIshipModalNow(b, x, after);
}
function openIshipModalNow(b, x, after) {
  var who = x.items.length ? x.items[0].customer : '@' + b.customer;
  el('modalBody').innerHTML = '';
  var toBox = div('iship-to'); toBox.textContent = 'กำลังโหลดที่อยู่ผู้รับและราคาขนส่ง...';
  el('modalBody').appendChild(toBox);
  var editWrap = div(''); editWrap.hidden = true; el('modalBody').appendChild(editWrap);
  var addr = null;
  function editAddress(prefill) {
    if (!addr) { addr = makeAddressFields(prefill || {}, 'ism'); editWrap.appendChild(addr.node); }
    editWrap.hidden = false;
  }
  // No weight/size: iShip takes the parcel without them (it's optional), so nothing to fill
  var qRow = div('iship-quote-row');
  var qBtn = makeBtn('btn btn-ghost btn-sm', uiIcon('refresh') + ' เช็คราคาใหม่', function() { quote(); }); qBtn.type = 'button';
  qBtn.title = 'กดหลังแก้ที่อยู่ผู้รับ'; qRow.appendChild(qBtn);
  el('modalBody').appendChild(qRow);
  var prices = div('iship-prices'); el('modalBody').appendChild(prices);
  var rf = div('modal-field'); var rl = document.createElement('label'); rl.htmlFor = 'ismRemark'; rl.textContent = 'หมายเหตุถึงขนส่ง (ไม่บังคับ)'; rf.appendChild(rl);
  var remark = document.createElement('input'); remark.id = 'ismRemark'; remark.maxLength = 200; remark.placeholder = 'เช่น ห้ามโยน'; rf.appendChild(remark);
  el('modalBody').appendChild(rf);
  var chosen = null;
  var manual = makeBtn('btn btn-ghost btn-sm iship-manual', 'ส่งเองโดยไม่ใช้ iShip (กรอกเลขพัสดุเอง)', function() {
    var waiting = x.items.filter(isWaiting);
    if (!waiting.length) { toast('ไม่มีสินค้าที่รอจัดส่งในบิลนี้', 'error'); return; }
    openStatusModal(waiting, { preset: 'shipped', after: after });
  });
  manual.type = 'button'; el('modalBody').appendChild(manual);
  openModal(uiIcon('truck') + ' ส่งด้วย iShip · ' + escapeHtml(who), '', save, 'สร้างเลขพัสดุ');
  el('modalSave').disabled = true;

  quote();

  function quote() {
    var to = addr && !editWrap.hidden ? addr.get() : undefined;
    if (to) { var bad = addressProblem(to); if (bad) { toast(bad, 'error'); return; } }
    prices.innerHTML = ''; prices.appendChild(makeSpinner());
    chosen = null; el('modalSave').disabled = true;
    apiCall('adminIship', 'quote', { deliveryId: b.id, to: to }).then(function(res) {
      prices.innerHTML = '';
      if (res.status !== 'Success') {
        var msg = res.message || 'เช็คราคาไม่สำเร็จ';
        toBox.innerHTML = uiIcon('warn') + ' ' + escapeHtml(msg);
        if (/ผู้ส่ง/.test(msg)) {
          var go = makeBtn('btn btn-ghost btn-sm', uiIcon('settings') + ' ตั้งค่าผู้ส่ง', openIshipSettings); go.type = 'button'; toBox.appendChild(go);
        } else if (/ผู้รับ/.test(msg)) {
          // No structured address yet: start from the text address the customer sent
          var text = (x.pays.filter(function(p) { return p.address; })[0] || {}).address || '';
          ThaiAddress.load().then(function() { editAddress(text ? ThaiAddress.parse(text) : {}); }, function() { editAddress({}); });
          toBox.textContent = 'ลูกค้ายังไม่ได้กรอกที่อยู่แบบแยกช่อง — ตรวจสอบ/กรอกด้านล่างแล้วกด "เช็คราคา"';
        }
        return;
      }
      var t = res.to || {};
      toBox.innerHTML = '';
      var h = document.createElement('strong'); h.textContent = 'ผู้รับ: ' + (t.name || '') + ' · ' + (t.phone || ''); toBox.appendChild(h);
      var a = div('slip-meta'); a.textContent = [t.address, 'ต.' + t.district, 'อ.' + t.amphoe, 'จ.' + t.province, t.zipcode].join(' '); toBox.appendChild(a);
      if (editWrap.hidden) {
        var ed = makeBtn('btn btn-ghost btn-sm', 'แก้ที่อยู่ผู้รับ', function() { editAddress(t); ed.remove(); }); ed.type = 'button'; toBox.appendChild(ed);
      }
      (res.prices || []).forEach(function(c, i) {
        var row = document.createElement('label'); row.className = 'iship-price' + (c.price == null ? ' off' : '');
        var r = document.createElement('input'); r.type = 'radio'; r.name = 'ishipCourier'; r.value = c.code; r.disabled = c.price == null;
        r.onchange = function() { chosen = c; el('modalSave').disabled = false; el('modalSave').textContent = 'สร้างเลขพัสดุ · ' + baht(c.price); };
        row.appendChild(r);
        var nm = document.createElement('span'); nm.className = 'iship-cname'; nm.textContent = c.name; row.appendChild(nm);
        var pr = document.createElement('span'); pr.className = 'iship-cprice';
        pr.textContent = c.price == null ? (c.error || 'ใช้ไม่ได้') : baht(c.price) + (c.remote ? ' (พื้นที่ห่างไกล +' + baht(c.remote) + ')' : '');
        row.appendChild(pr);
        prices.appendChild(row);
        if (i === 0 && c.price != null) { r.checked = true; r.onchange(); }
      });
      if (!(res.prices || []).length) prices.appendChild(div('state-empty', 'ไม่มีขนส่งให้เลือก'));
    });
  }

  function save() {
    if (!chosen) { toast('กรุณาเลือกขนส่ง', 'error'); return; }
    var to = addr && !editWrap.hidden ? addr.get() : undefined;
    if (to) { var bad = addressProblem(to); if (bad) { toast(bad, 'error'); return; } }
    askConfirm('สร้างเลขพัสดุกับ ' + chosen.name + ' ราคา ' + baht(chosen.price) + '?\nระบบจะตัดเครดิต iShip ของร้าน', 'สร้างเลขพัสดุ').then(function(ok) {
      if (ok) create(to);
    });
  }
  function create(to) {
    el('modalSave').disabled = true; el('modalSave').textContent = 'กำลังสร้าง...';
    apiCall('adminIship', 'create', { deliveryId: b.id, courier: chosen.code, remark: remark.value.trim(), to: to }).then(function(res) {
      if (res.status !== 'Success') {
        el('modalSave').disabled = false; el('modalSave').textContent = 'สร้างเลขพัสดุ · ' + baht(chosen.price);
        toast(res.message || 'สร้างเลขพัสดุไม่สำเร็จ', 'error'); return;
      }
      b.tracking = res.tracking; b.courier = res.courier; b.ishipStatus = 'รอเข้ารับพัสดุ'; b.ishipCode = 'order_success';
      x.items.forEach(function(o) {
        if ((res.shipped || []).indexOf(o.id) !== -1) { o.shippedAt = res.shippedAt; o.tracking = res.tracking; o.courier = res.courier; o.status = ''; }
      });
      Couriers.learn([{ code: chosen.code, name: chosen.name }]);
      closeModal();
      toast('สร้างเลขพัสดุแล้ว ' + res.tracking + ' — กด 🖨 เพื่อพิมพ์ใบปะหน้า', 'success', null, 'orderShipped');
      if (after) after();
    });
  }
}

// Label PDF in a new tab (opened now so the pop-up blocker allows it)
// iship: a layout iShip itself makes (its API's undocumented ?size=, the same
// sizes as its website's print menu). w/h: made here instead by placing iShip's
// A6 pages on other paper (pdf-lib), in PDF points (1 mm = 2.835 pt).
var LABEL_SIZES = [
  { id: 'a6', name: 'A6 · 100×150 มม.', sub: 'ขนาดมาตรฐานของ iShip' },
  { id: 'a7', iship: 'a7', name: 'A7 · 100×75 มม.', sub: 'สติกเกอร์ขนาดเล็ก · iShip จัดหน้าให้ บาร์โค้ดเต็มขนาด' },
  { id: 's100', iship: '100', name: '100×100 มม.', sub: 'สติกเกอร์สี่เหลี่ยม · iShip จัดหน้าให้' },
  { id: 'a5', iship: 'a5', name: 'A5 · 148×210 มม.', sub: 'ใบใหญ่ อ่านง่าย' },
  { id: '4x6', name: '4×6 นิ้ว (101.6×152.4 มม.)', sub: 'เครื่องพิมพ์สติกเกอร์ความร้อนขนาด 4×6', w: 288, h: 432, cols: 1, rows: 1 },
  { id: 'a4', name: 'A4 · 1 ใบต่อหน้า', sub: 'ขยายเต็มหน้า', w: 595.28, h: 841.89, cols: 1, rows: 1 },
  { id: 'a4x4', name: 'A4 · 4 ใบต่อแผ่น', sub: 'สติกเกอร์ A4 แบ่ง 4 / ตัดเป็น A6', w: 595.28, h: 841.89, cols: 2, rows: 2 }
];
var _pdfLib = null;
function loadPdfLib() {
  if (window.PDFLib) return Promise.resolve(window.PDFLib);
  if (_pdfLib) return _pdfLib;
  _pdfLib = new Promise(function(resolve, reject) {
    var s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
    s.onload = function() { resolve(window.PDFLib); };
    s.onerror = function() { _pdfLib = null; reject(new Error('โหลดตัวจัดหน้า PDF ไม่สำเร็จ')); };
    document.head.appendChild(s);
  });
  return _pdfLib;
}
// Every label page of `bytes`, scaled to fit its cell, cells filled left→right, top→bottom
function relayLabels(bytes, size) {
  return loadPdfLib().then(function(L) {
    return L.PDFDocument.load(bytes).then(function(src) {
      return L.PDFDocument.create().then(function(out) {
        return out.embedPages(src.getPages()).then(function(pages) {
          var per = size.cols * size.rows, cw = size.w / size.cols, ch = size.h / size.rows, sheet = null;
          pages.forEach(function(p, i) {
            if (i % per === 0) sheet = out.addPage([size.w, size.h]);
            var slot = i % per, col = slot % size.cols, row = Math.floor(slot / size.cols);
            var k = Math.min(cw / p.width, ch / p.height), w = p.width * k, h = p.height * k;
            sheet.drawPage(p, { x: col * cw + (cw - w) / 2, y: size.h - (row + 1) * ch + (ch - h) / 2, width: w, height: h });
          });
          return out.save();
        });
      });
    });
  });
}

// 🖨: pick the paper (remembered), then open the label PDF in a new tab
function openIshipLabel(tracking) {
  var saved = 'a6';
  try { saved = localStorage.getItem('labelSize') || 'a6'; } catch (e) {}
  var body = el('modalBody'); body.innerHTML = '';
  var list = div('label-sizes'), pick = saved;
  LABEL_SIZES.forEach(function(s) {
    var b = makeBtn('label-size' + (s.id === pick ? ' on' : ''), '<strong>' + escapeHtml(s.name) + '</strong><span>' + escapeHtml(s.sub) + '</span>', function() {
      pick = s.id;
      list.querySelectorAll('.label-size').forEach(function(x) { x.classList.toggle('on', x === b); });
    });
    b.type = 'button'; list.appendChild(b);
  });
  body.appendChild(list);
  openModal(uiIcon('printer') + ' ใบปะหน้า · ' + escapeHtml(tracking), '', function() {
    try { localStorage.setItem('labelSize', pick); } catch (e) {}
    var size = LABEL_SIZES.filter(function(s) { return s.id === pick; })[0];
    // Opened now, during the click, so the pop-up blocker allows it
    var w = window.open('', '_blank');
    if (w) w.document.write('<p style="font-family:sans-serif">กำลังโหลดใบปะหน้า...</p>');
    closeModal();
    apiCall('adminIshipLabel', tracking, size.iship || '').then(function(res) {
      if (res.status !== 'Success') throw new Error(res.message || 'โหลดใบปะหน้าไม่สำเร็จ');
      if (!size.w) return res.url;
      return fetch(res.url).then(function(r) { return r.arrayBuffer(); }).then(function(bytes) { return relayLabels(bytes, size); })
        .then(function(pdf) { return URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' })); });
    }).then(function(url) {
      if (w) w.location = url; else window.open(url, '_blank');
    }).catch(function(e) {
      if (w) w.close();
      toast(e.message || 'โหลดใบปะหน้าไม่สำเร็จ', 'error');
    });
  }, 'เปิดใบปะหน้า');
}

function openIshipTrace(tracking, courier, onUpdated) {
  el('modalBody').innerHTML = '';
  var box = div('trace-list'); box.appendChild(makeSpinner()); el('modalBody').appendChild(box);
  var link = Couriers.trackUrl(courier, tracking);
  if (link) {
    var a = document.createElement('a'); a.href = link; a.target = '_blank'; a.rel = 'noopener'; a.className = 'slip-meta';
    a.textContent = 'เปิดหน้าติดตามของขนส่ง ↗'; el('modalBody').appendChild(a);
  }
  openModal(uiIcon('pin') + ' ติดตามพัสดุ · ' + escapeHtml(tracking), '', null);
  apiCall('adminIship', 'trace', { tracking: tracking }).then(function(res) {
    box.innerHTML = '';
    if (res.status !== 'Success') { box.appendChild(div('state-empty', escapeHtml(res.message || 'โหลดไม่สำเร็จ'))); return; }
    if (onUpdated && (res.trace_routes || []).length) onUpdated();
    var routes = (res.trace_routes || []).slice().reverse();
    if (!routes.length) { box.appendChild(div('state-empty', 'ยังไม่มีความเคลื่อนไหว')); return; }
    routes.forEach(function(r, i) {
      var it = div('trace-item' + (i === 0 ? ' now' : ''));
      var t = document.createElement('strong'); t.textContent = r.status_text || r.status || ''; it.appendChild(t);
      var d = div('slip-meta'); d.textContent = (r.status_desc || '') + (r.current_location ? ' · ' + r.current_location : ''); it.appendChild(d);
      var ts = div('slip-meta'); ts.textContent = r.timestamp || ''; it.appendChild(ts);
      box.appendChild(it);
    });
  });
}

function openPickupModal() {
  el('modalBody').innerHTML = '';
  var cf = div('modal-field'); var cl = document.createElement('label'); cl.htmlFor = 'pkCourier'; cl.textContent = 'ขนส่ง'; cf.appendChild(cl);
  var sel = document.createElement('select'); sel.id = 'pkCourier'; cf.appendChild(sel); el('modalBody').appendChild(cf);
  var nf = div('modal-field'); var nl = document.createElement('label'); nl.htmlFor = 'pkCount'; nl.textContent = 'จำนวนพัสดุ'; nf.appendChild(nl);
  var cnt = document.createElement('input'); cnt.id = 'pkCount'; cnt.type = 'number'; cnt.min = '1'; cnt.value = '1'; nf.appendChild(cnt); el('modalBody').appendChild(nf);
  var rf = div('modal-field'); var rl = document.createElement('label'); rl.htmlFor = 'pkRemark'; rl.textContent = 'หมายเหตุ (ไม่บังคับ)'; rf.appendChild(rl);
  var rem = document.createElement('input'); rem.id = 'pkRemark'; rem.maxLength = 200; rf.appendChild(rem); el('modalBody').appendChild(rf);
  el('modalBody').appendChild(div('slip-meta', 'ขนส่งจะเข้ารับที่อยู่ผู้ส่งในการตั้งค่า iShip'));
  function fill(list) {
    sel.innerHTML = '';
    list.forEach(function(c) { var o = document.createElement('option'); o.value = c.code; o.textContent = c.name; sel.appendChild(o); });
  }
  fill(Couriers.list.filter(function(c) { return c.code !== 'Other'; }));
  apiCall('adminIship', 'couriers').then(function(res) {
    if (res.status === 'Success' && (res.couriers || []).length) { Couriers.learn(res.couriers); fill(res.couriers); }
  });
  openModal(uiIcon('truck') + ' เรียกรถเข้ารับพัสดุ', '', function() {
    el('modalSave').disabled = true;
    apiCall('adminIship', 'pickup', { courier: sel.value, parcels: Number(cnt.value) || 1, remark: rem.value.trim() }).then(function(res) {
      el('modalSave').disabled = false;
      if (res.status !== 'Success') { toast(res.message || 'เรียกรถไม่สำเร็จ', 'error'); return; }
      closeModal(); toast(res.message || 'เรียกขนส่งเข้ารับแล้ว', 'success');
    });
  }, 'เรียกรถ');
}

// Pulls every tab of the old status sheet into the database, replacing
// what was imported before.
function openImportStatusSheet() {
  el('modalBody').innerHTML = '';
  var f = div('modal-field');
  var l = document.createElement('label'); l.htmlFor = 'stmSheetUrl'; l.textContent = 'ลิงก์ Google Sheet สถานะ'; f.appendChild(l);
  var inp = document.createElement('input'); inp.id = 'stmSheetUrl'; inp.placeholder = 'https://docs.google.com/spreadsheets/d/...';
  f.appendChild(inp); el('modalBody').appendChild(f);
  // Prefilled with the shop's current sheet; a different link becomes the shop's sheet
  apiCall('adminGetSetting', 'sheets').then(function(r) { if (!inp.value && r.value && r.value.url) inp.value = r.value.url; });
  el('modalBody').appendChild(div('slip-meta',
    'นำเข้าทุกแท็บ (หัวคอลัมน์ต้องมี "ชื่อแอคลูกค้า" และ "ชื่อสินค้า") ชีตต้องแชร์เป็น "ทุกคนที่มีลิงก์ดูได้"<br>' +
    'ลิงก์นี้จะเป็นชีตสถานะของร้าน — 📤 อัปเดตชีต จะเขียนออเดอร์จากเว็บลงชีตนี้ด้วย<br>' +
    '<strong style="color:var(--danger)">ข้อมูลที่นำเข้าก่อนหน้าจะถูกแทนที่ทั้งหมด</strong> รวมถึงสถานะที่แก้ในหน้านี้'));
  openModal(uiIcon('download') + ' นำเข้าชีตสถานะ', '', function() {
    var btn = el('modalSave'); btn.disabled = true; btn.textContent = 'กำลังนำเข้า...';
    google.script.run.withSuccessHandler(function(r) {
      btn.disabled = false; btn.textContent = 'นำเข้า';
      var res; try { res = JSON.parse(r); } catch (e) { res = {}; }
      if (res.status !== 'Success') { toast(res.message || 'นำเข้าไม่สำเร็จ', 'error'); return; }
      closeModal();
      toast('นำเข้าแล้ว ' + res.imported + ' รายการ จาก ' + res.tabs.length + ' แท็บ', 'success');
      _stm.legacy = null; _stm.legacyMissing = false; _stm.round = ''; _stm.cat = ''; _stm.q = '';
      renderHistoryPanel();
    }).withFailureHandler(function(e) {
      btn.disabled = false; btn.textContent = 'นำเข้า'; toast('นำเข้าไม่สำเร็จ: ' + (e && e.message || ''), 'error');
    }).adminImportStatusSheet(inp.value.trim());
  }, 'นำเข้า');
  el('modal').classList.add('open');
}

function confirmDeleteSelectedOrders() {
  var checked = document.querySelectorAll('#ordersDataTable .order-sel:checked');
  var rows = [];
  checked.forEach(function(cb) { rows.push(parseInt(cb.getAttribute('data-row'), 10)); });
  if (!rows.length) { toast('ยังไม่ได้เลือกคำสั่งซื้อ', 'error'); return; }
  var sheetId = selectedSheetId;
  el('modalBody').innerHTML = '';
  var wrap = document.createElement('div'); wrap.style.cssText = 'text-align:center;padding:8px 0;';
  wrap.innerHTML = '<div style="font-size:2.5rem;margin-bottom:12px;">' + uiIcon('warn') + '</div>' +
    '<div style="font-weight:700;font-size:0.95rem;margin-bottom:8px;">ลบคำสั่งซื้อที่เลือก ' + rows.length + ' รายการ?</div>' +
    '<div style="font-size:0.85rem;color:var(--text-2);">คำสั่งซื้อจะถูกลบออกถาวร (เหมาะสำหรับลบออเดอร์ทดสอบ)</div>' +
    '<div style="font-size:0.78rem;color:var(--danger);margin-top:6px;">สต็อกที่ถูกตัดไปจากคำสั่งซื้อเหล่านี้จะไม่ถูกคืนอัตโนมัติ — ถ้าต้องการคืน ให้แก้สต็อกในหน้าสินค้าเอง</div>';
  el('modalBody').appendChild(wrap);
  openModal(uiIcon('trash') + ' ลบคำสั่งซื้อ', '', function() {
    var saveBtn = el('modalSave'); saveBtn.disabled = true; saveBtn.textContent = 'กำลังลบ...';
    google.script.run.withSuccessHandler(function(r) {
      saveBtn.disabled = false;
      try {
        var res = JSON.parse(r);
        if (res.status === 'Success') {
          closeModal();
          toast('ลบคำสั่งซื้อแล้ว ' + res.deleted + ' รายการ', 'success');
          loadOrders(sheetId);
        } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
      } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
    }).withFailureHandler(function() {
      saveBtn.disabled = false;
      toast('ลบคำสั่งซื้อไม่สำเร็จ', 'error');
    }).adminDeleteOrders(sheetId, rows);
  }, 'ลบ');
  el('modalSave').className = 'btn btn-danger';
  el('modal').classList.add('open');
}

// A product's name and options: options often carry the character names
function prodTagText(p) { return p.name + ' ' + String(p.options || ''); }
function prodSearchText(p, sheetId) { return (prodTagText(p) + ' ' + tagSearchWords(prodTagText(p), sheetId)).toLowerCase(); }
function filterProdRows(term) {
  term = term.trim().toLowerCase();
  var rows = document.querySelectorAll('#prodTable tbody tr, .prod-grid .pcard');
  for (var i = 0; i < rows.length; i++) rows[i].style.display = (rows[i].getAttribute('data-search') || '').indexOf(term) !== -1 ? '' : 'none';
}

// Delete one customer's whole order (a bill never paid): stock goes back to the
// products, and gifts the customer no longer earns are taken back
function confirmRemoveOrder(items, who, paid) {
  var shipped = items.filter(function(o) { return o.shippedAt; }).length;
  var msg = 'ลบบิลของ ' + String(who).replace(/\s*\n\s*/g, ' ') + ' ทั้ง ' + items.length + ' รายการ?\nสต็อกจะคืนเข้ารายการสินค้า และของแถมจะถูกนำออก ลบแล้วกู้คืนไม่ได้' +
    (paid ? '\n\n⚠️ ลูกค้าส่งสลิปของรอบนี้มาแล้ว ' + paid + ' ครั้ง' : '') +
    (shipped ? '\n\n⚠️ มี ' + shipped + ' รายการที่จัดส่งแล้ว' : '');
  askConfirm(msg, 'ลบบิล').then(function(ok) {
    if (!ok) return;
    apiCall('adminRemoveOrders', items.map(function(o) { return o.id; })).then(function(res) {
      if (res.status !== 'Success') { toast(res.message || 'ลบไม่สำเร็จ', 'error'); return; }
      toast('ลบแล้ว ' + res.deleted + ' รายการ' + (res.restocked ? ' · คืนสต็อกแล้ว' : ''), 'success');
      renderOrdersPanel();
    });
  });
}

var ORD_PAGE = 100;
var _ordSearch = null; // set by the order cards view, which searches its data instead of what is drawn
// Masonry for a card grid: each card spans as many thin grid rows as it is tall,
// so a short card no longer leaves a hole beside a tall one. The cards keep their
// order in the page (search, select-all and drag still see a plain list). Only
// active where the CSS makes the list a grid (wide screens).
function masonry(list) {
  if (!window.ResizeObserver) return;
  function fit(card) {
    var cs = getComputedStyle(list);
    if (cs.display !== 'grid') { card.style.gridRowEnd = ''; return; }
    var row = parseFloat(cs.gridAutoRows) || 4, gap = parseFloat(cs.getPropertyValue('--masonry-gap')) || 12;
    card.style.gridRowEnd = 'span ' + Math.max(1, Math.ceil((card.getBoundingClientRect().height + gap) / row));
  }
  var ro = new ResizeObserver(function(entries) { entries.forEach(function(e) { fit(e.target); }); });
  function watch(n) { if (n.nodeType === 1) { ro.observe(n); fit(n); } }
  Array.prototype.forEach.call(list.children, watch);
  new MutationObserver(function(ms) {
    ms.forEach(function(m) {
      Array.prototype.forEach.call(m.addedNodes, watch);
      Array.prototype.forEach.call(m.removedNodes, function(n) { if (n.nodeType === 1) ro.unobserve(n); });
    });
  }).observe(list, { childList: true });
  // The column width changes the heights; the observer catches that too
}

function filterOrderRows(term) {
  if (_ordSearch && document.querySelector('#ordersDataTable.olist')) return _ordSearch(term);
  term = term.toLowerCase();
  var rows = document.querySelectorAll('#ordersDataTable .ocard, #ordersDataTable .isum-row');
  for (var i = 0; i < rows.length; i++) {
    var s = rows[i].getAttribute('data-search') || '';
    rows[i].style.display = s.indexOf(term) !== -1 ? '' : 'none';
  }
}

function toMainSheetUrl(url) {
  if (!url) return '';
  return String(url).replace(/([?#].*)?$/, '') + '?gid=0#gid=0';
}

// ════════════════════════════════
// PRODUCTS
// ════════════════════════════════
function renderProductsPanel() {
  var visibleLists = getVisibleLists();

  // DEFAULT LOGIC: Force First Item (Since 'ALL' is invalid for products)
  if (!selectedSheetId || selectedSheetId === 'ALL' || !visibleLists.find(function(l){ return l.sheetId === selectedSheetId; })) {
    if (visibleLists.length > 0) {
      selectedSheetId = visibleLists[0].sheetId;
      selectedSheetName = visibleLists[0].name;
      currentProductsSheetId = selectedSheetId;
    } else {
      selectedSheetId = null; selectedSheetName = ''; currentProductsSheetId = null;
    }
  }

  setTopbar('สินค้า', selectedSheetName ? 'จาก: ' + selectedSheetName : 'เลือกรายการก่อน');
  var wrap = document.createElement('div');

  var pickerCard = div('section-card list-pick-card');
  var pickHead = div('section-card-header');
  pickHead.appendChild(div('section-card-title', uiIcon('box') + ' เลือกรายการสั่งซื้อ'));
  pickHead.appendChild(listPicker(visibleLists.map(function(l) {
    return { id: l.sheetId, name: l.name + (l.status === 'Open' ? '' : ' (ปิดรับ)') };
  }), selectedSheetId || '', function(id) {
    var item = visibleLists.filter(function(l) { return l.sheetId === id; })[0]; if (!item) return;
    selectedSheetId = item.sheetId; selectedSheetName = item.name; currentProductsSheetId = item.sheetId;
    setTopbar('สินค้า', 'จาก: ' + item.name); renderProductsPanel();
  }, 'รายการสั่งซื้อ', '— เลือกรายการสั่งซื้อ —'));
  pickerCard.appendChild(pickHead); wrap.appendChild(pickerCard);

  var prodHolder = document.createElement('div'); prodHolder.id = 'productsTable';
  if (!selectedSheetId) prodHolder.appendChild(div('state-empty', uiIcon('pin') + ' เลือกรายการด้านบนเพื่อดูสินค้า'));
  else prodHolder.appendChild(makeSpinner());
  
  wrap.appendChild(prodHolder); el('content').innerHTML = ''; el('content').appendChild(wrap);
  if (selectedSheetId) { currentProductsSheetId = selectedSheetId; loadProducts(selectedSheetId); }
}

function loadProducts(sheetId) {
  var holder = el('productsTable'); if (!holder) return;
  holder.innerHTML = ''; holder.appendChild(makeSpinner());
  google.script.run.withSuccessHandler(function(r) {
    try {
      var res = JSON.parse(r);
      if (res.status !== 'Success') { holder.innerHTML = ''; holder.appendChild(div('state-empty', uiIcon('warn') + ' ' + escapeHtml(res.message))); return; }
      
      currentProductsCache = res.products; 
      renderProductsTable(currentProductsCache, sheetId, holder);
    } catch(e) { holder.innerHTML = ''; holder.appendChild(div('state-empty', 'เกิดข้อผิดพลาด')); }
  }).adminGetProducts(sheetId);
}

function setProductView(mode) {
  if (productViewMode === mode) return;
  productViewMode = mode;
  var holder = el('productsTable');
  if (holder && currentProductsCache.length > 0) {
    renderProductsTable(currentProductsCache, currentProductsSheetId, holder);
  }
}

var _prodSelected = {}; // rowIndex -> true (products panel multi-select)

function renderProductsTable(products, sheetId, holder) {
  currentProductsSheetId = sheetId;
  _changedStockRows = {};
  _prodSelected = {};
  holder.innerHTML = '';

  products = products.slice().sort(function(a, b) {
    if (a.status === 'Open' && b.status !== 'Open') return -1;
    if (a.status !== 'Open' && b.status === 'Open') return 1;
    return 0;
  });

  if (!products || !products.length) {
    var empty = div('state-empty', uiIcon('inbox') + ' ยังไม่มีสินค้าค่ะ');
    var addBtn = makeBtn('btn btn-primary', uiIcon('box') + ' นำเข้าจากคลัง', function() { switchPanel('stock'); });
    addBtn.style.marginTop = '12px'; empty.appendChild(addBtn); holder.appendChild(empty); return;
  }

  var card = div('section-card');
  var hdr = div('section-card-header');
  
  // Build the Header with Toggle Buttons
  var svgGrid = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>';
  var svgList = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>';
  hdr.appendChild(div('section-card-title', uiIcon('bag') + ' สินค้าทั้งหมด (' + products.length + ' รายการ)'));
  var hdrRight = document.createElement('div'); hdrRight.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;';
  var vsw = div('view-switcher'); vsw.style.marginRight = '4px';
  var gBtn = makeBtn('view-btn' + (productViewMode === 'grid' ? ' active' : ''), svgGrid, function() { setProductView('grid'); }); gBtn.title = 'มุมมองกริด';
  var lBtn = makeBtn('view-btn' + (productViewMode === 'list' ? ' active' : ''), svgList, function() { setProductView('list'); }); lBtn.title = 'มุมมองรายการ';
  vsw.appendChild(gBtn); vsw.appendChild(lBtn); hdrRight.appendChild(vsw);
  var pSw = div('search-row prod-search'); pSw.innerHTML = SVG_SEARCH;
  var pSi = document.createElement('input'); pSi.placeholder = 'ค้นหาสินค้า / แท็ก'; pSi.setAttribute('aria-label', 'ค้นหาสินค้าหรือแท็ก');
  pSi.oninput = function() { filterProdRows(this.value); };
  pSw.appendChild(pSi); hdrRight.appendChild(pSw);
  // Products enter a list only from the warehouse (one place to add things)
  hdrRight.appendChild(makeBtn('btn btn-primary btn-sm', uiIcon('box') + ' นำเข้าจากคลัง', function() { switchPanel('stock'); }));
  hdrRight.appendChild(makeBtn('btn btn-danger btn-sm', '&#x21A9; คืนคลัง/ล้างรายการ', function() { confirmClearList(sheetId); }));
  hdr.appendChild(hdrRight);
  card.appendChild(hdr);

  var contentContainer = document.createElement('div');

  // --- RENDER BASED ON VIEW MODE ---
  if (productViewMode === 'list') {
    // 1. LIST VIEW (Original Table)
    var scrollWrap = document.createElement('div'); scrollWrap.style.overflowX = 'auto';
    var tbl = document.createElement('table'); tbl.className = 'data-table'; tbl.id = 'prodTable';
    tbl.innerHTML = '<thead><tr><th style="width:34px;"></th><th>สินค้า</th><th>ราคาเต็ม</th><th>มัดจำ</th><th>สต็อก</th><th>สถานะ</th><th></th></tr></thead>';
    var tbody = document.createElement('tbody');

    for (var i = 0; i < products.length; i++) {
      var p = products[i];
      var isOpen = p.status === 'Open';
      var remVal = (p.remaining === null || p.remaining === undefined) ? '' : p.remaining;
      var tr = document.createElement('tr');

      var tdSel = document.createElement('td');
      var selChk = document.createElement('input');
      selChk.type = 'checkbox'; selChk.className = 'prod-sel';
      selChk.setAttribute('data-row', p.rowIndex);
      selChk.setAttribute('aria-label', 'เลือก ' + p.name);
      tdSel.appendChild(selChk); tr.appendChild(tdSel);

      var tdName = document.createElement('td');
      var nameDiv = document.createElement('div'); nameDiv.style.cssText = 'font-weight:600;font-size:0.85rem;'; nameDiv.textContent = p.name; tdName.appendChild(nameDiv);
      if (p.options) { var optDiv = document.createElement('div'); optDiv.style.cssText = 'font-size:0.72rem;color:var(--text-3);'; optDiv.textContent = 'ตัวเลือก: ' + p.options; tdName.appendChild(optDiv); }
      var pTags = withSaleTag(tagMinis(itemTags(prodTagText(p), sheetId)), p); if (pTags) tdName.appendChild(pTags);
      tr.appendChild(tdName);
      tr.setAttribute('data-search', prodSearchText(p, sheetId));

      var tdP = document.createElement('td'); tdP.className = 'num'; fillPrice(tdP, p, fmt); tr.appendChild(tdP);
      var tdD = document.createElement('td'); tdD.className = 'num'; tdD.textContent = fmt(p.deposit); tr.appendChild(tdD);

      var tdS = document.createElement('td'); tdS.className = 'num';
      var inp = document.createElement('input'); inp.type = 'number'; inp.min = '0'; inp.className = 'stock-input';
      inp.id = 'stock-' + p.rowIndex; inp.value = remVal; inp.placeholder = '∞';
      inp.setAttribute('data-row', p.rowIndex); inp.setAttribute('data-shid', sheetId);
      tdS.appendChild(inp); tr.appendChild(tdS);

      var tdTog = document.createElement('td');
      var tw = div('toggle-wrap'); tw.style.gap = '6px';
      var tLabel = document.createElement('label'); tLabel.className = 'toggle';
      var chk = document.createElement('input'); chk.type = 'checkbox'; chk.className = 'prod-tog';
      chk.setAttribute('data-row', p.rowIndex); chk.setAttribute('data-shid', sheetId); if (isOpen) chk.checked = true;
      var slider = document.createElement('span'); slider.className = 'toggle-slider';
      tLabel.appendChild(chk); tLabel.appendChild(slider);
      var togLbl = document.createElement('span'); togLbl.className = 'prod-tog-lbl'; togLbl.style.fontSize = '0.72rem'; togLbl.textContent = isOpen ? 'เปิด' : 'ปิด';
      tw.appendChild(tLabel); tw.appendChild(togLbl); tdTog.appendChild(tw); tr.appendChild(tdTog);

      var tdActions = document.createElement('td');
      var actWrap = document.createElement('div'); actWrap.style.cssText = 'display:flex;gap:5px;';
      var editBtn = makeBtn('btn-icon prod-edit', SVG_EDIT);
      editBtn.title = 'แก้ไข'; editBtn.setAttribute('data-row', p.rowIndex);
      if (prodReturnablePieces(p) > 0) {
        var retBtn = makeBtn('btn-icon prod-return', '&#x21A9;');
        retBtn.title = 'คืนสต็อกเข้าคลัง'; retBtn.setAttribute('data-row', p.rowIndex); retBtn.setAttribute('data-name', p.name);
        actWrap.appendChild(retBtn);
      }
      var delBtn = makeBtn('btn-icon prod-del', SVG_TRASH);
      delBtn.title = 'ลบ'; delBtn.style.cssText = 'color:var(--error);border-color:var(--error);';
      delBtn.setAttribute('data-row', p.rowIndex); delBtn.setAttribute('data-name', p.name);
      actWrap.appendChild(discountBtn(p)); actWrap.appendChild(editBtn); actWrap.appendChild(delBtn);
      tdActions.appendChild(actWrap); tr.appendChild(tdActions);
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody); scrollWrap.appendChild(tbl); contentContainer.appendChild(scrollWrap);
    
  } else {
    // 2. GRID VIEW — compact row card:
    //   ☐ [img] name ………………………… [toggle]
    //           ฿120 · มัดจำ ฿30
    //           [ − ][ 57 ][ + ]          [ ✎ ]
    // Delete / return-to-warehouse live in the edit modal (no mis-taps).
    var grid = div('prod-grid');
    for (var j = 0; j < products.length; j++) {
      var pGrid = products[j];
      var remGridVal = (pGrid.remaining === null || pGrid.remaining === undefined) ? '' : pGrid.remaining;
      var pCard = div('pcard' + (pGrid.status === 'Open' ? '' : ' closed'));
      pCard.setAttribute('data-search', prodSearchText(pGrid, sheetId));

      var pSel = document.createElement('input');
      pSel.type = 'checkbox'; pSel.className = 'prod-sel pcard-sel';
      pSel.setAttribute('data-row', pGrid.rowIndex);
      pSel.setAttribute('aria-label', 'เลือก ' + pGrid.name);
      pCard.appendChild(pSel);

      var pIW = div('pcard-img');
      if (pGrid.image) { var pImg = document.createElement('img'); pImg.src = cdnThumb(pGrid.image, 480); pImg.alt = ''; pImg.loading = 'lazy'; pImg.onerror = function() { this.src = PLACEHOLDER; }; pIW.appendChild(pImg); }
      else { pIW.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>'; }
      pCard.appendChild(pIW);

      var pMain = div('pcard-main');
      var pTop = div('pcard-top');
      var pTt = div('pcard-name'); pTt.textContent = pGrid.name; pTt.title = pGrid.name; pTop.appendChild(pTt);
      var pTL = document.createElement('label'); pTL.className = 'toggle'; pTL.title = 'เปิด/ปิดขาย';
      var pCk = document.createElement('input'); pCk.type = 'checkbox'; pCk.className = 'prod-tog';
      pCk.setAttribute('aria-label', 'เปิดขาย ' + pGrid.name);
      pCk.setAttribute('data-row', pGrid.rowIndex); pCk.setAttribute('data-shid', sheetId); if (pGrid.status === 'Open') pCk.checked = true;
      var pSld = document.createElement('span'); pSld.className = 'toggle-slider';
      pTL.appendChild(pCk); pTL.appendChild(pSld); pTop.appendChild(pTL);
      pMain.appendChild(pTop);

      var pMeta = div('pcard-meta'); fillPrice(pMeta, pGrid, baht);
      if (Number(pGrid.deposit) > 0) pMeta.appendChild(document.createTextNode(' · มัดจำ ' + baht(pGrid.deposit)));
      if (pGrid.options) { var pOpt = document.createElement('span'); pOpt.className = 'pcard-opts'; pOpt.textContent = ' · ' + String(pGrid.options).split(',').length + ' ตัวเลือก'; pOpt.title = pGrid.options; pMeta.appendChild(pOpt); }
      pMain.appendChild(pMeta);
      var gTags = withSaleTag(tagMinis(itemTags(prodTagText(pGrid), sheetId)), pGrid); if (gTags) pMain.appendChild(gTags);

      var pBot = div('pcard-bottom');
      var pStep = div('pcard-stepper');
      var pMinus = makeBtn('pstep', '&#x2212;'); pMinus.type = 'button'; pMinus.setAttribute('data-d', '-1'); pMinus.setAttribute('aria-label', 'ลดสต็อก');
      var pSI = document.createElement('input'); pSI.type = 'number'; pSI.min = '0'; pSI.inputMode = 'numeric'; pSI.className = 'stock-input';
      pSI.id = 'stock-' + pGrid.rowIndex; pSI.value = remGridVal; pSI.placeholder = '∞';
      pSI.setAttribute('aria-label', 'สต็อก ' + pGrid.name);
      pSI.setAttribute('data-row', pGrid.rowIndex); pSI.setAttribute('data-shid', sheetId);
      var pPlus = makeBtn('pstep', '+'); pPlus.type = 'button'; pPlus.setAttribute('data-d', '1'); pPlus.setAttribute('aria-label', 'เพิ่มสต็อก');
      pStep.appendChild(pMinus); pStep.appendChild(pSI); pStep.appendChild(pPlus);
      pBot.appendChild(pStep);
      var pEB = makeBtn('btn-icon prod-edit', SVG_EDIT); pEB.title = 'แก้ไข'; pEB.setAttribute('aria-label', 'แก้ไข ' + pGrid.name); pEB.setAttribute('data-row', pGrid.rowIndex);
      pBot.appendChild(discountBtn(pGrid));
      pBot.appendChild(pEB);
      pMain.appendChild(pBot);

      pCard.appendChild(pMain);
      grid.appendChild(pCard);
    }
    contentContainer.appendChild(grid);
  }

  card.appendChild(contentContainer);

  // Order here = order customers see in the shop
  enableReorder(contentContainer.querySelectorAll('#prodTable tbody tr, .prod-grid > .pcard'),
    products.map(function(p) { return p.rowIndex; }), function(order) {
      contentContainer.classList.add('busy');
      apiCall('adminReorderProducts', sheetId, order).then(function(res) {
        contentContainer.classList.remove('busy');
        if (res.status !== 'Success') { toast(res.message || 'จัดลำดับไม่สำเร็จ', 'error'); return; }
        toast('บันทึกลำดับแล้ว', 'success'); loadProducts(sheetId);
      });
    });

  // ── Sticky save bar ──
  var saveBar = document.createElement('div');
  saveBar.className = 'sticky-save-bar';
  var saveCountEl = document.createElement('span');
  saveCountEl.className = 'save-count';
  saveCountEl.id = 'stockSaveCount';
  saveCountEl.textContent = 'ยังไม่มีการเปลี่ยนแปลง';
  var saveAllBtnBar = makeBtn('btn btn-success', '&#x2713; บันทึกสต็อก', saveAllStock);
  saveAllBtnBar.id = 'saveAllBtnBar';
  saveBar.appendChild(saveCountEl);
  saveBar.appendChild(saveAllBtnBar);

  // ── Bulk-selection bar (appears when products are checked) ──
  var bulkBar = document.createElement('div');
  bulkBar.className = 'sticky-save-bar'; bulkBar.id = 'prodBulkBar';
  bulkBar.style.display = 'none';
  bulkBar.style.borderRadius = '0';
  var bulkCount = document.createElement('span');
  bulkCount.className = 'save-count has-changes'; bulkCount.id = 'prodBulkCount';
  var bulkBtns = document.createElement('div');
  bulkBtns.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
  bulkBtns.appendChild(makeBtn('btn btn-ghost btn-sm', 'เลือกทั้งหมด', function() { setAllProdSelection(true); }));
  bulkBtns.appendChild(makeBtn('btn btn-ghost btn-sm', 'ล้างที่เลือก', function() { setAllProdSelection(false); }));
  bulkBtns.appendChild(makeBtn('btn btn-primary btn-sm', '&#x21A9; คืนคลังที่เลือก', function() { confirmBulkReturn(sheetId); }));
  bulkBtns.appendChild(makeBtn('btn btn-primary btn-sm', uiIcon('box') + ' ย้ายไปคลัง', function() { openMoveToStock(); }));
  bulkBtns.appendChild(makeBtn('btn btn-danger btn-sm', uiIcon('trash') + ' ลบที่เลือก', function() { confirmBulkDelete(sheetId); }));
  bulkBar.appendChild(bulkCount);
  bulkBar.appendChild(bulkBtns);

  // One sticky container so the two bars stack instead of overlapping
  var stickyWrap = document.createElement('div');
  stickyWrap.style.cssText = 'position:sticky;bottom:0;z-index:100;';
  stickyWrap.appendChild(bulkBar);
  stickyWrap.appendChild(saveBar);
  card.appendChild(stickyWrap);

  holder.appendChild(card);

  // --- EVENT DELEGATION FOR BOTH VIEWS ---
  contentContainer.onchange = function(e) {
    if (e.target.classList.contains('prod-sel')) {
      _prodSelected[parseInt(e.target.getAttribute('data-row'), 10)] = e.target.checked;
      refreshProdBulkBar();
      return;
    }
    var tog = e.target.closest('.prod-tog'); if (!tog) return;
    var row = parseInt(tog.getAttribute('data-row'), 10);
    var sid = tog.getAttribute('data-shid');

    // Attempt to find the label if it's in list view
    var toggleWrap = tog.closest('.toggle-wrap');
    var lbl2 = toggleWrap ? toggleWrap.querySelector('.prod-tog-lbl') : null;

    toggleProductStatus(tog, row, sid, lbl2);

    // Update cache silently to persist state when switching views
    for(var c=0; c<currentProductsCache.length; c++) {
      if(currentProductsCache[c].rowIndex === row) {
        currentProductsCache[c].status = tog.checked ? 'Open' : 'Closed';
        break;
      }
    }
  };

  // Sync stock inputs + track changes
  contentContainer.addEventListener('input', function(e) {
    if(e.target.classList.contains('stock-input')) {
      var row = parseInt(e.target.getAttribute('data-row'), 10);
      for(var c=0; c<currentProductsCache.length; c++) {
        if(currentProductsCache[c].rowIndex === row) {
          currentProductsCache[c].remaining = e.target.value === '' ? null : Number(e.target.value);
          break;
        }
      }
      // Mark changed
      e.target.classList.add('changed');
      _changedStockRows[row] = true;
      var n = Object.keys(_changedStockRows).length;
      var lbl = document.getElementById('stockSaveCount');
      if (lbl) { lbl.textContent = 'แก้ไข ' + n + ' รายการ'; lbl.className = 'save-count has-changes'; }
    }
  });

  contentContainer.onclick = function(e) {
    // ± on a card: nudge the stock box; the 'input' event marks it for "บันทึกสต็อก"
    var st = e.target.closest('.pstep');
    if (st) {
      var si = st.parentElement.querySelector('.stock-input');
      // ∞ (blank) stays unlimited — a stray "−" must never turn it into 0 (sold out).
      // Type a number to put a limit on it.
      if (si.value === '') { toast('สินค้านี้ไม่จำกัดจำนวน (∞) — พิมพ์ตัวเลขเพื่อกำหนดสต็อก', 'success'); si.focus(); return; }
      var nv = Math.max(0, (Number(si.value) || 0) + Number(st.getAttribute('data-d')));
      if (String(nv) !== si.value) { si.value = nv; si.dispatchEvent(new Event('input', { bubbles: true })); }
      return;
    }
    var dsb = e.target.closest('.prod-disc');
    if (dsb) {
      openDiscountModal(sheetId, parseInt(dsb.getAttribute('data-row'), 10));
      return;
    }
    var eb = e.target.closest('.prod-edit');
    if (eb) {
      openEditProductModal(parseInt(eb.getAttribute('data-row'), 10));
      return;
    }
    var rb2 = e.target.closest('.prod-return');
    if (rb2) {
      confirmReturnStock(sheetId, parseInt(rb2.getAttribute('data-row'), 10), rb2.getAttribute('data-name'));
      return;
    }
    var db = e.target.closest('.prod-del');
    if (db) {
      var row = parseInt(db.getAttribute('data-row'), 10);
      var name = db.getAttribute('data-name');
      confirmDeleteProduct(sheetId, row, name);
    }
  };
}

// Reverse of "push": send a linked product's unsold stock back to the
// warehouse (list stock -> 0, warehouse += N)
// How many pieces a product can give back to the warehouse right now.
// Option products count their per-option stock, so a product whose total
// shows 0 can still be returned if its options hold stock.
function prodReturnablePieces(p) {
  if (!p || !p.sourceStockItemId) return 0;
  var det = p.optionDetails || [];
  if (det.length) {
    var s = 0;
    det.forEach(function(o) { var q = Number(o.remaining); if (q > 0) s += q; });
    return s;
  }
  return (p.remaining !== null && p.remaining !== undefined && Number(p.remaining) > 0) ? Number(p.remaining) : 0;
}

function confirmReturnStock(sheetId, rowIndex, name) {
  var prod = currentProductsCache.find(function(p) { return p.rowIndex === rowIndex; });
  var qty = prodReturnablePieces(prod);
  el('modalBody').innerHTML = '';
  var wrap = document.createElement('div'); wrap.style.cssText = 'text-align:center;padding:8px 0;';
  wrap.innerHTML = '<div style="font-size:2.5rem;margin-bottom:12px;">&#x21A9;</div>' +
    '<div style="font-weight:700;font-size:0.95rem;margin-bottom:8px;">คืนสต็อกเข้าคลัง?</div>' +
    '<div style="font-size:0.85rem;color:var(--text-2);">คืน <strong>' + escapeHtml(name) + '</strong> จำนวน <strong>' + qty + ' ชิ้น</strong> กลับเข้าคลังสินค้า</div>' +
    '<div style="font-size:0.78rem;color:var(--text-3);margin-top:6px;">สต็อกในรายการนี้จะเป็น 0 (สั่งซื้อไม่ได้จนกว่าจะนำเข้าใหม่)</div>';
  el('modalBody').appendChild(wrap);

  openModal('&#x21A9; คืนสต็อกเข้าคลัง', '', function() {
    var saveBtn = el('modalSave'); saveBtn.disabled = true; saveBtn.textContent = 'กำลังคืน...';
    google.script.run.withSuccessHandler(function(r) {
      saveBtn.disabled = false;
      try {
        var res = JSON.parse(r);
        if (res.status === 'Success') {
          closeModal();
          toast('คืนสต็อกเข้าคลังแล้ว ' + res.returned + ' ชิ้น', 'success');
          loadProducts(sheetId);
        } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
      } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
    }).withFailureHandler(function() {
      saveBtn.disabled = false;
      toast('คืนสต็อกไม่สำเร็จ', 'error');
    }).adminReturnProductStock(sheetId, rowIndex);
  }, 'คืนสต็อก');
  el('modal').classList.add('open');
}

function saveAllStock() {
  // Only send rows the user actually edited, in a single batched request
  var changedInputs = document.querySelectorAll('.stock-input.changed');
  if (!changedInputs.length) { toast('ยังไม่มีการเปลี่ยนแปลงสต็อก', 'success'); return; }

  var saveBtn = document.getElementById('saveAllBtnBar');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'กำลังบันทึก...'; }

  var sid = changedInputs[0].getAttribute('data-shid');
  var changes = [];
  for (var i = 0; i < changedInputs.length; i++) {
    changes.push({
      rowIndex: parseInt(changedInputs[i].getAttribute('data-row'), 10),
      remaining: changedInputs[i].value === '' ? '' : changedInputs[i].value
    });
  }

  function restoreBtn() {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.innerHTML = '&#x2713; บันทึกสต็อก'; }
  }

  google.script.run.withSuccessHandler(function(r) {
    restoreBtn();
    try {
      var res = JSON.parse(r);
      if (res.status === 'Success') {
        toast('บันทึกสต็อกเรียบร้อย (' + res.saved + ' รายการ)', 'success');
        _changedStockRows = {};
        document.querySelectorAll('.stock-input.changed').forEach(function(el) { el.classList.remove('changed'); });
        var lbl = document.getElementById('stockSaveCount');
        if (lbl) { lbl.textContent = 'บันทึกแล้ว ✓'; lbl.className = 'save-count'; }
      } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
    } catch(e2) { toast('เกิดข้อผิดพลาด', 'error'); }
  }).withFailureHandler(function() {
    restoreBtn();
    toast('บันทึกสต็อกไม่สำเร็จ', 'error');
  }).adminUpdateStockBulk(sid, changes);
}

function toggleProductStatus(checkbox, rowIndex, shid, lbl) {
  google.script.run.withSuccessHandler(function(r) {
    try {
      var res = JSON.parse(r);
      if (res.status === 'Success') {
        var isOpen = res.newStatus === 'Open';
        if (lbl) lbl.textContent = isOpen ? 'เปิด' : 'ปิด';
        toast(isOpen ? 'เปิดสินค้าแล้ว' : 'ปิดสินค้าแล้ว', 'success');
      } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); checkbox.checked = !checkbox.checked; }
    } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); checkbox.checked = !checkbox.checked; }
  }).adminToggleProductStatus(shid, rowIndex);
}

function confirmDeleteProduct(sheetId, rowIndex, name) {
  el('modalBody').innerHTML = '';
  var wrap = document.createElement('div'); wrap.style.cssText = 'text-align:center;padding:8px 0;';
  var icon = document.createElement('div'); icon.style.cssText = 'font-size:2.5rem;margin-bottom:12px;'; icon.innerHTML = uiIcon('warn');
  var t = document.createElement('div'); t.style.cssText = 'font-weight:700;font-size:0.95rem;margin-bottom:8px;'; t.textContent = 'ยืนยันการลบ?';
  var m = document.createElement('div'); m.style.cssText = 'font-size:0.85rem;color:var(--text-2);';
  m.innerHTML = 'ลบ <strong>' + escapeHtml(name) + '</strong> ออกจากรายการสินค้า';
  wrap.appendChild(icon); wrap.appendChild(t); wrap.appendChild(m); el('modalBody').appendChild(wrap);
  openModal(uiIcon('trash') + ' ลบสินค้า', '', function() {
    var saveBtn = el('modalSave'); saveBtn.disabled = true; saveBtn.textContent = 'กำลังลบ...';
    google.script.run.withSuccessHandler(function(r) {
      saveBtn.disabled = false;
      try {
        var res = JSON.parse(r);
        if (res.status === 'Success') { closeModal(); toast('ลบสินค้าแล้ว', 'success'); loadProducts(sheetId); }
        else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
      } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
    }).adminDeleteProduct(sheetId, rowIndex);
  }, 'ลบ');
  el('modalSave').className = 'btn btn-danger';
  el('modal').classList.add('open');
}

// 📦 ย้ายไปคลัง: preorder products (e.g. imported from a sheet) that arrived and
// are now kept in the warehouse. Opens the "add many" stock form filled with
// their name, photo, prices and options; the real barcodes are scanned there
// and the stock counted, and options can be merged by dragging one row onto another.
function openMoveToStock() {
  var rows = getSelectedProdRows();
  var picked = rows.map(function(r) { return currentProductsCache.find(function(c) { return c.rowIndex === r; }); }).filter(Boolean);
  if (!picked.length) { toast('ยังไม่ได้เลือกสินค้า', 'error'); return; }
  // Already made from a stock item: its stock lives there (use ↩ คืนคลัง instead)
  var linked = picked.filter(function(p) { return p.sourceStockItemId; });
  var todo = picked.filter(function(p) { return !p.sourceStockItemId; });
  if (!todo.length) { toast('สินค้าที่เลือกเชื่อมกับคลังอยู่แล้ว — ใช้ "↩ คืนคลังที่เลือก" แทน', 'error'); return; }
  if (linked.length) toast('ข้าม ' + linked.length + ' สินค้าที่เชื่อมกับคลังอยู่แล้ว', 'error');
  openBulkStockModal(todo.map(function(p) {
    return {
      name: p.name, image: /^https?:\/\//.test(p.image || '') ? p.image : '',
      price: p.price || '', deposit: p.deposit || '', yuan: p.yuan || '',
      opts: (p.optionDetails && p.optionDetails.length ? p.optionDetails
        : String(p.options || '').split(',').map(function(s) { return { name: s.split(':')[0].trim() }; }).filter(function(o) { return o.name; }))
        .map(function(o) { return { name: o.name, image: /^https?:\/\//.test(o.image || '') ? o.image : '' }; })
    };
  }));
}

// ── Products multi-select (bulk return / delete / clear list) ──
function getSelectedProdRows() {
  return Object.keys(_prodSelected).filter(function(k) { return _prodSelected[k]; })
    .map(function(k) { return parseInt(k, 10); });
}

function setAllProdSelection(on) {
  document.querySelectorAll('.prod-sel').forEach(function(cb) {
    cb.checked = on;
    _prodSelected[parseInt(cb.getAttribute('data-row'), 10)] = on;
  });
  refreshProdBulkBar();
}

function refreshProdBulkBar() {
  var bar = document.getElementById('prodBulkBar');
  if (!bar) return;
  var n = getSelectedProdRows().length;
  bar.style.display = n ? 'flex' : 'none';
  var lbl = document.getElementById('prodBulkCount');
  if (lbl) lbl.textContent = 'เลือกแล้ว ' + n + ' รายการ';
}

function confirmBulkReturn(sheetId) {
  var rows = getSelectedProdRows();
  if (!rows.length) { toast('ยังไม่ได้เลือกสินค้า', 'error'); return; }
  var eligible = 0, pieces = 0;
  rows.forEach(function(row) {
    var p = currentProductsCache.find(function(c) { return c.rowIndex === row; });
    var q = prodReturnablePieces(p);
    if (q > 0) { eligible++; pieces += q; }
  });
  el('modalBody').innerHTML = '';
  var wrap = document.createElement('div'); wrap.style.cssText = 'text-align:center;padding:8px 0;';
  wrap.innerHTML = '<div style="font-size:2.5rem;margin-bottom:12px;">&#x21A9;</div>' +
    '<div style="font-weight:700;font-size:0.95rem;margin-bottom:8px;">คืนสต็อกเข้าคลัง ' + rows.length + ' สินค้า?</div>' +
    (eligible
      ? '<div style="font-size:0.85rem;color:var(--text-2);">จะคืนได้ <strong>' + eligible + ' สินค้า</strong> รวม <strong>' + pieces + ' ชิ้น</strong> (เฉพาะสินค้าที่เชื่อมกับคลังและมีสต็อกเหลือ)</div>'
      : '<div style="font-size:0.85rem;color:var(--danger);">สินค้าที่เลือกไม่มีรายการที่คืนได้ (ต้องเชื่อมกับคลังและมีสต็อกเหลือ)</div>') +
    '<div style="font-size:0.78rem;color:var(--text-3);margin-top:6px;">สต็อกในรายการนี้จะเป็น 0 (สั่งซื้อไม่ได้จนกว่าจะนำเข้าใหม่)</div>';
  el('modalBody').appendChild(wrap);
  openModal('&#x21A9; คืนสต็อกเข้าคลัง', '', function() {
    var saveBtn = el('modalSave'); saveBtn.disabled = true; saveBtn.textContent = 'กำลังคืน...';
    google.script.run.withSuccessHandler(function(r) {
      saveBtn.disabled = false;
      try {
        var res = JSON.parse(r);
        if (res.status === 'Success') {
          closeModal();
          toast('คืนสต็อกเข้าคลังแล้ว ' + res.returned + ' ชิ้น (' + res.count + ' สินค้า)', 'success');
          loadProducts(sheetId);
        } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
      } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
    }).withFailureHandler(function() {
      saveBtn.disabled = false;
      toast('คืนสต็อกไม่สำเร็จ', 'error');
    }).adminReturnProductsBulk(sheetId, rows);
  }, 'คืนสต็อก');
  el('modal').classList.add('open');
}

function confirmBulkDelete(sheetId) {
  var rows = getSelectedProdRows();
  if (!rows.length) { toast('ยังไม่ได้เลือกสินค้า', 'error'); return; }
  el('modalBody').innerHTML = '';
  var wrap = document.createElement('div'); wrap.style.cssText = 'text-align:center;padding:8px 0;';
  wrap.innerHTML = '<div style="font-size:2.5rem;margin-bottom:12px;">' + uiIcon('warn') + '</div>' +
    '<div style="font-weight:700;font-size:0.95rem;margin-bottom:8px;">ลบสินค้าที่เลือก ' + rows.length + ' รายการ?</div>' +
    '<div style="font-size:0.85rem;color:var(--text-2);">สินค้าจะถูกลบออกจากรายการนี้ถาวร</div>' +
    '<div style="font-size:0.78rem;color:var(--danger);margin-top:6px;">สต็อกที่เหลือจะไม่ถูกคืนเข้าคลังอัตโนมัติ — ถ้าต้องการคืน ให้กด "คืนคลังที่เลือก" ก่อนลบ</div>';
  el('modalBody').appendChild(wrap);
  openModal(uiIcon('trash') + ' ลบสินค้าที่เลือก', '', function() {
    var saveBtn = el('modalSave'); saveBtn.disabled = true; saveBtn.textContent = 'กำลังลบ...';
    google.script.run.withSuccessHandler(function(r) {
      saveBtn.disabled = false;
      try {
        var res = JSON.parse(r);
        if (res.status === 'Success') {
          closeModal();
          toast('ลบสินค้าแล้ว ' + res.deleted + ' รายการ', 'success');
          loadProducts(sheetId);
        } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
      } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
    }).withFailureHandler(function() {
      saveBtn.disabled = false;
      toast('ลบสินค้าไม่สำเร็จ', 'error');
    }).adminDeleteProductsBulk(sheetId, rows);
  }, 'ลบ');
  el('modalSave').className = 'btn btn-danger';
  el('modal').classList.add('open');
}

function confirmClearList(sheetId) {
  var total = currentProductsCache.length;
  if (!total) { toast('ไม่มีสินค้าในรายการนี้', 'error'); return; }
  var eligible = 0, pieces = 0;
  currentProductsCache.forEach(function(p) {
    var q = prodReturnablePieces(p);
    if (q > 0) { eligible++; pieces += q; }
  });
  el('modalBody').innerHTML = '';
  var wrap = document.createElement('div'); wrap.style.cssText = 'padding:4px 0;';
  var summary = document.createElement('div');
  summary.style.cssText = 'text-align:center;font-size:0.85rem;color:var(--text-2);margin-bottom:14px;';
  summary.innerHTML = 'สินค้าทั้งหมด <strong>' + total + ' รายการ</strong>' +
    (eligible ? ' &bull; คืนคลังได้ <strong>' + pieces + ' ชิ้น</strong> (' + eligible + ' สินค้า)' : ' &bull; ไม่มีสินค้าที่คืนคลังได้');
  wrap.appendChild(summary);

  function choiceRow(value, checked, title, desc, danger) {
    var lb = document.createElement('label');
    lb.style.cssText = 'display:flex;gap:10px;align-items:flex-start;padding:12px;border:1.5px solid var(--border);border-radius:var(--radius-sm);cursor:pointer;margin-bottom:8px;';
    var rd = document.createElement('input');
    rd.type = 'radio'; rd.name = 'clearListMode'; rd.value = value; rd.checked = checked;
    rd.style.cssText = 'width:18px;height:18px;accent-color:var(--primary);margin-top:1px;flex-shrink:0;';
    var tx = document.createElement('div');
    tx.innerHTML = '<div style="font-weight:700;font-size:0.88rem;">' + title + '</div>' +
      '<div style="font-size:0.76rem;color:' + (danger ? 'var(--danger)' : 'var(--text-3)') + ';margin-top:3px;">' + desc + '</div>';
    lb.appendChild(rd); lb.appendChild(tx);
    return lb;
  }
  wrap.appendChild(choiceRow('return', true, '&#x21A9; คืนคลังอย่างเดียว',
    'คืนสต็อกที่เหลือกลับเข้าคลัง สินค้ายังอยู่ในรายการ (สต็อกเป็น 0 จนกว่าจะนำเข้าใหม่)', false));
  wrap.appendChild(choiceRow('clear', false, uiIcon('sweep') + ' คืนคลัง + ลบสินค้าทั้งหมด',
    'คืนสต็อกเข้าคลังแล้วลบสินค้าทุกตัวออกจากรายการ — ย้อนกลับไม่ได้ สินค้าที่ไม่ได้เชื่อมกับคลังจะหายไปพร้อมสต็อกที่เหลือ', true));
  el('modalBody').appendChild(wrap);

  function currentMode() {
    var r = el('modalBody').querySelector('input[name="clearListMode"]:checked');
    return r ? r.value : 'return';
  }
  function syncSaveBtn() {
    var isClear = currentMode() === 'clear';
    el('modalSave').className = isClear ? 'btn btn-danger' : 'btn btn-primary';
    el('modalSave').textContent = isClear ? 'ล้างทั้งหมด' : 'คืนคลัง';
  }
  wrap.addEventListener('change', syncSaveBtn);

  openModal('&#x21A9; คืนคลัง / ล้างรายการ', '', function() {
    var mode = currentMode();
    var saveBtn = el('modalSave'); saveBtn.disabled = true;
    saveBtn.textContent = mode === 'clear' ? 'กำลังล้าง...' : 'กำลังคืน...';
    var runner = google.script.run.withSuccessHandler(function(r) {
      saveBtn.disabled = false; syncSaveBtn();
      try {
        var res = JSON.parse(r);
        if (res.status === 'Success') {
          closeModal();
          if (mode === 'clear') toast('ลบสินค้า ' + res.deleted + ' รายการ คืนคลัง ' + res.returned + ' ชิ้น', 'success');
          else toast('คืนสต็อกเข้าคลังแล้ว ' + res.returned + ' ชิ้น (' + res.count + ' สินค้า)', 'success');
          loadProducts(sheetId);
        } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
      } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
    }).withFailureHandler(function() {
      saveBtn.disabled = false; syncSaveBtn();
      toast('ดำเนินการไม่สำเร็จ', 'error');
    });
    if (mode === 'clear') runner.adminClearListProducts(sheetId);
    else runner.adminReturnProductsBulk(sheetId, currentProductsCache.map(function(p) { return p.rowIndex; }));
  }, 'คืนคลัง');
  syncSaveBtn();
  el('modal').classList.add('open');
}

// ════════════════════════════════
// BILL SUMMARY MESSAGE — the chat message sent with a bill: the items, what's
// left to pay + the delivery fee, how to pay and the delivery rounds.
// Opened from the bills in "ถึงไทย / ส่งบิล".
// ════════════════════════════════
var TH_DAY = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
function isoDate(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function parseIsoDate(s) { var p = String(s || '').split('-'); return p.length === 3 ? new Date(+p[0], p[1] - 1, +p[2]) : null; }
function thDay(d) { return d ? TH_DAY[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1) : '-'; } // "พ. 5/11"
// First given weekday after a date; never the same day, since rounds go out after the goods arrive
function nextWeekday(from, day) { var d = new Date(from); d.setDate(d.getDate() + ((day - d.getDay() + 7) % 7 || 7)); return d; }

// Placeholders for the template in "⚙️ ตั้งค่าบิล"; each is filled from the bill and the chosen dates
var SUMMARY_KEYS = [
  ['{รายการ}', 'รายการสินค้า บรรทัดละชิ้น'],
  ['{ค่าส่ง}', 'ค่าส่งของบิล'],
  ['{ค้างชำระ}', 'ยอดค้างชำระสินค้า'],
  ['{ยอดโอน}', 'ค้างชำระ + ค่าส่ง'],
  ['{หยวน}', 'บรรทัดยอดหยวน (ว่างถ้าไม่มี)'],
  ['{วันของเข้า}', 'วันที่สินค้าเข้า เช่น ส. 31/10'],
  ['{รอบ1}', 'รอบส่งที่ 1 เช่น พ. 4/11'],
  ['{รอบ2}', 'รอบส่งที่ 2 เช่น ส. 7/11'],
  ['{ตัดรอบ}', 'วันก่อนรอบ 1 เช่น อ.'],
  ['{ช่องทางโอน}', 'บัญชีรับโอนจาก ⚙️ ตั้งค่าร้าน → การชำระเงิน']
];
// The accounts lines of the message, from ตั้งค่าร้าน → การชำระเงิน (today's lines while unchanged)
var PAY_LINES_DEFAULT = '•TrueMoney : 080-292-7553\n\n•กสิกรไทย : 094-8-44664-2\n\n•ชื่อบัญชี : ปิยธิดา ก.';
function payLines() {
  var p = window.KagaShop && KagaShop.payment, d = window.KagaShopRules && KagaShopRules.defaults('payment');
  if (!p || !d || ['truemoney', 'bank', 'accountNo', 'accountName'].every(function(k) { return p[k] === d[k]; })) return PAY_LINES_DEFAULT;
  var tm = p.truemoney.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');
  return [p.truemoney && '•TrueMoney : ' + tm, p.accountNo && '•' + p.bank + ' : ' + p.accountNo, p.accountName && '•ชื่อบัญชี : ' + p.accountName]
    .filter(Boolean).join('\n\n');
}
var SUMMARY_DEFAULT =
  'สวัสดีครับ~ 💌 รายการที่ตัวเองสั่งไว้กำลังเดินทางมาถึงไทยแล้วนะคะ! ด้านล่างนี้คือรายละเอียดรายการที่สั่งไว้ที่กำลังจะเข้าไทยค่ะ รบกวนเช็กชื่อและจำนวนสินค้าอีกทีนะคะ 😊\n\n' +
  '{รายการ}\n\n' +
  '📦 ค่าจัดส่ง + {ค่าส่ง} บาท\n\n' +
  'ยอดค้างชำระสินค้า {ค้างชำระ} + ค่าจัดส่ง {ค่าส่ง} บาท = {ยอดโอน}\n\n' +
  '💸 ยอดโอนทั้งหมด {ยอดโอน} ✅✅✅✅\n\n' +
  '{หยวน}\n\n' +
  '***หากพรีสินค้าที่พรีไว้แล้วต้องการรอส่งพร้อมกันรบกวนแจ้งได้เลยนะคะ\n\n' +
  '🌟 ช่องทางการโอน\n\n' +
  '{ช่องทางโอน}\n\n' +
  '***หากสแกนด้วยบัตรเครดิตรบกวน+2% นะคะ\n\n' +
  '🗓 รอบจัดส่ง\n' +
  'สินค้าเข้าไม่เกินวัน {วันของเข้า}\n\n' +
  'รอบจัดส่ง (วันหลังของเข้า)\n' +
  'ร้านจัดส่งแค่ สัปดาห์ละ 2 วัน เท่านั้นนะคับ~\n\n' +
  '•โอนก่อน {ตัดรอบ} 18:00 น. → ส่ง {รอบ1}\n' +
  '•โอนหลัง {ตัดรอบ} 18:00 น. เป็นต้นไป → ส่ง {รอบ2}\n\n' +
  'หากสินค้าไม่เข้าตามเวลาที่คาดการจะแจ้งเลื่อนรอบอีกครั้งค่า\n\n' +
  '⏰) ⸻\n\n' +
  '🧾 หลังโอนแล้วอย่าลืมแจ้ง\n' +
  '• สลิปโอนเงิน\n' +
  '• ชื่อ-ที่อยู่\n' +
  '• เบอร์โทรศัพท์\n\n' +
  'เพื่อให้น้อง ๆ ได้ออกเดินทางไปหาอย่างถูกต้องน้าา 💕 ขอบคุณมาก ๆ เลยนะคะที่มารับน้อง ๆ ไปอยู่ด้วย 🧸✨ 💖';
// Saved in app_settings 'bill': { template, fee } — fee = default delivery fee of new bills
var _billSet = { template: '', fee: null };
// New bills start at this fee unless ⚙️ ตั้งค่าบิล sets another; the admin edits it per bill
var DEFAULT_BILL_FEE = 40;
function billFee() { return _billSet.fee === null ? DEFAULT_BILL_FEE : _billSet.fee; }

// o: { items, fee, arrive, round1, round2 } — the dates are Date objects
function summaryMessage(o) {
  var full = 0, paid = 0, yuan = 0, lines = [];
  o.items.forEach(function(r, i) {
    full += Number(r.totalFull) || 0; paid += Number(r.total) || 0; yuan += Number(r.totalYuan) || 0;
    lines.push((i + 1) + '. ' + r.product + ' (' + (Number(r.fullPrice) || 0) + ' x ' + (Number(r.qty) || 1) + ')');
  });
  var rest = Math.max(0, full - paid), fee = Number(o.fee) || 0;
  var val = {
    '{รายการ}': lines.join('\n'), '{ค่าส่ง}': String(fee), '{ค้างชำระ}': fmt(rest), '{ยอดโอน}': fmt(rest + fee),
    '{หยวน}': yuan ? 'ยอดเงินหยวน ¥' + yuan : '', '{วันของเข้า}': thDay(o.arrive), '{รอบ1}': thDay(o.round1), '{รอบ2}': thDay(o.round2),
    // Transfers until 18:00 the day before round 1 make it into round 1
    '{ตัดรอบ}': o.round1 ? TH_DAY[(o.round1.getDay() + 6) % 7] : 'อ.',
    '{ช่องทางโอน}': payLines()
  };
  var t = _billSet.template || SUMMARY_DEFAULT;
  SUMMARY_KEYS.forEach(function(k) { t = t.split(k[0]).join(val[k[0]]); });
  return t.replace(/\n{3,}/g, '\n\n'); // an empty {หยวน} leaves no gap
}

function loadBillSettings() {
  return apiCall('adminGetSetting', 'bill').then(function(res) {
    var v = res.status === 'Success' ? res.value || {} : {};
    _billSet = { template: v.template || '', fee: v.fee === undefined || v.fee === '' ? null : v.fee };
    return res;
  });
}

// ⚙️ in "ถึงไทย / ส่งบิล": default delivery fee of new bills + the summary message template
function openBillSettings(after) {
  var body = el('modalBody'); body.innerHTML = '';
  var ff = div('modal-field');
  var fl = document.createElement('label'); fl.htmlFor = 'bsFee'; fl.textContent = 'ค่าส่งเริ่มต้นของบิลใหม่ (บาท)'; ff.appendChild(fl);
  var fee = document.createElement('input'); fee.id = 'bsFee'; fee.type = 'number'; fee.min = '0'; fee.step = '1'; fee.inputMode = 'decimal';
  fee.placeholder = 'ว่าง = ' + DEFAULT_BILL_FEE + ' บาท'; fee.value = _billSet.fee === null ? '' : _billSet.fee; ff.appendChild(fee);
  body.appendChild(ff);

  var tf = div('modal-field');
  var tl = document.createElement('label'); tl.htmlFor = 'bsTpl'; tl.textContent = 'ข้อความสรุปยอด'; tf.appendChild(tl);
  var keys = div('tpl-keys');
  keys.appendChild(div('slip-meta', 'แตะเพื่อแทรก — ระบบจะแทนด้วยข้อมูลของบิลตอนเปิดข้อความ'));
  var ta = document.createElement('textarea'); ta.id = 'bsTpl'; ta.className = 'summary-text';
  ta.value = _billSet.template || SUMMARY_DEFAULT;
  SUMMARY_KEYS.forEach(function(k) {
    var c = makeBtn('tpl-key', escapeHtml(k[0]), function() {
      var s = ta.selectionStart, e = ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + k[0] + ta.value.slice(e);
      ta.focus(); ta.selectionStart = ta.selectionEnd = s + k[0].length;
    });
    c.type = 'button'; c.title = k[1]; keys.appendChild(c);
  });
  tf.appendChild(keys); tf.appendChild(ta);
  var reset = makeBtn('btn btn-ghost btn-sm', 'คืนค่าข้อความเริ่มต้น', function() {
    askConfirm('แทนข้อความด้วยข้อความเริ่มต้น?', 'คืนค่า').then(function(ok) { if (ok) ta.value = SUMMARY_DEFAULT; });
  });
  reset.type = 'button'; tf.appendChild(reset);
  body.appendChild(tf);

  openModal(uiIcon('settings') + ' ตั้งค่าบิล', '', function() {
    var f = fee.value.trim() === '' ? null : Number(fee.value);
    if (f !== null && !(f >= 0 && f <= 100000)) { toast('ค่าส่งไม่ถูกต้อง', 'error'); return; }
    // Saving the default text unchanged keeps following future default changes
    var value = { template: ta.value.trim() === SUMMARY_DEFAULT.trim() ? '' : ta.value, fee: f };
    el('modalSave').disabled = true;
    apiCall('adminSaveSetting', 'bill', value).then(function(r) {
      el('modalSave').disabled = false;
      if (r.status !== 'Success') { toast(r.message || 'บันทึกไม่สำเร็จ', 'error'); return; }
      _billSet = value;
      closeModal(); toast('บันทึกการตั้งค่าบิลแล้ว', 'success');
      if (after) after();
    });
  }, 'บันทึก');
}

// Dates are remembered for the next bill: one shipment usually covers many customers
var _sumDates = null;
function openBillSummary(items, fee, who) {
  var body = el('modalBody'); body.innerHTML = '';
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var d = _sumDates || { arrive: isoDate(today), auto1: true, auto2: true };
  var grid = div('summary-form-grid');
  function field(label, val) {
    var w = div('modal-field');
    var l = document.createElement('label'); l.textContent = label; w.appendChild(l);
    var inp = document.createElement('input'); inp.type = 'date'; inp.value = val || ''; w.appendChild(inp);
    grid.appendChild(w);
    return inp;
  }
  var fArrive = field('วันที่สินค้าเข้า', d.arrive);
  var f1 = field('รอบส่งที่ 1 (พุธ)', d.round1);
  var f2 = field('รอบส่งที่ 2 (เสาร์)', d.round2);
  body.appendChild(grid);
  var ta = document.createElement('textarea'); ta.className = 'summary-text'; ta.readOnly = true;
  ta.setAttribute('aria-label', 'ข้อความสรุปยอด');
  body.appendChild(ta);
  var copy = makeBtn('btn btn-primary summary-copy', uiIcon('clipboard') + ' คัดลอกข้อความ', function() {
    var done = function() { toast('คัดลอกแล้ว!', 'success'); };
    if (navigator.clipboard) navigator.clipboard.writeText(ta.value).then(done, function() { ta.select(); document.execCommand('copy'); done(); });
    else { ta.select(); document.execCommand('copy'); done(); }
  });
  copy.type = 'button'; body.appendChild(copy);

  // Round 1 = the Wednesday after arrival, round 2 = the Saturday after round 1
  // (late transfers go in the later round); each follows along until edited by hand
  function autoRounds() {
    var a = parseIsoDate(fArrive.value);
    if (a && d.auto1) f1.value = isoDate(nextWeekday(a, 3));
    var r1 = parseIsoDate(f1.value);
    if (r1 && d.auto2) f2.value = isoDate(nextWeekday(r1, 6));
  }
  function update() {
    _sumDates = { arrive: fArrive.value, round1: f1.value, round2: f2.value, auto1: d.auto1, auto2: d.auto2 };
    ta.value = summaryMessage({ items: items, fee: fee, arrive: parseIsoDate(fArrive.value),
      round1: parseIsoDate(f1.value), round2: parseIsoDate(f2.value) });
  }
  if (!f1.value || !f2.value) autoRounds();
  fArrive.onchange = function() { autoRounds(); update(); };
  f1.onchange = function() { d.auto1 = false; autoRounds(); update(); };
  f2.onchange = function() { d.auto2 = false; update(); };
  update();
  openModal(uiIcon('message') + ' สรุปยอด · ' + escapeHtml(who), '', null);
}

// ════════════════════════════════
// CREATE ORDER LIST
// ════════════════════════════════
function openCreateOrderListModal() {
  el('modalBody').innerHTML = '';

  var mode = 'link';

  // Label row with pill toggle
  var urlLabelRow = document.createElement('div');
  urlLabelRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;';

  var urlLabel = document.createElement('label');
  urlLabel.textContent = 'URL Spreadsheet *';
  urlLabel.style.cssText = 'font-size:0.82rem;font-weight:600;color:var(--text-2);margin:0;';

  var pill = document.createElement('div');
  pill.style.cssText = 'display:inline-flex;align-items:center;background:var(--surface-2);border:1.5px solid var(--border);border-radius:999px;padding:2px;gap:2px;';

  function makePillBtn(label, val) {
    var b = document.createElement('button');
    b.textContent = label;
    b.setAttribute('data-val', val);
    b.style.cssText = 'border:none;border-radius:999px;padding:3px 11px;font-size:0.74rem;font-weight:600;font-family:var(--font);cursor:pointer;transition:background 0.15s,color 0.15s;';
    return b;
  }

  var btnLink   = makePillBtn('นำเข้าชีตเก่า', 'link');
  var btnCreate = makePillBtn('สร้างใหม่', 'create');
  pill.appendChild(btnLink);
  pill.appendChild(btnCreate);
  urlLabelRow.appendChild(urlLabel);
  urlLabelRow.appendChild(pill);

  var urlInput = document.createElement('input');
  urlInput.id = 'cUrl'; urlInput.type = 'text';
  urlInput.placeholder = 'https://docs.google.com/spreadsheets/d/...';
  urlInput.style.cssText = 'width:100%;box-sizing:border-box;';

  var nameInput = document.createElement('input');
  nameInput.id = 'cNewName'; nameInput.type = 'text';
  nameInput.placeholder = 'เช่น รอบพรีออเดอร์ มิ.ย. 2568';
  nameInput.style.cssText = 'width:100%;box-sizing:border-box;display:none;';

  var warn = document.createElement('div');
  warn.style.cssText = 'background:var(--warning-light);border:1.5px solid var(--warning);border-radius:var(--radius-sm);padding:8px 12px;font-size:0.76rem;color:#7A5000;margin-top:6px;';
  warn.innerHTML = uiIcon('warn') + ' ชีตต้องแชร์เป็น <strong>ทุกคนที่มีลิงก์ดูได้</strong> และมีแท็บชื่อ <strong>Products</strong> กับ <strong>Orders</strong> ชื่อรายการจะใช้ชื่อไฟล์ Spreadsheet โดยอัตโนมัติ';

  var info = document.createElement('div');
  info.style.cssText = 'background:var(--primary-light);border:1.5px solid var(--border-strong);border-radius:var(--radius-sm);padding:8px 12px;font-size:0.76rem;color:var(--primary-dark);margin-top:6px;display:none;';
  info.innerHTML = uiIcon('sparkles') + ' ระบบจะสร้างรายการว่างให้ทันที — เพิ่มสินค้าได้เลยหลังสร้าง แล้วค่อยเปิดรับออเดอร์เมื่อพร้อมค่ะ';

  var f1 = div('modal-field');
  f1.style.marginBottom = '0';
  f1.appendChild(urlLabelRow);
  f1.appendChild(urlInput);
  f1.appendChild(nameInput);
  f1.appendChild(warn);
  f1.appendChild(info);
  el('modalBody').appendChild(f1);

  var f2 = div('modal-field');
  var l2 = document.createElement('label'); l2.textContent = 'คำอธิบาย (ไม่บังคับ)';
  var i2 = document.createElement('input'); i2.id = 'cDesc'; i2.type = 'text';
  i2.placeholder = 'รายละเอียดสั้นๆ เช่น ปิดรับ 31 ธ.ค.';
  f2.appendChild(l2); f2.appendChild(i2);
  el('modalBody').appendChild(f2);

  // Image shown in BOTH modes
  el('modalBody').appendChild(makeImageField('cImage', '', 'รูปภาพปก'));

  var f3 = div('modal-field');
  var l3 = document.createElement('label'); l3.textContent = 'สถานะเริ่มต้น';
  var s3 = document.createElement('select'); s3.id = 'cStatus';
  // Default Closed: add products first, then open the list when it's ready
  var o1 = document.createElement('option'); o1.value = 'Closed'; o1.textContent = 'ปิดรับออเดอร์ (เปิดทีหลังเมื่อพร้อม)';
  var o2 = document.createElement('option'); o2.value = 'Open'; o2.textContent = 'เปิดรับออเดอร์ทันที';
  s3.appendChild(o1); s3.appendChild(o2);
  f3.appendChild(l3); f3.appendChild(s3);
  el('modalBody').appendChild(f3);

  function applyMode(m) {
    mode = m;
    var isCreate = m === 'create';

    btnLink.style.background   = isCreate ? 'transparent' : 'var(--primary)';
    btnLink.style.color        = isCreate ? 'var(--text-3)' : '#fff';
    btnCreate.style.background = isCreate ? 'var(--primary)' : 'transparent';
    btnCreate.style.color      = isCreate ? '#fff' : 'var(--text-3)';

    urlLabel.textContent = isCreate ? 'ชื่อรายการสั่งซื้อ *' : 'URL Spreadsheet *';
    urlInput.style.display  = isCreate ? 'none' : 'block';
    nameInput.style.display = isCreate ? 'block' : 'none';
    warn.style.display = isCreate ? 'none' : 'block';
    info.style.display = isCreate ? 'block' : 'none';
    s3.value = isCreate ? 'Open' : 'Closed';

    var saveBtn = el('modalSave');
    if (saveBtn) saveBtn.textContent = isCreate ? 'สร้างรายการ' : 'นำเข้าข้อมูล';
  }

  pill.onclick = function(e) {
    var btn = e.target.closest('button[data-val]');
    if (btn) applyMode(btn.getAttribute('data-val'));
  };

  applyMode('link');

  openModal('เพิ่มรายการสั่งซื้อ', '', function() {
    var saveBtn = el('modalSave');

    if (mode === 'create') {
      var name = el('cNewName').value.trim();
      if (!name) { toast('กรุณากรอกชื่อรายการ', 'error'); return; }
      saveBtn.disabled = true; saveBtn.textContent = 'กำลังสร้าง...';
      // FIX: run resolveImage first so uploaded/pasted image gets sent
      resolveImage('cImage', function(imgUrl) {
        google.script.run
          .withSuccessHandler(function(r) {
            saveBtn.disabled = false; saveBtn.textContent = 'สร้างรายการ';
            try {
              var res = JSON.parse(r);
              if (res.status === 'Success') {
                closeModal();
                toast('สร้าง "' + res.name + '" แล้ว! 🎉', 'success');
                loadAllLists(renderOrderLists);
              } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
            } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
          })
          .withFailureHandler(function(e) {
            saveBtn.disabled = false; saveBtn.textContent = 'สร้างรายการ';
            toast('เกิดข้อผิดพลาด: ' + (e && e.message || ''), 'error');
          })
          .adminCreateNewOrderList(name, el('cDesc').value.trim(), imgUrl || '', el('cStatus').value);
      });

    } else {
      var url = el('cUrl').value.trim();
      if (!url) { toast('กรุณากรอก URL Spreadsheet', 'error'); return; }
      if (url.indexOf('docs.google.com/spreadsheets') === -1) { toast('URL ไม่ถูกต้อง', 'error'); return; }
      saveBtn.disabled = true; saveBtn.textContent = 'กำลังนำเข้าข้อมูล...';
      resolveImage('cImage', function(imgUrl) {
        google.script.run
          .withSuccessHandler(function(r) {
            saveBtn.disabled = false; saveBtn.textContent = 'นำเข้าข้อมูล';
            try {
              var res = JSON.parse(r);
              if (res.status === 'Success') {
                closeModal();
                toast('นำเข้า "' + res.name + '" สำเร็จ: สินค้า ' + res.products + ' / ออเดอร์ ' + res.orders + ' รายการ', 'success');
                loadAllLists(renderOrderLists);
              } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
            } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
          })
          .withFailureHandler(function(e) {
            saveBtn.disabled = false; saveBtn.textContent = 'นำเข้าข้อมูล';
            toast('เกิดข้อผิดพลาด: ' + (e && e.message || ''), 'error');
          })
          .adminAddOrderList(url, el('cStatus').value, el('cDesc').value.trim(), imgUrl || '', 'Show');
      });
    }

  }, 'นำเข้าข้อมูล');
  el('modal').classList.add('open');
}

// ── Image pick box for the bulk add modal ──
// One tap opens an app chooser for camera, files, or an image URL. The native
// chooser is not reliable because Android may route it straight to Photos.
function makeBulkImgBox(pendingKey, existingUrl, onChange) {
  var wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:5px;flex-shrink:0;';

  var box = document.createElement('div');
  box.style.cssText = 'position:relative;width:64px;height:64px;border-radius:10px;border:1.5px solid var(--border);background:var(--surface-2);overflow:hidden;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:border-color 0.15s;';
  var svgHtml = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';
  box.innerHTML = svgHtml;
  var prev = document.createElement('img');
  prev.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:none;';
  // Re-renders (add option / add product) must not lose a picked image:
  // restore the preview from the pending upload buffer
  var shownUrl = existingUrl || pendingImg[pendingKey] || '';
  if (shownUrl) { prev.src = shownUrl; prev.style.display = 'block'; box.style.borderColor = 'var(--success)'; box.innerHTML = ''; }
  box.appendChild(prev);

  function applyFile(file) {
    if (!file) return;
    var rdr = new FileReader();
    rdr.onload = function(ev) {
      pendingImg[pendingKey] = ev.target.result;
      prev.src = ev.target.result; prev.style.display = 'block';
      box.style.borderColor = 'var(--success)';
      var s2 = box.querySelector('svg'); if (s2) s2.style.display = 'none';
      if (onChange) onChange('__pending__' + pendingKey);
    };
    rdr.readAsDataURL(file);
  }

  function applyUrl(url) {
    delete pendingImg[pendingKey];
    prev.src = url; prev.style.display = 'block';
    box.style.borderColor = 'var(--success)';
    var s2 = box.querySelector('svg'); if (s2) s2.style.display = 'none';
    if (onChange) onChange(url);
  }

  var fi = document.createElement('input'); fi.type = 'file'; fi.accept = 'image/*';
  fi.className = 'img-source-input';
  fi.onclick = function(e) { e.stopPropagation(); };
  fi.setAttribute('aria-label', 'เลือกรูป (กล้องหรือแกลเลอรี)');
  fi.onchange = function() { applyFile(this.files && this.files[0]); };
  box.appendChild(fi);
  wrap.appendChild(box);

  var cameraCapture = makeCameraCapture(function(file) { applyFile(file); });
  wrap.appendChild(cameraCapture.input);
  bindImageActionPicker(box, cameraCapture.input, fi, applyUrl);

  return { el: wrap, preview: prev };
}

// After "+ add product" in a bulk modal: bring the new card on screen and
// put the cursor in its name field so typing can start right away
function focusLastBulkCard(list) {
  var card = list.lastElementChild; if (!card) return;
  card.scrollIntoView({ block: 'center', behavior: 'smooth' });
  var name = card.querySelector('input[type=text]');
  if (name) name.focus({ preventScroll: true });
}

// ── Shared pieces for the edit forms (list product, warehouse product, variant) ──
// Same look as the bulk-add card. Each piece keeps the element ids the save
// handlers already read, so only the layout changes.
function fkInput(id, type, val, ph) {
  var i = document.createElement('input'); i.id = id; i.type = type || 'text'; i.className = 'bcard-input';
  if (type === 'number') { i.min = '0'; i.inputMode = 'decimal'; }
  if (val !== undefined && val !== null) i.value = val;
  if (ph) i.placeholder = ph;
  return i;
}
function fkField(label, control, forId) {
  var f = div('bcard-field');
  var l = document.createElement('label'); l.className = 'bcard-label'; l.textContent = label; if (forId) l.htmlFor = forId;
  f.appendChild(l); f.appendChild(control); return f;
}
// [photo] [name] — a picked file waits in pendingImg[imgId] (uploaded on save
// by resolveImage); a picked URL goes into the hidden #imgId
function fkPhotoName(imgId, imgUrl, nameId, nameVal, nameLabel) {
  var top = div('ep-top');
  var hidden = document.createElement('input'); hidden.type = 'hidden'; hidden.id = imgId; hidden.value = imgUrl || '';
  var box = makeBulkImgBox(imgId, imgUrl || '', function(v) { if (!/^__pending__/.test(v)) hidden.value = v; });
  box.el.classList.add('ep-img'); box.el.title = 'แตะเพื่อเปลี่ยนรูป';
  top.appendChild(box.el); top.appendChild(hidden);
  var n = fkInput(nameId, 'text', nameVal, nameLabel); n.classList.add('bcard-name');
  top.appendChild(fkField(nameLabel, n, nameId));
  return top;
}
// [−][ 57 ][+] — ∞ (blank) stays ∞: a stray "−" must never turn it into 0 (sold out)
function fkStock(id, val) {
  var wrap = div('pcard-stepper');
  var si = fkInput(id, 'number', val === null || val === undefined ? '' : val, '∞');
  si.classList.add('ep-stock'); si.inputMode = 'numeric';
  [-1, 0, 1].forEach(function(d) {
    if (!d) { wrap.appendChild(si); return; }
    var b = makeBtn('pstep', d > 0 ? '+' : '&#x2212;'); b.type = 'button'; b.setAttribute('aria-label', d > 0 ? 'เพิ่มสต็อก' : 'ลดสต็อก');
    b.onclick = function() {
      if (si.value === '') { toast('สินค้านี้ไม่จำกัดจำนวน (∞) — พิมพ์ตัวเลขเพื่อกำหนดสต็อก', 'success'); si.focus(); return; }
      si.value = Math.max(0, (Number(si.value) || 0) + d);
    };
    wrap.appendChild(b);
  });
  return wrap;
}
// Barcode input + 📷, with the printable picture folded under "ดู / บันทึกรูปบาร์โค้ด".
// Returns the elements to append (field, then the fold).
function fkBarcode(id, val, label, placeholder) {
  var row = div('bcard-bc');
  var input = fkInput(id, 'text', val, placeholder || 'สแกนหรือพิมพ์บาร์โค้ด'); input.classList.add('bcard-mono');
  var fold = document.createElement('details'); fold.className = 'bcard-more ep-bc';
  var sum = document.createElement('summary'); sum.textContent = 'ดู / บันทึกรูปบาร์โค้ด'; fold.appendChild(sum);
  var pic = div('bc-preview-wrap'); pic.id = id + '_barcode';
  var cv = document.createElement('canvas'); cv.id = id + '_canvas'; pic.appendChild(cv); fold.appendChild(pic);
  function draw() { if (fold.open && input.value.trim()) generateBarcode(input.value.trim(), id); }
  fold.ontoggle = draw;
  input.addEventListener('input', function() { if (input.value.trim().length >= 4) draw(); });
  var scan = makeBtn('bcard-scan', uiIcon('camera')); scan.type = 'button'; scan.setAttribute('aria-label', 'สแกนบาร์โค้ด');
  scan.onclick = function() { scanBarcodeInto(input, scan, draw); };
  row.appendChild(input); row.appendChild(scan);
  return [fkField(label || 'บาร์โค้ด / ID สินค้า *', row, id), fold];
}
function fkMore(summary, open) {
  var d = document.createElement('details'); d.className = 'bcard-more'; d.open = !!open;
  var s = document.createElement('summary'); s.textContent = summary; d.appendChild(s);
  return d;
}
function fkParentChip(name) {
  var c = div('ep-parent'); c.textContent = 'ตัวเลือกของ: ' + name; return c;
}

function openEditProductModal(rowIndex) {
  var prod = currentProductsCache.find(function(p) { return p.rowIndex === rowIndex; });
  if (!prod) return;
 
  // [photo][name] / price chips / deposit + stock± / barcode+📷 / ▸ more (yuan, options) / danger
  el('modalBody').innerHTML = '';
  var form = div('epform'); el('modalBody').appendChild(form);
  form.appendChild(fkPhotoName('epImage', prod.image, 'epName', prod.name, 'ชื่อสินค้า *'));
  var priceInp = document.createElement('input'); priceInp.id = 'epPrice'; priceInp.value = prod.price;
  form.appendChild(fkField('ราคาเต็ม', makePriceChips(priceInp)));
  var pair = div('bcard-pair ep-pair');
  pair.appendChild(fkField('มัดจำ (฿)', fkInput('epDeposit', 'number', prod.deposit, '0'), 'epDeposit'));
  pair.appendChild(fkField('สต็อก', fkStock('epRemaining', prod.remaining), 'epRemaining'));
  form.appendChild(pair);
  fkBarcode('epId', prod.id).forEach(function(n) { form.appendChild(n); });
  var more = fkMore('เพิ่มเติม' + (prod.options ? ' · ' + String(prod.options).split(',').length + ' ตัวเลือก' : ' — ราคาหยวน, ตัวเลือก'), !!prod.options);
  more.appendChild(fkField('ราคาหยวน (¥)', fkInput('epYuan', 'number', prod.yuan || 0, '0'), 'epYuan'));
  var optWrap = div('ep-opts'); optWrap.appendChild(makeOptionsField('epOptions', prod.options || ''));
  more.appendChild(optWrap);
  form.appendChild(more);

  // Destructive actions live here, not on the card, so a stray tap can't hit them
  var danger = div('edit-danger');
  var sheetId = currentProductsSheetId;
  var returnable = prodReturnablePieces(prod);
  if (returnable > 0) {
    danger.appendChild(makeBtn('btn btn-ghost btn-sm', '&#x21A9; คืนเข้าคลัง (' + returnable + ' ชิ้น)', function() {
      closeModal(); confirmReturnStock(sheetId, rowIndex, prod.name);
    }));
  }
  danger.appendChild(makeBtn('btn btn-danger btn-sm', uiIcon('trash') + ' ลบสินค้านี้', function() {
    closeModal(); confirmDeleteProduct(sheetId, rowIndex, prod.name);
  }));
  form.appendChild(danger);

  openModal(uiIcon('edit') + ' แก้ไขสินค้า', '', function() {
    var name = el('epName').value.trim(), id = el('epId').value.trim();
    if (!name || !id) { toast('กรุณากรอกชื่อและ ID สินค้า', 'error'); return; }
    stopBarcodeScanner()
    var saveBtn = el('modalSave'); saveBtn.disabled = true; saveBtn.textContent = 'กำลังบันทึก...';
    resolveImage('epImage', function(imgUrl) {
      var epOptNames = el('epOptions') ? el('epOptions').value.trim() : '';
      var epOptBcRaw = el('epOptions_barcodes') ? el('epOptions_barcodes').value.trim() : '';
      var epFinalOpts = packageOptionsWithBarcodes(epOptNames, epOptBcRaw);
      google.script.run.withSuccessHandler(function(r) {
        saveBtn.disabled = false; saveBtn.textContent = 'บันทึกการแก้ไข';
        try {
          var res = JSON.parse(r);
          if (res.status === 'Success') {
            closeModal();
            toast('แก้ไขสินค้าเรียบร้อย!', 'success');
            loadProducts(currentProductsSheetId);
          } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
        } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
      }).adminUpdateProduct(
        currentProductsSheetId, rowIndex, id, name,
        imgUrl || prod.image,
        el('epPrice').value, el('epDeposit').value, el('epRemaining').value, el('epYuan').value,
        epFinalOpts
      );
    });
  }, 'บันทึกการแก้ไข');
}


// ════════════════════════════════════════════════════════════
// STOCK PANEL — Level-based schema
// ════════════════════════════════════════════════════════════
var stockCache = []; // [{rowIndex, id, name, image, price, deposit, yuan, stock, status, linkedListIds, children:[]}]

// ════════════════════════════════════════════════════════════
// WAREHOUSE — pick the destination list, then what goes into it
//   นำเข้าไปที่ [Pre-order Oct ▼]
//   ○ [photo]   name … / ฿150 · 6 แบบ · เหลือ 12     ← tap = select (variants open a picker)
//   [🔍 search ……………… 📷]                              ← bottom bar
//   เลือก 3 รายการ · 8 ชิ้น   [ล้าง] [นำเข้า →]         ← appears once something is selected
// ════════════════════════════════════════════════════════════
var stockSearchQuery = '';
var _stockSelected = {};    // parent rowIndex → true
var _stockQtyMap = {};      // single product rowIndex → qty to import
var _stockVariantQty = {};  // variant product rowIndex → { childRowIndex: qty } (unlimited variant: 1 = included)
var _whTarget = '';         // order list the import goes into
var _whVisibleRows = [];    // rowIndexes currently shown (after search) — what "เลือกทั้งหมด" picks

// What happened to the photos of deleted stock items, for the toast
function photoNote(p) {
  if (!p || p.notSetUp) return '';
  if (p.error) return ' · ลบรูปบน Cloudinary ไม่สำเร็จ';
  return p.deleted ? ' · ลบรูปบน Cloudinary ' + p.deleted + ' รูป' : '';
}

function renderStockPanel() {
  renderStockTopbar();
  el('content').innerHTML = ''; el('content').appendChild(makeSpinner());
  loadStock(renderStockContent);
}

function renderStockTopbar() {
  setTopbar('คลังสินค้า', 'เลือกรายการปลายทาง แล้วเลือกสินค้าที่จะนำเข้า');
  el('topbarActions').innerHTML = '';
  // เพิ่ม · เพิ่มหลาย · รีเฟรช · ล้างรูป ······ เลือกทั้งหมด  (นำเข้า / ลบ: the selection bar
  // above the list). Phones: one compact row with เพิ่ม · เลือกทั้งหมด · ⋯ (the others, labelled)
  el('topbar').classList.add('topbar-compact');
  var bar = el('topbarActions');
  bar.appendChild(tbBtn('btn btn-primary btn-sm', uiIcon('plus'), 'เพิ่มสินค้า', 4, openCreateStockModal));
  var bulk = tbBtn('btn btn-ghost btn-sm tb-desk', uiIcon('clipboard'), 'เพิ่มหลาย', 1, openBulkStockModal);
  bar.appendChild(bulk);
  var refBtn = makeBtn('btn btn-ghost btn-sm tb-btn tb-icon tb-desk', uiIcon('refresh'), function() { loadStock(renderStockContent); });
  refBtn.type = 'button'; refBtn.title = 'รีเฟรช'; refBtn.setAttribute('aria-label', 'รีเฟรช');
  bar.appendChild(refBtn);
  var sweep = makeBtn('btn btn-ghost btn-sm tb-btn tb-icon tb-desk', uiIcon('sweep'), openPhotoSweep);
  sweep.type = 'button'; sweep.title = 'ล้างรูปบน Cloudinary ที่ไม่ได้ใช้แล้ว'; sweep.setAttribute('aria-label', sweep.title);
  bar.appendChild(sweep);
  bar.appendChild(div('tb-spacer'));
  var all = tbBtn('btn btn-ghost btn-sm', uiIcon('checkAll'), 'เลือกทั้งหมด', 3, whSelectAllImport);
  all.id = 'whImpAllBtn'; bar.appendChild(all);
  var more = makeBtn('btn btn-ghost btn-sm tb-btn tb-icon tb-more', uiIcon('more'), openStockMoreMenu);
  more.type = 'button'; more.title = 'เพิ่มเติม'; more.setAttribute('aria-label', 'เพิ่มเติม: เพิ่มหลาย รีเฟรช ล้างรูป');
  bar.appendChild(more);
}
// Phones: the less-used stock tools, with words instead of bare icons
function openStockMoreMenu() {
  var body = el('modalBody'); body.innerHTML = '';
  var box = div('wh-more');
  [[uiIcon('clipboard', 22), 'เพิ่มหลายรายการ', 'วางรายการจากชีตหรือพิมพ์ทีละบรรทัด', openBulkStockModal],
   [uiIcon('refresh', 22), 'รีเฟรช', 'โหลดคลังสินค้าใหม่', function() { loadStock(renderStockContent); }],
   [uiIcon('sweep', 22), 'ล้างรูปที่ไม่ได้ใช้', 'ตรวจรูปบน Cloudinary ที่ไม่มีอะไรใช้แล้ว (ถามก่อนลบ)', openPhotoSweep]
  ].forEach(function(x) {
    var b = makeBtn('wh-more-item', '<span class="wh-more-ic" aria-hidden="true">' + x[0] + '</span><span><strong>' + x[1] + '</strong><small>' + x[2] + '</small></span>', function() { closeModal(); x[3](); });
    b.type = 'button'; box.appendChild(b);
  });
  body.appendChild(box);
  openModal('เพิ่มเติม', '', null);
}

// เลือกทั้งหมด: every shown item that still has stock, at the same amounts a tap would pick;
// pressed again when everything is picked, it clears the picks
function whShownItems() {
  return stockCache.filter(function(p) { return _whVisibleRows.indexOf(String(p.rowIndex)) !== -1; });
}
function whUnpick(p) { delete _stockSelected[p.rowIndex]; delete _stockQtyMap[p.rowIndex]; delete _stockVariantQty[p.rowIndex]; }
// Sold-out items can be ticked (to delete them) but have nothing to import
function whImportable(p) {
  if (!_stockSelected[p.rowIndex] || whSoldOut(p)) return false;
  return !(p.children && p.children.length) || Object.keys(_stockVariantQty[p.rowIndex] || {}).length > 0;
}
function whPicked() { return stockCache.filter(function(p) { return _stockSelected[p.rowIndex]; }); }
function whSelectAllImport() {
  var shown = whShownItems();
  var allOn = shown.length && shown.every(function(p) { return _stockSelected[p.rowIndex]; });
  if (allOn) { shown.forEach(whUnpick); whRerender(); return; } // picks hidden by the search stay
  shown.forEach(function(p) {
    if (_stockSelected[p.rowIndex]) return;
    _stockSelected[p.rowIndex] = true;
    if (p.children && p.children.length) {
      var m = {};
      p.children.forEach(function(c) {
        if (!isTrackedStock(c.stock)) m[c.rowIndex] = 1;
        else if (whFree(c) > 0) m[c.rowIndex] = whFree(c);
      });
      _stockVariantQty[p.rowIndex] = m;
    } else {
      var st = whStockOf(p);
      _stockQtyMap[p.rowIndex] = st === null ? 1 : Math.max(1, st);
    }
  });
  whRerender();
}
// ลบ: the ticked items, after a confirm
function whDeleteSelected() {
  var picked = whPicked();
  if (!picked.length) { toast('แตะเลือกสินค้าที่จะลบก่อน', 'error'); return; }
  confirmDeleteSelectedStock(picked);
}

// Lists the Cloudinary photos nothing in the shop shows any more, then deletes them on request
function openPhotoSweep() {
  var body = el('modalBody'); body.innerHTML = '';
  body.appendChild(makeSpinner());
  body.appendChild(div('slip-meta', 'กำลังตรวจรูปทั้งหมดบน Cloudinary เทียบกับรูปที่ร้านใช้อยู่...'));
  openModal(uiIcon('sweep', 20) + ' ล้างรูปที่ไม่ได้ใช้', '', null);
  apiCall('adminCloudinary', 'scan').then(function(res) {
    body.innerHTML = '';
    if (res.status !== 'Success') {
      body.appendChild(div('state-empty', uiIcon('warn') + ' ' + escapeHtml(res.message || 'ตรวจไม่สำเร็จ')));
      return;
    }
    var unused = res.unused || [], bytes = 0;
    unused.forEach(function(u) { bytes += Number(u.bytes) || 0; });
    Object.keys(res.totals || {}).forEach(function(cloud) {
      var t = res.totals[cloud];
      body.appendChild(div('sweep-acct', '<strong>' + escapeHtml(cloud) + '</strong> · ทั้งหมด ' + t.all + ' รูป · ไม่ได้ใช้ ' + t.unused + ' รูป (' + mb(t.bytes) + ')'));
    });
    if (!unused.length) { body.appendChild(div('state-empty', uiIcon('done') + ' ไม่มีรูปที่ไม่ได้ใช้')); return; }
    body.appendChild(div('sweep-warn', uiIcon('warn') + ' รูปที่ไม่มีอะไรในเว็บนี้ใช้อยู่ จะถูกลบถาวร — ถ้าเคยใช้รูปเหล่านี้ที่อื่น (เช่น Google Sheet เก่า หรือโพสต์ที่ลิงก์รูปไว้) รูปที่นั่นจะหายด้วย'));
    var grid = div('sweep-grid');
    unused.slice(0, 60).forEach(function(u) {
      var im = document.createElement('img'); im.loading = 'lazy'; im.alt = ''; im.title = u.id;
      im.src = String(u.url).replace('/image/upload/', '/image/upload/w_120,h_120,c_fill,q_auto,f_auto/');
      grid.appendChild(im);
    });
    body.appendChild(grid);
    if (unused.length > 60) body.appendChild(div('slip-meta', 'แสดง 60 จาก ' + unused.length + ' รูป'));
    openModal(uiIcon('sweep', 20) + ' ล้างรูปที่ไม่ได้ใช้', '', function() {
      askConfirm('ลบรูปที่ไม่ได้ใช้ ' + unused.length + ' รูป (' + mb(bytes) + ') ออกจาก Cloudinary ถาวร?', 'ลบรูป').then(function(ok) {
        if (!ok) return;
        el('modalSave').disabled = true; el('modalSave').textContent = 'กำลังลบ...';
        apiCall('adminCloudinary', 'delete', { items: unused.map(function(u) { return { cloud: u.cloud, id: u.id }; }) }).then(function(r) {
          if (r.status !== 'Success') { el('modalSave').disabled = false; el('modalSave').textContent = 'ลบ ' + unused.length + ' รูป'; toast(r.message || 'ลบไม่สำเร็จ', 'error'); return; }
          closeModal(); toast('ลบรูปบน Cloudinary แล้ว ' + r.deleted + ' รูป', 'success');
        });
      });
    }, 'ลบ ' + unused.length + ' รูป');
    el('modalSave').className = 'btn btn-danger';
  });
  function mb(b) { return (b / 1048576).toFixed(1) + ' MB'; }
}

function loadStock(cb) {
  google.script.run.withSuccessHandler(function(r) {
    try {
      var res = JSON.parse(r);
      if (res.status === 'Success') stockCache = res.products || [];
      else { stockCache = []; toast(res.message || 'โหลดคลังสินค้าไม่สำเร็จ', 'error'); }
    } catch(e) { stockCache = []; }
    if (cb) cb();
  }).adminGetStockProducts();
}

function isTrackedStock(v) { return v !== null && v !== undefined && v !== ''; }
// Pieces of one warehouse row that can still go into a round: on the shelf minus
// what rounds already offer or have sold but not shipped. null = unlimited.
function whFree(x) { return isTrackedStock(x.stock) ? Math.max(0, Number(x.stock) - (Number(x.reserved) || 0)) : null; }
// Free pieces of a warehouse item (variants summed); null = unlimited somewhere
function whStockOf(p) {
  if (p.children && p.children.length) {
    if (p.children.some(function(c) { return !isTrackedStock(c.stock); })) return null;
    return p.children.reduce(function(s, c) { return s + whFree(c); }, 0);
  }
  return whFree(p);
}
// The same item's shelf count and reserved pieces, for the card
function whShelfOf(p) {
  var rows = p.children && p.children.length ? p.children : [p];
  return { shelf: rows.reduce(function(s, c) { return s + (Number(c.stock) || 0); }, 0), held: rows.reduce(function(s, c) { return s + (Number(c.reserved) || 0); }, 0) };
}
function whSoldOut(p) { var s = whStockOf(p); return s !== null && s <= 0; }
function whInTarget(p) { return !!_whTarget && (p.linkedListIds || []).indexOf(_whTarget) !== -1; }
// Pieces chosen for one product (unlimited variants count as 1 for the summary)
function whChosenPieces(p) {
  if (p.children && p.children.length) {
    var m = _stockVariantQty[p.rowIndex] || {};
    return Object.keys(m).reduce(function(s, k) { return s + (Number(m[k]) || 0); }, 0);
  }
  return _stockQtyMap[p.rowIndex] || 1;
}

function renderStockContent() {
  el('content').innerHTML = '';
  var wrap = document.createElement('div'); wrap.className = 'wh';

  // Forget selections for items that no longer exist (after refresh/import)
  Object.keys(_stockSelected).forEach(function(k) {
    if (!stockCache.some(function(p) { return String(p.rowIndex) === k; })) { delete _stockSelected[k]; delete _stockQtyMap[k]; delete _stockVariantQty[k]; }
  });

  // ── 1. Destination list first ──
  var lists = getVisibleLists();
  if (!_whTarget) { try { _whTarget = localStorage.getItem('whTargetList') || ''; } catch (e) {} }
  if (_whTarget && !lists.some(function(l) { return l.sheetId === _whTarget; })) _whTarget = '';
  if (!_whTarget && selectedSheetId && selectedSheetId !== 'ALL' && lists.some(function(l) { return l.sheetId === selectedSheetId; })) _whTarget = selectedSheetId;
  var tgt = div('wh-target');
  var tLbl = document.createElement('span'); tLbl.className = 'wh-target-label'; tLbl.textContent = 'นำเข้าไปที่';
  tgt.appendChild(tLbl);
  tgt.appendChild(div('lp-slot wh-target-slot'));
  wrap.appendChild(tgt);

  // ── Stats: variant stock counts too; unlimited items are counted separately ──
  var total = 0, unlimited = 0;
  stockCache.forEach(function(p) {
    if (p.children && p.children.length) {
      var anyInf = false;
      p.children.forEach(function(c) { if (isTrackedStock(c.stock)) total += Number(c.stock) || 0; else anyInf = true; });
      if (anyInf) unlimited++;
    } else if (isTrackedStock(p.stock)) total += Number(p.stock) || 0;
    else unlimited++;
  });
  var statRow = div('stat-row');
  statRow.appendChild(makeStat('สินค้าในคลัง', stockCache.length, ''));
  statRow.appendChild(makeStat('สต็อกรวม', total.toLocaleString('th-TH') + ' ชิ้น', 'success'));
  if (unlimited) statRow.appendChild(makeStat('ไม่จำกัดจำนวน', unlimited.toLocaleString('th-TH') + ' รายการ', ''));
  wrap.appendChild(statRow);

  var grid = document.createElement('div'); grid.id = 'stockCardGrid'; grid.className = 'wh-grid';
  wrap.appendChild(grid);

  // ── Search + scan at the top (stays put while scrolling) ──
  var top = div('wh-search-top');
  var sRow = div('wh-search'); top.appendChild(sRow);
  var sInp = document.createElement('input'); sInp.type = 'search'; sInp.id = 'whSearch';
  sInp.placeholder = 'ค้นหาชื่อหรือบาร์โค้ด…'; sInp.setAttribute('aria-label', 'ค้นหาสินค้าในคลัง'); sInp.value = stockSearchQuery;
  sInp.oninput = function() { stockSearchQuery = sInp.value.toLowerCase().trim(); renderStockCards(grid, stockSearchQuery); };
  var scan = makeBtn('wh-scan', uiIcon('camera', 20)); scan.type = 'button'; scan.title = 'สแกนบาร์โค้ด 1 ชิ้นเพื่อค้นหาและเลือกสินค้า'; scan.setAttribute('aria-label', 'สแกนบาร์โค้ดเพื่อค้นหาสินค้า');
  scan.onclick = whScanOnce;
  sRow.appendChild(sInp); sRow.appendChild(scan);
  // Selection bar: shows once something is ticked, pinned with the search at the top (the
  // bottom of the screen is Faye's): what's picked, where it goes, นำเข้า; ลบ kept apart
  var sel = div('wh-selbar'); sel.id = 'whSelBar'; sel.hidden = true;
  var r1 = div('wh-selbar-row');
  var clr = makeBtn('wh-sel-clear', uiIcon('close'), function() { whPicked().forEach(whUnpick); whRerender(); });
  clr.type = 'button'; clr.setAttribute('aria-label', 'ยกเลิกที่เลือกทั้งหมด'); clr.title = 'ยกเลิกที่เลือก';
  r1.appendChild(clr);
  var cnt = div('wh-sel-count'); cnt.id = 'whSelCount'; cnt.setAttribute('aria-live', 'polite'); r1.appendChild(cnt);
  var del = makeBtn('btn btn-ghost btn-sm wh-sel-del', uiIcon('trash', 16) + '<span class="tb-lb">ลบ</span>', whDeleteSelected);
  del.type = 'button'; del.id = 'whDelSelBtn'; r1.appendChild(del);
  sel.appendChild(r1);
  var r2 = div('wh-selbar-row');
  r2.appendChild(div('lp-slot wh-target-slot'));
  var go = makeBtn('btn btn-primary wh-sel-go', '<span class="tb-lb">นำเข้า</span>', function() { pushSelectedToShop(_whTarget); });
  go.type = 'button'; go.id = 'stockPushBtn'; r2.appendChild(go);
  sel.appendChild(r2);
  top.appendChild(sel);
  wrap.insertBefore(top, wrap.firstChild);
  el('content').appendChild(wrap);
  whDrawTargets(lists);
  renderStockCards(grid, stockSearchQuery);
}
// The round picker (same card picker as the other pages) in every slot: the card above
// the list and the selection bar; re-made on each pick so both show the choice
function whDrawTargets(lists) {
  lists = lists || getVisibleLists();
  var items = lists.map(function(l) { return { id: l.sheetId, name: l.name + (l.status === 'Open' ? '' : ' (ปิดรับ)') }; });
  Array.prototype.forEach.call(document.querySelectorAll('.wh-target-slot'), function(slot) {
    slot.innerHTML = '';
    slot.appendChild(listPicker(items, _whTarget, function(id) {
      _whTarget = id;
      Array.prototype.forEach.call(document.querySelectorAll('.wh-target.need, .wh-selbar.need'), function(x) { x.classList.remove('need'); });
      try { localStorage.setItem('whTargetList', _whTarget); } catch (e) {}
      whDrawTargets(lists);
      whRerender();
    }, 'นำเข้าไปที่', '— นำเข้าไปที่รายการไหน —'));
  });
}

function refreshStockPushBar() {
  var picked = whPicked(), rows = picked.filter(whImportable);
  var pcs = 0;
  rows.forEach(function(p) { pcs += whChosenPieces(p); });
  var go = el('stockPushBtn'), all = el('whImpAllBtn'), del = el('whDelSelBtn'), bar = el('whSelBar');
  if (bar) {
    bar.hidden = !picked.length;
    var c = el('whSelCount');
    if (c) c.textContent = 'เลือก ' + picked.length + ' รายการ' + (rows.length ? ' · ' + pcs + ' ชิ้น' : '') + (picked.length > rows.length ? ' (หมด ' + (picked.length - rows.length) + ')' : '');
  }
  if (go) {
    go.disabled = !rows.length;
    go.querySelector('.tb-lb').textContent = 'นำเข้า';
    go.title = rows.length ? 'นำเข้า ' + rows.length + ' รายการ · ' + pcs + ' ชิ้น' : 'สินค้าที่เลือกหมดแล้ว นำเข้าไม่ได้';
    go.setAttribute('aria-label', go.title);
  }
  if (all) {
    var shown = whShownItems();
    var allOn = shown.length && shown.every(function(p) { return _stockSelected[p.rowIndex]; });
    all.querySelector('.tb-ic').innerHTML = uiIcon(allOn ? 'close' : 'checkAll');
    all.querySelector('.tb-lb').textContent = allOn ? 'ไม่เลือก' : 'เลือกทั้งหมด';
    all.title = allOn ? 'ไม่เลือก' : 'เลือกทั้งหมด'; all.setAttribute('aria-label', all.title);
    all.disabled = !shown.length;
  }
  if (del) {
    del.disabled = !picked.length;
    del.querySelector('.tb-lb').textContent = 'ลบ';
    del.title = picked.length ? 'ลบ ' + picked.length + ' รายการที่เลือกออกจากคลัง' : 'แตะเลือกสินค้าที่จะลบก่อน';
    del.setAttribute('aria-label', del.title);
  }
  fitTopbar();
}

// Items with stock first; sold-out ones sink to the bottom
function stockAvailabilityRank(p) { return whSoldOut(p) ? 1 : 0; }

function renderStockCards(container, query) {
  if (!container) return;
  container.innerHTML = '';
  var filtered = stockCache.filter(function(p) {
    if (!query) return true;
    var hay = (p.name + ' ' + p.id + ' ' + (p.children || []).map(function(c) { return c.name + ' ' + c.id; }).join(' ')).toLowerCase();
    return hay.indexOf(query) !== -1;
  }).slice().sort(function(a, b) { return stockAvailabilityRank(a) - stockAvailabilityRank(b); });
  _whVisibleRows = filtered.map(function(p) { return String(p.rowIndex); });

  if (!filtered.length) {
    container.appendChild(div('wh-empty', query ? 'ไม่พบสินค้าที่ค้นหา' : 'ยังไม่มีสินค้าในคลัง'));
    refreshStockPushBar(); return;
  }

  filtered.forEach(function(p) {
    var hasKids = !!(p.children && p.children.length);
    var sel = !!_stockSelected[p.rowIndex], soldOut = whSoldOut(p), stockNow = whStockOf(p);
    var card = div('wcard' + (sel ? ' selected' : '') + (soldOut ? ' sold-out' : '') + '');
    card.setAttribute('data-row', p.rowIndex);
    card.setAttribute('role', 'button'); card.tabIndex = 0;
    card.setAttribute('aria-pressed', sel ? 'true' : 'false');
    card.setAttribute('aria-label', (hasKids && !soldOut ? 'เลือกแบบของ ' : 'เลือก ') + p.name);

    var img = div('wcard-img');
    if (p.image) {
      var im = document.createElement('img'); im.src = cdnThumb(p.image, 480); im.alt = ''; im.loading = 'lazy';
      // The main picture can sit on a host that no longer answers: show a variant's picture instead
      var kidPic = (p.children || []).map(function(c) { return c.image; }).filter(Boolean)[0];
      im.onerror = function() { this.onerror = null; if (kidPic) this.src = cdnThumb(kidPic, 480); else this.style.visibility = 'hidden'; };
      img.appendChild(im);
    }
    else img.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';
    img.appendChild(div('wcard-check', sel ? '&#x2713;' : ''));
    if (p.status !== 'Open') img.appendChild(div('wcard-tag closed', 'ปิด'));
    if (whInTarget(p)) img.appendChild(div('wcard-tag inlist', 'อยู่ในรายการแล้ว'));
    if (soldOut) img.appendChild(div('wcard-tag out', 'หมด'));
    card.appendChild(img);

    var body = div('wcard-body');
    var nm = div('wcard-name'); nm.textContent = p.name; nm.title = p.name; body.appendChild(nm);
    var meta = [baht(p.price)];
    if (hasKids) meta.push(p.children.length + ' แบบ');
    var sh = whShelfOf(p);
    meta.push(stockNow === null ? '∞' : 'ในคลัง ' + sh.shelf + (sh.held ? ' · จอง ' + sh.held + ' · ว่าง ' + stockNow : ''));
    body.appendChild(div('wcard-meta', escapeHtml(meta.join(' · '))));

    var foot = div('wcard-foot');
    if (soldOut) {
      foot.appendChild(div('wcard-note', sel ? 'เลือกไว้ · หมด นำเข้าไม่ได้' : ''));
    } else if (hasKids) {
      var m = _stockVariantQty[p.rowIndex] || {}, nKinds = Object.keys(m).length;
      var pick = makeBtn('wcard-pick' + (sel ? ' on' : ''), sel ? 'เลือก ' + nKinds + ' แบบ · ' + whChosenPieces(p) + ' ชิ้น' : 'เลือกแบบ &#x203A;');
      pick.type = 'button'; pick.setAttribute('data-act', 'pick');
      foot.appendChild(pick);
    } else if (sel && stockNow !== null) {
      var max = Math.max(1, stockNow);
      var st = div('pcard-stepper');
      [-1, 0, 1].forEach(function(d) {
        if (!d) {
          var qi = document.createElement('input'); qi.type = 'number'; qi.min = '1'; qi.max = String(max); qi.inputMode = 'numeric';
          qi.className = 'stock-input wcard-qty'; qi.value = _stockQtyMap[p.rowIndex] || 1; qi.setAttribute('data-act', 'qty');
          qi.setAttribute('aria-label', 'จำนวนที่นำเข้า ' + p.name);
          st.appendChild(qi); return;
        }
        var b = makeBtn('pstep', d > 0 ? '+' : '&#x2212;'); b.type = 'button'; b.setAttribute('data-act', d > 0 ? 'inc' : 'dec');
        b.setAttribute('aria-label', d > 0 ? 'เพิ่มจำนวน' : 'ลดจำนวน');
        st.appendChild(b);
      });
      foot.appendChild(st);
    } else {
      foot.appendChild(div('wcard-note', stockNow === null ? (sel ? '∞ นำเข้าแบบไม่จำกัด' : '∞ ไม่จำกัด') : ''));
    }
    // Order lists this item was imported into (where its จอง comes from)
    var nLinks = whLinkedLists(p).length;
    if (nLinks) {
      var lb = makeBtn('btn-icon wcard-edit wcard-linkbtn', uiIcon('link', 16) + '<span class="wcard-linkn">' + nLinks + '</span>'); lb.type = 'button';
      lb.setAttribute('data-act', 'links'); lb.title = 'อยู่ใน ' + nLinks + ' รายการสั่งซื้อ';
      lb.setAttribute('aria-label', 'ดูรายการสั่งซื้อที่มี ' + p.name + ' (' + nLinks + ')');
      foot.appendChild(lb);
    }
    var eb = makeBtn('btn-icon wcard-edit', SVG_EDIT); eb.type = 'button'; eb.setAttribute('data-act', 'edit'); eb.setAttribute('aria-label', 'แก้ไข ' + p.name);
    foot.appendChild(eb);
    body.appendChild(foot);
    card.appendChild(body);
    container.appendChild(card);
  });

  // One delegated handler for all cards
  container.onclick = function(e) {
    var card = e.target.closest('.wcard'); if (!card) return;
    var p = stockCache.find(function(x) { return String(x.rowIndex) === card.getAttribute('data-row'); }); if (!p) return;
    var actEl = e.target.closest('[data-act]'), act = actEl && actEl.getAttribute('data-act');
    if (act === 'edit') { openEditStockModal(p); return; }
    if (act === 'links') { whPickLinkedList(p); return; }
    if (act === 'qty') return;
    if (act === 'inc' || act === 'dec') { whSetQty(p, (_stockQtyMap[p.rowIndex] || 1) + (act === 'inc' ? 1 : -1)); return; }
    whToggle(p);
  };
  container.onkeydown = function(e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('wcard')) { e.preventDefault(); e.target.click(); }
  };
  container.onchange = function(e) {
    if (e.target.getAttribute('data-act') !== 'qty') return;
    var p = stockCache.find(function(x) { return String(x.rowIndex) === e.target.closest('.wcard').getAttribute('data-row'); });
    if (p) whSetQty(p, e.target.value);
  };
  refreshStockPushBar();
}

// Jump to an order list's products page
function whOpenList(id) {
  var l = allLists.find(function(x) { return x.sheetId === id; }); if (!l) return;
  selectedSheetId = id; selectedSheetName = l.name; currentProductsSheetId = id; switchPanel('products');
}
// Lists an item is in (ones this admin can see), open ones first
function whLinkedLists(p) {
  return (p.linkedListIds || []).map(function(id) { return allLists.find(function(x) { return x.sheetId === id; }); })
    .filter(Boolean).sort(function(a, b) { return (a.status === 'Open' ? 0 : 1) - (b.status === 'Open' ? 0 : 1); });
}
// Pop-up of every list the item is in; tap one to open its products
function whPickLinkedList(p) {
  var lists = whLinkedLists(p);
  var body = el('modalBody'); body.innerHTML = '';
  var sh = whShelfOf(p);
  body.appendChild(div('slip-meta', 'อยู่ใน ' + lists.length + ' รายการสั่งซื้อ' + (sh.held ? ' · จอง ' + sh.held + ' ชิ้น' : '') + ' · แตะเพื่อเปิด'));
  var box = div('lp-grid wh-link-grid');
  lists.forEach(function(l) {
    var c = makeBtn('lp-card', '', function() { closeModal(); whOpenList(l.sheetId); }); c.type = 'button';
    var pic = div('lp-pic'); var cov = listCover(l.sheetId);
    if (cov) { var im = document.createElement('img'); im.src = cdnThumb(cov, 320); im.alt = ''; im.loading = 'lazy'; pic.appendChild(im); }
    if (l.status !== 'Open') pic.appendChild(div('lp-count wh-link-closed', 'ปิดรับ'));
    c.appendChild(pic);
    var nm = div('lp-name'); nm.textContent = l.name; c.appendChild(nm);
    box.appendChild(c);
  });
  body.appendChild(box);
  openModal(uiIcon('link') + ' ' + escapeHtml(p.name), '', null);
}

function whRerender() { renderStockCards(el('stockCardGrid'), stockSearchQuery); }

function whSetQty(p, v) {
  var max = whStockOf(p);
  v = Math.floor(Number(v)); if (!(v >= 1)) v = 1;
  if (max !== null && v > max) { v = max; toast('มีในคลัง ' + max + ' ชิ้น', 'error'); }
  _stockQtyMap[p.rowIndex] = v;
  whRerender();
}

// Tap a card: singles toggle (default = everything in stock); variants open the picker
// Sold-out items just tick (for ลบ): there is nothing to import from them
function whToggle(p) {
  if (whSoldOut(p)) {
    if (_stockSelected[p.rowIndex]) whUnpick(p); else _stockSelected[p.rowIndex] = true;
    whRerender(); return;
  }
  if (p.children && p.children.length) { openVariantPicker(p); return; }
  if (_stockSelected[p.rowIndex]) { delete _stockSelected[p.rowIndex]; delete _stockQtyMap[p.rowIndex]; }
  else { _stockSelected[p.rowIndex] = true; var s = whStockOf(p); _stockQtyMap[p.rowIndex] = s === null ? 1 : Math.max(1, s); }
  whRerender();
}

// ── Variant picker: how many of each variant go into the list ──
function openVariantPicker(p) {
  var cur = _stockVariantQty[p.rowIndex];
  var draft = {};
  p.children.forEach(function(c) {
    if (cur) { if (cur[c.rowIndex]) draft[c.rowIndex] = cur[c.rowIndex]; }
    else if (!isTrackedStock(c.stock)) draft[c.rowIndex] = 1;                  // ∞ variants included
    else if (whFree(c) > 0) draft[c.rowIndex] = whFree(c);                     // default: everything that is free
  });

  el('modalBody').innerHTML = '';
  var box = div('vp');
  if (whInTarget(p)) box.appendChild(div('vp-note', 'สินค้านี้อยู่ในรายการแล้ว — จำนวนที่เลือกจะถูกเพิ่มเข้าไปในสินค้าเดิม'));
  var tools = div('vp-tools');
  tools.appendChild(makeBtn('btn btn-ghost btn-sm', 'เลือกทั้งหมด', function() {
    p.children.forEach(function(c) { if (!isTrackedStock(c.stock)) draft[c.rowIndex] = 1; else if (whFree(c) > 0) draft[c.rowIndex] = whFree(c); });
    drawRows();
  }));
  tools.appendChild(makeBtn('btn btn-ghost btn-sm', 'ล้าง', function() { draft = {}; drawRows(); }));
  box.appendChild(tools);
  var list = div('vp-list'); box.appendChild(list);
  el('modalBody').appendChild(box);

  function drawRows() {
    list.innerHTML = '';
    p.children.forEach(function(c) {
      var tracked = isTrackedStock(c.stock), have = whFree(c), out = tracked && have <= 0;
      var row = div('vp-row' + (out ? ' out' : '') + (draft[c.rowIndex] ? ' on' : ''));
      var th = div('ep-vthumb'); if (c.image) { var im = document.createElement('img'); im.src = cdnThumb(c.image, 160); im.alt = ''; im.loading = 'lazy'; th.appendChild(im); }
      row.appendChild(th);
      var info = div('vp-info');
      var n = div('ep-vname'); n.textContent = c.name; info.appendChild(n);
      info.appendChild(div('vp-have', out ? 'หมด' : tracked ? 'มี ' + have + ' ชิ้น' : '∞ ไม่จำกัด'));
      row.appendChild(info);
      if (out) { row.appendChild(div('vp-skip', 'ข้าม')); }
      else if (!tracked) {
        var lab = document.createElement('label'); lab.className = 'vp-inc';
        var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!draft[c.rowIndex];
        cb.onchange = function() { if (cb.checked) draft[c.rowIndex] = 1; else delete draft[c.rowIndex]; row.classList.toggle('on', cb.checked); };
        lab.appendChild(cb); lab.appendChild(document.createTextNode(' นำเข้า'));
        row.appendChild(lab);
      } else {
        var st = div('pcard-stepper');
        var qi = document.createElement('input'); qi.type = 'number'; qi.min = '0'; qi.max = String(have); qi.inputMode = 'numeric';
        qi.className = 'stock-input'; qi.value = draft[c.rowIndex] || 0; qi.setAttribute('aria-label', 'จำนวน ' + c.name);
        function set(v) {
          v = Math.max(0, Math.min(have, Math.floor(Number(v)) || 0));
          if (v) draft[c.rowIndex] = v; else delete draft[c.rowIndex];
          qi.value = v; row.classList.toggle('on', v > 0);
        }
        var mi = makeBtn('pstep', '&#x2212;'); mi.type = 'button'; mi.setAttribute('aria-label', 'ลด ' + c.name); mi.onclick = function() { set((draft[c.rowIndex] || 0) - 1); };
        var pl = makeBtn('pstep', '+'); pl.type = 'button'; pl.setAttribute('aria-label', 'เพิ่ม ' + c.name); pl.onclick = function() { set((draft[c.rowIndex] || 0) + 1); };
        qi.onchange = function() { set(qi.value); };
        st.appendChild(mi); st.appendChild(qi); st.appendChild(pl);
        row.appendChild(st);
      }
      list.appendChild(row);
    });
  }
  drawRows();

  openModal('เลือกแบบ: ' + escapeHtml(p.name), '', function() {
    if (Object.keys(draft).length) { _stockVariantQty[p.rowIndex] = draft; _stockSelected[p.rowIndex] = true; }
    else { delete _stockVariantQty[p.rowIndex]; delete _stockSelected[p.rowIndex]; }
    closeModal(); whRerender();
  }, 'ตกลง');
}

// ── Scan to select: every scan picks the matching item (+1 each time);
// an unknown barcode offers to create the product ──
function whPickByCode(code) {
  code = String(code || '').trim(); if (!code) return;
  var key = code.toLowerCase(), parent = null, child = null;
  stockCache.some(function(p) {
    if (String(p.id || '').toLowerCase() === key && !(p.children && p.children.length)) { parent = p; return true; }
    var c = (p.children || []).find(function(x) { return String(x.id || '').toLowerCase() === key; });
    if (c) { parent = p; child = c; return true; }
    return false;
  });
  if (!parent) {
    el('modalBody').innerHTML = '';
    var msg = div('wh-notfound');
    msg.innerHTML = 'ไม่พบบาร์โค้ด <strong></strong> ในคลัง';
    msg.querySelector('strong').textContent = code;
    el('modalBody').appendChild(msg);
    openModal('ไม่พบสินค้า', '', function() { closeModal(); openCreateStockForm(code); }, 'เพิ่มสินค้าใหม่ด้วยบาร์โค้ดนี้');
    return;
  }
  if (child) {
    var have = whFree(child);
    var m = _stockVariantQty[parent.rowIndex] || (_stockVariantQty[parent.rowIndex] = {});
    if (have === null) m[child.rowIndex] = 1;
    else if ((m[child.rowIndex] || 0) >= have) { toast(child.name + ': มีในคลัง ' + have + ' ชิ้น', 'error'); return; }
    else m[child.rowIndex] = (m[child.rowIndex] || 0) + 1;
    _stockSelected[parent.rowIndex] = true;
    toast('เลือก ' + parent.name + ' — ' + child.name + (have === null ? '' : ' (' + m[child.rowIndex] + ')'), 'success');
  } else {
    var s = whStockOf(parent);
    if (s !== null && s <= 0) { toast(parent.name + ': สินค้าหมด', 'error'); return; }
    var q = _stockSelected[parent.rowIndex] ? (_stockQtyMap[parent.rowIndex] || 1) + 1 : 1;
    if (s !== null && q > s) { toast(parent.name + ': มีในคลัง ' + s + ' ชิ้น', 'error'); return; }
    _stockSelected[parent.rowIndex] = true; _stockQtyMap[parent.rowIndex] = q;
    toast('เลือก ' + parent.name + ' (' + q + ')', 'success');
  }
  whRerender();
}
// Search 📷: one code, then the scanner closes. The code goes in the search box
// so only that product shows, and the product is selected (or offered to add if unknown).
function whScanOnce() {
  var tok = 'wh_' + Date.now();
  var pop = window.open('', 'wh_scan', 'width=420,height=600,resizable=yes');
  if (!pop) { toast('กรุณาอนุญาต Pop-up', 'error'); return; }
  var bridge = function(t, code) {
    if (t !== tok) return;
    delete window.__barcodeResultBridge;
    var inp = el('whSearch');
    if (inp) { inp.value = code; stockSearchQuery = String(code).toLowerCase().trim(); whRerender(); }
    whPickByCode(code);
  };
  window.__barcodeResultBridge = bridge;
  pop.document.open(); pop.document.write(makeScannerPopupHtml(tok)); pop.document.close();
  var ck = setInterval(function() {
    if (!pop || pop.closed) { clearInterval(ck); if (window.__barcodeResultBridge === bridge) delete window.__barcodeResultBridge; }
  }, 500);
}

function pushSelectedToShop(targetSheetId) {
  if (!targetSheetId) {
    toast('เลือกก่อนว่าจะนำเข้าไปที่รายการไหน', 'error');
    var t = el('whSelBar') || document.querySelector('.wh-target');
    if (t) { t.classList.add('need'); var pb = t.querySelector('.lp-btn'); if (pb) pb.focus(); }
    return;
  }
  var items = [];
  Object.keys(_stockSelected).forEach(function(k) {
    if (!_stockSelected[k]) return;
    var p = stockCache.find(function(x) { return String(x.rowIndex) === k; }); if (!p || !whImportable(p)) return;
    if (p.children && p.children.length) items.push({ parentRowIndex: p.rowIndex, childQty: _stockVariantQty[p.rowIndex] || {} });
    else items.push({ parentRowIndex: p.rowIndex, qty: _stockQtyMap[p.rowIndex] || 1 });
  });
  if (!items.length) { toast('กรุณาเลือกสินค้าที่ยังมีของอย่างน้อย 1 รายการ', 'error'); return; }
  var listName = (getVisibleLists().find(function(l) { return l.sheetId === targetSheetId; }) || {}).name || '';
  var btn = el('stockPushBtn'), lb = btn && btn.querySelector('.tb-lb');
  if (btn) { btn.disabled = true; lb.textContent = 'กำลังนำเข้า...'; btn.classList.remove('tb-icon'); }
  function done() { if (btn) refreshStockPushBar(); }
  google.script.run.withSuccessHandler(function(r) {
    done();
    var res; try { res = JSON.parse(r); } catch (e) { toast('เกิดข้อผิดพลาด', 'error'); return; }
    if (res.status !== 'Success') { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); return; }
    // Imported picks clear; sold-out ones ticked for ลบ stay
    stockCache.filter(whImportable).forEach(whUnpick);
    var msg = 'นำเข้า ' + listName + ' แล้ว ' + res.pushed + ' รายการ' + (res.merged ? ' (เพิ่มสต็อกของเดิม ' + res.merged + ')' : '');
    toast(msg, 'success', { label: 'ดูรายการ →', onClick: function() {
      selectedSheetId = targetSheetId; selectedSheetName = listName; currentProductsSheetId = targetSheetId; switchPanel('products');
    } });
    loadStock(renderStockContent);
  }).withFailureHandler(function(error) {
    done(); toast(error && error.message ? error.message : 'นำสินค้าเข้าไม่สำเร็จ', 'error');
  }).adminPushStockToShop(targetSheetId, items);
}

// Scanned an item that already exists: "+ add stock" with one number, plus a
// way into the full editor. Unlimited (∞) items have nothing to add to.
// freshStock: the count the barcode lookup just read from the database (the
// cached list can be stale) — the new total is built on that
function openQuickRestock(parent, child, freshStock) {
  var target = child || parent;
  var full = function() { closeModal(); if (child) openEditStockChildModal(child, parent); else openEditStockModal(parent); };
  if (!isTrackedStock(target.stock)) { toast('พบสินค้าแล้ว (สต็อกไม่จำกัด) — เปิดหน้าแก้ไข', 'success'); full(); return; }
  var have = Number(freshStock !== undefined && freshStock !== null ? freshStock : target.stock) || 0;

  el('modalBody').innerHTML = '';
  var box = div('epform');
  var head = div('qr-head');
  var th = div('ep-vthumb'); var src = target.image || parent.image;
  if (src) { var im = document.createElement('img'); im.src = src; im.alt = ''; th.appendChild(im); }
  head.appendChild(th);
  var info = div('vp-info');
  var nm = div('ep-vname'); nm.textContent = child ? parent.name + ' — ' + child.name : parent.name; info.appendChild(nm);
  info.appendChild(div('vp-have', 'มีในคลัง ' + have + ' ชิ้น'));
  head.appendChild(info);
  box.appendChild(head);

  var add = fkInput('qrAdd', 'number', 1, '0'); add.min = '1'; add.inputMode = 'numeric'; add.classList.add('ep-stock');
  var st = div('pcard-stepper');
  var mi = makeBtn('pstep', '&#x2212;'); mi.type = 'button'; mi.setAttribute('aria-label', 'ลด');
  var pl = makeBtn('pstep', '+'); pl.type = 'button'; pl.setAttribute('aria-label', 'เพิ่ม');
  var after = div('qr-after');
  function upd(v) { v = Math.max(1, Math.floor(Number(v)) || 1); add.value = v; after.textContent = 'หลังเพิ่ม: ' + (have + v) + ' ชิ้น'; }
  mi.onclick = function() { upd(Number(add.value) - 1); }; pl.onclick = function() { upd(Number(add.value) + 1); };
  add.oninput = function() { after.textContent = 'หลังเพิ่ม: ' + (have + (Math.floor(Number(add.value)) || 0)) + ' ชิ้น'; };
  st.appendChild(mi); st.appendChild(add); st.appendChild(pl);
  box.appendChild(fkField('เพิ่มสต็อก', st, 'qrAdd'));
  box.appendChild(after); upd(1);
  el('modalBody').appendChild(box);

  openModal('พบสินค้านี้ในคลังแล้ว', '', function() {
    var n = Math.floor(Number(add.value));
    if (!(n >= 1)) { toast('จำนวนต้องมากกว่า 0', 'error'); return; }
    var sb = el('modalSave'); sb.disabled = true; sb.textContent = 'กำลังบันทึก...';
    google.script.run.withSuccessHandler(function(r) {
      var res; try { res = JSON.parse(r); } catch (e) { res = {}; }
      if (res.status !== 'Success') { sb.disabled = false; sb.textContent = 'เพิ่มสต็อก'; toast(res.message || 'เกิดข้อผิดพลาด', 'error'); return; }
      closeModal(); toast('เพิ่มสต็อกแล้ว — ตอนนี้มี ' + (have + n) + ' ชิ้น', 'success'); loadStock(renderStockContent);
    }).withFailureHandler(function() { sb.disabled = false; sb.textContent = 'เพิ่มสต็อก'; toast('เพิ่มสต็อกไม่สำเร็จ', 'error'); })
      .adminUpdateStockRow(child ? child.rowIndex : parent.rowIndex, child ? 1 : 0,
        target.id, target.name, (child ? child.image || parent.image : parent.image) || '',
        parent.price, parent.deposit, parent.yuan, have + n, parent.status);
  }, 'เพิ่มสต็อก');
  var other = el('modalSaveNext');
  other.hidden = false; other.textContent = 'แก้ไขข้อมูลสินค้า'; other.onclick = full;
}

function openMatchedStockEditor(item, refreshed) {
  item = item || {};
  var parent = null, child = null;
  if (item.isOption) {
    parent = stockCache.find(function(p) {
      return p.stockItemId === item.parentId || (p.children || []).some(function(c) { return c.stockItemId === item.id; });
    });
    if (parent) {
      child = (parent.children || []).find(function(c) {
        return c.stockItemId === item.id || String(c.id || '').trim().toLowerCase() === String(item.code || '').trim().toLowerCase();
      });
    }
  } else {
    parent = stockCache.find(function(p) {
      return p.stockItemId === item.id || String(p.id || '').trim().toLowerCase() === String(item.code || '').trim().toLowerCase();
    });
  }

  // Already in the warehouse → the usual reason to scan it is new stock arriving
  if (item.isOption && parent && child) { openQuickRestock(parent, child, item.stock); return; }
  if (!item.isOption && parent) {
    if (parent.children && parent.children.length) { openEditStockModal(parent); return; }
    openQuickRestock(parent, null, item.stock);
    return;
  }
  if (!refreshed) {
    loadStock(function() { openMatchedStockEditor(item, true); });
    return;
  }
  toast('พบสินค้า แต่เปิดหน้าแก้ไขไม่สำเร็จ — กรุณารีเฟรชคลัง', 'error');
}

// ── Create Stock Product — barcode-first duplicate check ──
// defaults: prices carried over from "บันทึก + เพิ่มต่อ"
// ── Unsaved "add stock" form: kept in memory when the window is closed so
// reopening brings the typing back. Cleared on save, by ล้างฟอร์ม, or a page refresh.
var _stockFormDraft = null;   // { draft, isOptionsMode, images } — see openCreateStockForm
var _stockFormLive = null;    // the open form's capture(), while it is on screen
var _stockLookupDraft = '';   // barcode typed in the lookup step

var _bulkStockDraft = null;   // same idea for "เพิ่มหลาย": { rows, keySeq, images }
var _bulkStockLive = null;

function stockFormRemember() {
  if (_stockFormLive) { try { _stockFormLive(); } catch (e) {} }
  if (_bulkStockLive) { try { _bulkStockLive(); } catch (e) {} }
}

function openCreateStockModal(defaults) {
  // An unsaved form from before → straight back to it (the barcode was already checked)
  if (_stockFormDraft && !defaults) { openCreateStockForm(null, null, true); return; }
  el('modalBody').innerHTML = '';

  var intro = document.createElement('div');
  intro.style.cssText = 'font-size:0.82rem;color:var(--text-2);line-height:1.6;margin-bottom:14px;';
  intro.textContent = 'สแกนหรือกรอกบาร์โค้ดก่อน ระบบจะตรวจสอบว่าสินค้านี้มีอยู่ในคลังแล้วหรือยัง';
  el('modalBody').appendChild(intro);

  var group = document.createElement('div'); group.className = 'sf-group stock-barcode-lookup';
  var label = document.createElement('label'); label.htmlFor = 'stockLookupBarcode'; label.textContent = 'บาร์โค้ดสินค้า *';
  var row = document.createElement('div'); row.className = 'sf-bc-row';
  var input = document.createElement('input');
  input.id = 'stockLookupBarcode'; input.type = 'text'; input.placeholder = 'สแกนหรือพิมพ์บาร์โค้ด';
  input.autocomplete = 'off'; input.inputMode = 'numeric';
  if (!defaults) input.value = _stockLookupDraft;
  input.addEventListener('input', function() { _stockLookupDraft = input.value; });

  var scanBtn = document.createElement('button'); scanBtn.type = 'button'; scanBtn.className = 'sf-bc-btn cam';
  scanBtn.innerHTML = uiIcon('camera'); scanBtn.title = 'สแกนบาร์โค้ด';
  var randomBtn = document.createElement('button'); randomBtn.type = 'button'; randomBtn.className = 'sf-bc-btn';
  randomBtn.innerHTML = uiIcon('shuffle') + ' สุ่ม';
  randomBtn.onclick = function() { input.value = generateRandomBarcode(); _stockLookupDraft = input.value; input.focus(); };

  row.appendChild(input); row.appendChild(scanBtn); row.appendChild(randomBtn);
  group.appendChild(label); group.appendChild(row); el('modalBody').appendChild(group);

  function runLookup() {
    var barcode = input.value.trim();
    if (!barcode) { toast('กรุณากรอกบาร์โค้ด', 'error'); input.focus(); return; }
    var saveBtn = el('modalSave'); saveBtn.disabled = true; saveBtn.textContent = 'กำลังตรวจสอบ...';
    google.script.run.withSuccessHandler(function(r) {
      saveBtn.disabled = false; saveBtn.textContent = 'ตรวจสอบบาร์โค้ด';
      try {
        var res = JSON.parse(r);
        if (res.status !== 'Success') { toast(res.message || 'ตรวจสอบบาร์โค้ดไม่สำเร็จ', 'error'); return; }
        if (res.found) { openMatchedStockEditor(res.item || {}, false); return; }
        openCreateStockForm(barcode, defaults);
      } catch (e) { toast('ตรวจสอบบาร์โค้ดไม่สำเร็จ', 'error'); }
    }).withFailureHandler(function() {
      saveBtn.disabled = false; saveBtn.textContent = 'ตรวจสอบบาร์โค้ด';
      toast('ตรวจสอบบาร์โค้ดไม่สำเร็จ', 'error');
    }).adminFindStockByBarcode(barcode);
  }

  input.onkeydown = function(e) { if (e.key === 'Enter') { e.preventDefault(); runLookup(); } };
  scanBtn.onclick = function() {
    var tok = 'stock_lookup_' + Date.now();
    var pop = window.open('', 'stock_lookup_scan', 'width=420,height=600,resizable=yes');
    if (!pop) { toast('กรุณาอนุญาต Pop-up', 'error'); return; }
    scanBtn.disabled = true; scanBtn.innerHTML = uiIcon('stop');
    function resetScan() { scanBtn.disabled = false; scanBtn.innerHTML = uiIcon('camera'); }
    function applyResult(value) {
      input.value = String(value || '').trim(); resetScan();
      if (input.value) runLookup();
    }
    window.__barcodeResultBridge = function(t, barcode) {
      if (t !== tok) return;
      delete window.__barcodeResultBridge; applyResult(barcode);
      try { if (pop && !pop.closed) pop.close(); } catch (e) {}
    };
    pop.document.open(); pop.document.write(makeScannerPopupHtml(tok)); pop.document.close();
    var checkPopup = setInterval(function() {
      try {
        if (pop && !pop.closed && pop.__barcodeResult) {
          var value = pop.__barcodeResult; clearInterval(checkPopup); delete window.__barcodeResultBridge;
          applyResult(value); pop.close(); return;
        }
        if (!pop || pop.closed) { clearInterval(checkPopup); delete window.__barcodeResultBridge; resetScan(); }
      } catch (e) { clearInterval(checkPopup); resetScan(); }
    }, 250);
  };

  openModal(uiIcon('search') + ' เพิ่มสินค้าด้วยบาร์โค้ด', '', runLookup, 'ตรวจสอบบาร์โค้ด');
  setTimeout(function() { input.focus(); }, 50);
}

// ── Create Stock Product Form (shared draft across single/options modes) ──
function openCreateStockForm(prefillBarcode, defaults, restore) {
  el('modalBody').innerHTML = '';
  var isOptionsMode = false; // toggle state
  var addNext = false;       // set by the "บันทึก + เพิ่มต่อ" button
  defaults = defaults || {};
  var draft = {
    name: '', price: defaults.price || '', deposit: defaults.deposit || '', yuan: defaults.yuan || '', image: '',
    singleId: String(prefillBarcode || '').trim(), singleStock: '',
    options: []
  };
  var restored = !!(restore && _stockFormDraft);
  if (restored) {
    draft = JSON.parse(JSON.stringify(_stockFormDraft.draft));
    isOptionsMode = _stockFormDraft.isOptionsMode;
    pendingImg = Object.assign({}, _stockFormDraft.images); // picked photos not uploaded yet
  }
  _stockLookupDraft = '';

  function captureDraft() {
    if (el('spName')) draft.name = el('spName').value;
    if (el('spPrice')) draft.price = el('spPrice').value;
    if (el('spDeposit')) draft.deposit = el('spDeposit').value;
    if (el('spYuan')) draft.yuan = el('spYuan').value;
    if (el('spImage')) draft.image = el('spImage').value;
    if (isOptionsMode) {
      draft.options = collectOptionRows('spOptSection');
    } else {
      if (el('spId')) draft.singleId = el('spId').value;
      if (el('spStock')) draft.singleStock = el('spStock').value;
    }
  }

  function buildForm() {
    el('modalBody').innerHTML = '';

    if (restored) {
      var note = div('stock-draft-note');
      var nt = document.createElement('span'); nt.textContent = '↩ ข้อมูลที่กรอกค้างไว้ครั้งก่อน';
      var clr = makeBtn('btn btn-ghost btn-sm', 'ล้างฟอร์ม', function() {
        _stockFormLive = null; _stockFormDraft = null; pendingImg = {};
        closeModal(); openCreateStockModal();
      });
      note.appendChild(nt); note.appendChild(clr);
      el('modalBody').appendChild(note);
    }

    // ── Mode toggle ──
    var toggleWrap = document.createElement('div');
    toggleWrap.style.cssText = 'display:flex;justify-content:center;margin-bottom:20px;';
    var tog = document.createElement('div'); tog.className = 'mode-toggle';
    function makeModeBtn(emoji, label, mode) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'mode-toggle-btn' + (isOptionsMode === (mode === 'options') ? ' active' : '');
      b.innerHTML = emoji + ' ' + label;
      b.onclick = function() {
        var nextOptionsMode = mode === 'options';
        if (isOptionsMode === nextOptionsMode) return;
        captureDraft();
        if (nextOptionsMode && !draft.options.length) {
          draft.options = [{ id: draft.singleId, name: '', stock: draft.singleStock, image: '' }];
        } else if (!nextOptionsMode && !draft.singleId && draft.options.length) {
          draft.singleId = draft.options[0].id || '';
          draft.singleStock = draft.options[0].stock || '';
        }
        isOptionsMode = nextOptionsMode;
        buildForm();
      };
      return b;
    }
    tog.appendChild(makeModeBtn(uiIcon('tag'), 'สินค้าเดียว', 'single'));
    tog.appendChild(makeModeBtn(uiIcon('palette'), 'มีตัวเลือก', 'options'));
    toggleWrap.appendChild(tog);
    el('modalBody').appendChild(toggleWrap);

    // ── Main fields ──
    var grid = document.createElement('div'); grid.className = 'sf-grid';
    el('modalBody').appendChild(grid);

    function sfField(id, label, type, placeholder, full, val) {
      var g = document.createElement('div');
      g.className = 'sf-group' + (full ? ' sf-full' : '');
      var l = document.createElement('label'); l.htmlFor = id; l.textContent = label;
      var i = document.createElement('input'); i.id = id; i.type = type || 'text';
      if (placeholder) i.placeholder = placeholder;
      if (val !== undefined) i.value = val;
      g.appendChild(l); g.appendChild(i); grid.appendChild(g); return i;
    }

    sfField('spName', 'ชื่อสินค้า *', 'text', 'เช่น Acrylic Stand A', true, draft.name);

    // Price: one-tap common prices + the price box on one line
    var priceGrp = document.createElement('div'); priceGrp.className = 'sf-group sf-full';
    var priceLbl = document.createElement('label'); priceLbl.htmlFor = 'spPrice'; priceLbl.textContent = 'ราคาเต็ม (฿)';
    var priceInp = document.createElement('input'); priceInp.id = 'spPrice'; priceInp.value = draft.price;
    priceGrp.appendChild(priceLbl); priceGrp.appendChild(makePriceChips(priceInp)); grid.appendChild(priceGrp);
    sfField('spDeposit', 'ราคามัดจำ (฿)', 'number', '0', false, draft.deposit);
    sfField('spYuan',    'ราคาหยวน (¥)',  'number', '0', false, draft.yuan);

    if (!isOptionsMode) {
      // Stock only shown for single product (options track their own stock)
      sfField('spStock', 'สต็อก', 'number', 'ว่าง = ไม่จำกัด', false, draft.singleStock);
      // Barcode for single product
      var bcGroup = document.createElement('div'); bcGroup.className = 'sf-group sf-full';
      var bcLbl = document.createElement('label'); bcLbl.textContent = 'ID / บาร์โค้ด *';
      var bcRow = document.createElement('div'); bcRow.className = 'sf-bc-row';
      var bcInp = document.createElement('input'); bcInp.id = 'spId'; bcInp.type = 'text'; bcInp.placeholder = 'สแกนหรือกรอกบาร์โค้ด';
      bcInp.value = draft.singleId;

      var camBc = document.createElement('button'); camBc.type = 'button'; camBc.className = 'sf-bc-btn cam';
      camBc.innerHTML = uiIcon('camera');
      camBc.onclick = function() {
        var tok = 'sp_bc_' + Date.now();
        var pop = window.open('', 'sp_bc_scan', 'width=420,height=600,resizable=yes');
        if (!pop) { toast('กรุณาอนุญาต Pop-up', 'error'); return; }
        window.__barcodeResultBridge = function(t, bc) {
          if (t !== tok) return; bcInp.value = bc; delete window.__barcodeResultBridge;
          try { if (pop && !pop.closed) pop.close(); } catch(e) {}
        };
        pop.document.open(); pop.document.write(makeScannerPopupHtml(tok)); pop.document.close();
        var chk = setInterval(function() {
          try {
            if (pop && !pop.closed && pop.__barcodeResult) { var rv = pop.__barcodeResult; clearInterval(chk); delete window.__barcodeResultBridge; bcInp.value = rv; pop.close(); }
            if (!pop || pop.closed) { clearInterval(chk); delete window.__barcodeResultBridge; }
          } catch(ex) { clearInterval(chk); }
        }, 250);
      };
      var randBc = document.createElement('button'); randBc.type = 'button'; randBc.className = 'sf-bc-btn';
      randBc.innerHTML = uiIcon('shuffle') + ' สุ่ม';
      randBc.onclick = function() { bcInp.value = generateRandomBarcode(); };

      bcRow.appendChild(bcInp); bcRow.appendChild(camBc); bcRow.appendChild(randBc);
      bcGroup.appendChild(bcLbl); bcGroup.appendChild(bcRow); grid.appendChild(bcGroup);
    }

    // ── Image field — same shared component as the edit modal, so
    // add and edit look identical (tap = camera/gallery, paste, URL) ──
    var imgGroup = document.createElement('div'); imgGroup.className = 'sf-group sf-full';
    imgGroup.appendChild(makeImageField('spImage', draft.image, 'รูปภาพสินค้า'));
    var aiBtn = document.createElement('button'); aiBtn.type = 'button'; aiBtn.className = 'bulk-ai-btn';
    aiBtn.style.marginTop = '8px'; aiBtn.innerHTML = uiIcon('sparkles') + ' AI ตั้งชื่อจากรูป';
    aiBtn.onclick = function() { aiFillFromImageField('spImage', 'spName', aiBtn); };
    imgGroup.appendChild(aiBtn);
    grid.appendChild(imgGroup);
    if (pendingImg.spImage) applyImgData(pendingImg.spImage, 'spImage');

    // ── Options section ──
    if (isOptionsMode) {
      var hr = document.createElement('hr'); hr.className = 'sf-section-divider sf-full'; grid.appendChild(hr);

      var optHdr = document.createElement('div'); optHdr.className = 'sf-full';
      optHdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;';
      var optTitle = document.createElement('div');
      optTitle.style.cssText = 'font-size:0.78rem;font-weight:800;color:var(--text-2);text-transform:uppercase;letter-spacing:0.06em;';
      optTitle.textContent = 'ตัวเลือกสินค้า';
      var optCount = document.createElement('span');
      optCount.id = 'spOptCount';
      optCount.style.cssText = 'font-size:0.7rem;color:var(--text-3);font-weight:600;';
      optCount.textContent = '0 ตัวเลือก';
      optHdr.appendChild(optTitle); optHdr.appendChild(optCount);
      grid.appendChild(optHdr);

      var optSection = div('sf-full');
      optSection.id = 'spOptSection';
      optSection.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
      grid.appendChild(optSection);
      renderOptionRows('spOptSection', draft.options);
      optCount.textContent = draft.options.length + ' ตัวเลือก';

      var addOptBtn2 = document.createElement('button');
      addOptBtn2.type = 'button'; addOptBtn2.className = 'add-opt-btn sf-full';
      addOptBtn2.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg> เพิ่มตัวเลือก';
      addOptBtn2.onclick = function() {
        var cur = collectOptionRows('spOptSection');
        renderOptionRows('spOptSection', cur);
        addNewOptionRow('spOptSection', cur.length, '');
        var cnt = document.getElementById('spOptCount');
        if (cnt) cnt.textContent = (cur.length + 1) + ' ตัวเลือก';
      };
      grid.appendChild(addOptBtn2);
    }
  }

  buildForm();

  openModal('&#x2B; เพิ่มสินค้าในคลัง', '', function() {
    var wantNext = addNext; addNext = false; // per click
    captureDraft();
    var name = el('spName') && el('spName').value.trim();
    if (!name) { toast('กรุณากรอกชื่อสินค้า', 'error'); return; }

    var product = {
      name:    name,
      image:   '',
      price:   el('spPrice') ? el('spPrice').value : 0,
      deposit: el('spDeposit') ? el('spDeposit').value : 0,
      yuan:    el('spYuan') ? el('spYuan').value : 0,
      status:  'Open'
    };

    var options = [];
    if (!isOptionsMode) {
      product.id    = el('spId') ? el('spId').value.trim() : '';
      product.stock = el('spStock') ? el('spStock').value : '';
      if (!product.id) { toast('กรุณากรอก ID สินค้า', 'error'); return; }
    } else {
      product.id    = '';
      product.stock = el('spStock') ? el('spStock').value : '';
      options = collectOptionRows('spOptSection');
      if (!options.length) { toast('กรุณาเพิ่มตัวเลือกอย่างน้อย 1 รายการ', 'error'); return; }
    }

    var saveBtn3 = el('modalSave'); saveBtn3.disabled = true; el('modalSaveNext').disabled = true; saveBtn3.textContent = 'กำลังบันทึก...';
    resolveImage('spImage', function(imgUrl) {
      product.image = imgUrl || '';
      resolveAllOptionImages(options, function(resolvedOpts) {
        google.script.run.withSuccessHandler(function(r) {
          saveBtn3.disabled = false; el('modalSaveNext').disabled = false; saveBtn3.textContent = 'เพิ่มสินค้า';
          try {
            var res = JSON.parse(r);
            if (res.status === 'Success') {
              toast('เพิ่มสินค้าในคลังแล้ว!', 'success'); loadStock(renderStockContent);
              _stockFormLive = null; _stockFormDraft = null; // saved — nothing to keep
              closeModal();
              if (wantNext) openCreateStockModal({ price: product.price, deposit: product.deposit, yuan: product.yuan });
            }
            else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
          } catch(e) {
            saveBtn3.disabled = false; el('modalSaveNext').disabled = false; saveBtn3.textContent = 'เพิ่มสินค้า';
            toast('เกิดข้อผิดพลาด', 'error');
          }
        }).adminCreateStockProduct(product, resolvedOpts);
      });
    });
  }, 'เพิ่มสินค้า');
  var saveNextBtn = el('modalSaveNext');
  saveNextBtn.hidden = false;
  saveNextBtn.onclick = function() { addNext = true; if (modalSaveFn) modalSaveFn(); };
  el('modal').classList.add('open');

  // Remember the form when the window closes — only while this form is
  // still what the window shows (another window may have replaced it)
  _stockFormLive = function() {
    _stockFormLive = null;
    if (!el('spName') || el('modalTitle').textContent.indexOf('เพิ่มสินค้าในคลัง') === -1) return;
    captureDraft();
    var hasText = [draft.name, draft.image, draft.singleStock].some(function(v) { return String(v || '').trim(); }) ||
      draft.options.length || Object.keys(pendingImg).length ||
      String(draft.singleId || '').trim() !== String(prefillBarcode || '').trim() ||
      String(draft.price || '') !== String(defaults.price || '') || restored;
    if (hasText) _stockFormDraft = { draft: JSON.parse(JSON.stringify(draft)), isOptionsMode: isOptionsMode, images: Object.assign({}, pendingImg) };
    else if (prefillBarcode) _stockLookupDraft = String(prefillBarcode); // nothing typed: reopen at the checked barcode
  };
}

// ── Option row rendering helpers ──
function generateStockBarcode(baseId) {
  // Generate a random base and end with 00
  if (baseId && baseId.trim()) {
    var b = baseId.trim(); return b;
  }
  var r = '';
  for (var x = 0; x < 10; x++) r += Math.floor(Math.random() * 10);
  return r + '00';
}

function nextOptionBarcode(currentBarcodes) {
  // Take last barcode, parse its suffix, increment by 1
  if (!currentBarcodes || !currentBarcodes.length) return generateStockBarcode('');
  var last = String(currentBarcodes[currentBarcodes.length - 1] || '');
  if (!last) return generateStockBarcode('');
  // Find trailing digits
  var m = last.match(/^(.*?)(\d+)$/);
  if (!m) return last + '01';
  var base2 = m[1], num2 = parseInt(m[2], 10);
  var nextNum = num2 + 1;
  var padLen  = m[2].length;
  var padded  = String(nextNum).padStart(padLen, '0');
  return base2 + padded;
}

function renderOptionRows(sectionId, existingOpts) {
  var section = el(sectionId); if (!section) return;
  var header = section.querySelector('.opt-section-hdr');
  // Preserve header if exists
  var rows = section.querySelectorAll('.opt-card');
  rows.forEach(function(r) { r.remove(); });
  existingOpts.forEach(function(opt, idx) {
    section.appendChild(makeOptionRow(sectionId, opt, idx));
  });
}

function addNewOptionRow(sectionId, currentCount, baseBarcode) {
  var section = el(sectionId); if (!section) return;
  // Collect current barcodes
  var existingRows = collectOptionRows(sectionId);
  var barcodes = existingRows.map(function(o) { return o.id; }).filter(Boolean);
  var newBarcode = nextOptionBarcode(barcodes.length ? barcodes : [baseBarcode ? baseBarcode + '00' : null].filter(Boolean));
  var newOpt = { id: newBarcode, name: '', stock: '' };
  section.appendChild(makeOptionRow(sectionId, newOpt, currentCount));
}

function makeOptionRow(sectionId, opt, idx) {
  var imgFieldId = 'opt_img_' + sectionId + '_' + idx;
  var num = idx + 1;
  var padded = num < 10 ? '0' + num : String(num);

  // ── Card shell ──
  var row = document.createElement('div');
  row.className = 'opt-card';
  row.setAttribute('data-img-field', imgFieldId);

  // ── Card header ──
  var hdr = document.createElement('div'); hdr.className = 'opt-card-header';
  var lbl = document.createElement('span'); lbl.className = 'opt-card-label opt-badge';
  lbl.textContent = 'ตัวเลือก ' + padded;
  var delBtn = document.createElement('button'); delBtn.type = 'button'; delBtn.className = 'opt-card-del';
  delBtn.innerHTML = '&times;';
  delBtn.onclick = function() {
    delete pendingImg[imgFieldId];
    row.remove();
    var remaining = el(sectionId).querySelectorAll('.opt-card');
    remaining.forEach(function(r, ni) {
      var b = r.querySelector('.opt-badge');
      if (b) b.textContent = 'ตัวเลือก ' + (ni + 1 < 10 ? '0' + (ni + 1) : ni + 1);
    });
    var cnt = document.getElementById('spOptCount');
    if (cnt) { var n = el(sectionId).querySelectorAll('.opt-card').length; cnt.textContent = n + ' ตัวเลือก'; }
  };
  hdr.appendChild(lbl); hdr.appendChild(delBtn); row.appendChild(hdr);

  // ── Card body ──
  var body = document.createElement('div'); body.className = 'opt-card-body';

  // Image + name row
  var imgRow = document.createElement('div'); imgRow.className = 'opt-card-img-row';

  // Image box
  var imgBox = document.createElement('div'); imgBox.className = 'opt-img-box';
  // Option rows are rebuilt when another option is added. A newly selected
  // file is still pending in memory and has no saved URL yet, so restore the
  // preview from pendingImg before falling back to the persisted URL.
  var previewSource = pendingImg[imgFieldId] || opt.image || '';

  var thumb = document.createElement('div');
  thumb.id = imgFieldId + '_thumb';
  thumb.className = 'opt-img-thumb' + (previewSource ? ' has-img' : '');

  var thumbImg = document.createElement('img');
  thumbImg.id = imgFieldId + '_preview';
  thumbImg.alt = 'option image';
  if (previewSource) { thumbImg.src = previewSource; }
  else { thumbImg.style.display = 'none'; }

  // placeholder icon when no image
  var placeholderIcon = document.createElement('div');
  placeholderIcon.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:3px;pointer-events:none;';
  placeholderIcon.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><span style="font-size:0.6rem;color:var(--text-3);font-weight:600;">แตะเพื่อเพิ่ม</span>';
  if (previewSource) placeholderIcon.style.display = 'none';

  // File input for gallery
  var fileInpOpt = document.createElement('input');
  fileInpOpt.type = 'file'; fileInpOpt.accept = 'image/*';
  fileInpOpt.className = 'img-source-input';
  fileInpOpt.onclick = function(e) { e.stopPropagation(); };
  fileInpOpt.onchange = (function(fid, ti, pi, th) { return function() {
    var file = this.files && this.files[0]; if (!file) return;
    var rdr = new FileReader();
    rdr.onload = function(ev) {
      pendingImg[fid] = ev.target.result;
      ti.src = ev.target.result; ti.style.display = 'block'; pi.style.display = 'none';
      th.className = 'opt-img-thumb has-img';
      var ui = document.getElementById(fid + '_url');
      if (ui) ui.value = '';
    };
    rdr.readAsDataURL(file);
  }; })(imgFieldId, thumbImg, placeholderIcon, thumb);

  thumb.appendChild(placeholderIcon); thumb.appendChild(thumbImg); thumb.appendChild(fileInpOpt);
  imgBox.appendChild(thumb);

  var optionCamera = makeCameraCapture(function(file) {
    var rdr = new FileReader();
    rdr.onload = function(ev) {
      pendingImg[imgFieldId] = ev.target.result;
      thumbImg.src = ev.target.result; thumbImg.style.display = 'block'; placeholderIcon.style.display = 'none';
      thumb.className = 'opt-img-thumb has-img';
      var ui = document.getElementById(imgFieldId + '_url');
      if (ui) ui.value = '';
    };
    rdr.readAsDataURL(file);
  });
  imgBox.appendChild(optionCamera.input);
  bindImageActionPicker(thumb, optionCamera.input, fileInpOpt, function(url) {
    delete pendingImg[imgFieldId];
    thumbImg.src = url; thumbImg.style.display = 'block'; placeholderIcon.style.display = 'none';
    thumb.className = 'opt-img-thumb has-img';
    hiddenUrl.value = url;
  });

  // The thumbnail opens the app chooser; each action has its own file input.
  var hiddenUrl = document.createElement('input');
  hiddenUrl.type = 'hidden'; hiddenUrl.id = imgFieldId;
  hiddenUrl.className = 'opt-image-url-hidden';
  hiddenUrl.value = opt.image || '';
  imgBox.appendChild(hiddenUrl);

  // Name column (right of image)
  var nameCol = document.createElement('div'); nameCol.className = 'opt-name-col';
  var nameGrp = document.createElement('div'); nameGrp.className = 'sf-group';
  nameGrp.style.marginBottom = '0';
  var nameLbl = document.createElement('label'); nameLbl.textContent = 'ชื่อตัวเลือก';
  var nameInp = document.createElement('input'); nameInp.type = 'text'; nameInp.className = 'opt-name';
  nameInp.value = opt.name || ''; nameInp.placeholder = 'เช่น สีแดง, Size M';
  nameGrp.appendChild(nameLbl); nameGrp.appendChild(nameInp); nameCol.appendChild(nameGrp);

  imgRow.appendChild(imgBox); imgRow.appendChild(nameCol);
  body.appendChild(imgRow);

  // ── Barcode row ──
  var bcGrp = document.createElement('div'); bcGrp.className = 'sf-group'; bcGrp.style.marginTop = '10px';
  var bcLbl = document.createElement('label'); bcLbl.textContent = 'บาร์โค้ด';
  var bcRow = document.createElement('div'); bcRow.className = 'sf-bc-row';

  var bcInp = document.createElement('input'); bcInp.type = 'text'; bcInp.className = 'opt-barcode';
  bcInp.id = 'opt_bc_' + sectionId + '_' + idx;
  bcInp.value = opt.id || ''; bcInp.placeholder = 'สแกนหรือพิมพ์บาร์โค้ด';

  // Barcode scanner camera btn
  var bcScanBtn = document.createElement('button'); bcScanBtn.type = 'button'; bcScanBtn.className = 'sf-bc-btn cam';
  bcScanBtn.innerHTML = uiIcon('camera');  bcScanBtn.title = 'สแกนบาร์โค้ด';
  bcScanBtn.onclick = (function(inp5) { return function() {
    var tok = 'optbc_' + Date.now();
    var pop = window.open('','optbc_s','width=420,height=600,resizable=yes');
    if (!pop) { toast('กรุณาอนุญาต Pop-up', 'error'); return; }
    bcScanBtn.innerHTML = uiIcon('stop'); bcScanBtn.disabled = true;
    function rst() { bcScanBtn.innerHTML = uiIcon('camera'); bcScanBtn.disabled = false; }
    window.__barcodeResultBridge = function(t, bc) {
      if (t !== tok) return; inp5.value = bc; delete window.__barcodeResultBridge; rst();
      try { if (pop && !pop.closed) pop.close(); } catch(ee) {}
    };
    pop.document.open(); pop.document.write(makeScannerPopupHtml(tok)); pop.document.close();
    var chk = setInterval(function() {
      try {
        if (pop && !pop.closed && pop.__barcodeResult) { var rv = pop.__barcodeResult; clearInterval(chk); delete window.__barcodeResultBridge; inp5.value = rv; rst(); pop.close(); return; }
        if (!pop || pop.closed) { clearInterval(chk); delete window.__barcodeResultBridge; rst(); }
      } catch(ee2) { clearInterval(chk); rst(); }
    }, 250);
  }; })(bcInp);

  // Random barcode
  var bcRandBtn = document.createElement('button'); bcRandBtn.type = 'button'; bcRandBtn.className = 'sf-bc-btn';
  bcRandBtn.innerHTML = uiIcon('shuffle') + ' สุ่ม';
  bcRandBtn.onclick = function() {
    var allBcs = [];
    if (el(sectionId)) el(sectionId).querySelectorAll('.opt-barcode').forEach(function(bi) { if (bi.value) allBcs.push(bi.value); });
    bcInp.value = allBcs.length ? nextOptionBarcode(allBcs) : generateRandomBarcode();
  };

  // Preview barcode
  var bcPreviewBtn = document.createElement('button'); bcPreviewBtn.type = 'button'; bcPreviewBtn.className = 'sf-bc-btn';
  bcPreviewBtn.innerHTML = uiIcon('barcode'); bcPreviewBtn.title = 'แสดงบาร์โค้ด';
  bcPreviewBtn.onclick = function() {
    var v = bcInp.value.trim();
    if (!v) { toast('กรอกบาร์โค้ดก่อน', 'error'); return; }
    generateBarcode(v, bcInp.id);
    var pw = document.getElementById(bcInp.id + '_barcode');
    if (pw) pw.style.display = 'block';
  };

  bcRow.appendChild(bcInp); bcRow.appendChild(bcScanBtn); bcRow.appendChild(bcRandBtn); bcRow.appendChild(bcPreviewBtn);
  bcGrp.appendChild(bcLbl); bcGrp.appendChild(bcRow); body.appendChild(bcGrp);

  // Barcode canvas
  var bcPrev = document.createElement('div'); bcPrev.id = bcInp.id + '_barcode';
  bcPrev.className = 'bc-preview-wrap';
  var cvs = document.createElement('canvas'); cvs.id = bcInp.id + '_canvas'; bcPrev.appendChild(cvs);
  body.appendChild(bcPrev);

  // ── Stock field ──
  var stockGrp = document.createElement('div'); stockGrp.className = 'sf-group'; stockGrp.style.marginTop = '10px';
  var stockLbl = document.createElement('label'); stockLbl.textContent = 'สต็อก';
  var stockInp = document.createElement('input'); stockInp.type = 'number'; stockInp.className = 'opt-stock';
  stockInp.value = (opt.stock !== null && opt.stock !== undefined) ? opt.stock : '';
  stockInp.placeholder = 'ว่าง = ไม่จำกัด';
  stockGrp.appendChild(stockLbl); stockGrp.appendChild(stockInp); body.appendChild(stockGrp);

  row.appendChild(body);
  return row;
}

function collectOptionRows(sectionId) {
  var section = el(sectionId); if (!section) return [];
  var rows = section.querySelectorAll('.opt-card');
  var result = [];
  rows.forEach(function(row) {
    var imgFid = row.getAttribute('data-img-field') || '';
    // opt-image-url-hidden holds final URL; opt-url-inp class holds text fallback
    var imgUrl = '';
    var hiddenImg = row.querySelector('.opt-image-url-hidden');
    if (hiddenImg && hiddenImg.value.trim()) imgUrl = hiddenImg.value.trim();
    var urlInpEl = row.querySelector('.opt-url-inp');
    if (!imgUrl && urlInpEl && urlInpEl.value.trim()) imgUrl = urlInpEl.value.trim();
    result.push({
      id:         (row.querySelector('.opt-barcode') && row.querySelector('.opt-barcode').value.trim()) || '',
      name:       (row.querySelector('.opt-name') && row.querySelector('.opt-name').value.trim()) || '',
      stock:      (row.querySelector('.opt-stock') && row.querySelector('.opt-stock').value.trim()) || '',
      image:      imgUrl,
      imgFieldId: imgFid
    });
  });
  return result;
}

/**
 * Resolve all per-option images (upload pending ones), then call cb(resolvedOptions).
 * resolvedOptions: same as options[] but image fields are set to final URLs.
 */
function resolveAllOptionImages(options, cb) {
  if (!options || !options.length) { cb([]); return; }
  var resolved = options.map(function(o) { return Object.assign ? Object.assign({}, o) : JSON.parse(JSON.stringify(o)); });
  // Also sync URL field values into image field before upload check
  resolved.forEach(function(o) {
    if (!o.image) {
      var urlEl = document.getElementById(o.imgFieldId + '_url');
      if (urlEl && urlEl.value.trim()) o.image = urlEl.value.trim();
    }
  });
  var pending = resolved.filter(function(o) { return pendingImg[o.imgFieldId]; });
  if (!pending.length) { cb(resolved); return; }

  var remaining = pending.length;
  pending.forEach(function(o) {
    var b64 = pendingImg[o.imgFieldId];
    google.script.run
      .withSuccessHandler(function(r) {
        delete pendingImg[o.imgFieldId];
        try {
          var res = JSON.parse(r);
          if (res.status === 'Success') o.image = res.url;
        } catch(ex) {}
        remaining--;
        if (remaining === 0) cb(resolved);
      })
      .withFailureHandler(function() {
        delete pendingImg[o.imgFieldId];
        remaining--;
        if (remaining === 0) cb(resolved);
      })
      .adminUploadImage(b64);
  });
}

// ── Edit parent stock product ──

// ════════════════════════════════════════════════════════════
// BULK ADD to STOCK
// ════════════════════════════════════════════════════════════
// prefill: rows to start with (📦 ย้ายไปคลัง on the products page) —
// [{ name, image, price, deposit, yuan, opts: [{ name, image }] }]; barcodes and
// stock are left for the real scan / count. Without it the form starts empty.
function openBulkStockModal(prefill) {
  var keySeq = 0;
  if (!Array.isArray(prefill)) prefill = null; // also used as a click handler (gets the event)
  var bulkSRows = prefill && prefill.length ? prefill.map(function(p) {
    var r = makeBulkSRow({ name: p.name, image: p.image, price: p.price || '', deposit: p.deposit || '', yuan: p.yuan || '' });
    (p.opts || []).forEach(function(o) { var so = makeBulkSOpt(); so.name = o.name || ''; so.image = o.image || ''; r.opts.push(so); });
    if (r.opts.length) r.mode = 'options';
    return r;
  }) : [makeBulkSRow()];
  // "เพิ่มหลาย" reopened after closing → bring back the unsaved rows (not for the
  // ย้ายสินค้าเข้าคลัง flow, which arrives with its own prefill)
  var restoredBulk = !prefill && !!_bulkStockDraft;
  if (restoredBulk) {
    bulkSRows = JSON.parse(JSON.stringify(_bulkStockDraft.rows));
    keySeq = _bulkStockDraft.keySeq;
    pendingImg = Object.assign({}, _bulkStockDraft.images);
  }

  function makeBulkSRow(d) {
    return {
      key: 'sbulk_img_' + (keySeq++), // stable image key — survives row deletes
      name: (d&&d.name)||'', price: (d&&d.price)||'',
      deposit: (d&&d.deposit)||'', yuan: (d&&d.yuan)||'',
      stock: (d&&d.stock)||'', id: (d&&d.id)||generateRandomBarcode(),
      image: (d&&d.image)||'',
      mode: (d&&d.mode)||'single',
      opts: (d&&d.opts)||[],
      idAuto: !(d&&d.id), // random placeholder barcode — the next scan fills it
      ai: '',             // '' | 'busy' | 'done' | 'error'
      origImg: '',        // photo replaced by AI, for undo
      status: 'pending'
    };
  }
  function makeBulkSOpt() { return { key: 'sbulk_opt_img_' + (keySeq++), name:'', id: generateRandomBarcode(), idAuto: true, ai: '', image:'', stock:'' }; }
  function optImage(o) { return pendingImg[o.key] || (o.image && !o.image.startsWith('__pending__') ? o.image : ''); }

  // Variant photos first: one variant per photo, reusing a trailing empty one
  function addOptionPhotos(r, files) {
    Promise.all(Array.from(files).map(function(f) {
      return new Promise(function(res) { var rd = new FileReader(); rd.onload = function(e) { res(e.target.result); }; rd.onerror = function() { res(''); }; rd.readAsDataURL(f); });
    })).then(function(urls) {
      urls.filter(Boolean).forEach(function(u) {
        var last = r.opts[r.opts.length - 1];
        var o = (last && !last.name.trim() && !optImage(last)) ? last : null;
        if (!o) { o = makeBulkSOpt(); r.opts.push(o); }
        pendingImg[o.key] = u; o.image = '';
      });
      rerender();
    });
  }

  // Variant AI: only what tells this variant apart (character, colour, design)
  function identifyOption(r, o) {
    var img = optImage(o);
    if (!img) { toast('เพิ่มรูปตัวเลือกก่อน แล้วให้ AI ช่วยตั้งชื่อ', 'error'); return; }
    o.ai = 'busy'; rerender();
    shrinkImage(img, 1024, function(small) {
      google.script.run.withSuccessHandler(function(s) {
        var res; try { res = JSON.parse(s); } catch (e) { res = { message: 'AI ตอบกลับผิดรูปแบบ' }; }
        if (res.status === 'Success' && res.name) { o.name = res.name; o.ai = 'done'; }
        else { o.ai = 'error'; toast(res.message || 'AI ระบุตัวเลือกไม่สำเร็จ', 'error'); }
        rerender();
      }).withFailureHandler(function() { o.ai = 'error'; rerender(); })
        .adminIdentifyProduct(small, { variant: true, product: r.name });
    });
  }

  function rerender() { var sl = document.getElementById('bulkSList'); if (sl) renderBulkSRows(sl); }

  // Row `from` becomes option(s) of row `to`: a plain product turns into one
  // option (its photo, barcode and stock go along), an options product brings
  // all its options. A plain `to` first becomes an options product whose first
  // option is itself.
  function rowAsOption(r) {
    var o = makeBulkSOpt();
    o.name = o.auto = o.full = r.name; o.id = r.id; o.idAuto = r.idAuto; o.stock = r.stock;
    if (pendingImg[r.key]) pendingImg[o.key] = pendingImg[r.key]; else o.image = r.image || '';
    return o;
  }
  function mergeAsOption(from, to) {
    var src = bulkSRows[from], dst = bulkSRows[to];
    if (!src || !dst || from === to || src.status === 'done' || dst.status === 'done') return;
    if (dst.mode !== 'options') { dst.opts = [rowAsOption(dst)]; dst.mode = 'options'; dst.moreOpen = true; }
    if (src.mode === 'options') src.opts.forEach(function(o) { dst.opts.push(o); });
    else dst.opts.push(rowAsOption(src));
    trimOptionNames(dst);
    bulkSRows.splice(from, 1);
    rerender();
    toast('รวม "' + (src.name || 'สินค้า') + '" เป็นตัวเลือกของ "' + (dst.name || 'สินค้า') + '" แล้ว', 'success');
  }
  // Options made from whole products all start with the same words (the list or
  // series name): keep only the part that tells them apart
  // (from their full product names, every merge; a name edited by hand stays)
  function trimOptionNames(r) {
    var made = r.opts.filter(function(o) { return o.full; });
    if (made.length < 2) return;
    var words = made.map(function(o) { return o.full.trim().split(/\s+/); });
    var n = 0;
    while (words.every(function(w) { return w.length > n + 1 && w[n] === words[0][n]; })) n++;
    made.forEach(function(o, i) {
      if (o.name !== o.auto) return;
      o.name = o.auto = words[i].slice(n).join(' ');
    });
  }
  var dragFrom = null;

  function rowImage(r) { return pendingImg[r.key] || (r.image && !r.image.startsWith('__pending__') ? r.image : ''); }
  // Reuse the last row while it is still empty, else add one with its prices
  function takeBlankRow() {
    var last = bulkSRows[bulkSRows.length - 1];
    if (last.status !== 'done' && !last.name.trim() && !rowImage(last)) return last;
    var r = makeBulkSRow({ price: last.price, deposit: last.deposit, yuan: last.yuan });
    bulkSRows.push(r); return r;
  }

  // ── Photos first: one row per picked photo, in pick order ──
  function addPhotos(files) {
    Promise.all(Array.from(files).map(function(f) {
      return new Promise(function(res) { var rd = new FileReader(); rd.onload = function(e) { res(e.target.result); }; rd.onerror = function() { res(''); }; rd.readAsDataURL(f); });
    })).then(function(urls) {
      urls.filter(Boolean).forEach(function(u) { var r = takeBlankRow(); pendingImg[r.key] = u; r.image = ''; });
      rerender();
      toast('เพิ่มรูปแล้ว ' + urls.length + ' รายการ — กด ✨ AI ให้ช่วยตั้งชื่อได้', 'success');
    });
  }

  // ── Scan in a row: each new barcode fills the next row still on a random code ──
  // pop: the camera window — told whether each code went in, for its counter
  // (toasts here can't be seen while the camera covers the page)
  function onScanned(code, pop) {
    code = String(code || '').trim(); if (!code) return;
    function tell(ok, msg) { try { if (pop && !pop.closed && pop.__scanResult) pop.__scanResult(ok, msg); } catch (e) {} }
    var key = code.toLowerCase();
    var dup = bulkSRows.some(function(r) {
      return (!r.idAuto && r.id.trim().toLowerCase() === key) ||
        r.opts.some(function(o) { return !o.idAuto && String(o.id).trim().toLowerCase() === key; });
    });
    if (dup) { toast('สแกนซ้ำ: ' + code, 'error'); tell(false, 'สแกนซ้ำ: ' + code); return; }
    google.script.run.withSuccessHandler(function(s) {
      var res; try { res = JSON.parse(s); } catch (e) { res = {}; }
      if (res.found) {
        var nm = res.item.parentName || res.item.name || code;
        toast('มีในคลังแล้ว: ' + nm, 'error'); tell(false, 'มีในคลังแล้ว: ' + nm); return;
      }
      // Next slot still on an automatic code, in screen order: a single
      // product, or a variant of an options product
      var target = null;
      bulkSRows.some(function(r) {
        if (r.status === 'done') return false;
        if (r.mode === 'single') { if (r.idAuto) target = r; }
        else target = r.opts.find(function(o) { return o.idAuto; }) || null;
        return !!target;
      });
      if (!target) { var last = bulkSRows[bulkSRows.length - 1]; target = makeBulkSRow({ price: last.price, deposit: last.deposit, yuan: last.yuan }); bulkSRows.push(target); }
      target.id = code; target.idAuto = false;
      rerender(); toast('เพิ่มบาร์โค้ด ' + code, 'success'); tell(true, code);
    }).adminFindStockByBarcode(code);
  }
  function startScanLoop() {
    var tok = 'sbk_loop_' + Date.now();
    var pop = window.open('', 'sbk_loop', 'width=420,height=600,resizable=yes');
    if (!pop) { toast('กรุณาอนุญาต Pop-up', 'error'); return; }
    var bridge = function(t, code) { if (t === tok) onScanned(code, pop); };
    window.__barcodeResultBridge = bridge;
    pop.document.open(); pop.document.write(makeScannerPopupHtml(tok, true)); pop.document.close();
    var ck = setInterval(function() {
      if (!pop || pop.closed) { clearInterval(ck); if (window.__barcodeResultBridge === bridge) delete window.__barcodeResultBridge; }
    }, 500);
  }

  // ── AI: name the product from its photo and swap in a proper product image ──
  function identifyRow(r, done) {
    var img = rowImage(r);
    if (!img) { if (done) done(); return; }
    r.ai = 'busy'; rerender();
    shrinkImage(img, 1024, function(small) {
      google.script.run.withSuccessHandler(function(s) {
        var res; try { res = JSON.parse(s); } catch (e) { res = { message: 'AI ตอบกลับผิดรูปแบบ' }; }
        if (res.status === 'Success') {
          if (res.name) r.name = res.name;
          if (res.imageUrl) {
            r.origImg = img;
            // the function's own copy: shows even when the source site is blocked here
            pendingImg[r.key] = res.imageData || res.imageUrl; // uploaded to Cloudinary on save
            r.image = '';
          }
          r.ai = 'done';
        } else { r.ai = 'error'; toast(res.message || 'AI ระบุสินค้าไม่สำเร็จ', 'error'); }
        rerender(); if (done) done();
      }).withFailureHandler(function() { r.ai = 'error'; rerender(); if (done) done(); })
        .adminIdentifyProduct(small);
    });
  }
  function identifyAll() {
    var queue = bulkSRows.filter(function(r) { return r.status !== 'done' && !r.name.trim() && rowImage(r); });
    if (!queue.length) { toast('ไม่มีรายการที่มีรูปแต่ยังไม่มีชื่อ', 'error'); return; }
    // ponytail: 2 at a time keeps a phone responsive; raise if batches get large
    var next = function() { var r = queue.shift(); if (r) identifyRow(r, next); };
    next(); next();
  }
  function undoAiImage(r) {
    if (r.origImg.startsWith('data:')) { pendingImg[r.key] = r.origImg; r.image = ''; }
    else { delete pendingImg[r.key]; r.image = r.origImg; }
    r.origImg = ''; r.ai = ''; rerender();
  }

  function buildBulkSUI() {
    el('modalBody').innerHTML = '';
    if (restoredBulk) {
      var note = div('stock-draft-note');
      var nt = document.createElement('span'); nt.textContent = '↩ ข้อมูลที่กรอกค้างไว้ครั้งก่อน';
      note.appendChild(nt);
      note.appendChild(makeBtn('btn btn-ghost btn-sm', 'ล้างฟอร์ม', function() {
        _bulkStockLive = null; _bulkStockDraft = null; pendingImg = {};
        closeModal(); openBulkStockModal();
      }));
      el('modalBody').appendChild(note);
    }
    var bar = document.createElement('div'); bar.className = 'bulk-toolbar';
    var multi = document.createElement('input'); multi.type = 'file'; multi.accept = 'image/*'; multi.multiple = true; multi.hidden = true;
    multi.onchange = function() { if (multi.files.length) addPhotos(multi.files); multi.value = ''; };
    bar.appendChild(multi);
    bar.appendChild(makeBtn('btn btn-ghost btn-sm', uiIcon('image') + ' เลือกหลายรูป', function() { multi.click(); }));
    bar.appendChild(makeBtn('btn btn-ghost btn-sm', uiIcon('camera') + ' สแกนต่อเนื่อง', startScanLoop));
    bar.appendChild(makeBtn('btn btn-ghost btn-sm', uiIcon('sparkles') + ' AI ตั้งชื่อจากรูป', identifyAll));
    el('modalBody').appendChild(bar);
    var bulkSList = document.createElement('div');
    bulkSList.id = 'bulkSList';
    bulkSList.style.cssText = 'display:flex;flex-direction:column;gap:10px;margin-bottom:10px;';
    el('modalBody').appendChild(bulkSList);
    renderBulkSRows(bulkSList);
    var addRowBtn2 = document.createElement('button'); addRowBtn2.type = 'button'; addRowBtn2.className = 'add-opt-btn';
    addRowBtn2.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg> เพิ่มสินค้า';
    addRowBtn2.style.marginBottom = '6px';
    addRowBtn2.onclick = function() {
      // Batches usually share prices — carry them over from the last row
      var last = bulkSRows[bulkSRows.length - 1];
      bulkSRows.push(makeBulkSRow({ price: last.price, deposit: last.deposit, yuan: last.yuan }));
      var sl = document.getElementById('bulkSList'); if (sl) { renderBulkSRows(sl); focusLastBulkCard(sl); }
    };
    el('modalBody').appendChild(addRowBtn2);
  }

  function renderBulkSRows(container) {
    container.innerHTML = '';
    bulkSRows.forEach(function(row, idx) {
      var card = document.createElement('div');
      card.className = 'bcard' + (row.status === 'done' ? ' done' : row.status === 'error' ? ' error' : '');
      function bInput(key, ph, cls) {
        var i = document.createElement('input'); i.type = 'number'; i.min = '0'; i.inputMode = 'decimal';
        i.className = 'bcard-input' + (cls ? ' ' + cls : ''); i.value = row[key] || ''; i.placeholder = ph;
        i.oninput = function() { row[key] = i.value; };
        return i;
      }
      function bField(label, control) {
        var f = document.createElement('label'); f.className = 'bcard-field';
        var s = document.createElement('span'); s.className = 'bcard-label'; s.textContent = label;
        f.appendChild(s); f.appendChild(control); return f;
      }

      // ── Top: photo (+ AI) | name, delete ──
      var top = document.createElement('div'); top.className = 'bcard-top';
      var photoCol = document.createElement('div'); photoCol.className = 'bcard-photo';
      var sImgB = makeBulkImgBox(row.key, row.image && !row.image.startsWith('__pending__') ? row.image : '', function(v) { row.image = v; row.origImg = ''; });
      sImgB.el.title = 'แตะเพื่อเลือกรูปหรือถ่ายรูป';
      photoCol.appendChild(sImgB.el);
      var num = document.createElement('span'); num.className = 'bcard-num';
      num.textContent = row.status === 'done' ? '✓' : row.status === 'error' ? '!' : String(idx + 1);
      photoCol.appendChild(num);
      var aiBtn = document.createElement('button'); aiBtn.type = 'button'; aiBtn.className = 'bulk-ai-btn';
      aiBtn.innerHTML = uiIcon('sparkles') + (row.ai === 'busy' ? ' ...' : ' AI');
      aiBtn.title = 'AI ตั้งชื่อและหารูปสินค้าจากรูปที่ถ่าย';
      aiBtn.disabled = row.ai === 'busy';
      aiBtn.onclick = function() { if (!rowImage(row)) { toast('เพิ่มรูปก่อน แล้วให้ AI ช่วยตั้งชื่อ', 'error'); return; } identifyRow(row); };
      photoCol.appendChild(aiBtn);
      top.appendChild(photoCol);

      var main = document.createElement('div'); main.className = 'bcard-main';
      var sNInp = document.createElement('input'); sNInp.type = 'text'; sNInp.className = 'bcard-input bcard-name';
      sNInp.value = row.name || ''; sNInp.placeholder = 'ชื่อสินค้า *';
      sNInp.setAttribute('aria-label', 'ชื่อสินค้า');
      sNInp.oninput = function() { row.name = sNInp.value; };
      main.appendChild(sNInp);
      if (row.status === 'saving') main.appendChild(div('bulk-ai-note', 'กำลังบันทึก...'));
      if (row.origImg) {
        var undo = document.createElement('button'); undo.type = 'button'; undo.className = 'bulk-ai-undo';
        undo.textContent = '↩ ใช้รูปที่ถ่าย'; undo.onclick = function() { undoAiImage(row); };
        main.appendChild(undo);
      } else if (row.ai === 'done') {
        main.appendChild(div('bulk-ai-note', 'ไม่พบรูปสินค้า ใช้รูปที่ถ่าย'));
      }
      top.appendChild(main);
      var cdelBtn = document.createElement('button'); cdelBtn.type = 'button'; cdelBtn.className = 'bcard-del';
      cdelBtn.innerHTML = '×'; cdelBtn.setAttribute('aria-label', 'ลบแถวนี้');
      cdelBtn.onclick = function() { if (bulkSRows.length > 1) { bulkSRows.splice(idx, 1); rerender(); } };
      top.appendChild(cdelBtn);
      // Drag handle: drop this card on another to make it an option of that product
      // (only the handle starts a drag, so typing and selecting text still work)
      if (row.status !== 'done' && bulkSRows.length > 1) {
        var grip = document.createElement('span'); grip.className = 'bcard-grip mouse-only';
        grip.textContent = '⠿'; grip.title = 'ลากไปวางบนสินค้าอื่น เพื่อรวมเป็นตัวเลือกของสินค้านั้น';
        grip.addEventListener('mousedown', function() { card.draggable = true; });
        top.insertBefore(grip, top.firstChild);
        card.addEventListener('dragstart', function(e) { dragFrom = idx; card.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', 'row'); e.dataTransfer.effectAllowed = 'move'; } catch (x) {} });
        card.addEventListener('dragend', function() { card.draggable = false; card.classList.remove('dragging'); dragFrom = null; container.querySelectorAll('.bcard.drop-on').forEach(function(c) { c.classList.remove('drop-on'); }); });
      }
      card.addEventListener('dragover', function(e) {
        if (dragFrom === null || dragFrom === idx || row.status === 'done') return;
        e.preventDefault(); card.classList.add('drop-on');
      });
      card.addEventListener('dragleave', function(e) { if (!card.contains(e.relatedTarget)) card.classList.remove('drop-on'); });
      card.addEventListener('drop', function(e) {
        e.preventDefault(); card.classList.remove('drop-on');
        var f = dragFrom; dragFrom = null;
        if (f !== null && f !== idx) mergeAsOption(f, idx);
      });
      card.appendChild(top);

      var body = document.createElement('div'); body.className = 'bcard-body';

      // ── Price: chips + box ──
      var sPriceInp = document.createElement('input'); sPriceInp.value = row.price || '';
      sPriceInp.oninput = function() { row.price = sPriceInp.value; };
      body.appendChild(bField('ราคาเต็ม', makePriceChips(sPriceInp)));

      // ── Stock + barcode (single products; options carry their own) ──
      if (row.mode === 'single') {
        var sb = document.createElement('div'); sb.className = 'bcard-pair';
        sb.appendChild(bField('สต็อก', bInput('stock', '∞ ไม่จำกัด')));
        var bcWrap = document.createElement('div'); bcWrap.className = 'bcard-bc';
        var sIdInp = document.createElement('input'); sIdInp.type = 'text'; sIdInp.className = 'bcard-input bcard-mono';
        // A random placeholder code stays hidden — it's generated, not scanned
        sIdInp.value = row.idAuto ? '' : (row.id || ''); sIdInp.placeholder = 'อัตโนมัติ';
        sIdInp.oninput = function() {
          var v = sIdInp.value.trim();
          if (v) { row.id = v; row.idAuto = false; } else { row.id = generateRandomBarcode(); row.idAuto = true; }
        };
        var sScanBtn = document.createElement('button'); sScanBtn.type = 'button'; sScanBtn.className = 'bcard-scan';
        sScanBtn.innerHTML = uiIcon('camera'); sScanBtn.setAttribute('aria-label', 'สแกนบาร์โค้ด');
        sScanBtn.onclick = (function(inp,btn){ return function(){
          var tok='sbk_bc_'+Date.now(); var pop=window.open('','sbk_bc_'+idx,'width=420,height=600,resizable=yes');
          if(!pop){toast('กรุณาอนุญาต Pop-up','error');return;}
          btn.innerHTML=uiIcon('stop');btn.disabled=true;
          function srst(){btn.innerHTML=uiIcon('camera');btn.disabled=false;}
          window.__barcodeResultBridge=function(t,bc){if(t!==tok)return;inp.value=bc;row.id=bc;row.idAuto=false;delete window.__barcodeResultBridge;srst();try{if(pop&&!pop.closed)pop.close();}catch(e){}};
          pop.document.open();pop.document.write(makeScannerPopupHtml(tok));pop.document.close();
          var ck=setInterval(function(){try{if(pop&&!pop.closed&&pop.__barcodeResult){var rv=pop.__barcodeResult;clearInterval(ck);delete window.__barcodeResultBridge;inp.value=rv;row.id=rv;row.idAuto=false;srst();pop.close();return;}if(!pop||pop.closed){clearInterval(ck);delete window.__barcodeResultBridge;srst();}}catch(e2){clearInterval(ck);srst();}},250);
        };})(sIdInp,sScanBtn);
        bcWrap.appendChild(sIdInp); bcWrap.appendChild(sScanBtn);
        sb.appendChild(bField('บาร์โค้ด', bcWrap));
        body.appendChild(sb);
      }

      // ── More: deposit, yuan, has-options (collapsed; summary shows what's set) ──
      var more = document.createElement('details'); more.className = 'bcard-more';
      more.open = !!row.moreOpen || row.mode === 'options';
      more.ontoggle = function() { row.moreOpen = more.open; };
      var bits = [];
      if (Number(row.deposit)) bits.push('มัดจำ ฿' + row.deposit);
      if (Number(row.yuan)) bits.push('¥' + row.yuan);
      if (row.mode === 'options') bits.push(row.opts.length + ' ตัวเลือก');
      var sum = document.createElement('summary');
      sum.textContent = 'เพิ่มเติม' + (bits.length ? ' · ' + bits.join(' · ') : ' — มัดจำ, หยวน, ตัวเลือก');
      more.appendChild(sum);
      var mp = document.createElement('div'); mp.className = 'bcard-pair';
      mp.appendChild(bField('มัดจำ (฿)', bInput('deposit', '0')));
      mp.appendChild(bField('ราคาหยวน (¥)', bInput('yuan', '0')));
      more.appendChild(mp);
      var optTog = document.createElement('label'); optTog.className = 'bcard-check';
      var optChk = document.createElement('input'); optChk.type = 'checkbox'; optChk.checked = row.mode === 'options';
      optChk.onchange = function() {
        row.mode = optChk.checked ? 'options' : 'single';
        if (row.mode === 'options' && !row.opts.length) row.opts.push(makeBulkSOpt());
        rerender();
      };
      optTog.appendChild(optChk); optTog.appendChild(document.createTextNode(' สินค้ามีตัวเลือก (สี / แบบ / ไซส์)'));
      more.appendChild(optTog);
      // Same as dragging this card onto another (for phones, where drag doesn't work)
      var others = bulkSRows.filter(function(r) { return r !== row && r.status !== 'done'; });
      if (others.length && row.status !== 'done') {
        var mv = document.createElement('label'); mv.className = 'bcard-field bcard-merge';
        mv.appendChild(div('bcard-label', 'รวมเป็นตัวเลือกของสินค้าอื่น'));
        var mvSel = document.createElement('select'); mvSel.className = 'bcard-input';
        var o0 = document.createElement('option'); o0.value = ''; o0.textContent = '— เลือกสินค้าหลัก —'; mvSel.appendChild(o0);
        bulkSRows.forEach(function(r, j) {
          if (r === row || r.status === 'done') return;
          var op = document.createElement('option'); op.value = String(j); op.textContent = (j + 1) + '. ' + (r.name || '(ยังไม่มีชื่อ)'); mvSel.appendChild(op);
        });
        mvSel.onchange = function() { if (mvSel.value !== '') mergeAsOption(idx, Number(mvSel.value)); };
        mv.appendChild(mvSel);
        more.appendChild(mv);
      }
      body.appendChild(more);

      // ── Variants: one compact line each (photo · name · AI · delete / stock · barcode) ──
      if (row.mode === 'options') {
        var oSec = document.createElement('div'); oSec.className = 'bopt';
        var oHead = document.createElement('div'); oHead.className = 'bopt-head';
        oHead.appendChild(div('bcard-label', 'ตัวเลือกสินค้า (' + row.opts.length + ')'));
        var oMulti = document.createElement('input'); oMulti.type = 'file'; oMulti.accept = 'image/*'; oMulti.multiple = true; oMulti.hidden = true;
        oMulti.onchange = function() { if (oMulti.files.length) addOptionPhotos(row, oMulti.files); oMulti.value = ''; };
        var oMultiBtn = document.createElement('button'); oMultiBtn.type = 'button'; oMultiBtn.className = 'bopt-link';
        oMultiBtn.innerHTML = uiIcon('image') + ' หลายรูป'; oMultiBtn.title = 'เลือกหลายรูป — 1 รูปต่อ 1 ตัวเลือก';
        oMultiBtn.onclick = function() { oMulti.click(); };
        oHead.appendChild(oMulti); oHead.appendChild(oMultiBtn);
        oSec.appendChild(oHead);

        row.opts.forEach(function(opt, oi) {
          var oc = document.createElement('div'); oc.className = 'bopt-row';
          var oIB = makeBulkImgBox(opt.key, opt.image && !opt.image.startsWith('__pending__') ? opt.image : '', function(v) { opt.image = v; });
          oIB.el.classList.add('bopt-img');
          oc.appendChild(oIB.el);

          var oMain = document.createElement('div'); oMain.className = 'bopt-main';
          var oLine1 = document.createElement('div'); oLine1.className = 'bopt-line';
          var oNI = document.createElement('input'); oNI.type = 'text'; oNI.className = 'bcard-input';
          oNI.value = opt.name || ''; oNI.placeholder = 'ชื่อตัวเลือก';
          oNI.setAttribute('aria-label', 'ชื่อตัวเลือก ' + (oi + 1));
          oNI.oninput = function() { opt.name = oNI.value; };
          var oAi = document.createElement('button'); oAi.type = 'button'; oAi.className = 'bopt-ai';
          oAi.innerHTML = opt.ai === 'busy' ? '…' : uiIcon('sparkles'); oAi.disabled = opt.ai === 'busy';
          oAi.title = 'AI ตั้งชื่อตัวเลือกจากรูป'; oAi.setAttribute('aria-label', 'AI ตั้งชื่อตัวเลือกจากรูป');
          oAi.onclick = function() { identifyOption(row, opt); };
          var odel = document.createElement('button'); odel.type = 'button'; odel.className = 'bopt-del';
          odel.innerHTML = '×'; odel.setAttribute('aria-label', 'ลบตัวเลือกนี้');
          odel.onclick = function() { row.opts.splice(oi, 1); if (!row.opts.length) row.mode = 'single'; rerender(); };
          oLine1.appendChild(oNI); oLine1.appendChild(oAi); oLine1.appendChild(odel);
          oMain.appendChild(oLine1);

          var oLine2 = document.createElement('div'); oLine2.className = 'bopt-line';
          var oSI = document.createElement('input'); oSI.type = 'number'; oSI.min = '0'; oSI.inputMode = 'numeric';
          oSI.className = 'bcard-input bopt-stock'; oSI.placeholder = '∞ สต็อก';
          oSI.value = opt.stock !== undefined && opt.stock !== '' ? opt.stock : '';
          oSI.setAttribute('aria-label', 'สต็อกตัวเลือก ' + (oi + 1));
          oSI.oninput = function() { opt.stock = oSI.value; };
          var oBcI = document.createElement('input'); oBcI.type = 'text'; oBcI.className = 'bcard-input bcard-mono';
          oBcI.value = opt.idAuto ? '' : (opt.id || ''); oBcI.placeholder = 'อัตโนมัติ';
          oBcI.setAttribute('aria-label', 'บาร์โค้ดตัวเลือก ' + (oi + 1));
          oBcI.oninput = function() {
            var v = oBcI.value.trim();
            if (v) { opt.id = v; opt.idAuto = false; } else { opt.id = generateRandomBarcode(); opt.idAuto = true; }
          };
          var oBcScan = document.createElement('button'); oBcScan.type = 'button'; oBcScan.className = 'bcard-scan';
          oBcScan.innerHTML = uiIcon('camera'); oBcScan.setAttribute('aria-label', 'สแกนบาร์โค้ดตัวเลือก');
          oBcScan.onclick = (function(inp, btn) { return function() {
            var tok = 'sbkopt_' + Date.now(); var pop = window.open('', 'sbkopt_' + idx + '_' + oi, 'width=420,height=600,resizable=yes');
            if (!pop) { toast('กรุณาอนุญาต Pop-up', 'error'); return; }
            btn.innerHTML = uiIcon('stop'); btn.disabled = true;
            function rst2() { btn.innerHTML = uiIcon('camera'); btn.disabled = false; }
            function apply(bc) { inp.value = bc; opt.id = bc; opt.idAuto = false; rst2(); }
            window.__barcodeResultBridge = function(t, bc) { if (t !== tok) return; delete window.__barcodeResultBridge; apply(bc); try { if (pop && !pop.closed) pop.close(); } catch (e) {} };
            pop.document.open(); pop.document.write(makeScannerPopupHtml(tok)); pop.document.close();
            var ck2 = setInterval(function() { try { if (pop && !pop.closed && pop.__barcodeResult) { var rv = pop.__barcodeResult; clearInterval(ck2); delete window.__barcodeResultBridge; apply(rv); pop.close(); return; } if (!pop || pop.closed) { clearInterval(ck2); delete window.__barcodeResultBridge; rst2(); } } catch (e2) { clearInterval(ck2); rst2(); } }, 250);
          }; })(oBcI, oBcScan);
          oLine2.appendChild(oSI); oLine2.appendChild(oBcI); oLine2.appendChild(oBcScan);
          oMain.appendChild(oLine2);
          oc.appendChild(oMain);
          oSec.appendChild(oc);
        });

        var addOptBtn2 = document.createElement('button'); addOptBtn2.type = 'button'; addOptBtn2.className = 'bopt-add';
        addOptBtn2.textContent = '+ เพิ่มตัวเลือก';
        addOptBtn2.onclick = function() { row.opts.push(makeBulkSOpt()); rerender(); };
        oSec.appendChild(addOptBtn2);
        body.appendChild(oSec);
      }

      card.appendChild(body);
      container.appendChild(card);
    });
  }

  buildBulkSUI();

  openModal(prefill && prefill.length ? uiIcon('box') + ' ย้ายสินค้าเข้าคลัง' : uiIcon('clipboard') + ' เพิ่มสินค้าหลายรายการเข้าคลัง', '', function() {
    var valid = true;
    bulkSRows.forEach(function(r,i) {
      if (!r.name.trim()) { toast('สินค้า '+(i+1)+': กรุณากรอกชื่อสินค้า','error'); valid=false; }
      if (r.mode==='single' && !r.id.trim()) { toast('สินค้า '+(i+1)+': กรุณากรอก ID','error'); valid=false; }
      if (r.mode==='options' && !r.opts.length) { toast('สินค้า '+(i+1)+': กรุณาเพิ่มตัวเลือก','error'); valid=false; }
      if (r.mode==='options' && r.opts.some(function(o) { return !o.name.trim(); })) { toast('สินค้า '+(i+1)+': กรุณาตั้งชื่อทุกตัวเลือก (หรือกด ✨)','error'); valid=false; }
    });
    if (!valid) return;
    var sb2 = el('modalSave'); sb2.disabled=true; sb2.textContent='กำลังบันทึก...';
    // A retry after partial failure only resends the rows that did not save
    var todo2 = bulkSRows.filter(function(r) { return r.status !== 'done'; });
    var pending2 = todo2.length; var savedCount2 = bulkSRows.length - todo2.length;

    todo2.forEach(function(row) {
      row.status = 'saving';
      var sl0 = document.getElementById('bulkSList'); if (sl0) renderBulkSRows(sl0);

      function doSaveStockRow(imgUrl, resolvedOpts) {
        var optsStr = '';
        if (row.mode==='options' && resolvedOpts && resolvedOpts.length) {
          optsStr = resolvedOpts.map(function(o){ var n=(o.name||'').trim(),id2=(o.id||'').trim(); return id2?n+':'+id2:n; }).join(',');
        }
        var productData = {
          id: row.mode==='single'?(row.id.trim()||generateRandomBarcode()):'',
          name: row.name.trim(), image: imgUrl||'',
          price: Number(row.price)||0, deposit: Number(row.deposit)||0,
          yuan: Number(row.yuan)||0,
          stock: row.mode==='single'?(row.stock.trim()||''):'',
          status: 'Open'
        };
        var optItems = [];
        if (row.mode==='options' && resolvedOpts) {
          optItems = resolvedOpts.map(function(o){ return {id:(o.id||'').trim(), name:(o.name||'').trim(), image:o.image||'', stock:(o.stock===undefined?'':o.stock)}; });
        }
        google.script.run
          .withSuccessHandler(function(r) {
            try { var res=JSON.parse(r); row.status=res.status==='Success'?'done':'error'; if(res.status==='Success') savedCount2++; } catch(e){ row.status='error'; }
            pending2--; var sl2=document.getElementById('bulkSList'); if(sl2) renderBulkSRows(sl2);
            if(pending2===0){ sb2.disabled=false; sb2.textContent='บันทึกทั้งหมด'; toast('บันทึกแล้ว '+savedCount2+'/'+bulkSRows.length+' รายการ',savedCount2===bulkSRows.length?'success':'error'); if(savedCount2===bulkSRows.length) setTimeout(function(){closeModal(); if(prefill && prefill.length) switchPanel('stock'); else loadStock(renderStockContent);},800); }
          })
          .withFailureHandler(function() {
            row.status='error'; pending2--; var sl3=document.getElementById('bulkSList'); if(sl3) renderBulkSRows(sl3);
            if(pending2===0){sb2.disabled=false;sb2.textContent='บันทึกทั้งหมด';}
          })
          .adminCreateStockProduct(productData, optItems);
      }

      // Resolve option images then main image
      function resolveSOpts(mainImgUrl) {
        if (!row.opts || !row.opts.length) { doSaveStockRow(mainImgUrl, []); return; }
        var oUp = row.opts.filter(function(o){ return pendingImg[o.key]; });
        if (!oUp.length) { doSaveStockRow(mainImgUrl, row.opts); return; }
        var op = oUp.length;
        oUp.forEach(function(o) {
          var oKey = o.key;
          google.script.run
            .withSuccessHandler(function(r){delete pendingImg[oKey];var url='';try{var res=JSON.parse(r);if(res.status==='Success')url=res.url;}catch(ex){}o.image=url;op--;if(op===0)doSaveStockRow(mainImgUrl,row.opts);})
            .withFailureHandler(function(){delete pendingImg[oKey];op--;if(op===0)doSaveStockRow(mainImgUrl,row.opts);})
            .adminUploadImage(pendingImg[oKey]);
        });
      }

      var sPKey = row.key;
      if (pendingImg[sPKey]) {
        var sb64 = pendingImg[sPKey];
        google.script.run
          .withSuccessHandler(function(r){delete pendingImg[sPKey];var url='';try{var res=JSON.parse(r);if(res.status==='Success')url=res.url;}catch(ex){}row.image=url;resolveSOpts(url);})
          .withFailureHandler(function(){delete pendingImg[sPKey];resolveSOpts('');})
          .adminUploadImage(sb64);
      } else {
        resolveSOpts(row.image&&!row.image.startsWith('__pending__')?row.image.trim():'');
      }
    });
  }, 'บันทึกทั้งหมด');

  el('modal').classList.add('open');

  // Remember unsaved rows when the window closes (saved rows are dropped;
  // when everything saved there is nothing left to keep)
  if (!prefill) _bulkStockLive = function() {
    _bulkStockLive = null;
    if (!document.getElementById('bulkSList') || el('modalTitle').textContent.indexOf('เพิ่มสินค้าหลายรายการ') === -1) return;
    var rows = bulkSRows.filter(function(r) {
      if (r.status === 'done') return false;
      // a row holding only the price carried over from the row above counts as empty
      return r.name.trim() || rowImage(r) || String(r.stock).trim() || !r.idAuto || r.opts.length;
    });
    if (!rows.length) { _bulkStockDraft = null; return; }
    var images = {};
    rows.forEach(function(r) {
      if (pendingImg[r.key]) images[r.key] = pendingImg[r.key];
      r.opts.forEach(function(o) { if (pendingImg[o.key]) images[o.key] = pendingImg[o.key]; });
    });
    rows = JSON.parse(JSON.stringify(rows));
    rows.forEach(function(r) { r.status = 'pending'; if (r.ai === 'busy') r.ai = ''; r.opts.forEach(function(o) { if (o.ai === 'busy') o.ai = ''; }); });
    _bulkStockDraft = { rows: rows, keySeq: keySeq, images: images };
  };
}


function appendLinkedProductSyncOption(container, inputId, linkedListCount) {
  var count = Number(linkedListCount) || 0;
  var wrap = document.createElement('div');
  wrap.className = 'sf-full';
  wrap.style.cssText = 'display:flex;align-items:flex-start;gap:9px;padding:11px 13px;background:var(--primary-light);border:1.5px solid var(--primary);border-radius:10px;';

  // Always on: catalog edits follow to the imported copies (quantities stay per list)
  var checkbox = document.createElement('input');
  checkbox.type = 'checkbox'; checkbox.id = inputId;
  checkbox.checked = count > 0; checkbox.hidden = true;
  wrap.insertAdjacentHTML('beforeend', uiIcon(count ? 'link' : 'help'));

  var textWrap = document.createElement('span');
  var title = document.createElement('strong');
  title.textContent = count ? 'อัปเดตสินค้าใน ' + count + ' รายการสั่งซื้อให้อัตโนมัติ' : 'ยังไม่ได้นำเข้ารายการไหน';
  var note = document.createElement('span');
  note.style.cssText = 'display:block;margin-top:3px;font-size:0.75rem;color:var(--text-2);line-height:1.45;';
  note.textContent = count
    ? 'ชื่อ ราคา รูปภาพ สถานะ และตัวเลือก จะเปลี่ยนตามคลัง — จำนวนคงเหลือของแต่ละรายการไม่เปลี่ยน'
    : 'ยังไม่มีสินค้าในรายการสั่งซื้อที่เชื่อมกับคลังนี้ — นำเข้าแล้วจะเชื่อมให้เอง';
  textWrap.appendChild(title); textWrap.appendChild(note);
  wrap.appendChild(checkbox); wrap.appendChild(textWrap); container.appendChild(wrap);
  return checkbox;
}

function openEditStockModal(prod) {
  // Same layout as the list-product edit. A product with variants keeps stock
  // and barcodes per variant, so its own stock/barcode fields are hidden.
  el('modalBody').innerHTML = '';
  var hasKids = !!(prod.children && prod.children.length);
  var form = div('epform'); el('modalBody').appendChild(form);
  form.appendChild(fkPhotoName('sepImage', prod.image, 'sepName', prod.name, 'ชื่อสินค้า *'));
  var priceInp = document.createElement('input'); priceInp.id = 'sepPrice'; priceInp.value = prod.price;
  form.appendChild(fkField('ราคาเต็ม', makePriceChips(priceInp)));
  var pair = div('bcard-pair ep-pair');
  pair.appendChild(fkField('มัดจำ (฿)', fkInput('sepDeposit', 'number', prod.deposit, '0'), 'sepDeposit'));
  if (hasKids) pair.appendChild(fkField('ราคาหยวน (¥)', fkInput('sepYuan', 'number', prod.yuan || 0, '0'), 'sepYuan'));
  else pair.appendChild(fkField('สต็อก', fkStock('sepStock', prod.stock), 'sepStock'));
  form.appendChild(pair);
  if (!hasKids) {
    fkBarcode('sepId', prod.id).forEach(function(n) { form.appendChild(n); });
    var more = fkMore('เพิ่มเติม — ราคาหยวน', false);
    more.appendChild(fkField('ราคาหยวน (¥)', fkInput('sepYuan', 'number', prod.yuan || 0, '0'), 'sepYuan'));
    form.appendChild(more);
  }

  // Variants: one compact row each; ✎ opens the variant editor
  var vs = div('ep-variants');
  vs.appendChild(div('bcard-label', 'ตัวเลือกสินค้า' + (hasKids ? ' (' + prod.children.length + ')' : '')));
  (prod.children || []).forEach(function(child) {
    var row = div('ep-vrow');
    var th = div('ep-vthumb');
    if (child.image) { var ci = document.createElement('img'); ci.src = cdnThumb(child.image, 160); ci.alt = ''; ci.loading = 'lazy'; th.appendChild(ci); }
    row.appendChild(th);
    var info = div('ep-vinfo');
    var vn = div('ep-vname'); vn.textContent = child.name; info.appendChild(vn);
    var vb = div('ep-vcode'); vb.textContent = child.id || '—'; info.appendChild(vb);
    row.appendChild(info);
    var st = document.createElement('span');
    if (child.stock === null || child.stock === undefined) { st.className = 'stock-count-badge inf'; st.textContent = '∞'; }
    else { st.className = 'stock-count-badge ' + (child.stock <= 3 ? 'low' : 'ok'); st.textContent = child.stock; }
    row.appendChild(st);
    var eb = makeBtn('btn-icon', SVG_EDIT); eb.setAttribute('aria-label', 'แก้ไขตัวเลือก ' + child.name);
    eb.onclick = function() { closeModal(); setTimeout(function() { openEditStockChildModal(child, prod); }, 100); };
    row.appendChild(eb);
    vs.appendChild(row);
  });
  // New variants typed here are created on save
  var newOptSection = document.createElement('div'); newOptSection.id = 'sepNewOptSection';
  newOptSection.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
  vs.appendChild(newOptSection);
  var addChildBtnEl = document.createElement('button'); addChildBtnEl.type = 'button'; addChildBtnEl.className = 'bopt-add';
  addChildBtnEl.textContent = '+ เพิ่มตัวเลือก';
  addChildBtnEl.onclick = function() { addNewOptionRow('sepNewOptSection', newOptSection.querySelectorAll('.opt-card').length, ''); };
  vs.appendChild(addChildBtnEl);
  form.appendChild(vs);

  appendLinkedProductSyncOption(form, 'sepSyncLinked', prod.linkedListCount);

  // Delete lives here, not on the warehouse card, so a stray tap can't hit it
  var danger = div('edit-danger');
  danger.appendChild(makeBtn('btn btn-danger btn-sm', uiIcon('trash') + ' ลบสินค้านี้ออกจากคลัง', function() { closeModal(); confirmDeleteStockProduct(prod); }));
  form.appendChild(danger);

  openModal(uiIcon('edit') + ' แก้ไขสินค้า', '', function() {
    var name = el('sepName').value.trim(), id = el('sepId') ? el('sepId').value.trim() : prod.id;
    if (!name) { toast('กรุณากรอกชื่อสินค้า', 'error'); return; }
    stopBarcodeScanner();
    var saveBtn6 = el('modalSave'); saveBtn6.disabled = true; saveBtn6.textContent = 'กำลังบันทึก...';
    var syncLinked = !!(el('sepSyncLinked') && el('sepSyncLinked').checked);

    function finishStockEdit(addedOptions) {
      function finish(message, type) {
        saveBtn6.disabled = false; saveBtn6.textContent = 'บันทึกการแก้ไข';
        closeModal(); toast(message, type || 'success'); loadStock(renderStockContent);
      }
      var baseMessage = addedOptions
        ? 'แก้ไขและเพิ่ม ' + addedOptions + ' ตัวเลือกแล้ว!'
        : 'แก้ไขแล้ว!';
      if (!syncLinked) { finish(baseMessage); return; }

      google.script.run.withSuccessHandler(function(syncResult) {
        try {
          var syncRes = JSON.parse(syncResult);
          if (syncRes.status === 'Success') {
            finish(baseMessage + ' อัปเดต ' + (syncRes.updatedLists || 0) + ' รายการสั่งซื้อ');
          } else {
            finish(baseMessage + ' แต่ซิงก์รายการไม่สำเร็จ: ' + (syncRes.message || 'เกิดข้อผิดพลาด'), 'error');
          }
        } catch(e) { finish(baseMessage + ' แต่ซิงก์รายการไม่สำเร็จ', 'error'); }
      }).adminSyncStockProductToLinked(prod.rowIndex);
    }

    // Collect new inline options
    var newOpts = collectOptionRows('sepNewOptSection');

    resolveImage('sepImage', function(imgUrl) {
      resolveAllOptionImages(newOpts, function(resolvedNewOpts) {
        // First update parent row
        google.script.run.withSuccessHandler(function(r) {
          try {
            var res = JSON.parse(r);
            if (res.status !== 'Success') {
              saveBtn6.disabled = false; saveBtn6.textContent = 'บันทึกการแก้ไข';
              toast(res.message || 'เกิดข้อผิดพลาด', 'error'); return;
            }
            // Then append new children if any
            if (!resolvedNewOpts.length) { finishStockEdit(0); return; }
            var pend = resolvedNewOpts.length;
            var ok = 0;
            resolvedNewOpts.forEach(function(opt) {
              google.script.run.withSuccessHandler(function(r2) {
                try { var res2 = JSON.parse(r2); if (res2.status === 'Success') ok++; } catch(ex) {}
                pend--;
                if (pend === 0) finishStockEdit(ok);
              }).adminAppendStockChild(prod.rowIndex, { id: opt.id, name: opt.name, image: opt.image || '', stock: opt.stock });
            });
          } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
        }).adminUpdateStockRow(prod.rowIndex, 0, id, name,
            imgUrl || prod.image, el('sepPrice').value, el('sepDeposit').value,
            el('sepYuan').value, el('sepStock') ? el('sepStock').value : prod.stock, prod.status);
      });
    });
  }, 'บันทึกการแก้ไข');
  el('modal').classList.add('open');
}

// Open modal to add a NEW child option to an existing parent product
function openAddStockChildModal(parent) {
  el('modalBody').innerHTML = '';
  var form = div('epform'); el('modalBody').appendChild(form);
  form.appendChild(fkParentChip(parent.name));
  form.appendChild(fkPhotoName('scaImage', '', 'scaName', '', 'ชื่อตัวเลือก *'));
  fkBarcode('scaId', '', 'บาร์โค้ดตัวเลือก').forEach(function(n) { form.appendChild(n); });
  form.appendChild(fkField('สต็อก', fkStock('scaStock', ''), 'scaStock'));
  appendLinkedProductSyncOption(form, 'scaSyncLinked', parent.linkedListCount);

  openModal(uiIcon('plus') + ' เพิ่มตัวเลือก: ' + escapeHtml(parent.name), '', function() {
    var name = el('scaName').value.trim(), id = el('scaId').value.trim();
    if (!name) { toast('กรุณากรอกชื่อตัวเลือก', 'error'); return; }
    stopBarcodeScanner();
    var sb = el('modalSave'); sb.disabled = true; sb.textContent = 'กำลังบันทึก...';
    var syncLinked = !!(el('scaSyncLinked') && el('scaSyncLinked').checked);
    resolveImage('scaImage', function(imgUrl) {
      // Create product object and one option
      var productData = { id: parent.id, name: parent.name, image: parent.image || '', price: parent.price, deposit: parent.deposit, yuan: parent.yuan, stock: '', status: parent.status || 'Open' };
      // We add a new row at the sheet level — use adminCreateStockProduct with just one option
      google.script.run.withSuccessHandler(function(r) {
        try {
          var res = JSON.parse(r);
          if (res.status !== 'Success') {
            sb.disabled = false; sb.textContent = 'เพิ่มตัวเลือก';
            toast(res.message || 'เกิดข้อผิดพลาด', 'error'); return;
          }
          if (!syncLinked) {
            closeModal(); toast('เพิ่มตัวเลือกแล้ว!', 'success'); loadStock(renderStockContent); return;
          }
          google.script.run.withSuccessHandler(function(syncResult) {
            sb.disabled = false; sb.textContent = 'เพิ่มตัวเลือก';
            try {
              var syncRes = JSON.parse(syncResult);
              closeModal();
              if (syncRes.status === 'Success') {
                toast('เพิ่มตัวเลือกแล้ว และอัปเดต ' + (syncRes.updatedLists || 0) + ' รายการสั่งซื้อ', 'success');
              } else {
                toast('เพิ่มตัวเลือกแล้ว แต่ซิงก์รายการไม่สำเร็จ: ' + (syncRes.message || 'เกิดข้อผิดพลาด'), 'error');
              }
              loadStock(renderStockContent);
            } catch(ex2) { closeModal(); toast('เพิ่มตัวเลือกแล้ว แต่ซิงก์รายการไม่สำเร็จ', 'error'); loadStock(renderStockContent); }
          }).adminSyncStockProductToLinked(parent.rowIndex);
        } catch(ex) {
          sb.disabled = false; sb.textContent = 'เพิ่มตัวเลือก';
          toast('เกิดข้อผิดพลาด', 'error');
        }
      }).adminAppendStockChild(parent.rowIndex, { id: id, name: name, image: imgUrl || '', stock: el('scaStock').value });
    });
  }, 'เพิ่มตัวเลือก');
  el('modal').classList.add('open');
}

// ── Edit child (option) row ──
function openEditStockChildModal(child, parent) {
  el('modalBody').innerHTML = '';
  var form = div('epform'); el('modalBody').appendChild(form);
  form.appendChild(fkParentChip(parent.name));
  form.appendChild(fkPhotoName('scImage', child.image, 'scName', child.name, 'ชื่อตัวเลือก *'));
  fkBarcode('scId', child.id, 'บาร์โค้ดตัวเลือก *').forEach(function(n) { form.appendChild(n); });
  form.appendChild(fkField('สต็อก', fkStock('scStock', child.stock), 'scStock'));
  appendLinkedProductSyncOption(form, 'scSyncLinked', parent.linkedListCount);

  openModal(uiIcon('edit') + ' แก้ไขตัวเลือก', '', function() {
    var name = el('scName').value.trim(), id = el('scId').value.trim();
    if (!name) { toast('กรุณากรอกชื่อตัวเลือก', 'error'); return; }
    stopBarcodeScanner();
    var saveBtn7 = el('modalSave'); saveBtn7.disabled = true; saveBtn7.textContent = 'กำลังบันทึก...';
    var syncLinked = !!(el('scSyncLinked') && el('scSyncLinked').checked);
    resolveImage('scImage', function(imgResolved) {
      var finalImg = imgResolved || child.image || parent.image || '';
      google.script.run.withSuccessHandler(function(r) {
        try {
          var res = JSON.parse(r);
          if (res.status !== 'Success') {
            saveBtn7.disabled = false; saveBtn7.textContent = 'บันทึกการแก้ไข';
            toast(res.message || 'เกิดข้อผิดพลาด', 'error'); return;
          }
          if (!syncLinked) {
            closeModal(); toast('แก้ไขตัวเลือกแล้ว!', 'success'); loadStock(renderStockContent); return;
          }
          google.script.run.withSuccessHandler(function(syncResult) {
            saveBtn7.disabled = false; saveBtn7.textContent = 'บันทึกการแก้ไข';
            try {
              var syncRes = JSON.parse(syncResult);
              closeModal();
              if (syncRes.status === 'Success') {
                toast('แก้ไขตัวเลือกแล้ว และอัปเดต ' + (syncRes.updatedLists || 0) + ' รายการสั่งซื้อ', 'success');
              } else {
                toast('แก้ไขตัวเลือกแล้ว แต่ซิงก์รายการไม่สำเร็จ: ' + (syncRes.message || 'เกิดข้อผิดพลาด'), 'error');
              }
              loadStock(renderStockContent);
            } catch(ex2) { closeModal(); toast('แก้ไขตัวเลือกแล้ว แต่ซิงก์รายการไม่สำเร็จ', 'error'); loadStock(renderStockContent); }
          }).adminSyncStockProductToLinked(parent.rowIndex);
        } catch(e) {
          saveBtn7.disabled = false; saveBtn7.textContent = 'บันทึกการแก้ไข';
          toast('เกิดข้อผิดพลาด', 'error');
        }
      }).adminUpdateStockRow(child.rowIndex, 1, id, name,
          finalImg, parent.price, parent.deposit, parent.yuan,
          el('scStock').value, parent.status);
    });
  }, 'บันทึกการแก้ไข');
  el('modal').classList.add('open');
}

function confirmDeleteStockProduct(prod) {
  el('modalBody').innerHTML = '';
  var wrap = document.createElement('div'); wrap.style.cssText = 'text-align:center;padding:8px 0;';
  wrap.innerHTML = '<div style="font-size:2.5rem;margin-bottom:12px;">' + uiIcon('warn') + '</div>' +
    '<div style="font-weight:700;font-size:0.95rem;margin-bottom:8px;">ยืนยันการลบ?</div>' +
    '<div style="font-size:0.85rem;color:var(--text-2);">ลบ <strong>' + escapeHtml(prod.name) + '</strong>' +
    (prod.children.length ? ' และ ' + prod.children.length + ' ตัวเลือก' : '') + '</div>';
  el('modalBody').appendChild(wrap);
  openModal(uiIcon('trash') + ' ลบสินค้า', '', function() {
    var saveBtn8 = el('modalSave'); saveBtn8.disabled = true; saveBtn8.textContent = 'กำลังลบ...';
    var childRows = prod.children.map(function(c) { return c.rowIndex; });
    google.script.run.withSuccessHandler(function(r) {
      saveBtn8.disabled = false;
      try {
        var res = JSON.parse(r);
        if (res.status === 'Success') { closeModal(); toast('ลบสินค้าแล้ว' + photoNote(res.photos), 'success'); loadStock(renderStockContent); }
        else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
      } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
    }).adminDeleteStockProduct(prod.rowIndex, childRows);
  }, 'ลบ');
  el('modalSave').className = 'btn btn-danger';
  el('modal').classList.add('open');
}

function confirmDeleteSelectedStock(picked) {
  if (!picked || !picked.length) return;
  var rows = picked.map(function(p) { return String(p.rowIndex); });
  var kids = picked.reduce(function(s, p) { return s + (p.children ? p.children.length : 0); }, 0);
  var isAll = picked.length === stockCache.length;
  el('modalBody').innerHTML = '';
  var wrap = document.createElement('div'); wrap.style.cssText = 'text-align:center;padding:8px 0;';
  wrap.innerHTML = '<div style="font-size:2.5rem;margin-bottom:12px;">' + uiIcon('warn') + '</div>' +
    '<div style="font-weight:700;font-size:0.95rem;margin-bottom:8px;">' + (isAll ? 'ลบสินค้าทั้งหมดในคลัง?' : 'ยืนยันการลบ?') + '</div>' +
    '<div style="font-size:0.85rem;color:var(--text-2);">ลบ <strong>' + picked.length + ' รายการ</strong>' +
    (kids ? ' (รวม ' + kids + ' ตัวเลือก)' : '') + ' ออกจากคลัง<br>' +
    '<span style="color:var(--text-3);">สินค้าที่นำเข้าไปในรายการสั่งซื้อแล้วจะยังอยู่ แต่จะไม่ลิงก์กับคลังอีก · ย้อนกลับไม่ได้</span></div>';
  el('modalBody').appendChild(wrap);
  openModal(uiIcon('trash') + ' ลบสินค้าที่เลือก', '', function() {
    var btn = el('modalSave'); btn.disabled = true; btn.textContent = 'กำลังลบ...';
    google.script.run.withSuccessHandler(function(r) {
      btn.disabled = false;
      try {
        var res = JSON.parse(r);
        if (res.status === 'Success') {
          closeModal(); toast('ลบสินค้าแล้ว ' + (res.deleted || 0) + ' รายการ' + photoNote(res.photos), 'success');
          picked.forEach(whUnpick);
          loadStock(renderStockContent);
        } else { btn.textContent = 'ลบ'; toast(res.message || 'เกิดข้อผิดพลาด', 'error'); loadStock(renderStockContent); }
      } catch(e) { btn.textContent = 'ลบ'; toast('เกิดข้อผิดพลาด', 'error'); }
    }).adminDeleteStockProductsBulk(rows);
  }, 'ลบ ' + picked.length + ' รายการ');
  el('modalSave').className = 'btn btn-danger';
  el('modal').classList.add('open');
}

// ════════════════════════════════
// RESTOCK NOTIFY PANEL
// ════════════════════════════════
function renderRestockPanel() {
  setTopbar('แจ้งเตือนสั่งของ', 'ส่งอีเมล + เพิ่มลงปฏิทิน');
  el('topbarActions').innerHTML = '';

  var wrap = document.createElement('div');
  var card = div('section-card');
  card.appendChild(div('section-card-header', '<div class="section-card-title">' + uiIcon('cart') + ' ตั้งค่าการแจ้งเตือน</div>'));

  var row1 = document.createElement('div'); row1.className = 'rst-row'; row1.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;';

  var shopWrap = div('modal-field'); shopWrap.style.margin = '0';
  var shopLbl = document.createElement('label'); shopLbl.textContent = 'รายการสั่งซื้อ';
  var shopSel = document.createElement('select'); shopSel.id = 'rstShop';
  shopSel.style.cssText = 'width:100%;padding:9px 12px;border:1.5px solid var(--border-strong);border-radius:var(--radius-sm);font-size:0.85rem;font-family:var(--font);';
  var defO = document.createElement('option'); defO.value = ''; defO.textContent = '-- เลือกรายการ --'; shopSel.appendChild(defO);
  var vl = getVisibleLists();
  for (var i = 0; i < vl.length; i++) {
    var o = document.createElement('option'); o.value = vl[i].sheetId; o.textContent = vl[i].name;
    if (vl[i].sheetId === selectedSheetId && selectedSheetId !== 'ALL') o.selected = true;
    shopSel.appendChild(o);
  }
  shopWrap.appendChild(shopLbl); shopWrap.appendChild(shopSel); row1.appendChild(shopWrap);

  var dateWrap = div('modal-field'); dateWrap.style.margin = '0';
  var dateLbl = document.createElement('label'); dateLbl.textContent = 'วันที่ต้องไปซื้อของ';
  var dateInp = document.createElement('input'); dateInp.type = 'date'; dateInp.id = 'rstDate';
  dateInp.style.cssText = 'width:100%;padding:9px 12px;border:1.5px solid var(--border-strong);border-radius:var(--radius-sm);font-size:0.85rem;font-family:var(--font);';
  var def7 = new Date(); def7.setDate(def7.getDate() + 7);
  dateInp.value = def7.toISOString().split('T')[0];
  dateWrap.appendChild(dateLbl); dateWrap.appendChild(dateInp); row1.appendChild(dateWrap);
  card.appendChild(row1);

  var noteWrap = div('modal-field'); noteWrap.style.margin = '12px 0';
  var noteLbl = document.createElement('label'); noteLbl.textContent = 'หมายเหตุ (ไม่บังคับ)';
  var noteInp = document.createElement('input'); noteInp.type = 'text'; noteInp.id = 'rstNote';
  noteInp.placeholder = 'เช่น ไปซื้อที่ MBK / ของต้องเข้าก่อน 10/5';
  noteInp.style.cssText = 'width:100%;padding:9px 12px;border:1.5px solid var(--border-strong);border-radius:var(--radius-sm);font-size:0.85rem;font-family:var(--font);';
  noteWrap.appendChild(noteLbl); noteWrap.appendChild(noteInp); card.appendChild(noteWrap);

  var emailSection = div('modal-field'); emailSection.style.margin = '12px 0';
  var emailLbl = document.createElement('label'); emailLbl.textContent = 'ส่งอีเมลถึง (เลือกได้หลายคน)';
  var emailBox = div(''); emailBox.id = 'rstEmailBox';
  emailBox.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;padding:10px;border:1.5px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--surface-2);min-height:44px;';
  emailBox.innerHTML = '<span style="font-size:0.8rem;color:var(--text-3);">กำลังโหลดรายชื่อ...</span>';
  emailSection.appendChild(emailLbl); emailSection.appendChild(emailBox); card.appendChild(emailSection);

  var optRow = document.createElement('div'); optRow.className = 'rst-row'; optRow.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0;';

  var calCard = div('section-card'); calCard.style.cssText = 'padding:14px;margin:0;';
  var calHeader = document.createElement('div'); calHeader.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:6px;';
  var calChk = document.createElement('input'); calChk.type = 'checkbox'; calChk.id = 'rstCal'; calChk.checked = true;
  calChk.style.cssText = 'width:16px;height:16px;accent-color:var(--primary);cursor:pointer;';
  var calLbl2 = document.createElement('label'); calLbl2.htmlFor = 'rstCal'; calLbl2.textContent = 'เพิ่มใน Google Calendar';
  calLbl2.style.cssText = 'font-size:0.85rem;font-weight:600;color:var(--text);cursor:pointer;';
  calHeader.appendChild(calChk); calHeader.appendChild(calLbl2); calCard.appendChild(calHeader);
  var calDesc = document.createElement('div'); calDesc.style.cssText = 'font-size:0.76rem;color:var(--text-3);line-height:1.5;';
  calDesc.textContent = 'สร้าง event วันที่เลือก พร้อม reminder 1 วันก่อน และแนบรายการสินค้าไว้ในคำอธิบาย';
  calCard.appendChild(calDesc); optRow.appendChild(calCard);

  var previewCard = div('section-card'); previewCard.style.cssText = 'padding:14px;margin:0;cursor:pointer;'; previewCard.id = 'rstPreviewCard';
  var pvHeader = div('section-card-title', uiIcon('eye') + ' ดูตัวอย่างข้อมูล');
  pvHeader.style.cssText = 'font-size:0.85rem;font-weight:600;color:var(--text);margin-bottom:4px;';
  var pvDesc = document.createElement('div'); pvDesc.style.cssText = 'font-size:0.76rem;color:var(--text-3);';
  pvDesc.textContent = 'โหลดข้อมูลจากชีต Summary Order เพื่อตรวจสอบก่อนส่ง';
  previewCard.appendChild(pvHeader); previewCard.appendChild(pvDesc);
  previewCard.onclick = loadRestockPreview;
  optRow.appendChild(previewCard);
  card.appendChild(optRow);

  var sendBtn = makeBtn('btn btn-primary', uiIcon('mail') + ' ส่งแจ้งเตือน', sendRestockNotify);
  sendBtn.id = 'rstSendBtn';
  sendBtn.style.cssText = 'width:100%;padding:14px;font-size:1rem;margin-top:8px;';
  card.appendChild(sendBtn);
  wrap.appendChild(card);

  var previewArea = document.createElement('div'); previewArea.id = 'rstPreview';
  wrap.appendChild(previewArea);

  el('content').innerHTML = ''; el('content').appendChild(wrap);

  google.script.run.withSuccessHandler(function(r) {
    var emailBox2 = el('rstEmailBox'); if (!emailBox2) return;
    emailBox2.innerHTML = '';
    try {
      var res = JSON.parse(r);
      if (res.status === 'Success') {
        for (var i = 0; i < res.emails.length; i++) {
          var em = res.emails[i];
          var chip = document.createElement('label');
          chip.style.cssText = 'display:inline-flex;align-items:center;gap:6px;background:var(--primary-light);border:1.5px solid var(--primary);border-radius:20px;padding:5px 12px;font-size:0.8rem;cursor:pointer;transition:all 0.15s;';
          var chk2 = document.createElement('input'); chk2.type = 'checkbox'; chk2.value = em; chk2.checked = true;
          chk2.style.cssText = 'accent-color:var(--primary);cursor:pointer;';
          chk2.onchange = function() {
            var p = this.parentElement;
            if (p) { p.style.borderColor = this.checked ? 'var(--primary)' : 'var(--border-strong)'; p.style.background = this.checked ? 'var(--primary-light)' : 'var(--surface)'; }
          };
          chip.appendChild(chk2);
          var emailTxt = document.createElement('span'); emailTxt.textContent = em; emailTxt.style.color = 'var(--text)';
          chip.appendChild(emailTxt); emailBox2.appendChild(chip);
        }
      } else { emailBox2.innerHTML = '<span style="font-size:0.8rem;color:var(--error);">โหลดรายชื่อไม่สำเร็จ</span>'; }
    } catch(ex) { emailBox2.innerHTML = '<span style="font-size:0.8rem;color:var(--error);">เกิดข้อผิดพลาด</span>'; }
  }).adminGetNotifyEmails();

  if (shopSel.value) { setTimeout(loadRestockPreview, 300); }
  shopSel.onchange = function() { el('rstPreview').innerHTML = ''; };
}

function loadRestockPreview() {
  var sheetId = el('rstShop') && el('rstShop').value;
  if (!sheetId) { toast('กรุณาเลือกรายการสั่งซื้อก่อน', 'error'); return; }
  var area = el('rstPreview'); if (!area) return;
  area.innerHTML = ''; area.appendChild(makeSpinner());
  google.script.run.withSuccessHandler(function(r) {
    area.innerHTML = '';
    try {
      var res = JSON.parse(r);
      if (res.status !== 'Success') { area.appendChild(div('state-empty', uiIcon('warn') + ' ' + escapeHtml(res.message))); return; }
      renderRestockPreview(res.rows, area);
    } catch(e) { area.appendChild(div('state-empty', 'เกิดข้อผิดพลาด')); }
  }).adminGetSummaryOrder(sheetId);
}

function renderRestockPreview(rows, area) {
  if (!rows || !rows.length) { area.appendChild(div('state-empty', uiIcon('inbox') + ' ไม่มีข้อมูลในชีต Summary Order')); return; }
  var active = rows.filter(function(r) { return r.qty > 0; });
  var allCount = rows.filter(function(r) { return r.name; }).length;
  var card = div('section-card');
  var hdr2 = div('section-card-header');
  hdr2.appendChild(div('section-card-title', uiIcon('clipboard') + ' ตัวอย่างข้อมูลที่จะส่ง (' + active.length + ' รายการ / ทั้งหมด ' + allCount + ')'));
  card.appendChild(hdr2);
  var totalYuan = 0, totalTHB = 0;
  for (var i = 0; i < active.length; i++) { totalYuan += active[i].totalYuan; totalTHB += active[i].totalTHB; }
  var sr = div('stat-row'); sr.style.marginBottom = '14px';
  sr.appendChild(makeStat('รายการที่มีออเดอร์', active.length, 'primary'));
  sr.appendChild(makeStat('รวมหยวน', '¥' + totalYuan, ''));
  sr.appendChild(makeStat('รวม THB', '฿' + totalTHB.toLocaleString(), 'success'));
  card.appendChild(sr);
  var scrl = document.createElement('div'); scrl.style.overflowX = 'auto';
  var tbl = document.createElement('table'); tbl.className = 'data-table';
  tbl.innerHTML = '<thead><tr><th>สินค้า</th><th style="text-align:center;">จำนวน</th><th style="text-align:right;">ราคา/หยวน</th><th style="text-align:right;">รวมหยวน</th><th style="text-align:right;">ราคา/THB</th><th style="text-align:right;">รวม THB</th></tr></thead>';
  var tbody = document.createElement('tbody');
  for (var j = 0; j < active.length; j++) {
    var row2 = active[j];
    var tr = document.createElement('tr');
    var cells = [
      { text: row2.name, style: 'font-weight:600;font-size:0.82rem;' },
      { text: row2.qty, style: 'text-align:center;font-weight:700;color:var(--primary);' },
      { text: '¥' + row2.priceYuan, style: 'text-align:right;' },
      { text: '¥' + row2.totalYuan, style: 'text-align:right;font-weight:600;' },
      { text: '฿' + row2.priceTHB.toLocaleString(), style: 'text-align:right;' },
      { text: '฿' + row2.totalTHB.toLocaleString(), style: 'text-align:right;font-weight:700;color:var(--success);' }
    ];
    for (var k = 0; k < cells.length; k++) {
      var td = document.createElement('td'); td.style.cssText = cells[k].style; td.textContent = cells[k].text; tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  tbl.appendChild(tbody); scrl.appendChild(tbl); card.appendChild(scrl); area.appendChild(card);
}

function sendRestockNotify() {
  var sheetId = el('rstShop') && el('rstShop').value;
  if (!sheetId) { toast('กรุณาเลือกรายการสั่งซื้อ', 'error'); return; }
  var buyDate = el('rstDate') && el('rstDate').value;
  if (!buyDate) { toast('กรุณาเลือกวันที่', 'error'); return; }
  var checkboxes = document.querySelectorAll('#rstEmailBox input[type="checkbox"]');
  var emails = [];
  for (var i = 0; i < checkboxes.length; i++) { if (checkboxes[i].checked) emails.push(checkboxes[i].value); }
  if (!emails.length) { toast('กรุณาเลือกผู้รับอีเมลอย่างน้อย 1 คน', 'error'); return; }
  var note = el('rstNote') ? el('rstNote').value.trim() : '';
  var addCal = el('rstCal') ? el('rstCal').checked : false;
  var shopSel2 = el('rstShop');
  var shopName = shopSel2 ? shopSel2.options[shopSel2.selectedIndex].text : 'รายการสั่งซื้อ';
  var btn = el('rstSendBtn'); btn.disabled = true; btn.textContent = 'กำลังส่ง...';
  google.script.run.withSuccessHandler(function(r) {
    btn.disabled = false; btn.innerHTML = uiIcon('mail') + ' ส่งแจ้งเตือน';
    try {
      var res = JSON.parse(r);
      if (res.status === 'Success') {
        var msg = 'ส่งอีเมลแล้ว ' + res.sent + ' คน';
        if (res.calendar) msg += ' + เพิ่มลงปฏิทินแล้ว';
        toast(msg, 'success');
      } else { toast(res.message || 'เกิดข้อผิดพลาด', 'error'); }
    } catch(e) { toast('เกิดข้อผิดพลาด', 'error'); }
  }).withFailureHandler(function(e) {
    btn.disabled = false; btn.innerHTML = uiIcon('mail') + ' ส่งแจ้งเตือน';
    toast('เกิดข้อผิดพลาด: ' + e, 'error');
  }).adminSendRestockNotify(sheetId, shopName, buyDate, note, emails, addCal);
}

// ════════════════════════════════
// IMAGE UPLOAD
// ════════════════════════════════
function makeCameraCapture(onFile) {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.setAttribute('capture', 'environment');
  input.className = 'img-source-input';
  input.setAttribute('aria-hidden', 'true');
  input.setAttribute('tabindex', '-1');
  input.onclick = function(e) { e.stopPropagation(); };
  input.onchange = function() {
    var file = this.files && this.files[0];
    if (file) onFile(file);
    // Let the user retake a photo even if the camera reuses the same filename.
    this.value = '';
  };
  return { input: input };
}

var _imageActionTrigger = null;
function closeImageActionPicker(refocus) {
  var picker = document.getElementById('imageActionPicker');
  if (!picker) return false;
  picker.parentNode.removeChild(picker);
  if (refocus !== false && _imageActionTrigger) _imageActionTrigger.focus();
  _imageActionTrigger = null;
  return true;
}

function openImageActionPicker(trigger, cameraInput, fileInput, onUrl) {
  closeImageActionPicker(false);
  _imageActionTrigger = trigger;

  var backdrop = document.createElement('div');
  backdrop.id = 'imageActionPicker';
  backdrop.className = 'image-action-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'imageActionTitle');

  var sheet = document.createElement('div');
  sheet.className = 'image-action-sheet';
  var title = document.createElement('div');
  title.id = 'imageActionTitle';
  title.className = 'image-action-title';
  title.textContent = 'เลือกการทำงาน';
  sheet.appendChild(title);

  var options = document.createElement('div');
  options.className = 'image-action-options';

  function addAction(label, sublabel, iconHtml, action) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'image-action-option';
    button.innerHTML = '<span class="image-action-icon" aria-hidden="true">' + iconHtml + '</span>' +
      '<span class="image-action-label">' + label + '</span>' +
      '<span class="image-action-sublabel">' + sublabel + '</span>';
    button.onclick = function(e) {
      e.preventDefault();
      action();
    };
    options.appendChild(button);
    return button;
  }

  var cameraIcon = '<svg viewBox="0 0 48 48"><path d="M15 14l3-5h12l3 5h5a5 5 0 015 5v18a5 5 0 01-5 5H10a5 5 0 01-5-5V19a5 5 0 015-5h5z" fill="#ff5f91"/><circle cx="24" cy="28" r="10" fill="#fff"/><circle cx="24" cy="28" r="6" fill="#4777e8"/><circle cx="36" cy="20" r="2" fill="#fff"/></svg>';
  var filesIcon = '<svg viewBox="0 0 48 48"><path d="M5 14a5 5 0 015-5h10l4 5h14a5 5 0 015 5v3H5v-8z" fill="#79b7ff"/><path d="M6 19h36a4 4 0 014 5l-4 15a5 5 0 01-5 4H10a5 5 0 01-5-5V20l1-1z" fill="#3987ed"/></svg>';
  var urlIcon = '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="#E4639B"/><path d="M20 29l-2 2a6 6 0 01-8-8l5-5a6 6 0 018 0" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M28 19l2-2a6 6 0 018 8l-5 5a6 6 0 01-8 0" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M18 30l12-12" stroke="#fff" stroke-width="4" stroke-linecap="round"/></svg>';
  var firstAction = addAction('กล้อง', 'ถ่ายรูปใหม่', cameraIcon, function() {
    closeImageActionPicker(false);
    cameraInput.value = '';
    cameraInput.click();
  });
  addAction('ไฟล์', 'เลือกจากเครื่อง', filesIcon, function() {
    closeImageActionPicker(false);
    fileInput.value = '';
    fileInput.click();
  });
  var urlAction = addAction('URL', 'วางลิงก์รูปภาพ', urlIcon, function() {
    options.style.display = 'none';
    urlPanel.style.display = 'block';
    title.textContent = 'เพิ่มรูปภาพจาก URL';
    urlInput.focus();
  });
  sheet.appendChild(options);

  var urlPanel = document.createElement('div');
  urlPanel.className = 'image-url-panel';
  urlPanel.style.display = 'none';
  var urlInput = document.createElement('input');
  urlInput.type = 'url';
  urlInput.className = 'image-url-input';
  urlInput.placeholder = 'https://example.com/image.jpg';
  urlInput.setAttribute('aria-label', 'URL รูปภาพ');
  var urlError = document.createElement('div');
  urlError.className = 'image-url-error';
  var urlActions = document.createElement('div');
  urlActions.className = 'image-url-actions';
  var urlBack = document.createElement('button');
  urlBack.type = 'button';
  urlBack.className = 'image-url-back';
  urlBack.textContent = 'ย้อนกลับ';
  urlBack.onclick = function() {
    urlPanel.style.display = 'none';
    options.style.display = 'grid';
    title.textContent = 'เลือกการทำงาน';
    urlAction.focus();
  };
  var urlApply = document.createElement('button');
  urlApply.type = 'button';
  urlApply.className = 'image-url-apply';
  urlApply.textContent = 'ใช้รูปนี้';
  function applyEnteredUrl() {
    var url = urlInput.value.trim();
    if (!/^https:\/\//i.test(url)) {
      urlError.textContent = 'กรุณาใช้ลิงก์รูปภาพที่ขึ้นต้นด้วย https://';
      urlInput.focus();
      return;
    }
    if (onUrl) onUrl(url);
    closeImageActionPicker(false);
  }
  urlApply.onclick = applyEnteredUrl;
  urlInput.onkeydown = function(e) { if (e.key === 'Enter') { e.preventDefault(); applyEnteredUrl(); } };
  urlActions.appendChild(urlBack); urlActions.appendChild(urlApply);
  urlPanel.appendChild(urlInput); urlPanel.appendChild(urlError); urlPanel.appendChild(urlActions);
  sheet.appendChild(urlPanel);

  var cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'image-action-cancel';
  cancel.textContent = 'ยกเลิก';
  cancel.onclick = function() { closeImageActionPicker(true); };
  sheet.appendChild(cancel);
  backdrop.appendChild(sheet);
  backdrop.onclick = function(e) { if (e.target === backdrop) closeImageActionPicker(true); };
  document.body.appendChild(backdrop);
  firstAction.focus();
}

function bindImageActionPicker(trigger, cameraInput, fileInput, onUrl) {
  trigger.setAttribute('role', 'button');
  trigger.setAttribute('tabindex', '0');
  trigger.setAttribute('aria-label', 'เลือกกล้อง ไฟล์ หรือ URL รูปภาพ');
  trigger.onclick = function(e) {
    e.preventDefault();
    openImageActionPicker(trigger, cameraInput, fileInput, onUrl);
  };
  trigger.onkeydown = function(e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openImageActionPicker(trigger, cameraInput, fileInput, onUrl);
    }
  };
}

function makeImageField(fieldId, currentUrl, labelText) {
  var wrap = div('modal-field');
  var lbl = document.createElement('label'); lbl.textContent = labelText || 'รูปภาพ'; wrap.appendChild(lbl);

  var uploadWrap = div('img-upload-wrap'); uploadWrap.id = fieldId + 'Wrap';
  // Gallery file input (no capture)
  var fileInp = document.createElement('input'); fileInp.type = 'file'; fileInp.accept = 'image/*'; fileInp.className = 'img-source-input';
  fileInp.onclick = function(e) { e.stopPropagation(); };
  fileInp.onchange = function() { handleImgSelect(this, fieldId); };
  var lbTxt = div('img-upload-label', uiIcon('image') + ' แตะเพื่อเลือกรูป (กล้อง/ไฟล์/URL)');
  var subTxt = div('img-upload-sublabel', 'PNG, JPG, WEBP · ลากไฟล์มาวางได้');
  var statusEl = document.createElement('div'); statusEl.className = 'img-upload-status'; statusEl.id = fieldId + 'Status';
  var prevImg = document.createElement('img'); prevImg.className = 'img-upload-preview'; prevImg.id = fieldId + 'Preview'; prevImg.style.display = 'none';
  uploadWrap.appendChild(fileInp); uploadWrap.appendChild(lbTxt); uploadWrap.appendChild(subTxt);
  uploadWrap.appendChild(statusEl); uploadWrap.appendChild(prevImg);
  var pasteHint = div('img-upload-sublabel', uiIcon('clipboard') + ' Ctrl+V เพื่อวางรูปได้เลย');
  pasteHint.style.cssText = 'margin-top:4px;color:var(--primary);font-weight:600;';
  uploadWrap.appendChild(pasteHint);
  wrap.appendChild(uploadWrap);

  var cameraCapture = makeCameraCapture(function() { handleImgSelect(cameraCapture.input, fieldId); });
  wrap.appendChild(cameraCapture.input);

  // The upload zone opens an app chooser for camera, files, or URL.
  var urlInp = document.createElement('input'); urlInp.type = 'text'; urlInp.id = fieldId;
  urlInp.placeholder = 'หรือวาง URL รูปภาพโดยตรง'; urlInp.value = currentUrl || '';
  urlInp.style.marginTop = '8px';
  wrap.appendChild(urlInp);
  bindImageActionPicker(uploadWrap, cameraCapture.input, fileInp, function(url) {
    delete pendingImg[fieldId];
    urlInp.value = url;
    prevImg.src = url; prevImg.style.display = 'block';
    uploadWrap.className = 'img-upload-wrap done';
    statusEl.className = 'img-upload-status done';
    statusEl.textContent = 'ใช้รูปภาพจาก URL แล้ว';
  });
  var _onPaste = function(e) {
    if (!document.getElementById('modal').classList.contains('open')) return;
    if (!document.getElementById(fieldId + 'Wrap')) return;
    var items = e.clipboardData && e.clipboardData.items; if (!items) return;
    for (var i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        e.preventDefault();
        var file = items[i].getAsFile(); if (!file) return;
        var reader = new FileReader();
        reader.onload = (function(fid) { return function(ev) { applyImgData(ev.target.result, fid); }; })(fieldId);
        reader.readAsDataURL(file); return;
      }
    }
  };
  document.addEventListener('paste', _onPaste);
  var _origClose = closeModal;
  closeModal = function() { document.removeEventListener('paste', _onPaste); closeModal = _origClose; _origClose(); };
  return wrap;
}
function applyImgData(dataUrl, fieldId) {
  pendingImg[fieldId] = dataUrl;
  var prev = el(fieldId + 'Preview'); if (prev) { prev.src = dataUrl; prev.style.display = 'block'; }
  var uw = el(fieldId + 'Wrap'); if (uw) uw.className = 'img-upload-wrap done';
  var st = el(fieldId + 'Status'); if (st) { st.className = 'img-upload-status done'; st.textContent = 'รูปพร้อมแล้ว (จากคลิปบอร์ด) — จะอัปโหลดเมื่อกดบันทึก'; }
  var urlInp2 = el(fieldId); if (urlInp2) urlInp2.value = '';
}

function handleImgSelect(input, fieldId) {
  var file = input.files && input.files[0]; if (!file) return;
  var reader = new FileReader();
  reader.onload = function(e) {
    pendingImg[fieldId] = e.target.result;
    var prev = el(fieldId + 'Preview'); if (prev) { prev.src = e.target.result; prev.style.display = 'block'; }
    var wrap = el(fieldId + 'Wrap'); if (wrap) wrap.className = 'img-upload-wrap done';
    var status = el(fieldId + 'Status'); if (status) { status.className = 'img-upload-status done'; status.textContent = 'รูปพร้อมแล้ว — จะอัปโหลดเมื่อกดบันทึก'; }
    el(fieldId).value = '';
  };
  reader.readAsDataURL(file);
}

// Common full prices as one-tap buttons on the add forms — edit this list to change them
var PRICE_PRESETS = [60, 160, 180];
// [฿60][฿160][฿180][฿ ___] — chips are shortcuts, the box always holds the real price
function makePriceChips(input) {
  var wrap = document.createElement('div'); wrap.className = 'price-chips';
  function sync() {
    var chips = wrap.querySelectorAll('[data-price]');
    for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('active', chips[i].getAttribute('data-price') === String(input.value));
  }
  PRICE_PRESETS.forEach(function(p) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'price-chip';
    b.setAttribute('data-price', p); b.textContent = '฿' + p;
    // fire 'input' so the form's own listeners store the value
    b.onclick = function() { input.value = p; input.dispatchEvent(new Event('input', { bubbles: true })); };
    wrap.appendChild(b);
  });
  var box = document.createElement('label'); box.className = 'price-chip-box';
  box.appendChild(document.createTextNode('฿'));
  input.type = 'number'; input.min = '0'; input.inputMode = 'decimal';
  input.className = 'price-chip-input'; input.placeholder = 'อื่นๆ';
  input.setAttribute('aria-label', 'ราคาเต็ม (บาท)');
  box.appendChild(input); wrap.appendChild(box);
  input.addEventListener('input', sync); sync();
  return wrap;
}

// Phone photos are several MB; the AI only needs ~1024px. Remote URLs pass
// through untouched (a canvas can't read them cross-origin).
function shrinkImage(src, maxSide, cb) {
  if (!/^data:/.test(src)) { cb(src); return; }
  var img = new Image();
  img.onload = function() {
    var k = Math.min(1, maxSide / Math.max(img.width, img.height));
    var c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    cb(c.toDataURL('image/jpeg', 0.85));
  };
  img.onerror = function() { cb(src); };
  img.src = src;
}

// Single-add form: name the product from the image field's photo and swap in
// a proper product image (uploaded to Cloudinary on save like any photo)
function aiFillFromImageField(fieldId, nameInputId, btn) {
  var src = pendingImg[fieldId] || (el(fieldId) ? el(fieldId).value.trim() : '');
  if (!src) { toast('เพิ่มรูปก่อน แล้วให้ AI ช่วยตั้งชื่อ', 'error'); return; }
  var label = btn.innerHTML; btn.disabled = true; btn.innerHTML = uiIcon('sparkles') + ' กำลังค้นหา...';
  shrinkImage(src, 1024, function(small) {
    google.script.run.withSuccessHandler(function(s) {
      btn.disabled = false; btn.innerHTML = label;
      var res; try { res = JSON.parse(s); } catch (e) { res = {}; }
      if (res.status !== 'Success') { toast(res.message || 'AI ระบุสินค้าไม่สำเร็จ', 'error'); return; }
      if (res.name && el(nameInputId)) el(nameInputId).value = res.name;
      if (res.imageUrl) {
        applyImgData(res.imageData || res.imageUrl, fieldId);
        var st = el(fieldId + 'Status'); if (st) st.textContent = 'ใช้รูปสินค้าจาก AI — แตะเพื่อเปลี่ยนรูป';
      }
      toast(res.imageUrl ? 'AI ตั้งชื่อและหารูปสินค้าแล้ว' : 'AI ตั้งชื่อแล้ว (ไม่พบรูปสินค้า)', 'success');
    }).withFailureHandler(function() { btn.disabled = false; btn.innerHTML = label; toast('AI ระบุสินค้าไม่สำเร็จ', 'error'); })
      .adminIdentifyProduct(small);
  });
}

function resolveImage(fieldId, callback) {
  var pending = pendingImg[fieldId];
  if (pending) {
    var status = el(fieldId + 'Status');
    var wrap = el(fieldId + 'Wrap');
    if (status) { status.className = 'img-upload-status uploading'; status.textContent = 'กำลังอัปโหลดรูป...'; }
    if (wrap) wrap.className = 'img-upload-wrap uploading';
    google.script.run
      .withSuccessHandler(function(r) {
        delete pendingImg[fieldId];
        try {
          var res = JSON.parse(r);
          if (res.status === 'Success') {
            if (status) { status.className = 'img-upload-status done'; status.textContent = 'อัปโหลดสำเร็จ!'; }
            if (wrap) wrap.className = 'img-upload-wrap done';
            callback(res.url);
          } else {
            if (status) { status.className = 'img-upload-status error'; status.textContent = 'อัปโหลดไม่สำเร็จ: ' + res.message; }
            callback(null);
          }
        } catch(ex) { callback(null); }
      })
      .withFailureHandler(function() {
        delete pendingImg[fieldId];
        if (status) { status.className = 'img-upload-status error'; status.textContent = 'อัปโหลดไม่สำเร็จ'; }
        callback(null);
      })
      .adminUploadImage(pending);
  } else {
    callback(el(fieldId) ? el(fieldId).value.trim() : '');
  }
}

function openPOSMode(listItem) {
  // POS shares the Supabase session — no credentials in the URL
  // Installed app: stay in the app window (a new tab would leave it for the browser)
  if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true) {
    location.href = 'pos.html?sheetId=' + encodeURIComponent(listItem.sheetId) + '&listName=' + encodeURIComponent(listItem.name);
    return;
  }
  google.script.run.withSuccessHandler(function(baseUrl) {
    var url = baseUrl
      + '?page=pos'
      + '&sheetId='  + encodeURIComponent(listItem.sheetId)
      + '&listName=' + encodeURIComponent(listItem.name);
    window.open(url, '_blank');
  }).getWebAppUrl();
}

// ════════════════════════════════
// NOTIFICATIONS — new web orders and slips. Checked every minute while the
// page is open; the bell counts what arrived since the panel was last
// opened. Desktop pop-ups + a sound once the admin allows them.
// "Read up to" is saved per admin in app_settings (notif_seen:<email>), so
// opening the bell on one device clears it on the others at their next check.
// ════════════════════════════════
var NOTIF_POLL_MS = 60000;
var NOTIF_KEEP = 60;
var _notif = { events: [], newest: '', loaded: false, title: document.title, audio: null };
// ตั้งค่าร้าน may rename the shop: keep the count in front of the new title
document.addEventListener('kaga-shop', function() { _notif.title = document.title; });
function notifNewer(a, b) { return !b || new Date(a) > new Date(b); }
// This device's copy (instant), kept in step with the shared one below
function notifSeen(v) {
  try {
    if (v === undefined) return localStorage.getItem('adminNotifSeen') || '';
    if (!notifNewer(v, localStorage.getItem('adminNotifSeen') || '')) return;
    localStorage.setItem('adminNotifSeen', v);
  } catch (e) { return ''; }
}
var _notifKey = new Promise(function(resolve) {
  google.script.run.withSuccessHandler(function(email) { resolve(email ? 'notif_seen:' + String(email).toLowerCase() : ''); })
    .withFailureHandler(function() { resolve(''); }).getAdminEmail();
});
// Shared mark → this device, when another device read further
function notifPull() {
  return _notifKey.then(function(key) {
    if (!key) return;
    return apiCall('adminGetSetting', key).then(function(res) {
      var at = res.status === 'Success' && res.value && res.value.at;
      if (at) notifSeen(at);
    });
  });
}
// This device read further → shared mark (only ever moves forward)
function notifPush() {
  notifPull().then(function() { return _notifKey; }).then(function(key) {
    var at = notifSeen();
    if (key && at) apiCall('adminSaveSetting', key, { at: at });
  });
}
function notifText(e) {
  if (e.type === 'order') return e.customer + ' สั่ง ' + e.pieces + ' ชิ้น · ' + baht(e.total);
  if (e.type === 'po_arrived') return 'ของสั่งซื้อถึงไทยแล้ว · ' + e.product + ' · ' + e.tracking;
  if (e.type === 'delivered') return '@' + e.customer + ' ได้รับพัสดุแล้ว · ' + Couriers.name(e.courier) + ' ' + e.tracking;
  if (e.deliveryId) return e.customer + ' โอนบิลส่วนที่เหลือ + ค่าส่ง ' + baht(e.total) + ' · พร้อมจัดส่ง';
  return e.customer + ' ส่งสลิป ' + baht(e.total) + (PAY_KIND[e.kind] ? ' · ' + PAY_KIND[e.kind] : '');
}
function timeAgo(d) {
  var s = (Date.now() - new Date(d)) / 1000;
  if (s < 60) return 'เมื่อสักครู่';
  if (s < 3600) return Math.floor(s / 60) + ' นาทีที่แล้ว';
  if (s < 86400) return Math.floor(s / 3600) + ' ชั่วโมงที่แล้ว';
  return new Date(d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function notifCheck() {
  if (document.hidden) return;
  // First load: the last 7 days; then only what is newer than the newest seen.
  // The shared read mark comes along, so a bell cleared elsewhere clears here.
  Promise.all([apiCall('adminGetNotifications', _notif.newest), notifPull()]).then(function(all) {
    var res = all[0];
    if (res.status !== 'Success') return;
    var fresh = (res.events || []).filter(function(e) { return notifNewer(e.at, _notif.newest); });
    if (!_notif.loaded && !notifSeen()) { notifSeen(res.now); notifPush(); } // first visit ever: start from now, not 7 days back
    if (_notif.loaded && fresh.length) notifAnnounce(fresh);
    _notif.events = fresh.concat(_notif.events).slice(0, NOTIF_KEEP);
    if (fresh.length) _notif.newest = fresh[0].at;
    _notif.loaded = true;
    drawNotifBadge();
    if (!el('notifPanel').hidden) drawNotifPanel();
  });
}

function notifUnread() {
  var seen = notifSeen();
  return _notif.events.filter(function(e) { return notifNewer(e.at, seen); }).length;
}
function drawNotifBadge() {
  var n = notifUnread(), c = el('notifCount');
  c.textContent = n > 99 ? '99+' : n;
  c.hidden = !n;
  el('notifBtn').setAttribute('aria-label', n ? 'การแจ้งเตือน ' + n + ' รายการใหม่' : 'การแจ้งเตือน');
  document.title = (n ? '(' + n + ') ' : '') + _notif.title;
  fayeBadge();
}

function notifAnnounce(fresh) {
  var first = notifText(fresh[0]) + (fresh.length > 1 ? ' และอีก ' + (fresh.length - 1) + ' รายการ' : '');
  toast('🔔 ' + first, 'success');
  // a new order or slip: he says something about it, then the notice itself
  var ev = fresh[0], kind = ev.type === 'order' || ev.type === 'po_arrived' || ev.type === 'delivered' ? ev.type : ev.deliveryId ? 'remaining' : 'slip';
  var anim = { order: 'newOrder', slip: 'slipChecked', remaining: 'slipChecked', po_arrived: 'newOrder', delivered: 'orderShipped' }[kind];
  var say = fayeLine('event', kind);
  fayeSay((say ? say + '\n' : '') + first, 8000, anim);
  if (_notif.audio) {
    try {
      var o = _notif.audio.createOscillator(), g = _notif.audio.createGain();
      o.frequency.value = 880; g.gain.setValueAtTime(0.15, _notif.audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, _notif.audio.currentTime + 0.4);
      o.connect(g); g.connect(_notif.audio.destination); o.start(); o.stop(_notif.audio.currentTime + 0.4);
    } catch (e) {}
  }
  if (window.Notification && Notification.permission === 'granted') {
    try { new Notification('Order Hub · ใหม่ ' + fresh.length + ' รายการ', { body: first, tag: 'order-hub' }); } catch (e) {}
  }
}

function drawNotifPanel() {
  var panel = el('notifPanel'), seen = notifSeen();
  panel.innerHTML = '';
  var head = div('notif-head');
  var h = document.createElement('strong'); h.textContent = 'การแจ้งเตือน'; head.appendChild(h);
  var sub = document.createElement('span'); sub.textContent = 'คำสั่งซื้อ สลิป และพัสดุที่ส่งถึง · 7 วันล่าสุด'; head.appendChild(sub);
  panel.appendChild(head);
  if (window.Notification && Notification.permission === 'default') {
    var allow = makeBtn('btn btn-ghost btn-sm notif-allow', uiIcon('bell') + ' เปิดแจ้งเตือนบนเครื่อง (มีเสียง)', function() {
      notifEnableSound();
      Notification.requestPermission().then(function() { drawNotifPanel(); });
    });
    allow.type = 'button'; panel.appendChild(allow);
  }
  var list = div('notif-list');
  if (!_notif.events.length) list.appendChild(div('state-empty', _notif.loaded ? 'ยังไม่มีคำสั่งซื้อ สลิป หรือพัสดุที่ส่งถึงใหม่' : 'กำลังโหลด...'));
  _notif.events.forEach(function(e) {
    var row = document.createElement('button'); row.type = 'button';
    row.className = 'notif-item' + (notifNewer(e.at, seen) ? ' unread' : '');
    var ic = document.createElement('span'); ic.className = 'notif-icon ' + e.type;
    ic.innerHTML = uiIcon(e.type === 'order' ? 'cart' : e.type === 'po_arrived' ? 'pin' : e.type === 'delivered' ? 'box' : e.deliveryId ? 'truck' : 'receipt'); row.appendChild(ic);
    var body = div('notif-body');
    var t = div('notif-text'); t.textContent = notifText(e); body.appendChild(t);
    var m = div('notif-meta');
    m.textContent = (e.listName || '') + (e.type === 'order' && e.deposit ? ' · มีมัดจำ' : '') + (e.type === 'slip' && e.hasAddress ? ' · มีที่อยู่' : '') + ' · ' + timeAgo(e.at);
    body.appendChild(m); row.appendChild(body);
    row.onclick = function() {
      closeNotif();
      if (e.type === 'order') { selectedSheetId = e.listId; selectedSheetName = e.listName; switchPanel('orders'); }
      // Bill paid → ready to ship; delivered → done. Both open the status steps on that customer
      else if (e.type === 'po_arrived') { _po.q = e.tracking; _po.stage = ''; _po.data = null; switchPanel('po'); }
      else if (e.type === 'delivered' || e.deliveryId) {
        _stm.stage = e.type === 'delivered' ? 'done' : 'ship'; _stm.list = ''; _stm.q = normCust(e.customer); switchPanel('status');
      } else { _slipView.cat = 'order'; _slipView.list = ''; _slipView.filter = 'all'; _slipView.q = e.customer; switchPanel('slips'); }
    };
    list.appendChild(row);
  });
  panel.appendChild(list);
}

// The browser only lets a page play sound after the admin clicks something
function notifEnableSound() {
  if (_notif.audio) return;
  try { var A = window.AudioContext || window.webkitAudioContext; if (A) _notif.audio = new A(); } catch (e) {}
}
function openNotif() {
  notifEnableSound();
  drawNotifPanel();
  el('notifPanel').hidden = false;
  el('notifBtn').setAttribute('aria-expanded', 'true');
  // Everything listed now counts as read (the panel keeps the highlight until reopened)
  if (_notif.events.length) { notifSeen(_notif.events[0].at); notifPush(); }
  drawNotifBadge();
}
function closeNotif() {
  el('notifPanel').hidden = true;
  el('notifBtn').setAttribute('aria-expanded', 'false');
}
el('notifBtn').onclick = function(e) { e.stopPropagation(); if (el('notifPanel').hidden) openNotif(); else closeNotif(); };
el('notifPanel').onclick = function(e) { e.stopPropagation(); };
document.addEventListener('click', function() { if (!el('notifPanel').hidden) closeNotif(); });
document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && !el('notifPanel').hidden) { closeNotif(); el('notifBtn').focus(); } });
document.addEventListener('visibilitychange', function() { if (!document.hidden) notifCheck(); });
setTimeout(notifCheck, 1500);
setInterval(notifCheck, NOTIF_POLL_MS);
