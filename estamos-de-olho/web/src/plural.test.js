import { describe, it, expect } from 'vitest'
import { plural, contagem } from './plural.js'

describe('plural (concordância em pt-BR)', () => {
  it('só 1 fica no singular; 0 e os demais vão ao plural', () => {
    expect(plural(1, 'relato', 'relatos')).toBe('relato')
    expect(plural(0, 'relato', 'relatos')).toBe('relatos')
    expect(plural(2, 'relato', 'relatos')).toBe('relatos')
    expect(plural(1234, 'relato', 'relatos')).toBe('relatos')
  })
  it('1,5 e 0,5 vão ao plural; "1" como texto também é um', () => {
    expect(plural(1.5, 'dia', 'dias')).toBe('dias')
    expect(plural(0.5, 'dia', 'dias')).toBe('dias')
    expect(plural('1', 'dia', 'dias')).toBe('dia')
  })
  it('contagem junta o número formatado e a palavra', () => {
    expect(contagem(1, 'relato', 'relatos')).toBe('1 relato')
    expect(contagem(3, 'relato', 'relatos')).toBe('3 relatos')
    expect(contagem(1234, 'relato', 'relatos')).toBe('1.234 relatos')
    expect(contagem(0, 'emblema', 'emblemas')).toBe('0 emblemas')
  })
})
