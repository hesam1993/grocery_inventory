const CACHE_PREFIX = 'grocery-public-'
const CACHE_NAME = CACHE_PREFIX + 'v1'
const OFFLINE_PAGE = '/pwa/offline.html'
const PUBLIC_ASSETS = new Set([OFFLINE_PAGE, '/pwa/icon-192.png', '/pwa/icon-512.png'])

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME)
      await cache.addAll(
        [...PUBLIC_ASSETS].map(
          (path) =>
            new Request(new URL(path, self.location.origin), {
              cache: 'reload',
              credentials: 'omit',
              redirect: 'error',
            }),
        ),
      )
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
          .map((name) => caches.delete(name)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(async () => {
        const cache = await caches.open(CACHE_NAME)
        return (await cache.match(OFFLINE_PAGE)) ?? Response.error()
      }),
    )
  } else if (!url.search && PUBLIC_ASSETS.has(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME)
        return (await cache.match(request)) ?? fetch(request)
      })(),
    )
  }
})
