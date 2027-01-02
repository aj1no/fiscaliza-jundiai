import { describe, it, expect } from 'vitest'
import { estadoCartao } from './cartao-estado.js'

describe('estadoCartao', () => {
  it('carregando', () => expect(estadoCartao({ carregando: true })).toBe('carregando'))
  it('erro', () => expect(estadoCartao({ erro: new Error() })).toBe('erro'))
  it('pronto', () => expect(estadoCartao({ detalhe: { id: 'x' } })).toBe('pronto'))
  it('erro vence carregando', () => expect(estadoCartao({ carregando: true, erro: new Error() })).toBe('erro'))
})
