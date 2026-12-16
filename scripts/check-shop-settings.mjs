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
assert.equal(c('info', { logo: '' }).value.logo, '', 'a picture can be cleared');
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
assert.ok(html['index.html'].includes('<div class="hub-title">' + D.info.name + '</div>'), 'shop name');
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
assert.ok(seasonJs.includes("d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6)") && D.season.xmasFrom === '12-01' && D.season.xmasTo === '01-06' && D.season.xmas === 'auto', 'Christmas: automatic, 1 Dec – 6 Jan');
for (const p of PAGES) assert.equal(/faye\/faye\.js/.test(html[p]), p === 'admin.html', 'Faye only on the admin page (' + p + ')');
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
function boot(vars) {
  const made = [];
  const doc = { head: { appendChild: (el) => made.push(el) }, createElement: () => ({}) };
  const store = { getItem: () => JSON.stringify({ vars }) };
  vm.runInNewContext(bootJs, { document: doc, localStorage: store, JSON });
  return made.map((el) => el.textContent).join('');
}
assert.equal(boot({}), '', 'no saved colours = nothing added (today\'s look)');
assert.equal(boot(undefined), '');
assert.ok(boot({ '--primary': '#123456' }).includes('--primary:#123456;'));
assert.ok(boot({ '--font': "'Prompt', sans-serif" }).includes("--font:'Prompt', sans-serif;"), 'font names with quotes');
for (const bad of [{ '--primary': 'red}body{display:none' }, { '--x': '</style><script>alert(1)</script>' },
  { '--bg': 'url(https://evil.com/x.png)' }, { 'color': 'red' }, { '--a;b': 'red' }, { '--bg': 'red;--x:y' }])
  assert.equal(boot(bad), '', 'refused: ' + JSON.stringify(bad));
const evil = boot({ '--ok': '#111111', '--bad': '1}' });
assert.ok(evil.includes('--ok:#111111;') && !evil.includes('--bad'), 'only the valid ones');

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
const APPLIED = {};
const PENDING = {
  info: 4, theme: 4, order: 5, status: 5, payment: 5, season: 6, faye: 6,
};
const files = {};
for (const sec of SECTIONS) for (const field of Object.keys(S.SPEC[sec])) {
  const key = sec + '.' + field, where = APPLIED[key];
  if (where) {
    files[where[0]] ??= await read(where[0]);
    assert.ok(files[where[0]].includes(where[1]), `${key} is applied in ${where[0]}`);
  } else assert.ok(PENDING[sec] || PENDING[key], `${key} must be applied somewhere`);
}
const pending = SECTIONS.flatMap((s) => Object.keys(S.SPEC[s]).map((f) => s + '.' + f)).filter((k) => !APPLIED[k]).length;
console.log(`shop settings checks passed (${pending} settings wait for stages 4–6)`);
