// A captura do mapa: só vale a do último pedido, com prazo e com nova tentativa depois de falhar. O MapLibre é falso.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PRAZO_MS, criarCaptura } from './captura-mapa.js'
import { assentar, instalarDom } from '../../teste/dom-painel.js'

let mapas
let raiz
class Limites { pontos = []; extend(p) { this.pontos.push(p); return this } isEmpty() { return !this.pontos.length } }
const importar = async () => ({
  maplibregl: { LngLatBounds: Limites },
  criarMapaDoRelatorio: (caixa, vista) => {
    const ouvintes = {}
    const m = {
      vista, fontes: {}, camadas: [], removido: false,
      on: (e, f) => { (ouvintes[e] ??= []).push(f) }, once: (e, f) => m.on(e, f),
      soltar: (e) => { for (const f of ouvintes[e] ?? []) f({}) },
      addSource: (k, v) => { m.fontes[k] = v }, addLayer: (c) => m.camadas.push(c),
      getCanvas: () => 'tela', remove: () => { m.removido = true },
    }
    mapas.push(m)
    return m
  },
})
const AREAS = { modo: 'districts', pontos: [[1, 1]], areas: [{ cor: '#fff', geometria: { type: 'MultiPolygon', coordinates: [[[[5, 5], [6, 6], [5, 6], [5, 5]]], [[[9, 9], [9, 8], [8, 8], [9, 9]]]] } }] }
const PONTOS = { modo: 'points', pontos: [[1, 1], [2, 2]], areas: [] }
const abrir = async (m) => { m.soltar('load'); m.soltar('idle'); await assentar() }

beforeEach(() => {
  mapas = []
  const doc = instalarDom()
  raiz = doc.createElement('div')
  doc.body.append(raiz)
  const criar = doc.createElement
  doc.createElement = (t) => Object.assign(criar(t), t === 'canvas' ? { getContext: () => ({ drawImage: vi.fn() }) } : {})
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('criarCaptura', () => {
  it('devolve a imagem de 1424 × 560 e tira o mapa da página', async () => {
    const c = criarCaptura({ raiz, importar })
    const p = c.pedir('a', AREAS)
    await assentar()
    await abrir(mapas[0])
    expect(await p).toMatchObject({ width: 1424, height: 560 })
    expect(mapas[0].removido).toBe(true)
    expect(raiz.children).toHaveLength(0)
    expect(mapas[0].camadas.map((x) => x.type)).toEqual(['fill', 'line'])
    // Já abre enquadrado: vindo de outro zoom, um nome do mapa de fundo às vezes ficava com o espaçamento de lá.
    expect(mapas[0].vista.fitBoundsOptions).toEqual({ padding: 20, maxZoom: 16 })
    expect(mapas[0].vista.bounds.pontos).toEqual(expect.arrayContaining([[1, 1], [6, 6], [9, 9]]))
  })
  it('o mesmo pedido não desenha de novo', async () => {
    const c = criarCaptura({ raiz, importar })
    const p = c.pedir('a', AREAS)
    await assentar()
    await abrir(mapas[0])
    expect(await c.pedir('a', AREAS)).toBe(await p)
    expect(mapas).toHaveLength(1)
  })
  it('um pedido novo descarta o velho, mesmo que ele termine depois', async () => {
    const c = criarCaptura({ raiz, importar })
    const velho = c.pedir('a', AREAS).catch((e) => e)
    await assentar()
    const novo = c.pedir('b', PONTOS)
    await assentar()
    expect(mapas[0].removido).toBe(true)
    await abrir(mapas[1])
    mapas[0].soltar('load'); mapas[0].soltar('idle')
    expect(await novo).toMatchObject({ width: 1424 })
    expect(await velho).toMatchObject({ velha: true })
  })
  it('troca antes de o módulo do mapa chegar: o velho nem é criado', async () => {
    const c = criarCaptura({ raiz, importar })
    const velho = c.pedir('a', AREAS).catch((e) => e)
    c.pedir('b', PONTOS)
    await assentar()
    expect(mapas).toHaveLength(1)
    expect(await velho).toMatchObject({ velha: true })
  })
  it('erro do mapa (um pedaço que não veio) falha, e a nova tentativa recomeça', async () => {
    const c = criarCaptura({ raiz, importar })
    const p = c.pedir('a', PONTOS).catch((e) => e)
    await assentar()
    mapas[0].soltar('load'); mapas[0].soltar('error'); mapas[0].soltar('idle')
    expect(await p).toBeInstanceOf(Error)
    expect((await p).velha).toBeUndefined()
    const outra = c.pedir('a', PONTOS)
    await assentar()
    await abrir(mapas[1])
    expect(await outra).toMatchObject({ width: 1424 })
  })
  it('a captura que falhou e a largada no meio da carga tiram o mapa antes de outra começar: é ao sair que a leitura guardada é esquecida (mapa-base.js)', async () => {
    const c = criarCaptura({ raiz, importar })
    c.pedir('a', AREAS).catch(() => {})
    await assentar()
    mapas[0].soltar('error')
    await assentar()
    c.pedir('a', AREAS).catch(() => {})
    await assentar()
    expect(mapas.map((m) => m.removido)).toEqual([true, false])
    c.dispose()
    expect(mapas.map((m) => m.removido)).toEqual([true, true])
  })
  it('passado o prazo, falha em vez de esperar para sempre', async () => {
    vi.useFakeTimers()
    const c = criarCaptura({ raiz, importar })
    const p = c.pedir('a', PONTOS).catch((e) => e)
    await vi.advanceTimersByTimeAsync(PRAZO_MS)
    expect(await p).toBeInstanceOf(Error)
    expect(mapas[0].removido).toBe(true)
  })
  it('sem nada a desenhar, a vista da cidade', async () => {
    const c = criarCaptura({ raiz, importar })
    const p = c.pedir('a', { modo: 'districts', pontos: [], areas: [] })
    await assentar()
    await abrir(mapas[0])
    await p
    expect(mapas[0].vista).toEqual({ center: [-46.88, -23.187], zoom: 11 })
  })
  it('dispose solta o mapa em curso', async () => {
    const c = criarCaptura({ raiz, importar })
    const p = c.pedir('a', PONTOS).catch((e) => e)
    await assentar()
    c.dispose()
    expect(mapas[0].removido).toBe(true)
    expect(await p).toMatchObject({ velha: true })
  })
})
