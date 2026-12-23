// Service worker: guarda só a casca do app (HTML, JS, CSS, fontes e ícones do próprio site).
// Nunca passam pelo cache: tiles (*.pmtiles), requisições com Range e tudo do Supabase
// (auth, rest, storage, functions). O Supabase fica em outra origem, que este worker ignora;
// os caminhos /auth, /rest, /storage e /functions ficam barrados também no caso de um proxy
// na mesma origem.
// A versão abaixo é trocada no build (plugin `swVersao` em vite.config.js).
const VERSAO = '__VERSAO__'
const PREFIXO = 'jdo-'
const CACHE = PREFIXO + VERSAO
// Pedaços carregados sob demanda (o mapa e o MapLibre), desenhos dos pinos (juntos/pinos/) e mascotes
// das categorias (juntos/emblemas/), que o HTML não cita: a lista entra no build (plugin `swVersao`);
// fora dele fica vazia.
const SOB_DEMANDA = [/* __SOB_DEMANDA__ */]
// Cache da versão anterior do app (antes do prefixo): apagado uma vez na ativação.
const CACHE_LEGADO = 'edo-v1'

// Tudo relativo à base onde este arquivo está publicado (o worker fica na raiz da base).
const BASE = new URL('./', self.location).href
const BARRADOS = ['auth/', 'rest/', 'storage/', 'functions/']
// Painel administrativo (admin.html e os arquivos assets/admin-*): nada dele passa pelo cache. A navegação
// para admin.html vai só pela rede, para nunca sair do BASE (o index.html do cidadão) nem ser gravada por cima.
// Também /admin, sem a extensão: hospedagens como o Cloudflare Pages redirecionam admin.html para lá.
// E os arquivos que só a entrada do painel alcança, tenham o nome que tiverem (vendor, CSS e fontes só dele):
// a lista entra no build (plugin `swVersao`, arquivosDoPainel); fora dele fica vazia.
const DO_PAINEL = /^(admin(?:\.html)?(?:[/?#]|$)|assets\/admin-)/
const SO_DO_PAINEL = new Set([/* __SO_DO_PAINEL__ */])
const doPainel = (rel) => rel !== null && (DO_PAINEL.test(rel) || SO_DO_PAINEL.has(rel.split(/[?#]/)[0]))

function guardavel(req) {
  if (req.method !== 'GET') return false
  if (req.headers.has('range')) return false
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return false
  if (/\.pmtiles$/i.test(url.pathname)) return false
  const rel = url.href.startsWith(BASE) ? url.href.slice(BASE.length) : null
  if (rel !== null && BARRADOS.some((p) => rel.startsWith(p))) return false
  if (doPainel(rel)) return false
  return true
}

function podeGuardar(resp) {
  return resp.status === 200 && resp.type === 'basic'
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    const resp = await fetch(BASE, { cache: 'reload' })
    if (!resp.ok) throw new Error('index indisponível')
    await cache.put(BASE, resp.clone())
    // Os nomes dos arquivos gerados pelo build têm hash: descobre-os lendo o HTML.
    const html = await resp.text()
    const citados = [...html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css|webmanifest|png|svg|woff2))"/g)].map((m) => m[1])
    const urls = [...new Set([...citados, ...SOB_DEMANDA]
      .map((u) => new URL(u, BASE))
      .filter((u) => u.origin === self.location.origin)
      .filter((u) => !doPainel(u.href.startsWith(BASE) ? u.href.slice(BASE.length) : null))
      .map((u) => u.href))]
    await Promise.all(urls.map((u) => cache.add(u).catch(() => {})))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k === CACHE_LEGADO || (k.startsWith(PREFIXO) && k !== CACHE)) await caches.delete(k)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (!guardavel(req)) return // rede direta, sem cache
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    const chave = req.mode === 'navigate' ? BASE : req
    const guardado = await cache.match(chave)
    const rede = fetch(req)
    // Registrado já, com o evento ainda ativo (antes de respondWith resolver): atualiza o cache em segundo plano.
    event.waitUntil(rede.then((resp) => {
      if (podeGuardar(resp)) return cache.put(chave, resp.clone())
    }).catch(() => {}))
    return guardado || rede
  })())
})
