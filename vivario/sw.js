// Service Worker mínimo para instalação PWA do Vivário Axie no celular.
// Mantém HTML/JS/CSS sempre network-first para nunca travar atualizações nem OAuth.
const CACHE_NAME = 'vivario-static-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Cache-first apenas para imagens estáticas do backup local dos Axies
  if (url.pathname.startsWith('/personal/vivario/backup/') && url.pathname.endsWith('.png')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok) cache.put(req, res.clone());
              return res;
            })
        )
      )
    );
  }
});
