// Service Worker for Synapse Chat - handles Web Push notifications + offline caching
// iOS 16.4+ requires PWA (added to Home Screen) for Web Push

const CACHE_NAME = 'synapse-shell-v2';
const HTML_ROUTES = new Set([
  '/chat', '/user/dashboard', '/user/memories', '/user/verify',
  '/user/minds', '/user/tasks', '/user/audit', '/user/computers',
  '/user/scripts', '/user/settings', '/auth', '/user/login',
  '/import', '/help', '/endpoints', '/human', '/',
  '/privacy', '/support', '/docs'
]);
const STATIC_ASSETS = [
  '/chat', '/user/dashboard', '/user/memories', '/user/verify',
  '/user/minds', '/user/tasks', '/user/audit', '/user/computers',
  '/user/scripts', '/user/settings', '/auth', '/user/login',
  '/import', '/help', '/endpoints', '/human', '/',
  '/privacy', '/support', '/docs',
  '/static/logo.svg', '/static/favicon.svg',
  '/static/apple-touch-icon.svg', '/static/manifest.json'
]);

// Install: pre-cache app shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // Don't fail the install if some assets aren't reachable
      return cache.addAll(STATIC_ASSETS).catch((err) => console.warn('[SW] precache failed:', err));
    })
  );
  self.skipWaiting();
});

// Activate: clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Fetch: Cache-First for static assets, Network-First for API calls
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Only handle same-origin GET requests
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;

  // HTML pages: serve from cache first (offline support), then revalidate
  if (HTML_ROUTES.has(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          const fetchPromise = fetch(event.request).then((response) => {
            if (response && response.status === 200) cache.put(event.request, response.clone());
            return response;
          }).catch(() => cached);
          return cached || fetchPromise;
        })
      )
    );
    return;
  }

  // API calls: Network-First (always try fresh data)
  if (url.pathname.startsWith('/memory/') ||
      url.pathname.startsWith('/chat/') ||
      url.pathname.startsWith('/mind/') ||
      url.pathname.startsWith('/minds') ||
      url.pathname.startsWith('/push/') ||
      url.pathname.startsWith('/user/') ||
      url.pathname === '/health') {
    event.respondWith(
      fetch(event.request).catch(() => {
        return new Response(JSON.stringify({ error: 'offline', message: 'No network connection' }), {
          headers: { 'Content-Type': 'application/json' },
          status: 503
        });
      })
    );
    return;
  }

  // Static assets: Stale-While-Revalidate
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(event.request).then((cached) => {
        const fetchPromise = fetch(event.request).then((response) => {
          if (response && response.status === 200) cache.put(event.request, response.clone());
          return response;
        }).catch(() => cached);
        return cached || fetchPromise;
      })
    )
  );
});

// Push notification handler
self.addEventListener('push', (event) => {
  let data = { title: '🧠 Synapse Chat', body: 'New message' };
  try {
    if (event.data) data = event.data.json();
  } catch (e) {
    if (event.data) data.body = event.data.text();
  }

  event.waitUntil(
    self.registration.showNotification(data.title || '🧠 Synapse Chat', {
      body: data.body || 'New message',
      icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">🧠</text></svg>',
      badge: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">🧠</text></svg>',
      tag: 'synapse-chat',
      renotify: true,
      data: { url: data.url || '/chat' }
    })
  );
});

// Notification click handler
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/chat';
  event.waitUntil(
    clients.matchAll({ type: 'window' }).then(clientList => {
      for (const client of clientList) {
        if (client.url.includes(url) && 'focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});