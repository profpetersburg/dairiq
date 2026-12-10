// DairiQ Service Worker — offline-first PWA
// Bump SW_VERSION on each deployment to force cache invalidation
const SW_VERSION = 'dairiq-sw-mobile-shell-20261210';
const APP_SHELL_CACHE = `${SW_VERSION}-shell`;
const STATIC_CACHE = `${SW_VERSION}-static`;

// App shell routes — cached on install for offline launch
const APP_SHELL_ROUTES = ['/', '/signin', '/offline.html'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_SHELL_CACHE).then((cache) => {
      return Promise.allSettled(
        APP_SHELL_ROUTES.map((route) =>
          fetch(route, { credentials: 'same-origin' })
            .then((resp) => {
              if (resp.ok) return cache.put(route, resp);
            })
            .catch(() => {})
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys
          .filter((key) => !key.startsWith(SW_VERSION))
          .map((key) => caches.delete(key))
      );
    })
  );
  // Notify all open clients that a new version activated
  self.clients.matchAll({ includeUncontrolled: true }).then((clients) => {
    clients.forEach((client) => client.postMessage('SW_UPDATED'));
  });
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Never intercept auth/token endpoints or Supabase auth
  if (
    url.pathname.includes('/auth/v1/') ||
    url.pathname.includes('/functions/v1/auth') ||
    url.pathname.includes('/functions/v1/send-password-reset') ||
    url.pathname.includes('/functions/v1/auth-2fa')
  ) {
    return;
  }

  // Never cache Supabase data API or edge functions — always go to network
  if (
    url.hostname.includes('.supabase.co') &&
    (url.pathname.startsWith('/rest/v1/') || url.pathname.startsWith('/functions/v1/'))
  ) {
    return;
  }

  // Only handle GET requests
  if (request.method !== 'GET') return;

  // Skip cross-origin requests (except same-origin static assets)
  if (url.origin !== self.location.origin) return;

  // Navigation requests — never cache authenticated application HTML.
  // Only the explicitly public shell routes may be stored for offline launch.
  if (request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(
      (async () => {
        const isPublicShellRoute = APP_SHELL_ROUTES.includes(url.pathname);
        try {
          const networkResp = await fetch(request);
          if (isPublicShellRoute && networkResp.ok) {
            const cache = await caches.open(APP_SHELL_CACHE);
            await cache.put(url.pathname, networkResp.clone());
          }
          return networkResp;
        } catch {
          if (isPublicShellRoute) {
            const cached = await caches.match(url.pathname);
            if (cached) return cached;
          }
          const offline = await caches.match('/offline.html');
          if (offline) return offline;
          return new Response('You are offline. Please reconnect to continue.', {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
          });
        }
      })()
    );
    return;
  }

  // Static assets — cache-first (JS chunks, CSS, fonts, images)
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.match(/\.(js|css|woff2?|ttf|eot|png|jpg|jpeg|gif|svg|webp|ico)$/)
  ) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        try {
          const networkResp = await fetch(request);
          if (networkResp.ok) {
            const cache = await caches.open(STATIC_CACHE);
            cache.put(request, networkResp.clone());
          }
          return networkResp;
        } catch {
          return cached || new Response('', { status: 408 });
        }
      })()
    );
    return;
  }

  // Everything else — stale-while-revalidate
  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      const fetchPromise = fetch(request)
        .then((networkResp) => {
          if (networkResp.ok && networkResp.type === 'basic') {
            const respClone = networkResp.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, respClone));
          }
          return networkResp;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })()
  );
});

// Listen for messages from the app
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Push notifications — display notifications from the server
self.addEventListener('push', (event) => {
  let payload = { title: 'DairiQ', body: 'You have a new update' };
  try {
    if (event.data) payload = event.data.json();
  } catch {
    if (event.data) payload = { title: 'DairiQ', body: event.data.text() };
  }
  const options = {
    body: payload.body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: payload.data || {},
    vibrate: [100, 50, 100],
  };
  event.waitUntil(self.registration.showNotification(payload.title, options));
});

// Notification click — focus or open the app
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
      return null;
    })
  );
});
