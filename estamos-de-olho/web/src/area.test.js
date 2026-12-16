import { describe, it, expect } from 'vitest'
import { caixaComMargem, chaveConsulta, resultadoDaArea, AVISO_INCOMPLETO } from './area.js'

describe('area', () => {
  it('caixaComMargem: 20% da largura e da altura para cada lado', () => {
    const c = caixaComMargem({ oeste: -47, sul: -23.3, leste: -46.9, norte: -23.1 })
    expect(c.oeste).toBeCloseTo(-47.02, 10)
    expect(c.leste).toBeCloseTo(-46.88, 10)
    expect(c.sul).toBeCloseTo(-23.34, 10)
    expect(c.norte).toBeCloseTo(-23.06, 10)
  })
  it('caixaComMargem: margem 0 não muda a caixa', () => {
    const b = { oeste: -47, sul: -23.3, leste: -46.9, norte: -23.1 }
    expect(caixaComMargem(b, 0)).toEqual(b)
  })
  it('chaveConsulta: caixas que diferem só na 5ª casa dão a mesma chave', () => {
    const a = { oeste: -46.89781, sul: -23.18571, leste: -46.88782, norte: -23.17573 }
    const b = { oeste: -46.89784, sul: -23.18574, leste: -46.88779, norte: -23.17569 }
    expect(chaveConsulta(a, {})).toBe(chaveConsulta(b, {}))
  })
  it('chaveConsulta: 4ª casa ou filtros diferentes mudam a chave', () => {
    const a = { oeste: -46.8978, sul: -23.1857, leste: -46.8878, norte: -23.1757 }
    const b = { ...a, oeste: -46.8979 }
    expect(chaveConsulta(a, {})).not.toBe(chaveConsulta(b, {}))
    expect(chaveConsulta(a, { status: 'abertos' })).not.toBe(chaveConsulta(a, {}))
    expect(chaveConsulta(a, { categorias: ['buraco'] })).not.toBe(chaveConsulta(a, {}))
    expect(chaveConsulta(a, { categorias: ['buraco', 'calcada'] }))
      .toBe(chaveConsulta(a, { categorias: ['calcada', 'buraco'] }))
  })
  it('resultadoDaArea: 501 linhas dão 500 pinos e incompleto; 500 não', () => {
    const linhas = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i) }))
    const r501 = resultadoDaArea(linhas(501))
    expect(r501.pinos).toHaveLength(500)
    expect(r501.incompleto).toBe(true)
    const r500 = resultadoDaArea(linhas(500))
    expect(r500.pinos).toHaveLength(500)
    expect(r500.incompleto).toBe(false)
    expect(resultadoDaArea(null)).toEqual({ pinos: [], incompleto: false })
  })
  it('AVISO_INCOMPLETO', () => {
    expect(AVISO_INCOMPLETO).toBe('Há mais problemas nesta área. Aproxime o mapa.')
  })
})
