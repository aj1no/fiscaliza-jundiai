import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { desenhosPublicos } from '../vite.config.js'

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
