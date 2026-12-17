// Seasonal themes. ตั้งค่าร้าน → ธีมตามเทศกาล (app_settings 'shop'.season, read from the cache
// js/api.js keeps, since this runs in <head> before it) picks on / off / automatic by date and
// whether the curtain intro plays; nothing saved = Christmas Dec 1 – Jan 6 with the intro.
// Delay its reveal only for the first-visit curtain show. ?theme=xmas|normal overrides.
(function () {
  var cfg = {};
  try { cfg = ((JSON.parse(localStorage.getItem('kaga-shop') || '{}') || {}).s || {}).season || {}; } catch (_) {}
  var MD = /^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
  // A season: its setting keys, default dates and stylesheet. More seasons = more entries here
  // (plus their fields in SHOP_RULES and their art); only one shows at a time, the first that is on.
  var SEASONS = [
    { id: 'xmas', mode: cfg.xmas, from: cfg.xmasFrom, to: cfg.xmasTo, intro: cfg.xmasIntro, dates: ['12-01', '01-06'], css: 'css/theme-xmas.css?v=20261218f' }
  ];
  var query = new URLSearchParams(location.search), q = query.get('theme'), d = new Date();
  var md = ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  function dates(s) { return [MD.test(s.from) ? s.from : s.dates[0], MD.test(s.to) ? s.to : s.dates[1]]; }
  // from > to runs over New Year (Dec 1 – Jan 6)
  function inDates(r) { return r[0] <= r[1] ? md >= r[0] && md <= r[1] : md >= r[0] || md <= r[1]; }
  function isOn(s) {
    if (q) return q === s.id;
    var mode = s.mode === 'on' || s.mode === 'off' ? s.mode : 'auto';
    return mode === 'on' || (mode === 'auto' && inDates(dates(s)));
  }
  var season = SEASONS.filter(isOn)[0];
  window.KagaSeasonOn = !!season; // faye/faye.js dresses Faye for it
  var page = (location.pathname.split('/').pop() || 'index').replace(/\.html$/, '') + '.html'; // /status and /status.html alike
  if (!season || page === 'pos.html') return; // POS: only tells Faye; the theme is for the shop pages
  var range = dates(season);
  var applied, root = document.documentElement;
  function hats() {
    document.querySelectorAll('img.shop-logo, img.sidebar-logo-img').forEach(function (img) {
      if (img.parentElement.classList.contains('xmas-logo')) return;
      var hat = document.createElement('span');
      hat.className = 'xmas-logo'; img.replaceWith(hat); hat.appendChild(img);
    });
  }
  function applyChristmas() {
    if (applied) return applied;
    root.classList.add('xmas');
    applied = new Promise(function (resolve) {
      var css = document.createElement('link'); css.rel = 'stylesheet';
      css.href = season.css;
      css.onload = css.onerror = resolve; document.head.appendChild(css);
      setTimeout(resolve, 2500);
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hats, { once: true });
    else hats();
    return applied;
  }
  // The season that started this year, or last year while one over New Year is still on
  var year = d.getFullYear() - (range[0] > range[1] && md <= range[1] ? 1 : 0);
  var key = 'kaga-xmas-intro-' + year, due = false;
  if (season.intro !== false && ['index.html','status.html','admin.html'].includes(page) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    try {
      var seen = localStorage.getItem(key);
      localStorage.setItem(key + '-probe', '1'); localStorage.removeItem(key + '-probe');
      due = query.get('xmasIntro') === '1' || seen !== 'done';
    } catch (_) { /* Storage unavailable: apply the theme without a recurring show. */ }
  }
  function finish() {
    applyChristmas();
    root.removeAttribute('data-xmas-intro');
    document.getElementById('xmas-intro-hide')?.remove();
    try { localStorage.setItem(key, 'done'); } catch (_) {}
  }
  window.KagaSeason = Object.freeze({ applyChristmas: applyChristmas, finishIntro: finish });
  if (!due) { applyChristmas(); return; }
  root.setAttribute('data-xmas-intro', 'pending');
  var hide = document.createElement('style'); hide.id = 'xmas-intro-hide';
  hide.textContent = 'html[data-xmas-intro] #faye{visibility:hidden!important}'; document.head.appendChild(hide);
  function start() {
    var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'css/xmas-intro.css?v=2'; document.head.appendChild(css);
    var script = document.createElement('script'); script.src = 'js/xmas-intro.js?v=2';
    var timeout = setTimeout(finish, 10000);
    script.onload = function () { clearTimeout(timeout); };
    script.onerror = function () { clearTimeout(timeout); finish(); }; document.head.appendChild(script);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
