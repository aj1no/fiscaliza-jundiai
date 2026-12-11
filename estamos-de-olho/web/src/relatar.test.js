import { describe, it, expect, vi } from 'vitest'

vi.mock('./supabase.js', () => ({ supabase: {} }))
vi.mock('leaflet', () => ({ default: {} }))

import { limitarAoRaio } from './telas/relatar.js'
import { distanciaMetros } from './geo.js'

const centro = { lat: -23.1857, lng: -46.8978 }
const aoNorte = (m) => ({ lat: centro.lat + m / 111195, lng: centro.lng })
const aoLeste = (m) => ({ lat: centro.lat, lng: centro.lng + m / (111195 * Math.cos((centro.lat * Math.PI) / 180)) })

describe('limitarAoRaio', () => {
  it('ponto dentro do raio não muda', () => {
    const p = aoNorte(100)
    expect(limitarAoRaio(centro, p, 150)).toEqual(p)
  })
  it('ponto a 300 m volta para a borda (150 m) na mesma direção', () => {
    for (const p of [aoNorte(300), aoLeste(300)]) {
      const r = limitarAoRaio(centro, p, 150)
      expect(Math.abs(distanciaMetros(centro, r) - 150)).toBeLessThan(1)
      // mesma direção: o ponto limitado fica sobre o segmento centro->p
      const dCentroP = distanciaMetros(centro, p)
      expect(Math.abs(distanciaMetros(centro, r) + distanciaMetros(r, p) - dCentroP)).toBeLessThan(1)
    }
  })
  it('ponto exatamente no centro não muda', () => {
    expect(limitarAoRaio(centro, { ...centro }, 150)).toEqual(centro)
  })
})

import { mensagemDeSucesso } from './telas/relatar.js'

describe('mensagemDeSucesso', () => {
  it('relato pendente diz quantas pessoas faltam confirmar', () => {
    expect(mensagemDeSucesso({ status: 'pendente', limiar_publicacao: 3 }))
      .toBe('Relato enviado. Ele aparece no mapa quando 3 pessoas confirmarem.')
  })
  it('relato somado a um problema existente', () => {
    expect(mensagemDeSucesso({ status: 'aberto' })).toBe('Obrigado! Seu relato foi somado a este problema.')
  })
})
