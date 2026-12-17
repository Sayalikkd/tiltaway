// Offline play. Fresh files win when there is a connection, the saved copy when there isn't.
const CACHE = 'tiltaway-5';
const FILES = ['./', 'style.css', 'js/main.js', 'js/sim.js', 'js/city.js', 'js/view.js', 'js/audio.js', 'js/materials.js', 'js/models.js', 'js/post.js', 'js/stick.js', 'vendor/three.module.min.js', 'fonts/bungee.woff2', 'fonts/barlow-600.woff2', 'icon.svg', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('tiltaway-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
