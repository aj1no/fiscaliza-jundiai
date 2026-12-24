// O que o histórico mostra das ações do lote 04 e quando uma atividade abre a ficha.
import { describe, expect, it } from 'vitest'
import { abreFicha, mudancasDe } from './historico.js'
import { mensagemDe } from '../erros.js'

const ID = '0a1b2c3d-0000-4000-8000-000000000001'
describe('histórico', () => {
  it('acompanhamento: Não → Sim', () => {
    expect(mudancasDe({ acompanhando: false }, { acompanhando: true })).toEqual([['Acompanhando', 'Não', 'Sim']])
  })
  it('só aprovação e recusa de uma ocorrência abrem a ficha, como no kit', () => {
    expect(abreFicha({ acao: 'aprovacao', objeto_tipo: 'problema', objeto_id: ID })).toBe(true)
    expect(abreFicha({ acao: 'recusa', objeto_tipo: 'problema', objeto_id: ID })).toBe(true)
    expect(abreFicha({ acao: 'consulta', objeto_tipo: 'ficha', objeto_id: ID })).toBe(false)
    expect(abreFicha({ acao: 'aprovacao', objeto_tipo: 'relato', objeto_id: ID })).toBe(false)
    expect(abreFicha({ acao: 'aprovacao', objeto_tipo: null, objeto_id: null, protocolo: 30842 })).toBe(false)
  })
  it('nota_invalida tem texto próprio', () => {
    expect(mensagemDe('nota_invalida')).toBe('Escreva a nota com até 600 caracteres.')
  })
})
