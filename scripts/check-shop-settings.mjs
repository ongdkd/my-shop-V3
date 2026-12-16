// ตั้งค่าร้าน: the settings rules, that the defaults are today's shop, the before-first-paint
// script, and that every setting has a place it is applied (or the stage that adds it).
// The database side (public_shop_settings) is checked in scripts/check-shop-db.mjs.
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import vm from 'node:vm';

const read = (p) => readFile(new URL('../' + p, import.meta.url), 'utf8');
const PAGES = ['index.html', 'status.html', 'admin.html', 'pos.html', 'admin-login.html'];
const [api, statusJs, seasonJs, pink, manifest, migration, schema, ...pages] = await Promise.all([
  read('js/api.js'), read('js/status.js'), read('js/season.js'), read('css/theme-pink.css'),
  read('admin.webmanifest'), read('supabase/migrations/2026-12-16-shop-settings.sql'), read('supabase/schema.sql'),
  ...PAGES.map(read),
]);
const html = Object.fromEntries(PAGES.map((p, i) => [p, pages[i]]));

// ── The rules (run the blocks from api.js) ──
const block = api.slice(api.indexOf('var PROFILE_RULES = {'), api.indexOf('window.KagaShopRules = SHOP_RULES;'));
assert.ok(block.includes('var SHOP_RULES'), 'SHOP_RULES must be in js/api.js');
const S = vm.runInNewContext(block + '; SHOP_RULES', { window: {} });
const SECTIONS = ['info', 'theme', 'order', 'status', 'payment', 'season', 'faye'];
assert.deepEqual([...S.sections], SECTIONS);
const plain = (o) => JSON.parse(JSON.stringify(o));
const D = Object.fromEntries(SECTIONS.map((s) => [s, S.defaults(s)]));
assert.deepEqual(plain(S.merged({})), plain(D), 'nothing saved = the defaults');
assert.deepEqual(plain(S.merged(null)), plain(D));

// clean(): only known fields of the right type
const c = (sec, v) => plain(S.clean(sec, v));
assert.deepEqual(c('theme', {}).value, plain(D.theme), 'missing fields take the default');
assert.equal(c('theme', { primary: 'red' }).error, 'primary', 'colours must be #RRGGBB');
assert.equal(c('theme', { primary: '#e4639b;}body{' }).error, 'primary');
assert.equal(c('theme', { primary: '#e4639b' }).value.primary, '#E4639B');
assert.equal(c('theme', { radius: '18' }).error, 'radius', 'numbers must be numbers');
assert.equal(c('theme', { font: 'Comic Sans' }).error, 'font', 'only the listed fonts');
assert.ok(!('secret' in c('info', { secret: 'x' }).value), 'unknown fields are dropped');
assert.equal(c('nope', {}).error, 'nope', 'unknown sections are refused');
assert.equal(c('info', { name: '<b>ร้าน</b>' }).value.name, 'bร้าน/b', 'tag brackets are dropped from text');
assert.equal(c('info', { name: 'x'.repeat(41) }).error, 'name', 'text has a length limit');
assert.equal(c('payment', { howTo: 'บรรทัด 1\nบรรทัด 2' }).value.howTo, 'บรรทัด 1\nบรรทัด 2', 'long texts keep their lines');
assert.equal(c('info', { tagline: 'a\nb' }).value.tagline, 'a b', 'one-line texts lose theirs');
for (const bad of ['javascript:alert(1)', 'http://res.cloudinary.com/a/image/upload/x.png', 'https://evil.com/x.png',
  'https://res.cloudinary.com/a/image/upload/x.png" onerror="x', '../config.js', 'img/../js/x.js', 'data:image/png;base64,AA'])
  assert.equal(c('info', { logo: bad }).error, 'logo', 'refused picture: ' + bad);
