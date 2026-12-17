import { describe, it, expect } from 'vitest'
import {
  featuresDosPinos,
  areasDosPinos,
  estiloDoPino,
  nomeImagem,
  svgDoPino,
  circulo,
  TONS,
  ESTADOS,
  CATEGORIAS_PINO,
  DESLOCAMENTO_PINO,
  pinoMaisPerto,
} from './pinos.js'
import { distanciaMetros } from '../geo.js'

const linha = (x = {}) => ({
  id: 'a1',
  categoria: 'buraco',
  status: 'aberto',
  lat: -23.19,
  lng: -46.88,
  aproximado: false,
  raio_m: null,
  ...x,
})

describe('estiloDoPino', () => {
  it('usa as cores de .pendente, .aberto e .resolvido da v5', () => {
    expect(estiloDoPino('pendente', false)).toEqual({ estado: 'pendente', tom: '#835009', rotulo: 'Em validação', area: false })
    expect(estiloDoPino('aberto', false)).toEqual({ estado: 'aberto', tom: '#963441', rotulo: 'Em aberto', area: false })
    expect(estiloDoPino('resolvido', false)).toEqual({ estado: 'resolvido', tom: '#036143', rotulo: 'Resolvido', area: false })
  })
  it('desenha a área só no pendente aproximado', () => {
    expect(estiloDoPino('pendente', true).area).toBe(true)
    expect(estiloDoPino('aberto', true).area).toBe(false)
    expect(estiloDoPino('resolvido', true).area).toBe(false)
    expect(estiloDoPino('pendente', null).area).toBe(false)
  })
  it('status desconhecido cai em aberto', () => {
    expect(estiloDoPino('expirado', false).estado).toBe('aberto')
    expect(estiloDoPino(undefined, false).estado).toBe('aberto')
    expect(estiloDoPino('__proto__', false).estado).toBe('aberto')
  })
})

describe('featuresDosPinos', () => {
  it('gera pontos [lng, lat] com id, categoria, status, aproximado e a imagem', () => {
    const fc = featuresDosPinos([linha({ status: 'pendente', aproximado: true, raio_m: 120 })])
    expect(fc.type).toBe('FeatureCollection')
    expect(fc.features).toHaveLength(1)
    const [f] = fc.features
    expect(f.geometry).toEqual({ type: 'Point', coordinates: [-46.88, -23.19] })
    expect(f.properties).toEqual({
      id: 'a1',
      categoria: 'buraco',
      status: 'pendente',
      estado: 'pendente',
      aproximado: true,
      img: 'pino-pendente-buraco',
    })
  })
  it('categoria desconhecida usa o símbolo de outros', () => {
    const [f] = featuresDosPinos([linha({ categoria: 'xyz' })]).features
    expect(f.properties.categoria).toBe('outros')
    expect(f.properties.img).toBe('pino-aberto-outros')
  })
  it('ignora linhas sem id ou sem coordenadas finitas, e aceita nulo', () => {
    expect(featuresDosPinos(null).features).toEqual([])
    const fc = featuresDosPinos([linha({ lat: null }), linha({ lng: NaN }), linha({ id: null }), linha({ id: 'ok' })])
    expect(fc.features.map((f) => f.properties.id)).toEqual(['ok'])
  })
  it('não leva campos que a camada não usa', () => {
    const [f] = featuresDosPinos([linha({ relatores: 3, vistos: 9 })]).features
    expect(Object.keys(f.properties).sort()).toEqual(['aproximado', 'categoria', 'estado', 'id', 'img', 'status'])
  })
})

describe('areasDosPinos', () => {
  it('só os pendentes aproximados com raio, como círculo fechado em volta do centro', () => {
    const fc = areasDosPinos([
      linha({ id: 'p', status: 'pendente', aproximado: true, raio_m: 150 }),
      linha({ id: 'x', status: 'pendente', aproximado: false }),
      linha({ id: 'y', status: 'aberto', aproximado: true, raio_m: 150 }),
      linha({ id: 'z', status: 'pendente', aproximado: true, raio_m: 0 }),
    ])
    expect(fc.features.map((f) => f.properties.id)).toEqual(['p'])
    const anel = fc.features[0].geometry.coordinates[0]
    expect(anel[0]).toEqual(anel[anel.length - 1])
    for (const [lng, lat] of anel) {
      expect(distanciaMetros({ lat: -23.19, lng: -46.88 }, { lat, lng })).toBeCloseTo(150, -1)
    }
    expect(fc.features[0].properties.tom).toBe(TONS.pendente)
  })
  it('circulo tem passos + 1 vértices', () => {
    expect(circulo([0, 0], 100, 8).coordinates[0]).toHaveLength(9)
  })
})

describe('imagens dos pinos', () => {
  it('um nome por estado e categoria', () => {
    expect(nomeImagem('resolvido', 'arvore')).toBe('pino-resolvido-arvore')
    expect(nomeImagem('??', '??')).toBe('pino-aberto-outros')
    expect(CATEGORIAS_PINO).toHaveLength(9)
    expect(Object.keys(ESTADOS)).toEqual(Object.keys(TONS))
  })
  it('o SVG tem o tom do estado, a borda branca e o ícone em branco', () => {
    const svg = svgDoPino('pendente', 'buraco')
    expect(svg).toMatch(/^<svg /)
    expect(svg).toContain('fill="#835009"')
    expect(svg).toContain('fill="#fff"')
    expect(svg).toContain('stroke="#fff"')
    expect(svg).toContain('<rect x="2" y="6" width="20" height="8" rx="1"/>')
    expect(svg).not.toMatch(/undefined|NaN/)
  })
  it('a ponta do pino fica no ponto (âncora embaixo com deslocamento positivo)', () => {
    expect(DESLOCAMENTO_PINO).toBeGreaterThan(0)
  })
})

describe('pinoMaisPerto', () => {
  it('escolhe o ponto mais perto do centro', () => {
    const itens = [
      { xy: [130, 100], valor: 'longe' },
      { xy: [104, 97], valor: 'perto' },
      { xy: [90, 112], valor: 'meio' },
    ]
    expect(pinoMaisPerto(itens, [100, 100])).toBe('perto')
  })
  it('empate fica com o primeiro; sem itens ou com xy inválido, null', () => {
    expect(pinoMaisPerto([{ xy: [1, 0], valor: 'a' }, { xy: [-1, 0], valor: 'b' }], [0, 0])).toBe('a')
    expect(pinoMaisPerto([], [0, 0])).toBeNull()
    expect(pinoMaisPerto(null, [0, 0])).toBeNull()
    expect(pinoMaisPerto([{ xy: [NaN, 0], valor: 'x' }], [0, 0])).toBeNull()
  })
})
