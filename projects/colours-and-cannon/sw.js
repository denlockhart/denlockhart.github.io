const prefix = 'colours-and-cannon-rulebook-'
const cacheName = prefix + 'a2a0f0c03cea4175'
const assets = new Set(["/projects/colours-and-cannon/assets/eb-garamond-latin-wght-italic-AvGrCMCN.woff2","/projects/colours-and-cannon/assets/eb-garamond-latin-wght-normal-CRpggXlh.woff2","/projects/colours-and-cannon/assets/main-BptkgAKe.js","/projects/colours-and-cannon/assets/main-hgUJdo8n.css","/projects/colours-and-cannon/assets/source-sans-3-latin-wght-normal-Bo_j9asI.woff2","/projects/colours-and-cannon/","/projects/colours-and-cannon/licenses/eb-garamond.txt","/projects/colours-and-cannon/licenses/lucide.txt","/projects/colours-and-cannon/licenses/source-sans-3.txt","/projects/colours-and-cannon/manifest.webmanifest"])

// Keep the offline HTML and its hashed assets together as one complete build.
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await cache.addAll([...assets].map(path => new Request(path, { cache: 'reload' })))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names
      .filter(name => name.startsWith(prefix) && name !== cacheName)
      .map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

async function networkFirst(request, path) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  let response
  try {
    response = await fetch(request, { signal: controller.signal })
    if (response.ok) return response
  } catch {
    // An offline or stalled connection uses the same fallback as a failed response.
  } finally {
    clearTimeout(timer)
  }
  const cache = await caches.open(cacheName)
  return (await cache.match(path)) ?? response ?? Response.error()
}

self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('range')) return

  let path = url.pathname
  const root = '/projects/colours-and-cannon/'
  if (path === root + 'index.html' || path === '/projects/colours-and-cannon' || (request.mode === 'navigate' && path.startsWith(root) && !assets.has(path))) path = root
  if (assets.has(path)) event.respondWith(networkFirst(request, path))
})