assert.equal(c('info', { logo: 'https://res.cloudinary.com/dk5f1v2ro/image/upload/v1/shop/logo.png' }).value.logo.slice(0, 8), 'https://');
assert.equal(c('info', { logo: '' }).value.logo, D.info.logo, 'an empty picture = the shop\'s own picture');
assert.equal(c('info', { name: '  ' }).error, 'name', 'the shop needs a name');
assert.equal(c('info', { shortName: '' }).error, 'shortName');
assert.equal(c('info', { line: 'javascript://lin.ee/x' }).error, 'line', 'links must be https');
assert.equal(c('info', { line: 'https://lin.ee/abc' }).value.line, 'https://lin.ee/abc');
assert.equal(c('payment', { accountNo: '094-8-44664-2<' }).error, 'accountNo');
assert.equal(c('season', { xmasFrom: '13-01' }).error, 'xmasFrom');
assert.equal(c('faye', { on: 'yes' }).error, 'on', 'switches must be true/false');
// status tabs: each tab once, at least one shown
const tabs = plain(D.status.tabs);
assert.ok(c('status', { tabs: tabs.slice().reverse() }).value, 'tabs can be reordered');
assert.equal(c('status', { tabs: tabs.slice(1) }).error, 'tabs', 'no tab can be lost');
assert.equal(c('status', { tabs: [tabs[0], ...tabs.slice(0, 4)] }).error, 'tabs', 'no tab twice');
assert.equal(c('status', { tabs: tabs.map((t) => ({ ...t, show: false })) }).error, 'tabs', 'at least one tab shows');
assert.equal(c('status', { tabs: tabs.map((t) => ({ ...t, label: '' })) }).error, 'tabs', 'tabs need a label');
// what a page uses: an invalid saved value falls back to the default
assert.equal(S.merged({ theme: { primary: 'javascript:x', accent: '#000000' } }).theme.primary, D.theme.primary);
assert.equal(S.merged({ theme: { accent: '#000000' } }).theme.accent, '#000000');

// ── Defaults = today's shop ──
assert.ok(html['index.html'].includes('<div class="hub-title" data-shop-text="name">' + D.info.name + '</div>'), 'shop name');
assert.ok(html['admin.html'].includes('<span data-shop-text="shortName">' + D.info.shortName + '</span>'), 'short name in the admin');
assert.ok(html['status.html'].includes('alt="' + D.info.name + '"'), 'shop name on the status page');
assert.equal(JSON.parse(manifest).short_name, D.info.shortName, 'home-screen name');
assert.ok(html['index.html'].includes('src="' + D.info.logo + '"'), 'logo');
assert.ok(JSON.parse(manifest).icons.some((i) => i.src === D.info.icon), 'app icon');
for (const f of [D.info.logo, D.info.icon, D.payment.qr.replace(/\?.*/, '')]) await access(new URL('../' + f, import.meta.url));
const cssVar = (name) => (pink.match(new RegExp('--' + name + ':\\s*([^;]+);')) || [])[1];
assert.equal(cssVar('primary'), D.theme.primary, 'primary colour');
assert.equal(cssVar('accent'), D.theme.accent, 'accent colour');
assert.equal(cssVar('bg'), D.theme.bg, 'background colour');
assert.equal(cssVar('text'), D.theme.text, 'text colour');
assert.equal(cssVar('radius-md'), D.theme.radius + 'px', 'roundness');
assert.ok(/--font:\s*'Noto Sans Thai'/.test(await read('css/index.css')), 'font');
for (const p of ['index.html', 'status.html']) {
  assert.ok(html[p].includes(D.payment.bank) && html[p].includes(D.payment.accountNo) && html[p].includes(D.payment.accountName), 'bank account on ' + p);
  assert.ok(html[p].includes('src="' + D.payment.qr + '"'), 'payment QR on ' + p);
}
assert.ok(html['index.html'].includes('TrueMoney: ' + D.payment.truemoney) || statusJs.includes('TrueMoney: ' + D.payment.truemoney), 'TrueMoney number');
const TABS = vm.runInNewContext('(' + statusJs.match(/var TABS = (\[[\s\S]*?\]);/)[1] + ')');
assert.deepEqual(plain(D.status.tabs.map((t) => [t.id, t.label, t.empty, t.show])), plain(TABS.map((t) => [t.id, t.label, t.empty, true])), 'status tabs');
assert.ok(D.season.xmasFrom === '12-01' && D.season.xmasTo === '01-06' && D.season.xmas === 'auto' && D.season.xmasIntro === true, 'Christmas: automatic, 1 Dec – 6 Jan, with the intro');
// No page loads Faye's art script itself: js/faye-load.js does, only where he is on
for (const p of PAGES) assert.ok(!/faye\/faye\.js/.test(html[p]), 'faye.js only through faye-load.js (' + p + ')');
for (const p of ['index.html', 'status.html', 'admin.html', 'pos.html']) {
  const a = html[p].indexOf('js/api.js?v='), l = html[p].indexOf('js/faye-load.js?v=');
  assert.ok(a > 0 && l > a, 'faye-load.js right after api.js on ' + p);
}
assert.deepEqual([D.faye.on, D.faye.onAdmin, D.faye.onIndex, D.faye.onStatus, D.faye.onPos], [true, true, false, false, false]);
assert.ok(html['admin.html'].includes('คุยกับ ' + D.faye.name), 'Faye\'s name');

