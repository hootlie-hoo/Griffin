// Keeps Griffin's own files on the device so it opens without a connection.
//  - The page: from the network first, so a new version always wins. The kept copy answers when there is no connection, or none in 4 seconds.
//  - Scripts, styles, fonts, icons: from the device at once, then checked against the site in the background.
// Training data is not touched here (it lives in IndexedDB), and requests to Google, COROS or anyone else pass straight through.
const CACHE = 'griffin-app-1', HOME = new URL('./', self.registration.scope).href;
const FB = ['app', 'auth', 'firestore'].map(f => 'js/vendor/firebase/firebase-' + f + '-compat.js?v=10.14.1'); // keep in step with V in js/cloud.js
const FONTS = ['fonts/manrope.woff2'];
const FIXED = [...FB, ...FONTS].map(u => new URL(u, HOME).href);
const SKIP = /\/(sw|import-worker|localai-worker|localai-cpu|web-llm|wllama)\.js$/; // big, and of no use offline

// Keep a page only once every file it names is here, so the kept copy is always complete.
async function keep(res) {
  const html = await res.clone().text(); const m = /name="griffin-build" content="build\?v=(\d+)"/.exec(html); if (!m) return;
  const c = await caches.open(CACHE);
  const files = [...html.matchAll(/(?:src|href)="((?!https?:|#)[^"]+\.(?:js|css|png|webmanifest)(?:\?[^"]*)?)"/g)].map(x => new URL(x[1], HOME).href);
  await Promise.all([...new Set([...files, ...FIXED])].map(async u => { if (await c.match(u)) return; const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); await c.put(u, r); }));
  await c.put(HOME, res);
  for (const q of await c.keys()) { const v = new URL(q.url).searchParams.get('v'); if (v && v !== m[1] && !FIXED.includes(q.url)) await c.delete(q); }
}
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(fetch(HOME, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('page ' + r.status); return keep(r); })); });
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('griffin-app-') && k !== CACHE) await caches.delete(k); await self.clients.claim(); })()));

// The hidden page that runs the on-device model is isolated, so it can use several processor cores. GitHub Pages cannot send that header itself.
async function model(e) {
  const r = await fetch(e.request.url), h = new Headers(r.headers); if (!r.ok) return r;
  for (const k of ['X-Frame-Options', 'Content-Encoding', 'Content-Length']) h.delete(k);
  h.set('Content-Security-Policy', "frame-ancestors 'self'"); h.set('Document-Isolation-Policy', 'isolate-and-credentialless'); return new Response(await r.blob(), { status: 200, headers: h });
}
async function page(e) {
  const net = fetch(e.request).then(r => { if (r.ok && !r.redirected) { const copy = r.clone(); e.waitUntil(keep(copy).catch(x => console.warn('griffin offline copy', x))); } return r; });
  const kept = await (await caches.open(CACHE)).match(HOME); if (!kept) return net;
  net.catch(() => {});
  return Promise.race([net.then(r => r.status >= 500 ? kept : r).catch(() => kept), new Promise(res => setTimeout(() => res(kept), 4000))]);
}
async function file(e) {
  const c = await caches.open(CACHE), hit = await c.match(e.request.url);
  if (hit && FIXED.includes(e.request.url)) return hit;
  const net = fetch(e.request.url, { cache: 'no-cache' }).then(async r => { if (r.ok) await c.put(e.request.url, r.clone()); return r; });
  if (!hit) return net;
  e.waitUntil(net.catch(() => {})); return hit;
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (/\/local-model(\.html)?$/.test(u.pathname)) { e.respondWith(model(e)); return; }
  if (e.request.mode === 'navigate') { if (u.origin + u.pathname === HOME || u.pathname.endsWith('/index.html')) e.respondWith(page(e)); return; }
  if (/\.(js|css|woff2|png|webmanifest)$/.test(u.pathname) && !SKIP.test(u.pathname)) e.respondWith(file(e));
});
