// Keeps the app opening without reception. New versions are picked up whenever there is a connection.
const CACHE = 'zariz-v10';
const SHELL = ['./', 'css/style.css', 'js/app.js', 'js/parse.js', 'js/optimize.js', 'js/geo.js', 'js/streets.js', 'js/links.js', 'js/pace.js', 'vendor/leaflet.js', 'vendor/leaflet.css',
  'fonts/rubik-hebrew-wght-normal.woff2', 'fonts/rubik-latin-wght-normal.woff2', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'data/stops.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('zariz-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const save = r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); } return r; };
  const cached = () => caches.match(e.request, { ignoreSearch: true });
  // Big files that rarely change come from the phone first; everything else from the network first
  if (/\/(data|fonts|vendor|icons)\//.test(url.pathname)) e.respondWith(cached().then(c => c || fetch(e.request).then(save)));
  else e.respondWith(fetch(e.request).then(save).catch(async () => (await cached()) || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});
