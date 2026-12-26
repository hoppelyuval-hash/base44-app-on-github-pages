// Keeps the app opening without reception, and quickly when reception is weak. New versions are picked up whenever there is a good connection.
const CACHE = 'zariz-v14';
const SHELL = ['./', 'css/style.css', 'js/app.js', 'js/parse.js', 'js/optimize.js', 'js/geo.js', 'js/streets.js', 'js/links.js', 'js/pace.js', 'vendor/leaflet.js', 'vendor/leaflet.css',
  'fonts/rubik-hebrew-wght-normal.woff2', 'fonts/rubik-latin-wght-normal.woff2', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'data/stops.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('zariz-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
const WAIT = 3000; // how long to wait for the network before using the copy on the phone
let slow = false; // set when it took too long: the rest of that opening then comes from the phone, so versions do not mix

const saved = (request, options) => caches.match(request, { ignoreSearch: true, ...options });
function keep(e, r) {
  if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
  return r;
}

/** Network first. The saved copy is used when the network fails or takes too long. */
async function latest(e) {
  const page = e.request.mode === 'navigate';
  if (page) slow = false;
  const copy = async () => (await saved(e.request)) || (page ? saved('./') : undefined);
  if (slow) { const c = await copy(); if (c) return c; }
  let gaveUp = false, timer;
  const net = fetch(e.request).then(r => gaveUp ? r : keep(e, r));
  const first = await Promise.race([net.catch(() => null), new Promise(done => { timer = setTimeout(done, WAIT, 'late'); })]);
  clearTimeout(timer);
  if (first && first !== 'late') return first;
  const c = await copy();
  if (c) { if (first === 'late') slow = gaveUp = true; return c; }
  return net.catch(() => Response.error()); // nothing saved: keep waiting
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Big files that rarely change come from the phone first; everything else from the network first
  if (/\/(data|fonts|vendor|icons)\//.test(url.pathname)) e.respondWith(saved(e.request).then(c => c || fetch(e.request).then(r => keep(e, r))));
  else e.respondWith(latest(e));
});