// ── Before first paint: the same tiny script in every page's <head>, and it can't inject ──
const boots = PAGES.map((p) => (html[p].replace(/\r\n/g, '\n').match(/<script>\n\/\/ ตั้งค่าร้าน[\s\S]*?<\/script>/) || [])[0]);
for (const [i, b] of boots.entries()) {
  assert.ok(b, 'shop-settings head script in ' + PAGES[i]);
  assert.equal(b, boots[0], PAGES[i] + ' has the same head script');
  assert.ok(html[PAGES[i]].indexOf(b.slice(0, 40)) < html[PAGES[i]].indexOf('</head>'), 'in <head>');
}
const bootJs = boots[0].replace(/^<script>|<\/script>$/g, '');
function boot(cache, pathname = '/') {
  const made = [];
  const ctx = {
    document: { head: { appendChild: (el) => made.push(el) }, createElement: () => ({}), getElementById: () => null },
    localStorage: { getItem: () => JSON.stringify(cache) }, location: { pathname }, JSON, Object,
  };
  ctx.window = ctx;
  vm.runInNewContext(bootJs, ctx);
  return made.map((el) => el.textContent || el.href || '').join('');
}
assert.equal(boot({}), '', 'no saved colours = nothing added (today\'s look)');
assert.equal(boot({ vars: undefined }), '');
assert.equal(boot(null), '');
assert.ok(boot({ vars: { '--primary': '#123456' } }).includes('--primary:#123456;'));
assert.ok(boot({ shopVars: { '--font': "'Prompt', sans-serif" } }).includes("--font:'Prompt', sans-serif;"), 'font names with quotes');
assert.equal(boot({ shopVars: { '--radius-md': '4px' } }, '/admin.html'), '', 'roundness and font: customer pages only');
assert.ok(boot({ vars: { '--primary': '#123456' } }, '/pos').includes('--primary'), 'colours: every page');
assert.ok(boot({ font: 'Prompt' }).includes('fonts.googleapis.com/css2?family=Prompt:'), 'the chosen font is loaded');
assert.equal(boot({ font: 'x"><script>' }), '', 'only plain font names');
assert.equal(boot({ font: 'Prompt' }, '/admin'), '');
for (const bad of [{ '--primary': 'red}body{display:none' }, { '--x': '</style><script>alert(1)</script>' },
  { '--bg': 'url(https://evil.com/x.png)' }, { 'color': 'red' }, { '--a;b': 'red' }, { '--bg': 'red;--x:y' }])
  assert.equal(boot({ vars: bad }), '', 'refused: ' + JSON.stringify(bad));
const evil = boot({ vars: { '--ok': '#111111', '--bad': '1}' } });
assert.ok(evil.includes('--ok:#111111;') && !evil.includes('--bad'), 'only the valid ones');

// ── สีและธีม: the variables made from the colours ──
assert.deepEqual(plain(S.themeVars(D.theme)), { vars: {}, shopVars: {}, font: '' }, 'today\'s theme adds nothing');
assert.deepEqual(plain(S.themeVars({ ...D.theme, ...S.PRESETS.pink })), { vars: {}, shopVars: {}, font: '' }, 'the pink preset is today\'s theme');
for (const [k, p] of Object.entries(S.PRESETS)) {
  assert.deepEqual([...S.themeWarnings(p)], [], k + ' preset reads well');
  const t = S.themeVars({ ...D.theme, ...p, radius: 6, font: 'Prompt' }, true), all = { ...t.vars, ...t.shopVars };
  assert.ok(Object.keys(t.vars).length >= 15, k + ': colour variables');
  const css = boot({ vars: t.vars, shopVars: t.shopVars, font: t.font });
  for (const name of Object.keys(all)) assert.ok(css.includes(name + ':' + all[name] + ';'), k + ': ' + name + ' gets through the head script');
}
const mono = S.themeVars({ ...D.theme, primary: '#FFEEEE', text: '#FFFFFF', bg: '#FFFFFF' });
assert.equal(mono.vars['--primary'], '#FFEEEE');
assert.equal(S.themeWarnings({ ...D.theme, primary: '#FFEEEE', text: '#FFFFFF', bg: '#FFFFFF' }).length, 2, 'low contrast is warned about');
assert.equal(S.themeVars({ ...D.theme, radius: 6 }).shopVars['--radius-md'], '6px');
assert.deepEqual(plain(S.themeVars({ ...D.theme, radius: 6 }).vars), {}, 'only what changed');

