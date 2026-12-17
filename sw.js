// Speed for repeat visits (registered by js/api.js).
//  - Files with ?v= (bumped whenever they change), the version-pinned CDN script and the
//    font files never change: they come from this cache without asking the network.
//  - The order and status pages show the copy from the last visit at once (if under a day
//    old) and fetch the new one for next time, so a deploy shows up one visit later.
//  - Everything else goes to the network exactly as before: Supabase data and logins,
//    admin and POS pages, pictures, anything not a GET.
// To switch it off for everyone: replace this file with one that only calls
// self.registration.unregister() and deletes its caches.
const CACHE = 'kaga-v1';
const PAGE_MAX_AGE = 24 * 60 * 60 * 1000;

// 'pinned' | 'page' | null (null = leave the request alone)
function route(url, mode, origin) {
  const u = new URL(url);
  if (u.origin === origin) {
    if (u.searchParams.has('v') && /\.(js|css)$/.test(u.pathname)) return 'pinned';
    if (mode === 'navigate' && /\/(index\.html|status|status\.html)?$/.test(u.pathname)) return 'page';
    return null;
  }
  if (u.hostname === 'cdn.jsdelivr.net' && /@\d+\.\d+\.\d+\//.test(u.pathname)) return 'pinned';
  if (u.hostname === 'fonts.gstatic.com') return 'pinned';
  return null;
}
const usable = (res) => res && res.ok && !res.redirected && (res.type === 'basic' || res.type === 'cors');

async function pinned(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (usable(res)) cache.put(req, res.clone());
  return res;
}

async function page(event) {
  const req = event.request;
  const key = new URL(req.url);
  key.search = ''; key.hash = ''; // ?name= / ?list= are read by the page itself
  const cache = await caches.open(CACHE);
  const fresh = fetch(req).then((res) => {
    if (usable(res)) cache.put(key.href, res.clone());
    return res;
  });
  const hit = await cache.match(key.href);
  const age = hit ? Date.now() - new Date(hit.headers.get('date') || 0).getTime() : Infinity;
  if (hit && age < PAGE_MAX_AGE) {
    event.waitUntil(fresh.catch(() => {}));
    return hit;
  }
  return fresh.catch(() => hit || Response.error());
}

if (typeof self !== 'undefined' && self.addEventListener) {
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (event) => event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  ));
  self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const kind = route(req.url, req.mode, self.location.origin);
    if (kind === 'pinned') event.respondWith(pinned(req));
    else if (kind === 'page') event.respondWith(page(event));
  });
}
