import { describe, it, expect, afterEach, vi } from 'vitest'
import { distanciaMetros, obterPosicao, observarPosicao } from './geo.js'
import { ErroApp } from './erros.js'
import { conferirPresenca } from './presenca.js'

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

  it('resolve com lat, lng, precisao e o instante em que a leitura chegou (relógio do aparelho)', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(5_000_000)
    comGeo((ok) => ok({ coords: { latitude: -23.1, longitude: -46.9, accuracy: 12 }, timestamp: 1234 }))
    expect(await obterPosicao({})).toEqual({ lat: -23.1, lng: -46.9, precisao: 12, instante: 5_000_000 })
    vi.restoreAllMocks()
  })
  it('p.timestamp 10 minutos fora do relógio não faz a leitura nova parecer vencida', async () => {
    const agora = 5_000_000
    vi.spyOn(Date, 'now').mockReturnValue(agora)
    const limites = { raioM: 150, precisaoMaxM: 100, idadeMaxMs: 30000 }
    for (const desvio of [-600_000, 600_000]) {
      comGeo((ok) => ok({ coords: { latitude: -23.1857, longitude: -46.8978, accuracy: 12 }, timestamp: agora + desvio }))
      const pos = await obterPosicao({})
      expect(conferirPresenca(pos, { lat: -23.1857, lng: -46.8978 }, limites, agora), String(desvio)).toBe('')
    }
    vi.restoreAllMocks()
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

describe('observarPosicao', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('repassa cada posição e para com clearWatch', () => {
    const clearWatch = vi.fn()
    let cb
    let opcoes
    vi.stubGlobal('navigator', { geolocation: {
      watchPosition: (ok, _err, o) => { cb = ok; opcoes = o; return 7 },
      clearWatch,
    } })
    const vistas = []
    const parar = observarPosicao((p) => vistas.push(p))
    cb({ coords: { latitude: -23.1, longitude: -46.9, accuracy: 30 } })
    cb({ coords: { latitude: -23.2, longitude: -46.8, accuracy: 40 } })
    expect(vistas).toEqual([
      { lat: -23.1, lng: -46.9, precisao: 30 },
      { lat: -23.2, lng: -46.8, precisao: 40 },
    ])
    expect(opcoes.enableHighAccuracy).toBe(false)
    parar()
    expect(clearWatch).toHaveBeenCalledWith(7)
    parar()
    expect(clearWatch).toHaveBeenCalledTimes(1)
  })

  it('sem geolocation: não faz nada e parar não quebra', () => {
    vi.stubGlobal('navigator', {})
    const parar = observarPosicao(() => {})
    expect(() => parar()).not.toThrow()
  })

  it('erros do watch são ignorados', () => {
    let errCb
    vi.stubGlobal('navigator', { geolocation: {
      watchPosition: (_ok, err) => { errCb = err; return 1 },
      clearWatch: () => {},
    } })
    const vistas = []
    observarPosicao((p) => vistas.push(p))
    expect(() => errCb({ code: 1 })).not.toThrow()
    expect(vistas).toEqual([])
  })
})
