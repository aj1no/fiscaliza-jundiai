import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { criarDocumentoFalso } from '../teste/dom-falso.js'
import { criarControleDoMapa } from './mapa-controle.js'

// MapLibre falso: guarda o que o controle pediu (fontes, camadas, visibilidade, ouvintes).
function mapaFalso() {
  const ouvintes = {}
  const m = {
    camadas: {}, fontes: {}, visivel: {}, carregada: true, movido: null, grupos: [],
    on(tipo, camada, fn) { const [k, f] = fn ? [`${tipo}:${camada}`, fn] : [tipo, camada]; (ouvintes[k] ??= []).push(f) },
    once(tipo, fn) { m.on(tipo, fn) },
    disparar(k, e) { for (const f of ouvintes[k] ?? []) f(e) },
    addSource(id, s) { m.fontes[id] = { data: s.data, setData(d) { this.data = d } } },
    getSource: (id) => m.fontes[id],
    addLayer(c) { m.camadas[c.id] = c },
    setLayoutProperty(id, k, v) { if (k === 'visibility') m.visivel[id] = v },
    pinturas: {},
    setPaintProperty(id, k, v) { m.pinturas[`${id}.${k}`] = v },
    getCanvas: () => tela,
    querySourceFeatures: vi.fn(() => m.grupos),
    isSourceLoaded: () => m.carregada,
    project: ([x, y]) => ({ x, y }),
    jumpTo() {}, fitBounds() {}, remove: vi.fn(), getCenter: () => 0, getZoom: () => 0,
  }
  const tela = document.createElement('canvas')
  return m
}
class Limites { extend() { return this } isEmpty() { return true } toArray() { return [[0, 0], [1, 1]] } }
class Dica { remove() { return this } setLngLat() { return this } setDOMContent() { return this } addTo() { return this } }

const ponto = (protocolo, bairro_id = 1) => ({ protocolo, lat: 0, lng: 0, categoria: 'buraco', situacao: 'aberto', bairro_id, bairro: bairro_id && 'Centro' })
const DADOS = { pontos: [ponto(7), ponto(8, null)], bairros: [{ bairro_id: 1, nome: 'Centro', total: 1, resolvidos: 0, tem_contorno: true, centro: { lat: 0, lng: 0 } }] }
const CONTORNO = ['district-fill', 'district-stroke', 'area-label']