// ── No pink left hard-coded where the theme should reach (custom property definitions aside) ──
for (const f of ['css/theme-pink.css', 'css/index.css', 'css/status.css', 'css/pos.css', 'css/admin.css', 'css/theme-xmas.css', 'admin-login.html']) {
  // (fallbacks like var(--primary, #E4639B) and <meta name=theme-color>, which applyShop sets, aside)
  const src = (await read(f)).replace(/--[a-z0-9-]+\s*:[^;]*;/gi, '').replace(/var\(--[a-z-]+,\s*#[0-9a-f]{6}\)/gi, '').replace(/<meta name="theme-color"[^>]*>/, '');
  for (const pink of ['#E4639B', '#C94B82', '#FDE8F1', '#F27FB0', '#D9548E', 'rgba(228', 'rgba(201'])
    assert.ok(!src.toUpperCase().includes(pink.toUpperCase()), f + ' has ' + pink + ' outside the theme variables');
}
const slip = statusJs.slice(statusJs.indexOf('function drawOrderSlip'), statusJs.indexOf('return c.toDataURL'));
assert.ok(!/Kagayaku|#C94B82|#4A2E3D|#8A6577/.test(slip), 'the order summary picture uses the shop\'s name and colours');

// ── Shop info goes on the page as text only ──
const applyFn = api.slice(api.indexOf('function applyShop('), api.indexOf('// The cached settings right away'));
assert.ok(applyFn.length > 500 && !/innerHTML|insertAdjacentHTML|outerHTML/.test(applyFn), 'applyShop writes text, not HTML');
const settingsJs = await read('js/settings.js');
assert.ok(!/innerHTML\s*=(?!\s*'')|insertAdjacentHTML|outerHTML/.test(settingsJs), 'the settings page writes text, not HTML');
for (const p of ['index.html', 'status.html']) assert.ok(html[p].includes('data-shop-contacts hidden'), 'contact links start hidden on ' + p);
for (const p of ['admin.html', 'pos.html', 'admin-login.html']) assert.ok(html[p].includes("manifest-src 'self' data:"), p + ': the home-screen app can be made on the page');

// ── api.js ──
const fn = (name, next) => api.slice(api.indexOf(name + ': async function'), api.indexOf(next + ': async function'));
const save = fn('adminSaveShopSettings', 'getPublicShopSettings');
assert.ok(/requireAdmin\(\)/.test(save) && /SHOP_RULES\.clean\(section, value\)/.test(save) && save.includes("rpc('admin_save_shop_section'"), 'saving is admin-only and validated');
assert.ok(/requireAdmin\(\)/.test(fn('adminGetShopSettings', 'adminSaveShopSettings')), 'reading the whole record is admin-only');
const refresh = api.slice(api.indexOf('async function refreshShop'), api.indexOf('if (sb) refreshShop()'));
assert.ok(refresh.includes("sb.rpc('public_shop_settings')") && !refresh.includes("from('app_settings')"), 'pages read the public RPC only');
assert.ok(refresh.includes('SHOP_RULES.merged(pub)'), 'pages re-check what they read');

// ── The public RPC: listed sections only, private fields removed (same in schema.sql) ──
for (const [name, sql] of [['migration', migration], ['schema.sql', schema]]) {
  const rpc = sql.slice(sql.indexOf('function public.public_shop_settings()'), sql.indexOf('grant execute on function public.public_shop_settings()'));
  assert.ok(rpc.length > 100, 'public_shop_settings in ' + name);
  const listed = [...rpc.matchAll(/'(\w+)', \(?value->'(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(listed, SECTIONS, name + ': exactly the settings sections');
  assert.ok(/where key = 'shop'/.test(rpc) && !/key in|key <>|key like/i.test(rpc), name + ': only the shop record');
  for (const [sec, fields] of Object.entries(S.PRIVATE))
    for (const f of fields) assert.ok(rpc.includes(`(value->'${sec}') - '${f}'`), `${name}: ${sec}.${f} stays private`);
  assert.ok(/security definer set search_path = public/.test(rpc));
  assert.ok(sql.includes('if not public.is_admin() then raise exception'), name + ': saving is admin-only');
}

// ── Every setting is applied somewhere (or waits for its stage) ──
// APPLIED: field → [file, text that shows it is used]. PENDING: field → the stage that adds it.
const APPLIED = {
  'info.name': ['js/api.js', "split(D.info.name).join(info.name)"], 'info.shortName': ['admin.html', 'data-shop-text="shortName"'],
  'info.tagline': ['index.html', 'data-shop-text="tagline"'], 'info.logo': ['index.html', 'data-shop-img'],
  'info.icon': ['js/api.js', "square(info.icon, 180)"], 'info.line': ['js/api.js', "['line', 'LINE']"],
  'info.facebook': ['js/api.js', "['facebook', 'Facebook']"], 'info.instagram': ['js/api.js', "['instagram', 'Instagram']"],
  'info.tiktok': ['js/api.js', "['tiktok', 'TikTok']"], 'info.phone': ['js/api.js', "'tel:' + info.phone"],
  'info.address': ['js/status.js', 'shop.address'],
  'theme.preset': ['js/settings.js', 'v.preset = k'], 'theme.primary': ['js/api.js', "'--primary': p"],
  'theme.accent': ['js/api.js', "'--accent': t.accent"], 'theme.bg': ['js/api.js', "'--bg': t.bg"], 'theme.text': ['js/api.js', "'--text': t.text"],
  'theme.radius': ['js/api.js', "'--radius-md': t.radius"], 'theme.font': ['js/api.js', "out.font = t.font"],
  'order.announceOn': ['js/api.js', 'o.announceOn && o.announce'], 'order.announce': ['index.html', 'data-shop-announce'],
  'order.announceColor': ['js/api.js', 'bar.style.background = o.announceColor'], 'order.needPhone': ['js/index.js', '!phone&&shopOrder().needPhone'],
  'order.cartNote': ['index.html', 'data-shop-text="order.cartNote"'], 'order.showYuan': ['js/index.js', 'shopOrder().showYuan&&'],
  'order.soldOut': ['js/index.js', "shopOrder().soldOut==='hide'"],
  'status.tabs': ['js/status.js', 'KagaShop.status.tabs'], 'status.slipUpload': ['js/status.js', 'KagaShop.status.slipUpload'],
  'payment.bank': ['index.html', 'data-shop-pay="{bank}: {accountNo}"'], 'payment.accountName': ['status.html', 'data-shop-pay="ชื่อบัญชี {accountName}"'],
  'payment.accountNo': ['status.html', 'data-shop-pay-copy="accountNo"'], 'payment.truemoney': ['status.html', 'data-shop-pay-copy="truemoney"'],
  'payment.qr': ['index.html', 'src="img/pay-qr.png?v=2" data-shop-qr'], 'payment.howTo': ['index.html', 'data-shop-howto'],
  'payment.depositWord': ['js/index.js', 'KagaShop.payment.depositWord'],
  'season.xmas': ['js/season.js', 'mode: cfg.xmas'], 'season.xmasFrom': ['js/season.js', 'from: cfg.xmasFrom'],
  'season.xmasTo': ['js/season.js', 'to: cfg.xmasTo'], 'season.xmasIntro': ['js/season.js', 'season.intro !== false'],
  'faye.on': ['js/faye-load.js', '!f.on'], 'faye.onIndex': ['js/faye-load.js', "index: 'onIndex'"], 'faye.onStatus': ['js/faye-load.js', "status: 'onStatus'"],
  'faye.onAdmin': ['js/faye-load.js', "admin: 'onAdmin'"], 'faye.onPos': ['js/faye-load.js', "pos: 'onPos'"],
  'faye.name': ['js/admin.js', 'fayeN(t)'], 'faye.greeting': ['js/faye-load.js', 'f.greeting ||'], 'faye.size': ['js/faye-load.js', '[f.size]'],
  'faye.corner': ['js/admin.js', "FAYE_SET.corner === 'bl'"], 'faye.note': ['supabase/functions/faye-chat/index.ts', 'const note = clip(set.note, 500)'],
};
const PENDING = {};
const files = {};
for (const sec of SECTIONS) for (const field of Object.keys(S.SPEC[sec])) {
  const key = sec + '.' + field, where = APPLIED[key];
  if (where) {
    files[where[0]] ??= await read(where[0]);
    assert.ok(files[where[0]].includes(where[1]), `${key} is applied in ${where[0]}`);
  } else assert.ok(PENDING[sec] || PENDING[key], `${key} must be applied somewhere`);
}
const pending = SECTIONS.flatMap((s) => Object.keys(S.SPEC[s]).map((f) => s + '.' + f)).filter((k) => !APPLIED[k]).length;
// การชำระเงิน: the accounts appear only as defaults (the page's markup that applyShop
// overwrites, the POS and bill-message fallbacks), never as the only copy
const [indexJs, posJs, adminJs] = await Promise.all([read('js/index.js'), read('js/pos.js'), read('js/admin.js')]);
assert.ok(!/44664|2927553|ปิยธิดา/.test(statusJs), 'the order summary picture takes the accounts from the settings');
assert.ok(posJs.includes('KagaShop.payment') && !posJs.includes('payInfo.innerHTML'), 'POS pay screen: accounts from the settings, as text');
assert.ok(adminJs.includes("'{ช่องทางโอน}': payLines()") && adminJs.includes("'{ช่องทางโอน}\\n\\n' +"), 'bill message: {ช่องทางโอน}');
assert.ok(adminJs.includes("var PAY_LINES_DEFAULT = '•TrueMoney : 080-292-7553\\n\\n•กสิกรไทย : 094-8-44664-2\\n\\n•ชื่อบัญชี : ปิยธิดา ก.';"), 'bill message unchanged by default');
for (const t of D.payment.howTo.split('\n')) assert.ok(html['index.html'].includes('<p>' + t + '</p>'), 'payment text default = today: ' + t);
assert.ok(html['index.html'].includes(`>TrueMoney: ${D.payment.truemoney}<`) && html['index.html'].includes(`>${D.payment.bank}: ${D.payment.accountNo}<`), 'accounts default = today');
assert.ok(html['index.html'].includes(`src="${D.payment.qr}" data-shop-qr`) && html['status.html'].includes(`src="${D.payment.qr}" data-shop-qr`), 'QR default = today');
assert.equal(D.payment.depositWord, 'มัดจำ');
assert.equal((statusJs.match(/มัดจำ/g) || []).length, 1, 'the status page says มัดจำ only through depWord()');
assert.ok(!/['>]มัดจำ['<]/.test(indexJs.replace("'มัดจำ'; }", '')), 'every มัดจำ on the order page goes through depWord()');
// หน้าสั่งซื้อ: nothing shows until the shop turns it on; phone stays required by default (and on the server)
assert.ok(html['index.html'].includes('data-shop-announce role="note" hidden') && html['index.html'].includes('data-shop-text="order.cartNote" hidden'));
assert.equal(D.order.needPhone, true); assert.equal(D.order.soldOut, 'show'); assert.equal(D.order.showYuan, false);
assert.ok(schema.includes("coalesce((select s.value #>> '{order,needPhone}' from public.app_settings s where s.key = 'shop') = 'false', false)"), 'submit_order: phone optional only when the shop says so');
// หน้าสถานะลูกค้า: slips on by default; a hidden tab's items still show somewhere
assert.equal(D.status.slipUpload, true);
assert.ok(statusJs.includes('(joins[host] = joins[host] || []).push(t)'), 'hidden tabs join a shown one');
assert.equal(c('status', { tabs: D.status.tabs.map((t) => ({ ...t, show: false })) }).error, 'tabs', 'at least one tab shown');
assert.equal(c('status', { tabs: D.status.tabs.slice(1) }).error, 'tabs', 'every tab once');
// ── ธีมตามเทศกาล: run js/season.js on POS (it only decides there) with saved settings and dates ──
const seasonOn = (season, iso, search = '') => {
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { super(...(a.length ? a : [iso + 'T12:00:00'])); } }
  const store = { 'kaga-shop': JSON.stringify({ s: season ? { season } : {} }) };
  const ctx = { window: {}, Date: FakeDate, URLSearchParams, location: { pathname: '/pos.html', search }, localStorage: { getItem: (k) => store[k] ?? null } };
  vm.runInNewContext(seasonJs, ctx);
  return ctx.window.KagaSeasonOn;
};
assert.equal(seasonOn(null, '2026-12-16'), true, 'nothing saved: on in December');
assert.equal(seasonOn(null, '2027-01-06'), true); assert.equal(seasonOn(null, '2027-01-07'), false); assert.equal(seasonOn(null, '2026-11-30'), false);
assert.equal(seasonOn({ xmas: 'off' }, '2026-12-16'), false, 'off');
assert.equal(seasonOn({ xmas: 'on' }, '2026-07-01'), true, 'on all year');
assert.equal(seasonOn({ xmas: 'auto', xmasFrom: '12-20', xmasTo: '12-26' }, '2026-12-16'), false, 'own dates');
assert.equal(seasonOn({ xmas: 'auto', xmasFrom: '12-20', xmasTo: '12-26' }, '2026-12-25'), true);
assert.equal(seasonOn({ xmas: 'auto', xmasFrom: '<b>', xmasTo: 'x' }, '2026-12-16'), true, 'bad dates fall back to the defaults');
assert.equal(seasonOn({ xmas: 'off' }, '2026-07-01', '?theme=xmas'), true, '?theme=xmas still previews');
assert.ok(read && (await read('faye/faye.js')).includes("typeof window.KagaSeasonOn==='boolean'?window.KagaSeasonOn"), 'Faye\'s outfit follows the season setting');
assert.ok(html['pos.html'].includes('js/season.js?v='), 'POS asks season.js (for Faye\'s outfit)');

// ── ผู้ช่วย: run js/faye-load.js per page; off = nothing of his loads ──
const fayeLoad = await read('js/faye-load.js');
const loadOn = (page, faye) => {
  const out = { cls: [], wrote: '', added: [] };
  const doc = {
    documentElement: { classList: { add: (c) => out.cls.push(c) } }, write: (t) => { out.wrote += t; },
    createElement: () => ({ setAttribute() {}, appendChild() {} }), head: { appendChild: (e) => out.added.push(e.src) }, body: null, addEventListener() {},
  };
  vm.runInNewContext(fayeLoad, { window: { KagaShop: { faye: { ...D.faye, ...faye } } }, document: doc, location: { pathname: '/' + page } });
  return out;
};
const today = loadOn('admin.html', {});
assert.ok(/faye\/faye\.js\?v=[^"]+"><\/script><script src="js\/faye-brain\.js\?v=20261122r"><\/script><script src="js\/faye-voice\.js\?v=xmas-special-1"/.test(today.wrote) && !today.cls.length, 'default: admin gets his three scripts as before');
for (const p of ['index.html', 'status.html', 'pos.html']) { const o = loadOn(p, {}); assert.ok(o.cls.includes('no-faye') && !o.wrote && !o.added.length, 'default: nothing of Faye on ' + p); }
assert.ok(loadOn('admin.html', { on: false }).cls.includes('no-faye') && !loadOn('admin.html', { on: false }).wrote, 'all off: not even on admin');
assert.ok(loadOn('admin.html', { onAdmin: false }).cls.includes('no-faye'));
const pet = loadOn('index.html', { onIndex: true });
assert.ok(!pet.cls.length && pet.added.length === 1 && /^faye\/faye\.js\?v=/.test(pet.added[0]), 'on for the order page: only faye.js');
assert.ok(!/innerHTML/.test(fayeLoad), 'faye-load.js writes text only (its document.write is fixed script tags)');
assert.ok((await read('css/admin.css')).includes('html.no-faye #faye{display:none!important;}'));

// ── ระบบอัตโนมัติ: shop-status answers yes/no only ──
const shopStatus = await read('supabase/functions/shop-status/index.ts');
const envUses = shopStatus.match(/Deno\.env\.get\("[A-Z_]+"\)/g);
assert.deepEqual([...new Set(envUses)].sort(), ['Deno.env.get("GOOGLE_SERVICE_ACCOUNT")', 'Deno.env.get("SUPABASE_ANON_KEY")', 'Deno.env.get("SUPABASE_URL")'].sort(), 'shop-status reads secrets only through has()');
assert.ok(/const has = \(name: string\) => \(Deno\.env\.get\(name\) \?\? ""\)\.trim\(\)\.length > 0;/.test(shopStatus) && shopStatus.includes('rpc("is_admin")'), 'has() gives a boolean; admins only');
assert.ok(api.includes("secrets: st && { slip: !!st.slip, sheets: !!st.sheets, iship: !!st.iship, ishipHook: !!st.ishipHook, gemini: !!st.gemini }"), 'the page keeps booleans only');

console.log('shop settings checks passed (every setting is applied)');
