// ตั้งค่าร้าน → ผู้ช่วย (Faye): is he on for this page? Runs right after js/api.js (window.KagaShop).
// Off: nothing of his loads, neither his scripts nor his art (html.no-faye hides the admin's box).
// Admin: his three scripts go in before js/admin.js, which drives him and his chat.
// Shop pages and POS: he stands in the chosen corner and says the shop's greeting when tapped.
// (His chat stays on the admin page: faye-chat answers admins only.)
(function () {
  var f = window.KagaShop && window.KagaShop.faye;
  var page = (location.pathname.split('/').pop() || 'index').replace(/\.html$/, '');
  var key = { index: 'onIndex', status: 'onStatus', admin: 'onAdmin', pos: 'onPos' }[page];
  if (!f || !key || !f.on || !f[key]) { document.documentElement.classList.add('no-faye'); return; }
  var FAYE = 'faye/faye.js?v=20261217a';
  if (page === 'admin') {
    document.write('<script src="' + FAYE + '"><\/script><script src="js/faye-brain.js?v=20261122r"><\/script><script src="js/faye-voice.js?v=xmas-special-1"><\/script>');
    return;
  }

  var s = document.createElement('script');
  s.src = FAYE;
  s.onload = function () { if (document.body) show(); else document.addEventListener('DOMContentLoaded', show, { once: true }); };
  document.head.appendChild(s);

  function show() {
    if (!window.FayeCompanion) return;
    var w = { s: 72, m: 96, l: 128 }[f.size] || 96, side = f.corner === 'bl' ? 'left' : 'right';
    // Above the order page's cart button and the POS bottom bar
    var lift = page === 'index' ? 84 : page === 'pos' ? 76 : 12;
    var css = document.createElement('style');
    css.textContent =
      '.faye-pet{position:fixed;z-index:850;' + side + ':max(10px,env(safe-area-inset-' + side + '));bottom:calc(' + lift + 'px + env(safe-area-inset-bottom));' +
        'width:' + w + 'px;height:' + Math.round(w * 164 / 144) + 'px;padding:0;border:0;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent;}' +
      '.faye-pet-stage{position:absolute;inset:0;display:block;}' +
      '.faye-pet-bubble{position:absolute;bottom:100%;' + side + ':0;margin-bottom:6px;width:max-content;max-width:min(240px,calc(100vw - 32px));' +
        'padding:8px 12px;border-radius:14px;background:var(--surface,#fff);color:var(--text,#4A2E3D);border:1.5px solid var(--border,#F3D3E1);' +
        'box-shadow:var(--shadow-sm);font:500 .85rem/1.45 var(--font,inherit);text-align:left;white-space:pre-line;overflow-wrap:anywhere;}' +
      '.faye-pet-bubble[hidden]{display:none;}' +
      '.faye-pet:focus-visible{outline:2px solid var(--text,#4A2E3D);outline-offset:3px;border-radius:12px;}';
    document.head.appendChild(css);
    var box = document.createElement('button');
    box.type = 'button';
    box.className = 'faye-pet';
    box.setAttribute('aria-label', f.name);
    var stage = document.createElement('span');
    stage.className = 'faye-pet-stage';
    stage.setAttribute('aria-hidden', 'true');
    var bubble = document.createElement('span');
    bubble.className = 'faye-pet-bubble';
    bubble.setAttribute('role', 'status');
    bubble.hidden = true;
    box.appendChild(stage); box.appendChild(bubble);
    document.body.appendChild(box);
    var pet = null, timer;
    try { pet = FayeCompanion.mount(stage, { interactive: false, rest: [15000, 25000] }); } catch (e) { box.remove(); return; }
    var hello = f.greeting || 'สวัสดีครับ ผม ' + f.name + ' เองครับ';
    function say() {
      try { pet.wake(); pet.play('hello'); } catch (e) {}
      bubble.textContent = hello; bubble.hidden = false; // text only
      clearTimeout(timer); timer = setTimeout(function () { bubble.hidden = true; }, 5000);
    }
    box.onclick = say;
    // The shop's greeting once per visit
    pet.ready.then(function () {
      var seen = false;
      try { seen = sessionStorage.getItem('fayeHi') === '1'; sessionStorage.setItem('fayeHi', '1'); } catch (e) {}
      if (f.greeting && !seen) setTimeout(say, 900);
    }, function () { box.remove(); });
  }
})();
