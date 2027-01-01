const scopeURL = new URL(self.registration.scope);
const keyPrefix = `nonglam-k43:${scopeURL.pathname}:`;
const VERSION = `${keyPrefix}preview-v9`;
const CORE = ['.', 'styles.css', 'app.mjs', 'calendar.mjs', 'published.mjs', 'grade10.mjs', 'manifest.webmanifest', 'data/initial-schedules.json', 'data/initial-grade10.json', 'assets/fern.webp', 'assets/logo.svg', 'assets/fonts.css', 'assets/icon-192.png', 'assets/icon-512.png', 'assets/icon-maskable.png', 'assets/apple-touch-icon.png', 'widget/', 'widget/index.html', 'widget/setup.mjs', 'widget/setup.css',
  ...['400', '500', '600', '700', '800'].flatMap(w => ['latin', 'latin-ext', 'vietnamese'].map(s => `assets/fonts/be-vietnam-pro-${w}-${s}.woff2`)),
  ...['latin', 'latin-ext', 'vietnamese'].map(s => `assets/fonts/manrope-400-800-${s}.woff2`)
].map(path => new URL(path,scopeURL).href);
const NETWORK_FIRST = new Set(['app.mjs', 'calendar.mjs', 'published.mjs', 'grade10.mjs', 'styles.css', 'manifest.webmanifest', 'widget/setup.mjs', 'widget/setup.css'].map(path => new URL(path,scopeURL).href));
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key =>
    (key.startsWith(keyPrefix) && key !== VERSION) || (scopeURL.pathname === '/' && /^nonglam-k43-\d+$/.test(key))
  ).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== scopeURL.origin || !url.pathname.startsWith(scopeURL.pathname)) return;
  // Never serve a published/API schedule from the shell cache as if it were the latest source check.
  if (event.request.mode === 'navigate') {
    const rootIndex = url.pathname === scopeURL.pathname || url.pathname === new URL('index.html',scopeURL).pathname;
    const widgetIndex = url.pathname === new URL('widget/',scopeURL).pathname || url.pathname === new URL('widget/index.html',scopeURL).pathname || url.pathname === new URL('widget',scopeURL).pathname;
    if (rootIndex || widgetIndex) {
      const canonical = rootIndex ? scopeURL.href : new URL('widget/',scopeURL).href;
      event.respondWith((async () => {
        const cache = await caches.open(VERSION);
        try {
          const response = await fetch(event.request);
          if (response && response.ok) {
            await cache.put(canonical, response.clone());
            return response;
          }
          return response || (await cache.match(canonical)) || Response.error();
        } catch {
          return (await cache.match(canonical)) || (await cache.match(scopeURL.href)) || Response.error();
        }
      })());
    }
    return;
  }
  if (NETWORK_FIRST.has(url.href)) {
    event.respondWith(fetch(event.request).then(async response => {
      if (response.ok) {
        const cache = await caches.open(VERSION);
        await cache.put(event.request,response.clone());
      }
      return response;
    }).catch(() => caches.open(VERSION).then(cache => cache.match(event.request))));
  } else if (CORE.includes(url.href)) {
    event.respondWith(caches.open(VERSION).then(cache => cache.match(event.request)).then(hit => hit || fetch(event.request)));
  }
});
