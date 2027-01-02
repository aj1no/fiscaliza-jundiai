import { describe, it, expect } from 'vitest'
import { textoPeriodo, textoDeTotal, linhasConsertadas, textoTempo, textoMoradores } from './numeros.js'

describe('numeros', () => {
  it('textoPeriodo', () => {
    expect(textoPeriodo('30d')).toBe('nos últimos 30 dias')
    expect(textoPeriodo('12m')).toBe('nos últimos 12 meses')
    expect(textoPeriodo('tudo')).toBe('desde o início')
  })
  it('textoDeTotal', () => {
    expect(textoDeTotal(0, 0)).toBe('Sem dados')
    expect(textoDeTotal(0, 1)).toBe('0 de 1')
    expect(textoDeTotal(3, 7)).toBe('3 de 7')
    expect(textoDeTotal(1234, 5678)).toBe('1.234 de 5.678')
  })
  it('linhasConsertadas ordena por resolvidos e depois por publicados, sem os vazios', () => {
    const cats = [
      { categoria: 'a', publicados: 2, publicados_resolvidos: 1 },
      { categoria: 'b', publicados: 0, publicados_resolvidos: 0 },
      { categoria: 'c', publicados: 5, publicados_resolvidos: 1 },
      { categoria: 'd', publicados: 3, publicados_resolvidos: 3 },
    ]
    expect(linhasConsertadas(cats).map((c) => c.categoria)).toEqual(['d', 'c', 'a'])
  })
  it('textoTempo', () => {
    expect(textoTempo(null)).toBe('—')
    expect(textoTempo(8.5)).toBe('8,5 dias')
    expect(textoTempo(1)).toBe('1 dia')
    expect(textoTempo(0)).toBe('0 dias')
    expect(textoTempo(1234)).toBe('1.234 dias')
  })

  it('textoMoradores', () => {
    expect(textoMoradores(12)).toBe('12 moradores tiveram relatos, confirmações ou respostas validados nos últimos 30 dias')
    expect(textoMoradores(1)).toBe('1 morador teve relatos, confirmações ou respostas validados nos últimos 30 dias')
    expect(textoMoradores(1234)).toBe('1.234 moradores tiveram relatos, confirmações ou respostas validados nos últimos 30 dias')
    expect(textoMoradores(0)).toBeNull()
    expect(textoMoradores(undefined)).toBeNull()
    expect(textoMoradores(null)).toBeNull()
  })
})
