import { describe, it, expect } from 'vitest'
import { textoDiasAberto, textoHa, textoVistos, textoAguardando } from './formato.js'

const agora = new Date('2026-12-10T15:00:00Z')
const diasAtras = (n) => new Date(agora.getTime() - n * 86400000)

describe('formato', () => {
  it('textoDiasAberto', () => {
    expect(textoDiasAberto(0)).toBe('menos de 1 dia sem conserto')
    expect(textoDiasAberto(1)).toBe('1 dia sem conserto')
    expect(textoDiasAberto(147)).toBe('147 dias sem conserto')
  })
  it('textoHa', () => {
    expect(textoHa(diasAtras(0), agora)).toBe('hoje')
    expect(textoHa(diasAtras(1), agora)).toBe('há 1 dia')
    expect(textoHa(diasAtras(5).toISOString(), agora)).toBe('há 5 dias')
  })
  it('textoVistos', () => {
    expect(textoVistos(1, diasAtras(1), agora)).toBe('visto por 1 pessoa · última vez há 1 dia')
    expect(textoVistos(4, diasAtras(3), agora)).toBe('visto por 4 pessoas · última vez há 3 dias')
    expect(textoVistos(2, diasAtras(0), agora)).toBe('visto por 2 pessoas · última vez hoje')
  })
  it('textoAguardando', () => {
    expect(textoAguardando(2, 5)).toBe('aguardando confirmação (2/5)')
    expect(textoAguardando(1234, 2000)).toBe('aguardando confirmação (1.234/2.000)')
  })
})
