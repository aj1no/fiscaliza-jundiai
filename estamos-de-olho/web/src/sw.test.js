import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { desenhosPublicos } from '../vite.config.js'
import { pedacosSobDemanda, nomeDoPedaco } from '../vite.config.js'

// Carrega public/sw.js num contexto isolado e devolve o ouvinte de `fetch`.
function carregar(cache) {
  const ouvintes = {}
  const self = { location: new URL('https://x.test/app/sw.js'), addEventListener: (n, f) => { ouvintes[n] = f } }
  const ctx = { self, URL, caches: { open: async () => cache }, fetch: vi.fn() }
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), ctx)
  return { fetchHandler: ouvintes.fetch, ctx }
}

describe('sw: cache que atualiza', () => {
  it('com cache, devolve o guardado e registra waitUntil de forma síncrona, atualizando o cache', async () => {
    const guardado = { id: 'velho' }
    const cache = { match: vi.fn(async () => guardado), put: vi.fn(async () => {}) }
    const { fetchHandler, ctx } = carregar(cache)
    const resp = { status: 200, type: 'basic', clone() { return { id: 'copia' } } }
    ctx.fetch.mockResolvedValue(resp)
    let respondido, esperas = []
    let respondWithResolvido = false
    const event = {
      request: { method: 'GET', url: 'https://x.test/app/a.js', headers: new Headers(), mode: 'cors' },
      respondWith: (p) => { respondido = p.then((v) => { respondWithResolvido = true; return v }) },
      waitUntil: (p) => {
        if (respondWithResolvido) throw new Error('InvalidStateError')
        esperas.push(p)
      },
    }
    fetchHandler(event)
    expect(await respondido).toBe(guardado)
    await Promise.all(esperas)
    expect(esperas.length).toBe(1)
    expect(cache.put).toHaveBeenCalledTimes(1)
  })

  it('não guarda resposta que não seja 200 basic', async () => {
    const cache = { match: vi.fn(async () => null), put: vi.fn(async () => {}) }
    const { fetchHandler, ctx } = carregar(cache)
    ctx.fetch.mockResolvedValue({ status: 200, type: 'cors', clone() { return {} } })
    const esperas = []
    const event = {
      request: { method: 'GET', url: 'https://x.test/app/a.js', headers: new Headers(), mode: 'cors' },
      respondWith: () => {}, waitUntil: (p) => esperas.push(p),
    }
    fetchHandler(event)
    await Promise.all(esperas)
    expect(cache.put).not.toHaveBeenCalled()
  })
})

