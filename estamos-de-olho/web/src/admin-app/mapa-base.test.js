// Todo mapa do painel nasce em mapa-base.js: a leitura que falhou, com o mapa aberto ou depois de ele sair, não pode valer para o próximo.
import { beforeEach, expect, it, vi } from 'vitest'

const leitores = []
let mapas
vi.mock('maplibre-gl', () => ({ default: { addProtocol: (nome, ler) => leitores.push([nome, ler]) } }))
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}))
vi.mock('pmtiles', () => ({ Protocol: class { tile = () => {} } }))
vi.mock('../v5/cartografia.js', () => ({ estiloCidade: () => ({}) }))
vi.mock('../v5/pinos.js', () => ({ desenharPinos: async () => ({}), ESTADOS: {} }))
vi.mock('../v5/base.js', () => ({
  criarMapa: () => {
    const ouvintes = {}
    const m = { on: (e, f) => { (ouvintes[e] ??= []).push(f) }, soltar: (e, dado = {}) => { for (const f of ouvintes[e] ?? []) f(dado) } }
    mapas.push(m)
    return m
  },
}))
const { criarMapaDoRelatorio } = await import('./mapa-base.js')

beforeEach(() => { mapas = []; leitores.length = 0 })

it('a leitura que falha com o mapa aberto: o próximo lê de novo', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  criarMapaDoRelatorio({}, {})
  expect(leitores).toHaveLength(0)
  mapas[0].soltar('error', { error: new Error('sem rede') })
  expect(leitores.map(([nome]) => nome)).toEqual(['pmtiles'])
})
it('o mapa que sai no meio da carga não avisa se a leitura falhar depois: ao sair, o leitor já é outro', () => {
  criarMapaDoRelatorio({}, {})
  mapas[0].soltar('remove')
  criarMapaDoRelatorio({}, {})
  mapas[1].soltar('load')
  mapas[1].soltar('remove')
  expect(leitores).toHaveLength(2)
  expect(leitores[0][1]).not.toBe(leitores[1][1])
})
