const SHELL = 'genesis-shell-1'
const entry = new URL('./', self.registration.scope)

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL)
    const response = await fetch(entry, { cache: 'reload' })
    if (!response.ok) throw new Error('App shell unavailable')
    const html = await response.clone().text()
    const assets = [...html.matchAll(/(?:src|href)="([^"]+\/assets\/[^"]+)"/g)]
      .map(match => new URL(match[1], entry))
    await cache.addAll(assets)
    await cache.put(entry, response)
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('genesis-shell-') && key !== SHELL) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || !url.href.startsWith(entry.href)) return
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match(entry)))
  } else if (url.pathname.startsWith(entry.pathname + 'assets/')) {
    event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request)))
  }
})
