// Service worker Sketsa DXF: aplikasi tetap jalan tanpa internet.
// Strategi: ambil dari cache dulu (cepat & offline), sambil mengunduh versi baru di belakang layar
// untuk dipakai saat aplikasi dibuka berikutnya. Naikkan VERSION bila daftar FILES berubah.
// install & pembaruan melewati cache HTTP browser (cache: reload / no-cache), supaya index.html dan
// app.js selalu dari versi yang sama — kalau tercampur, tombol baru tampil tapi tidak berfungsi.
const VERSION = 'sketsa-dxf-v10';
// pustaka besar (pembaca DWG ±8 MB): cache terpisah, tidak dihapus saat VERSION naik
const LIB_CACHE = 'sketsa-lib-0.9.16';
const FILES = [
  './', './index.html', './manifest.webmanifest',
  './js/aci.js', './js/geom.js', './js/dxf.js', './js/edit.js', './js/gridas.js', './js/arch.js', './js/space.js', './js/view3d.js',
  './js/dxfread.js', './js/dwgread.js', './js/app.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon.svg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== LIB_CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (new URL(req.url).pathname.includes('/lib/')) {
    // cache-first: berkas pustaka berversi, cukup diunduh sekali
    e.respondWith(caches.open(LIB_CACHE).then(async (cache) => {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res && res.ok) await cache.put(req, res.clone());
      return res;
    }));
    return;
  }
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(req, { ignoreSearch: true });
    const net = fetch(req, { cache: 'no-cache' }).then(async (res) => {
      if (res && res.ok) {
        const old = hit ? await hit.clone().text().catch(() => null) : null;
        const fresh = res.clone();
        await cache.put(req, res.clone());
        // beri tahu halaman bila ada file yang berubah → versi baru siap
        if (old != null && old !== await fresh.text()) {
          const cl = await self.clients.matchAll();
          cl.forEach((c) => c.postMessage({ type: 'update' }));
        }
      }
      return res;
    }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    const res = await net;
    if (res) return res;
    if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
    return Response.error();
  }));
});
