import { describe, it, expect, afterEach, vi } from 'vitest'
import { distanciaMetros, obterPosicao } from './geo.js'
import { ErroApp } from './erros.js'

describe('distanciaMetros', () => {
  it('mede 150 m ao norte', () => {
    const d = distanciaMetros({ lat: -23.1857, lng: -46.8978 }, { lat: -23.1857 + 150 / 111320, lng: -46.8978 })
    expect(Math.round(d)).toBe(150)
  })
  it('zero para o mesmo ponto', () => {
    expect(distanciaMetros({ lat: 1, lng: 2 }, { lat: 1, lng: 2 })).toBe(0)
  })
})

describe('obterPosicao', () => {
  afterEach(() => vi.unstubAllGlobals())
  const comGeo = (getCurrentPosition) => vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } })

  it('resolve com lat, lng e precisao', async () => {
    comGeo((ok) => ok({ coords: { latitude: -23.1, longitude: -46.9, accuracy: 12 } }))
    expect(await obterPosicao({})).toEqual({ lat: -23.1, lng: -46.9, precisao: 12 })
  })
  it('code 1 -> gps_negado', async () => {
    comGeo((_, err) => err({ code: 1 }))
    await expect(obterPosicao({})).rejects.toMatchObject({ codigo: 'gps_negado' })
    await expect(obterPosicao({})).rejects.toBeInstanceOf(ErroApp)
  })
  it('code 3 -> sem_gps', async () => {
    comGeo((_, err) => err({ code: 3 }))
    await expect(obterPosicao({})).rejects.toMatchObject({ codigo: 'sem_gps' })
  })
  it('sem navigator.geolocation -> sem_gps', async () => {
    vi.stubGlobal('navigator', {})
    await expect(obterPosicao({})).rejects.toMatchObject({ codigo: 'sem_gps' })
  })
})
