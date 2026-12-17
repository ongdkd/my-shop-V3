// sw.js only ever keeps versioned files, the pinned CDN script, fonts and the two shop pages;
// Supabase, admin/POS pages, pictures and unversioned files always go to the network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = { URL };
vm.runInNewContext(fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8') + '\nthis.route = route;', ctx);
const O = 'https://kagayakushop.cc';
const r = (url, mode = 'no-cors') => ctx.route(url, mode, O);

assert.equal(r(O + '/js/api.js?v=20261217c'), 'pinned');
assert.equal(r(O + '/css/index.css?v=20261216c'), 'pinned');
assert.equal(r('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.110.7/dist/umd/supabase.min.js'), 'pinned');
assert.equal(r('https://fonts.gstatic.com/s/mitr/v12/x.woff2'), 'pinned');
for (const p of ['/', '/index.html', '/status', '/status.html', '/status.html?name=%40a', '/?list=1'])
  assert.equal(r(O + p, 'navigate'), 'page', p);

const network = [
  [O + '/js/api.js'],                                          // no version: may change
  [O + '/img/logo-64.png?v=1'],                                // pictures
  [O + '/admin.html', 'navigate'], [O + '/admin', 'navigate'], [O + '/pos.html', 'navigate'], [O + '/admin-login.html', 'navigate'],
  [O + '/index.html'],                                         // not a page visit
  ['https://hbboruauvxywsklffmhn.supabase.co/rest/v1/order_lists?select=*'],
  ['https://hbboruauvxywsklffmhn.supabase.co/functions/v1/faye-chat'],
  ['https://cdn.jsdelivr.net/npm/qrcodejs/qrcode.min.js'],     // not pinned to a version
  ['https://fonts.googleapis.com/css2?family=Mitr'],           // font list may change
  ['https://res.cloudinary.com/dk5f1v2ro/image/upload/w_600/x.jpg'],
];
for (const [u, m] of network) assert.equal(r(u, m), null, u);

// Every page registers it through api.js, never on this PC's test server unless asked
const api = fs.readFileSync(new URL('../js/api.js', import.meta.url), 'utf8');
assert.ok(api.includes("navigator.serviceWorker.register('sw.js')") && api.includes("localStorage.getItem('kaga-sw') === 'on'"));
console.log('check-sw: ok');
