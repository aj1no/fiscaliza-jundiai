// Service worker: guarda só a casca do app (HTML, JS, CSS e ícones do próprio site).
// Supabase (API, auth, storage) e tiles são de outras origens e vão sempre direto à rede.
const CACHE = 'edo-v1'

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    const resp = await fetch('/', { cache: 'reload' })
    await cache.put('/', resp.clone())
    // Os nomes dos arquivos gerados pelo build têm hash: descobre-os lendo o HTML.
    const html = await resp.text()
    const urls = [...html.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css|webmanifest|png))"/g)].map((m) => m[1])
    await Promise.all(urls.map((u) => cache.add(u).catch(() => {})))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k)
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return // Supabase e tiles: rede, sem cache
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    const chave = req.mode === 'navigate' ? '/' : req
    const guardado = await cache.match(chave)
    const rede = fetch(req).then((resp) => {
      if (resp.ok && (resp.type === 'basic')) cache.put(chave, resp.clone())
      return resp
    })
    if (guardado) { rede.catch(() => {}); return guardado }
    return rede
  })())
})
