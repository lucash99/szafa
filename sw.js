// Service worker: aplikacja działa offline. Zmień VERSION po aktualizacji plików.
const VERSION = 'szafa-v3';
// Biblioteki z CDN mają stałe wersje w adresach, więc ich pamięć przeżywa aktualizacje aplikacji.
// Modele do usuwania tła trzyma osobno transformers.js (cache „transformers-cache”) i tego nie ruszamy.
const CDN_CACHE = 'szafa-cdn';
const SHELL = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png',
  'js/app.js', 'js/db.js', 'js/colors.js', 'js/catalog.js', 'js/image.js', 'js/weather.js', 'js/outfit.js', 'js/ai.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('szafa-') && k !== VERSION && k !== CDN_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // pliki aplikacji: najpierw sieć (świeże wersje), bez sieci — pamięć podręczna
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(e.request, { cache: 'no-cache' }).then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copy));
        return res;
      }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))),
    );
    return;
  }
  // biblioteki z CDN (usuwanie tła, SDK): najpierw pamięć podręczna
  if (/cdn\.jsdelivr\.net|esm\.sh/.test(url.host)) {
    e.respondWith(caches.open(CDN_CACHE).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }));
  }
});
