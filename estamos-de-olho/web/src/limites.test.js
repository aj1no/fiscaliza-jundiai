import { describe, it, expect } from 'vitest'
import { opcoesMapa, dentroDosLimites } from './limites.js'

const config = { limites: [[-23.30, -47.05], [-23.05, -46.75]], zoomMinimo: 11 }

describe('opcoesMapa', () => {
  it('dá folga de 0.02 grau em cada lado do bbox', () => {
    const { maxBounds } = opcoesMapa(config)
    const esperado = [[-23.32, -47.07], [-23.03, -46.73]]
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      expect(Math.abs(maxBounds[i][j] - esperado[i][j])).toBeLessThan(1e-9)
    }
  })
  it('prende o mapa com viscosidade 1', () => {
    expect(opcoesMapa(config).maxBoundsViscosity).toBe(1)
  })
  it('usa o zoom mínimo da config', () => {
    expect(opcoesMapa(config).minZoom).toBe(11)
  })
})

describe('dentroDosLimites', () => {
  const dentro = (lat, lng) => dentroDosLimites(config, lat, lng)
  it('ponto no meio está dentro', () => expect(dentro(-23.18, -46.90)).toBe(true))
  it('as bordas contam como dentro', () => {
    expect(dentro(-23.30, -46.90)).toBe(true)
    expect(dentro(-23.05, -46.90)).toBe(true)
    expect(dentro(-23.18, -47.05)).toBe(true)
    expect(dentro(-23.18, -46.75)).toBe(true)
    expect(dentro(-23.30, -47.05)).toBe(true)
  })
  it('logo além de cada lado está fora', () => {
    expect(dentro(-23.3001, -46.90)).toBe(false) // sul
    expect(dentro(-23.0499, -46.90)).toBe(false) // norte
    expect(dentro(-23.18, -47.0501)).toBe(false) // oeste
    expect(dentro(-23.18, -46.7499)).toBe(false) // leste
  })
})
