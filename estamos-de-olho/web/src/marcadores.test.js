import { describe, it, expect } from 'vitest'
import { estiloMarcador } from './marcadores.js'
import { categoria } from './categorias.js'

const base = { categoria: 'buraco', aproximado: false, raio_m: null }
const cor = categoria('buraco').cor

describe('estiloMarcador', () => {
  it('pendente aproximado vira area com o raio da API, apagada', () => {
    const e = estiloMarcador({ ...base, status: 'pendente', aproximado: true, raio_m: 200 })
    expect(e.tipo).toBe('area')
    expect(e.raio_m).toBe(200)
    expect(e.cor).toBe(cor)
    expect(e.opacidade).toBeLessThan(0.5)
  })
  it('pendente exato vira pino com opacidade 0.5', () => {
    expect(estiloMarcador({ ...base, status: 'pendente' })).toMatchObject({ tipo: 'pino', cor, opacidade: 0.5 })
  })
  it('resolvido vira pino com a cor da categoria e opacidade 0.6', () => {
    expect(estiloMarcador({ ...base, status: 'resolvido' })).toMatchObject({ tipo: 'pino', cor, opacidade: 0.6 })
  })
  it('aberto vira pino cheio', () => {
    expect(estiloMarcador({ ...base, status: 'aberto' })).toMatchObject({ tipo: 'pino', cor, opacidade: 1 })
  })
})
