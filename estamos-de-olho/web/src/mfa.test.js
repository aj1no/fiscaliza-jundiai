import { describe, it, expect } from 'vitest'
import { normalizarCodigo, fatorVerificado, fatoresPendentes, mensagemMfa } from './mfa.js'

describe('normalizarCodigo', () => {
  it('aceita 6 dígitos, com espaço ou hífen', () => {
    expect(normalizarCodigo('123456')).toBe('123456')
    expect(normalizarCodigo(' 123 456 ')).toBe('123456')
    expect(normalizarCodigo('123-456')).toBe('123456')
  })
  it('recusa o resto', () => {
    expect(normalizarCodigo('12345')).toBe(null)
    expect(normalizarCodigo('1234567')).toBe(null)
    expect(normalizarCodigo('12a456')).toBe(null)
    expect(normalizarCodigo(null)).toBe(null)
  })
})

describe('fatores', () => {
  const ok = { id: 'a', factor_type: 'totp', status: 'verified' }
  const meio = { id: 'b', factor_type: 'totp', status: 'unverified' }
  it('fatorVerificado', () => {
    expect(fatorVerificado({ totp: [ok] })).toBe(ok)
    expect(fatorVerificado({ totp: [] })).toBe(null)
    expect(fatorVerificado(null)).toBe(null)
  })
  it('fatoresPendentes', () => {
    expect(fatoresPendentes({ all: [ok, meio] })).toEqual([meio])
    expect(fatoresPendentes({})).toEqual([])
  })
})

it('mensagemMfa', () => {
  expect(mensagemMfa({ code: 'mfa_verification_failed' })).toBe('Código incorreto ou vencido. Confira o aplicativo e tente de novo.')
  expect(mensagemMfa({})).toBe('Não foi possível confirmar o código. Tente novamente.')
})
