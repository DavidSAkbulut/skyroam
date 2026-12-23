// Service worker: lets SkyRoam be installed and start quickly. The game's own files come from the network when it
// answers, so updates arrive at once, and from the cache when it does not. Map tiles, weather and traffic are never
// stored here.
const CACHE = 'skyroam-5';
const ENGINE = 'https://cdn.jsdelivr.net/npm/cesium@';   // its address carries the version: safe to keep
const START = ['play.html', 'style.css', 'manifest.webmanifest'];
const HEAVY = /\.(glb|mp3|ogg|wav|jpg|png|webp)$/;

// Launch links differ only in their query, and Cloudflare Pages serves play.html as /play: one stored copy for all.
const keyOf = url => url.origin + url.pathname.replace(/\.html$/, '');
// A page that came through a redirect may not answer a navigation: store it as a fresh response.
const plain = res => (res.redirected ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers }) : res);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(START.map(async f => {
    const res = await fetch(f, { cache: 'reload' });
    if (!res.ok) throw new Error(`${f}: ${res.status}`);
    await c.put(keyOf(new URL(f, self.location)), plain(res));
  }))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('skyroam-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function keep(key, res) {
  if (res.status !== 200) return;
  try { await (await caches.open(CACHE)).put(key, plain(res)); } catch { /* storage full or private window */ }
}
async function engineFile(request) {
  const hit = await caches.match(request.url);
  if (hit) return hit;
  const res = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
  keep(request.url, res.clone());
  return res;
}
async function ownFile(e, url) {
  const key = keyOf(url);
  const hit = HEAVY.test(url.pathname) && await caches.match(key);
  const fresh = fetch(e.request).then(res => { e.waitUntil(keep(key, res.clone())); return res; });
  if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }   // models and sounds: the stored one now, a newer one next time
  try { return await fresh; } catch (err) {
    const old = await caches.match(key);
    if (old) return old;
    throw err;
  }
}
self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  if (request.url.startsWith(ENGINE)) { e.respondWith(engineFile(request)); return; }
  const url = new URL(request.url);
  if (url.origin === self.location.origin) e.respondWith(ownFile(e, url));
});
