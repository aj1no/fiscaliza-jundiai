// O que o histórico mostra das ações do lote 04 e quando uma atividade abre a ficha.
import { describe, expect, it } from 'vitest'
import { abreFicha, mudancasDe, sequenciaDeDecisoes } from './historico.js'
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

describe('a sequência das decisões', () => {
  const decisao = (n, extra = {}) => ({ id: n, acao: n % 2 ? 'aprovacao' : 'recusa', objeto_tipo: 'problema', objeto_id: 'p' + n, protocolo: n, ...extra })
  // 250 decisões; a 100 não tem ficha
  const todas = Array.from({ length: 250 }, (_, i) => decisao(250 - i, 250 - i === 100 ? { objeto_id: null } : {}))
  const servidor = (lista = todas) => {
    const pedidos = []
    return { pedidos, rpc: async (nome, args) => { pedidos.push({ nome, ...args }); const { p_pagina: p, p_tamanho: t } = args; return { itens: lista.slice((p - 1) * t, p * t), total: lista.length } } }
  }
  it('atravessa as páginas, pula quem não tem ficha e conta só as que têm', async () => {
    const dados = servidor()
    const s = sequenciaDeDecisoes({ dados, filtros: { periodo: '30', busca: 'x' } })
    const item = s.itemDe(decisao(101))
    const l = await s.lugar(item)
    expect(l).toMatchObject({ fora: false, rotulo: 'Ficha 150 de 249', anterior: { id: 'p102', protocolo: 102 }, proxima: { id: 'p99' } })
    expect(dados.pedidos.map((p) => p.p_pagina)).toEqual([1, 2, 3])
    expect(dados.pedidos[0].p_filtros).toEqual({ periodo: '30', busca: 'x', acao: ['aprovacao', 'recusa'] })
    expect((await s.lugar(l.proxima)).rotulo).toBe('Ficha 151 de 249')
    expect(dados.pedidos).toHaveLength(3)
    expect((await s.lugar(s.itemDe(todas[0]))).anterior).toBe(null)
    expect((await s.lugar(s.itemDe(todas.at(-1)))).proxima).toBe(null)
  })
  it('o tipo escolhido no filtro continua valendo', async () => {
    const dados = servidor([])
    await sequenciaDeDecisoes({ dados, filtros: { periodo: 'tudo', acao: 'recusa' } }).lugar({ id: 'x' })
    expect(dados.pedidos[0].p_filtros.acao).toEqual(['recusa'])
  })
  it('decisão nova no meio da leitura não repete ninguém', async () => {
    const lista = [...todas]
    const dados = servidor(lista)
    const rpc = dados.rpc
    dados.rpc = async (...a) => { const r = await rpc(...a); if (dados.pedidos.length === 1) lista.unshift(decisao(251)); return r }
    const s = sequenciaDeDecisoes({ dados, filtros: {} })
    expect((await s.lugar(s.itemDe(todas.at(-1)))).rotulo).toBe('Ficha 249 de 249')
  })
  it('uma possível duplicata fica fora, e Próxima volta para a decisão', async () => {
    const s = sequenciaDeDecisoes({ dados: servidor(), filtros: {} })
    await s.lugar(s.itemDe(decisao(240)))
    expect(await s.lugar({ id: 'outra' })).toMatchObject({ fora: true, rotulo: 'Fora do histórico', anterior: { id: 'p241' }, proxima: { id: 'p240' } })
  })
  it('se a leitura falha, a próxima tentativa lê de novo', async () => {
    const dados = servidor()
    const certo = dados.rpc
    dados.rpc = async () => { throw new Error('x') }
    const s = sequenciaDeDecisoes({ dados, filtros: {} })
    await expect(s.lugar(s.itemDe(decisao(240)))).rejects.toThrow()
    dados.rpc = certo
    expect((await s.lugar(s.itemDe(decisao(240)))).rotulo).toBe('Ficha 11 de 249')
  })
})
