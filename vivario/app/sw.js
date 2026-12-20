// Service Worker for PWA + Native Web Push Notifications (no Telegram needed)
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Conselho Axie',
    body: 'Há uma atualização na sua semana aguardando você.',
    tag: 'axie-council',
  };
  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text();
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: 'https://axiecdn.axieinfinity.com/axies/8926940/axie/axie-full-transparent.png',
      badge: 'https://axiecdn.axieinfinity.com/axies/8926940/axie/axie-full-transparent.png',
      tag: payload.tag,
      renotify: true,
      data: { url: '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('/');
    })
  );
});
