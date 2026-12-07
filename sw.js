// Offline support with fast updates.
// Same-origin files: network first (revalidated, so a new deploy shows up on the next open),
// cached copy if offline/slow. Cross-origin requests (Google Fonts) are left to the browser.
// Bump CACHE on every deploy: the pages check for a new sw.js when they come back to the foreground
// and reload themselves once the new version takes over.
const CACHE = 'game-night-v27';
const SHELL = ['./', 'index.html', 'common.js', 'jeopardy/', 'jeopardy/index.html', 'treasure-trek/', 'treasure-trek/index.html',
  'yahtzee/', 'yahtzee/index.html',
  'corner-clash/', 'corner-clash/index.html',
  'quest/', 'quest/index.html',
  'slides-ladders/', 'slides-ladders/index.html',
  'audio.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const TIMEOUT = 2500; // ms to wait for the network before falling back to the cached copy

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache so we never store a stale copy
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(networkFirst(e.request));
});

async function networkFirst(req) {
  const c = await caches.open(CACHE);
  const net = fetch(req, { cache: 'no-cache' }).then((r) => {
    if (r.ok) c.put(req, r.clone());
    return r;
  });
  const timeout = new Promise((res) => setTimeout(res, TIMEOUT));
  const first = await Promise.race([net.catch(() => null), timeout]);
  if (first) return first;
  const hit = await c.match(req, { ignoreSearch: true });
  return hit || net;
}
