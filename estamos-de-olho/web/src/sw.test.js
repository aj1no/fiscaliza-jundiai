import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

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
