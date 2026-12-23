import { describe, expect, it } from 'vitest'
import { contagem, data, dataHoraCurta, diaDe, dias, numero, parte, protocoloTexto, rotuloCategoria, rotuloSituacao } from './formato.js'

describe('números', () => {
  it('1.234, vírgula decimal e plural', () => {
    expect(numero(1234)).toBe('1.234')
    expect(numero(4.2)).toBe('4,2')
    expect(contagem(1, 'ocorrência', 'ocorrências')).toBe('1 ocorrência')
    expect(contagem(0, 'ocorrência', 'ocorrências')).toBe('0 ocorrências')
    expect(contagem(1336, 'ocorrência', 'ocorrências')).toBe('1.336 ocorrências')
  })
  it('dias: 1 dia, 3,3 dias; sem conserto é travessão, zero é número', () => {
    expect(dias(1)).toBe('1 dia')
    expect(dias(3.3)).toBe('3,3 dias')
    expect(dias(0)).toBe('0 dias')
    expect(dias(null)).toBe('—')
  })
  it('parte do todo: uma casa, e travessão (não 0%) sem total', () => {
    expect(parte(269, 1336)).toBe('20,1%')
    expect(parte(0, 4)).toBe('0%')
    expect(parte(0, 0)).toBe('—')
  })
})

describe('datas em Jundiaí perto da meia-noite UTC', () => {
  it('23h30 em Jundiaí já é o dia seguinte em UTC, e continua sendo o dia de Jundiaí', () => {
    expect(data('2026-12-23T02:30:00Z')).toBe('22/12/2026')
    expect(diaDe('2026-12-23T02:30:00Z')).toBe('2026-12-22')
    expect(data('2026-12-23T03:00:00Z')).toBe('23/12/2026')
    expect(dataHoraCurta('2026-12-23T02:59:59Z')).toBe('2026-12-22 23:59')
    expect(dataHoraCurta('2026-12-23T03:00:00Z')).toBe('2026-12-23 00:00')
  })
})

describe('rótulos do catálogo do app', () => {
  it('categoria, situação e protocolo', () => {
    expect(rotuloCategoria('buraco')).toBe('Buraco na via')
    expect(rotuloSituacao('validacao')).toBe('Em validação')
    expect(rotuloSituacao('expirado')).toBe('Expirado')
    expect(protocoloTexto(90)).toBe('JO-00090')
    expect(protocoloTexto(1234567)).toBe('JO-1234567')
  })
  it('código que o catálogo não conhece aparece como veio, nunca como outra situação', () => {
    expect(rotuloSituacao('novo_estado')).toBe('novo_estado')
    expect(rotuloCategoria('nova')).toBe('nova')
  })
})

describe('situação só da lista', () => {
  it('recusado tem rótulo', () => expect(rotuloSituacao('recusado')).toBe('Recusado'))
})
