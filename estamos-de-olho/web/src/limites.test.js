import { describe, it, expect } from 'vitest'
import { opcoesMapa } from './limites.js'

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
