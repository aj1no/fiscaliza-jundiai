// O que o histórico mostra das ações do lote 04 e quando uma atividade abre a ficha.
import { describe, expect, it } from 'vitest'
import { abreFicha, alvoDe, haSemNome, mudancasDe, SEM_NOME, sequenciaDeDecisoes } from './historico.js'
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
    expect(mensagemDe('nao_e_decisao')).toBe('Esta atividade não é uma aprovação nem uma recusa de ocorrência.')
  })
})

describe('os campos gravados, com nome', () => {
  const mudou = (a, d) => mudancasDe(a, d)
  it('decisão de hoje sobre uma ocorrência: uma situação só, a do painel', () => {
    expect(mudou({ status: 'pendente', em_analise: true, analise_motivo: 'publicacao', ciclo_atual: 1, situacao: 'validacao' },
      { status: 'aberto', em_analise: false, analise_motivo: null, ciclo_atual: 1, situacao: 'aberto', decisao: 'aprovar' })).toEqual([
      ['Situação', 'Em validação', 'Em aberto'], ['Em análise', 'Sim', 'Não'], ['Motivo da análise', 'Publicação', '—'], ['Decisão', '—', 'Aprovar']])
  })
  it('recusa: a situação do painel é a que o banco não tem', () => {
    expect(mudou({ status: 'pendente', situacao: 'validacao' }, { status: 'pendente', situacao: 'recusado' })).toEqual([['Situação', 'Em validação', 'Recusado']])
  })
  it('as funções antigas', () => {
    expect(mudou({ status: 'aberto', em_analise: true, analise_motivo: 'resolucao' }, { status: 'resolvido', em_analise: false, aprovar: true }))
      .toEqual([['Situação', 'Em aberto', 'Resolvido'], ['Em análise', 'Sim', 'Não'], ['Motivo da análise', 'Conserto', '—'], ['Decisão', '—', 'Aprovar']])
    expect(mudou({ em_analise: true, analise_motivo: 'verificacao' }, { em_analise: false, decisao: 'falso' }).at(-1)).toEqual(['Decisão', '—', 'Falso'])
    expect(mudou(null, { oculto: true })).toEqual([['Oculto no aplicativo', '—', 'Sim']])
    expect(mudou({ chave: 'relatos_para_publicar', valor: 3 }, { chave: 'relatos_para_publicar', valor: 1200, problemas_mudaram: 2 }))
      .toEqual([['Relatos para publicar sem sorteio', '3', '1.200'], ['Ocorrências que mudaram de situação', '—', '2']])
  })
  it('conta: observação, penalidade e reversão', () => {
    expect(mudou({ em_observacao: true }, { em_observacao: true, decisao: 'mantida', sinais_revisados: 2, problemas_mudaram: 0 }))
      .toEqual([['Decisão', '—', 'Observação mantida'], ['Sinais revisados', '—', '2'], ['Ocorrências que mudaram de situação', '—', '0']])
    expect(mudou({ banido: false, em_observacao: true, suspensao_substituida: 41 }, { banido: false, tipo: 'suspensao', dias: 1, termina_em: '2026-12-27T15:30:00Z' }))
      .toEqual([['Em observação', 'Sim', '—'], ['Penalidade', '—', 'Suspensão'], ['Duração', '—', '1 dia'], ['Término', '—', expect.stringMatching(/^27\/12\/2026.*12:30/)]])
    expect(mudou(null, { banido: true, problemas: 3 })).toEqual([['Conta banida', '—', 'Sim'], ['Ocorrências em que a conta participou', '—', '3']])
    expect(mudou({ denuncias_abertas: 2, oculto: false }, { denuncias_abertas: 0, oculto: false, decisao: 'dispensado' })).toEqual([['Decisão', '—', 'Denúncia dispensada'], ['Denúncias abertas', '2', '0']])
  })
  it('todos os valores que o servidor grava têm nome', () => {
    const todosOs = { decisao: ['aprovar', 'recusar', 'continua', 'resolvido', 'falso', 'ocultado', 'dispensado', 'liberada', 'mantida', 'sem_restricao', 'colocada'],
      analise_motivo: ['publicacao', 'resolucao', 'verificacao'], tipo: ['suspensao', 'banimento'], status: ['pendente', 'aberto', 'resolvido', 'expirado'],
      situacao: ['aberto', 'validacao', 'resolvido', 'recusado', 'expirado'], convite: ['pendente', 'vinculado'], perfil: ['moderacao', 'analise', 'consulta', 'gestao', 'personalizado'],
      proprietario: [true], banido: [true, false] }
    for (const [k, valores] of Object.entries(todosOs)) for (const v of valores) {
      const [[nome, , depois]] = mudou(null, { [k]: v })
      expect(nome, k).not.toBe(k)
      expect([SEM_NOME, String(v)], `${k}: ${v}`).not.toContain(depois)
    }
  })
  it('as regras já vêm com o nome e o valor escritos', () => {
    expect(mudou({ 'Raio de presença': '100 m', 'Luz na rua · N1 · quantidade': '3' }, { 'Raio de presença': '150 m', 'Luz na rua · N1 · quantidade': '4' }))
      .toEqual([['Raio de presença', '100 m', '150 m'], ['Luz na rua · N1 · quantidade', '3', '4']])
  })
  it('id interno não aparece, e não conta como campo sem nome', () => {
    for (const d of [{ membros: ['0a1b2c3d-0000-4000-8000-000000000001'] }, { suspensao_substituida: 7 }]) {
      expect(mudou(null, d)).toEqual([])
      expect(haSemNome(null, d)).toBe(false)
    }
  })
  it('chave ou valor que o painel não conhece: nem nome inventado, nem o código', () => {
    const d = { campo_novo: { a: 1 }, constructor: 'x', status: 'arquivado', decisao: 'toString', tipo: { a: 1 }, valor: 3, chave: 'regra_nova' }
    expect(mudou({}, d)).toEqual([['Regra', '—', '3'], ['Situação', '—', SEM_NOME], ['Decisão', '—', SEM_NOME], ['Penalidade', '—', SEM_NOME]])
    expect(haSemNome({}, d)).toBe(true)
    expect(haSemNome({ campo_novo: 1, status: 'aberto' }, { campo_novo: 1, status: 'resolvido' })).toBe(false)
    expect(haSemNome(null, null)).toBe(false)
  })
  it('conta excluída: só isso, sem número nem área', () => {
    expect(alvoDe({ excluida: true, objeto_tipo: 'conta', area: 'moderacao', objeto_id: ID, alvo: 'ana' })).toBe('Conta excluída')
  })
  it('um id que não é o número de uma conta não aparece', () => {
    expect(alvoDe({ objeto_tipo: 'conta', objeto_id: ID })).toBe('Conta #0a1b2c3d')
    expect(alvoDe({ objeto_tipo: 'outro', objeto_id: ID })).toBe('—')
  })
})

