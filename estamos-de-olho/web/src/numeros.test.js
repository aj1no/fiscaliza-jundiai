import { describe, it, expect } from 'vitest'
import { porcentagem, textoPorcentagem, textoConsertados, textoTempo, textoMoradores } from './numeros.js'

describe('numeros', () => {
  it('porcentagem', () => {
    expect(porcentagem(0, 0)).toBeNull()
    expect(porcentagem(24, 28)).toBe(86)
  })
  it('textoPorcentagem', () => {
    expect(textoPorcentagem(null)).toBe('—')
    expect(textoPorcentagem(86)).toBe('86%')
  })
  it('textoConsertados', () => {
    expect(textoConsertados({ consertados: 24, abertos: 4, tempo_medio_dias: 3 })).toBe('24 de 28 consertados · em média 3 dias')
    expect(textoConsertados({ consertados: 2, abertos: 1, tempo_medio_dias: null })).toBe('2 de 3 consertados')
  })
  it('textoTempo', () => {
    expect(textoTempo(null)).toBe('—')
    expect(textoTempo(8.5)).toBe('8,5 dias')
  })

  it('textoMoradores', () => {
    expect(textoMoradores(12)).toBe('12 moradores ajudaram nos últimos 30 dias')
    expect(textoMoradores(1)).toBe('1 morador ajudou nos últimos 30 dias')
    expect(textoMoradores(0)).toBeNull()
    expect(textoMoradores(undefined)).toBeNull()
    expect(textoMoradores(null)).toBeNull()
  })
})
