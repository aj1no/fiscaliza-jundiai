import { it, expect } from 'vitest'
import { mensagemSenha } from './senha.js'

const FRACA = 'Use pelo menos 8 caracteres, com letras e números.'

it('aceita 8+ caracteres com letra e número', () => {
  expect(mensagemSenha('abcdefg1')).toBe(null)
  expect(mensagemSenha('Ação2026!')).toBe(null)
})
it('recusa curta, só letras ou só números', () => {
  expect(mensagemSenha('abc123')).toBe(FRACA)
  expect(mensagemSenha('abcdefgh')).toBe(FRACA)
  expect(mensagemSenha('12345678')).toBe(FRACA)
  expect(mensagemSenha('')).toBe(FRACA)
})
