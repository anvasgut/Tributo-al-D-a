// ============================================================================
// Tributo al Día — Service Worker para PWA y Notificaciones Web Push Reales
// ============================================================================

const CACHE_NAME = 'tributo-al-dia-v2';
const APP_SHELL = ['./', './index.html', './manifest.json'];

// Ícono SVG inline de respaldo (evita errores 404 en notificaciones sin archivo PNG)
const NOTIFICATION_ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 192 192'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%234f46e5'/%3E%3Cstop offset='100%25' stop-color='%2314b8a6'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='192' height='192' rx='40' fill='url(%23g)'/%3E%3Cpath d='M96 36l48 20v36c0 30-20 56-48 64-28-8-48-34-48-64V56l48-20z' fill='none' stroke='%23ffffff' stroke-width='10' stroke-linejoin='round'/%3E%3Cpath d='M74 96l15 15 30-31' fill='none' stroke='%23ffffff' stroke-width='10' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";

// 1. Instalación: guarda archivos base para carga rápida
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(APP_SHELL.map((url) => cache.add(url).catch(() => {})));
    })
  );
  self.skipWaiting();
});

// 2. Activación: limpia cachés antiguos y toma control inmediato
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// 3. Fetch: red primero; NUNCA cachear llamadas a Supabase Auth/REST/Edge Functions
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (
    url.hostname.endsWith('.supabase.co') ||
    url.pathname.includes('/rest/v1/') ||
    url.pathname.includes('/auth/v1/') ||
    url.pathname.includes('/functions/v1/')
  ) {
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});

// 4. Recepción de NOTIFICACIONES PUSH reales en segundo plano (con la app cerrada)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Tributo al Día',
    body: 'Tienes obligaciones fiscales o permisos próximos a vencer.',
    url: './',
    tag: 'tributo-al-dia-push'
  };

  if (event.data) {
    try {
      const data = event.data.json();
      payload = { ...payload, ...data };
    } catch {
      payload.body = event.data.text();
    }
  }

  const options = {
    body: payload.body,
    icon: payload.icon || NOTIFICATION_ICON,
    badge: payload.badge || NOTIFICATION_ICON,
    tag: payload.tag || 'tributo-al-dia-push',
    renotify: true,
    vibrate: [200, 100, 200],
    data: { url: payload.url || './' }
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

// 5. Permitir notificaciones locales opcionales enviadas desde la app abierta
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SHOW_NOTIFICATION') {
    const { title, body, tag, url } = event.data.payload || {};
    event.waitUntil(
      self.registration.showNotification(title || 'Tributo al Día', {
        body: body || 'Revisa tus vencimientos pendientes.',
        icon: NOTIFICATION_ICON,
        badge: NOTIFICATION_ICON,
        tag: tag || 'tributo-al-dia-local',
        renotify: true,
        vibrate: [200, 100, 200],
        data: { url: url || './' }
      })
    );
  }
});

// 6. Al tocar la notificación en el teléfono, abre o enfoca Tributo al Día
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});

// 7. Si el navegador rota la suscripción Push, avisar a las pestañas abiertas para re-sincronizar
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        client.postMessage({ type: 'PUSH_SUBSCRIPTION_CHANGED' });
      }
    })
  );
});