let m
let vista
let aviso
let acoes
let importar
const criar = () => {
  aviso = document.createElement('div')
  acoes = { aoAbrirPonto: vi.fn(), aoEscolherNoCalor: vi.fn(), aoEscolherArea: vi.fn(), avisar: vi.fn() }
  return criarControleDoMapa({ caixa: document.createElement('div'), aviso, vista, contornos: new Map([['geo', { features: [], fontes: ['geojundiai', 'osm'] }]]), importar, ...acoes })
}
let creditadas
const abrir = async () => {
  const c = criar()
  await c.mostrar()
  m.disparar('load')
  m.disparar('idle')
  return c
}
beforeEach(() => {
  vi.stubGlobal('document', criarDocumentoFalso())
  vi.spyOn(console, 'error').mockImplementation(() => {})
  m = mapaFalso()
  vista = { modo: 'points', taxa: false, bairro: null, d: DADOS }
  importar = vi.fn(async () => ({
    maplibregl: { Popup: Dica, LngLatBounds: Limites },
    carregarImagens: async () => ({}), porImagens() {},
    criarMapaDoPainel: () => ({ mapa: m, creditarBairros: (f) => { creditadas = f } }),
    marcador: () => ({ remove() {} }),
  }))
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const falharRecarga = (c) => { vista.d = null; c.vazio() }

describe('crédito dos contornos', () => {
  it('em Bairros, as fontes que o servidor disse; nos outros modos, nenhuma', async () => {
    vista.modo = 'areas'
    const c = await abrir()
    expect(creditadas).toEqual(['geojundiai', 'osm'])
    vista.modo = 'heat'
    c.pintarModo()
    expect(creditadas).toEqual([])
  })
})

describe('recarga que falha: nada do recorte anterior fica no mapa', () => {
  it('em Bairros, os contornos pintados somem (cinza quer dizer "Sem dados", então não serve)', async () => {
    vista.modo = 'areas'
    const c = await abrir()
    expect(CONTORNO.map((x) => m.visivel[x])).toEqual(['visible', 'visible', 'visible'])
    const cor = m.pinturas['district-fill.fill-color']
    falharRecarga(c)
    expect(CONTORNO.map((x) => m.visivel[x])).toEqual(['none', 'none', 'none'])
    expect(m.pinturas['district-fill.fill-color']).toBe(cor)
    expect(m.fontes.events.data.features).toEqual([])
    expect(m.fontes.density.data.features).toEqual([])
  })
  it('falha em outro modo e depois a troca para Bairros: os contornos continuam fora', async () => {
    vista.modo = 'areas'
    const c = await abrir()
    vista.modo = 'heat'
    c.pintarModo()
    falharRecarga(c)
    vista.modo = 'areas'
    c.pintarModo()
    expect(CONTORNO.map((x) => m.visivel[x])).toEqual(['none', 'none', 'none'])
  })
  it('a resposta seguinte traz os contornos de volta', async () => {
    vista.modo = 'areas'
    const c = await abrir()
    falharRecarga(c)
    vista.d = DADOS
    await c.mostrar()
    expect(CONTORNO.map((x) => m.visivel[x])).toEqual(['visible', 'visible', 'visible'])
  })
  it('o mapa que acaba de abrir depois da falha também nasce sem contornos', async () => {
    vista.modo = 'areas'
    const c = criar()
    await c.mostrar()
    falharRecarga(c)
    m.disparar('load')
    expect(CONTORNO.map((x) => m.visivel[x])).toEqual(['none', 'none', 'none'])
  })
})

describe('pontos: vale o protocolo, não a posição na lista', () => {
  const pino = () => ({ features: [m.fontes.events.data.features[0]] })
  it('um pino ainda na tela abre a mesma ocorrência depois que a lista mudou de ordem', async () => {
    await abrir()
    const velho = pino()
    vista.d = { ...DADOS, pontos: [ponto(9), ponto(7)] }
    m.disparar('click:pinos', velho)
    expect(acoes.aoAbrirPonto).toHaveBeenCalledExactlyOnceWith(vista.d.pontos[1])
  })
  it('se ela saiu do recorte, não abre outra no lugar', async () => {
    await abrir()
    const velho = pino()
    vista.d = { ...DADOS, pontos: [ponto(9)] }
    m.disparar('click:pinos', velho)
    expect(acoes.aoAbrirPonto).not.toHaveBeenCalled()
  })
  it('calor: usa o bairro do ponto mais próximo; sem bairro, nada', async () => {
    vista.modo = 'heat'
    vista.d = { ...DADOS, pontos: [ponto(7, 3), { ...ponto(8, null), lat: 500 }] }
    await abrir()
    m.disparar('click', { point: { x: 1, y: 1 } })
    m.disparar('click', { point: { x: 0, y: 500 } })
    expect(acoes.aoEscolherNoCalor).toHaveBeenCalledExactlyOnceWith(3)
  })
  it('grupos: enquanto a fonte nova não carregou, os da antiga não voltam', async () => {
    const c = await abrir()
    m.querySourceFeatures.mockClear()
    m.carregada = false
    c.pintarModo()
    m.disparar('render')
    expect(m.querySourceFeatures).not.toHaveBeenCalled()
    m.carregada = true
    m.disparar('render')
    expect(m.querySourceFeatures).toHaveBeenCalledTimes(1)
  })
  it('o pino solto fica centrado no ponto, como no kit', async () => {
    await abrir()
    expect(m.camadas.pinos.layout['icon-anchor'] ?? 'center').toBe('center')
    expect(m.camadas.pinos.layout['icon-offset']).toBeUndefined()
  })
})

describe('o mapa que não abre', () => {
  it('o aviso fica, mesmo se os dados falharem depois, e "Tentar novamente" abre o mapa', async () => {
    const boa = importar
    importar = vi.fn(async () => { throw new TypeError('Failed to fetch dynamically imported module') })
    const c = criar()
    await c.mostrar()
    expect(aviso.getAttribute('role')).toBe('alert')
    expect(aviso.textContent).toContain('Não foi possível abrir o mapa.')
    falharRecarga(c)
    expect(aviso.hidden).toBe(false)
    vista.d = DADOS
    importar.mockImplementation(boa)
    aviso.querySelector('button').click()
    expect(aviso.getAttribute('role')).toBe('status')
    expect(aviso.textContent).toBe('Carregando mapa…')
    await vi.waitFor(() => expect(m.fontes).toBeDefined())
    await new Promise((r) => setTimeout(r))
    m.disparar('load')
    m.disparar('idle')
    expect(aviso.hidden).toBe(true)
    expect(m.fontes.events.data.features).toHaveLength(2)
  })
  it('sem erro de mapa, a falha dos dados tira o "Carregando mapa…"', async () => {
    const c = criar()
    falharRecarga(c)
    expect(aviso.hidden).toBe(true)
  })
})
