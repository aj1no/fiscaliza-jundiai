import { describe, it, expect } from 'vitest'
import { SELOS, selosDe } from './selos.js'

describe('selos', () => {
  it('tem os 6 codigos da T2', () => {
    expect(Object.keys(SELOS).sort()).toEqual(
      ['cacador_buracos', 'confirmador', 'fiscal_do_bairro', 'olho_no_mato', 'pioneiro', 'primeiro_relato'],
    )
  })
  it('selosDe ignora codigos desconhecidos', () => {
    const r = selosDe(['pioneiro', 'xyz'])
    expect(r).toHaveLength(1)
    expect(r[0].nome).toBe('Pioneiro')
    expect(r[0].codigo).toBe('pioneiro')
  })
  it('selosDe tolera entrada vazia e nula', () => {
    expect(selosDe([])).toEqual([])
    expect(selosDe(null)).toEqual([])
  })
  it('nao confunde codigos herdados de Object', () => {
    expect(selosDe(['constructor', 'toString'])).toEqual([])
  })
})