describe('a sequência das decisões', () => {
  const decisao = (n) => ({ auditoria_id: n, problema_id: 'p' + n, protocolo: n })
  const todas = Array.from({ length: 250 }, (_, i) => decisao(250 - i)).filter((d) => d.auditoria_id !== 100)
  const servidor = (lista = todas) => { const pedidos = []; return { pedidos, rpc: async (nome, args) => { pedidos.push({ nome, ...args }); return lista } } }
  const item = (n) => ({ id: 'p' + n, protocolo: n, auditoria: n })
  it('uma leitura só, com os filtros da lista, e a posição entre as que têm ficha', async () => {
    const dados = servidor()
    const s = sequenciaDeDecisoes({ dados, filtros: { periodo: '30', busca: 'x', acao: 'recusa' } })
    const l = await s.lugar(item(101))
    expect(l).toEqual({ fora: false, rotulo: 'Ficha 150 de 249', anterior: item(102), proxima: item(99) })
    expect((await s.lugar(l.proxima)).rotulo).toBe('Ficha 151 de 249')
    expect(dados.pedidos).toEqual([{ nome: 'admin_auditoria_decisoes', p_filtros: { periodo: '30', busca: 'x', acao: 'recusa' } }])
    expect((await s.lugar(item(250))).anterior).toBe(null)
    expect((await s.lugar(item(1))).proxima).toBe(null)
  })
  it('duas decisões sobre a mesma ocorrência são dois lugares', async () => {
    const s = sequenciaDeDecisoes({ dados: servidor([{ auditoria_id: 9, problema_id: 'p', protocolo: 1 }, { auditoria_id: 4, problema_id: 'p', protocolo: 1 }]), filtros: {} })
    expect((await s.lugar({ id: 'p', protocolo: 1, auditoria: 4 })).rotulo).toBe('Ficha 2 de 2')
  })
  it('uma possível duplicata fica fora, e Próxima volta para a decisão', async () => {
    const s = sequenciaDeDecisoes({ dados: servidor(), filtros: {} })
    await s.lugar(item(240))
    expect(await s.lugar({ id: 'outra' })).toMatchObject({ fora: true, rotulo: 'Fora do histórico', anterior: { id: 'p241' }, proxima: { id: 'p240' } })
  })
  it('se a leitura falha, a próxima tentativa lê de novo', async () => {
    const dados = servidor()
    const certo = dados.rpc
    dados.rpc = async () => { throw new Error('x') }
    const s = sequenciaDeDecisoes({ dados, filtros: {} })
    await expect(s.lugar(item(240))).rejects.toThrow()
    dados.rpc = certo
    expect((await s.lugar(item(240))).rotulo).toBe('Ficha 11 de 249')
  })
})