describe('sw: instalação', () => {
  // Instala o sw.js com a lista de pedaços sob demanda que o plugin swVersao grava no build.
  async function instalar(trocar) {
    const adicionados = []
    const cache = { put: vi.fn(async () => {}), add: vi.fn(async (u) => { adicionados.push(u) }) }
    const ouvintes = {}
    const self = { location: new URL('https://x.test/app/sw.js'), addEventListener: (n, f) => { ouvintes[n] = f }, skipWaiting: async () => {} }
    const html = '<script type="module" src="./assets/index-a.js"></script><link href="./assets/index-a.css" rel="stylesheet">'
    const resp = { ok: true, clone: () => ({}), text: async () => html }
    const ctx = { self, URL, Set, caches: { open: async () => cache }, fetch: vi.fn(async () => resp) }
    vm.runInNewContext(trocar(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')), ctx)
    let espera
    ouvintes.install({ waitUntil: (p) => { espera = p } })
    await espera
    return adicionados
  }

  it('guarda os arquivos citados no HTML e os pedaços sob demanda', async () => {
    const urls = await instalar((s) => s.replace('/* __SOB_DEMANDA__ */', '"assets/mapa-b.js", "assets/index-a.js"'))
    expect(urls.sort()).toEqual([
      'https://x.test/app/assets/index-a.css',
      'https://x.test/app/assets/index-a.js',
      'https://x.test/app/assets/mapa-b.js',
    ])
  })

  it('sem build (marcador intacto), guarda só o que o HTML cita', async () => {
    const urls = await instalar((s) => s)
    expect(urls).toHaveLength(2)
  })
})

describe('sw: artes dos emblemas', () => {
  it('desenhosPublicos guarda os 36 níveis, os 13 mascotes e a marca bairro.svg', () => {
    const d = desenhosPublicos()
    const niveis = d.filter((f) => f.startsWith('juntos/emblemas/niveis/'))
    expect(niveis).toHaveLength(36)
    expect(d.filter((f) => /^juntos\/emblemas\/[^/]+\.svg$/.test(f))).toHaveLength(13)
    expect(d).toContain('juntos/marca/bairro.svg')
    expect(d).toContain('juntos/emblemas/niveis/rua_limpa-3.svg')
  })
})

// Painel administrativo (admin.html, lote 02): o worker nunca guarda nada do painel. admin.html vai só pela
// rede (nunca sai do BASE nem é gravado por cima do index.html), assets/admin-* também, e o precache do
// cidadão não leva nenhum pedaço do painel.
describe('sw: painel administrativo fora do cache', () => {
  const evento = (url, mode = 'navigate') => {
    const ev = { request: { method: 'GET', url, headers: new Headers(), mode }, respondWith: vi.fn(), waitUntil: vi.fn() }
    return ev
  }

  it.each([
    'https://x.test/app/admin.html',
    'https://x.test/app/admin.html#geral',
    'https://x.test/app/admin.html?camada=calor#mapa',
    'https://x.test/app/admin',
    'https://x.test/app/admin?camada=calor',
  ])('a navegação para %s vai só pela rede, sem respondWith e sem put', (url) => {
    const cache = { match: vi.fn(async () => ({ id: 'index-cidadao' })), put: vi.fn(async () => {}) }
    const { fetchHandler, ctx } = carregar(cache)
    const ev = evento(url)
    fetchHandler(ev)
    expect(ev.respondWith).not.toHaveBeenCalled()
    expect(ev.waitUntil).not.toHaveBeenCalled()
    expect(cache.match).not.toHaveBeenCalled()
    expect(cache.put).not.toHaveBeenCalled()
    expect(ctx.fetch).not.toHaveBeenCalled()
  })

  it.each(['https://x.test/app/assets/admin-B1.js', 'https://x.test/app/assets/admin-C2.css'])('%s não passa pelo cache', (url) => {
    const cache = { match: vi.fn(async () => null), put: vi.fn(async () => {}) }
    const { fetchHandler } = carregar(cache)
    const ev = evento(url, 'cors')
    fetchHandler(ev)
    expect(ev.respondWith).not.toHaveBeenCalled()
    expect(cache.put).not.toHaveBeenCalled()
  })

  it('a navegação do cidadão continua servida do BASE', async () => {
    const guardado = { id: 'index-cidadao' }
    const cache = { match: vi.fn(async () => guardado), put: vi.fn(async () => {}) }
    const { fetchHandler, ctx } = carregar(cache)
    ctx.fetch.mockResolvedValue({ status: 200, type: 'basic', clone() { return {} } })
    let respondido
    const ev = { ...evento('https://x.test/app/#/mapa'), respondWith: (p) => { respondido = p } }
    fetchHandler(ev)
    expect(await respondido).toBe(guardado)
    expect(cache.match).toHaveBeenCalledWith('https://x.test/app/')
  })

  it('a instalação não guarda admin.html nem assets/admin-*, mesmo se listados', async () => {
    const adicionados = []
    const cache = { put: vi.fn(async () => {}), add: vi.fn(async (u) => { adicionados.push(u) }) }
    const ouvintes = {}
    const self = { location: new URL('https://x.test/app/sw.js'), addEventListener: (n, f) => { ouvintes[n] = f }, skipWaiting: async () => {} }
    const html = '<script type="module" src="./assets/index-a.js"></script><link href="./assets/admin-z.css" rel="stylesheet">'
    const resp = { ok: true, clone: () => ({}), text: async () => html }
    const ctx = { self, URL, Set, caches: { open: async () => cache }, fetch: vi.fn(async () => resp) }
    const fonte = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
      .replace('/* __SOB_DEMANDA__ */', '"assets/admin-a.js", "admin.html", "assets/mapa-b.js"')
    vm.runInNewContext(fonte, ctx)
    let espera
    ouvintes.install({ waitUntil: (p) => { espera = p } })
    await espera
    expect(adicionados.sort()).toEqual(['https://x.test/app/assets/index-a.js', 'https://x.test/app/assets/mapa-b.js'])
  })
})

describe('vite: o precache do cidadão não leva o painel', () => {
  // Pacote falso com as duas entradas: o cidadão (index.html) carrega o mapa sob demanda; o painel
  // (admin.html) tem um pedaço sob demanda só dele e divide supabase com o cidadão.
  const pacote = () => ({
    'assets/index-a.js': { type: 'chunk', isEntry: true, facadeModuleId: '/w/index.html', imports: ['assets/supabase-s.js'], dynamicImports: ['assets/mapa-m.js', 'assets/legado-l.js'] },
    'assets/mapa-m.js': { type: 'chunk', isEntry: false, isDynamicEntry: true, imports: ['assets/supabase-s.js'], dynamicImports: [], viteMetadata: { importedCss: new Set(['assets/mapa-m.css']) } },
    'assets/legado-l.js': { type: 'chunk', isEntry: false, isDynamicEntry: true, imports: [], dynamicImports: [] },
    'assets/supabase-s.js': { type: 'chunk', isEntry: false, isDynamicEntry: false, imports: [], dynamicImports: [] },
    'assets/admin-e.js': { type: 'chunk', isEntry: true, facadeModuleId: '/w/admin.html', imports: ['assets/supabase-s.js'], dynamicImports: ['assets/admin-pdf-p.js'] },
    'assets/admin-pdf-p.js': { type: 'chunk', isEntry: false, isDynamicEntry: true, imports: ['assets/admin-x.js'], dynamicImports: [] },
    'assets/admin-x.js': { type: 'chunk', isEntry: false, isDynamicEntry: false, imports: [], dynamicImports: [] },
  })

  it('pedacosSobDemanda ignora o grafo do painel', () => {
    const lista = pedacosSobDemanda(pacote())
    expect(lista).toEqual(['assets/legado-l.js', 'assets/mapa-m.css', 'assets/mapa-m.js', 'assets/supabase-s.js'])
    expect(lista.some((f) => f.includes('admin-'))).toBe(false)
  })

  it('o painel tem duas entradas e nomes admin-* só no grafo do painel', () => {
    expect(nomeDoPedaco({ name: 'telas', moduleIds: ['/w/src/admin-app/telas/x.js'] })).toBe('assets/admin-[name]-[hash].js')
    expect(nomeDoPedaco({ name: 'admin', moduleIds: ['/w/src/telas/admin.js'] })).toBe('assets/legado-[hash].js')
    expect(nomeDoPedaco({ name: 'mapa', moduleIds: ['/w/src/telas/mapa.js'] })).toBe('assets/[name]-[hash].js')
    expect(nomeDoPedaco({ name: 'administra', moduleIds: [] })).toBe('assets/legado-[hash].js')
  })
})
