// O que o histórico mostra das ações do lote 04 e quando uma atividade abre a ficha.
import { readFileSync } from 'node:fs'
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
      .toEqual([['Situação', 'Em aberto', 'Resolvido'], ['Em análise', 'Sim', 'Não'], ['Decisão', '—', 'Aprovar']])
    expect(mudou({ em_analise: true, analise_motivo: 'verificacao' }, { em_analise: false, decisao: 'falso' }).at(-1)).toEqual(['Decisão', '—', 'Falso'])
    expect(mudou({ chave: 'relatos_para_publicar', valor: 3 }, { chave: 'relatos_para_publicar', valor: 1200, problemas_mudaram: 2 }))
      .toEqual([['Relatos para publicar sem sorteio', '3', '1.200'], ['Ocorrências que mudaram de situação', '—', '2']])
  })
  it('conta: observação, penalidade e reversão', () => {
    expect(mudou({ em_observacao: true }, { em_observacao: true, decisao: 'mantida', sinais_revisados: 2, problemas_mudaram: 0 }))
      .toEqual([['Decisão', '—', 'Observação mantida'], ['Sinais revisados', '—', '2'], ['Ocorrências que mudaram de situação', '—', '0']])
    expect(mudou({ denuncias_abertas: 2, oculto: false }, { denuncias_abertas: 0, oculto: false, decisao: 'dispensado' })).toEqual([['Decisão', '—', 'Denúncia dispensada'], ['Denúncias abertas', '2', '0']])
  })
  it('todos os valores que o servidor grava têm nome', () => {
    const todosOs = { decisao: ['aprovar', 'recusar', 'continua', 'resolvido', 'falso', 'ocultado', 'dispensado', 'liberada', 'mantida', 'sem_restricao', 'colocada'],
      analise_motivo: ['publicacao', 'resolucao', 'verificacao'], tipo: ['suspensao', 'banimento'], status: ['pendente', 'aberto', 'resolvido', 'expirado'],
      situacao: ['aberto', 'validacao', 'resolvido', 'recusado', 'expirado'], convite: ['pendente', 'vinculado'], perfil: ['moderacao', 'analise', 'consulta', 'gestao', 'personalizado'],
      proprietario: [true], banido: [true, false] }
    for (const [k, valores] of Object.entries(todosOs)) for (const v of valores) {
      const [[nome, , depois]] = mudou({ [k]: null }, { [k]: v })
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
    expect(mudou({ valor: 2, status: 'aberto' }, d)).toEqual([['Regra', '2', '3'], ['Situação', 'Em aberto', SEM_NOME], ['Decisão', '—', SEM_NOME], ['Penalidade', '—', SEM_NOME]])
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

// Uma linha por ação que grava alguma chave de um lado só, no formato do servidor. O outro lado só é "—" quando a coisa nasceu ou acabou
// ali; quando ele apenas não foi gravado, não há mudança a mostrar.
describe('a chave que o servidor grava de um lado só', () => {
  const FIM = '2026-12-27T15:30:00Z'
  const data = expect.stringMatching(/^27\/12\/2026.*12:30/)
  it.each([
    ['suspender uma conta comum', { banido: false, em_observacao: false }, { banido: false, tipo: 'suspensao', dias: 1, termina_em: FIM },
      [['Penalidade', '—', 'Suspensão'], ['Duração', '—', '1 dia'], ['Término', '—', data]]],
    ['suspender uma conta em observação', { banido: false, em_observacao: true }, { banido: false, tipo: 'suspensao', dias: 7, termina_em: FIM },
      [['Penalidade', '—', 'Suspensão'], ['Duração', '—', '7 dias'], ['Término', '—', data]]],
    ['banir', { banido: false, em_observacao: true }, { banido: true, tipo: 'banimento', problemas: 3, problemas_mudaram: 2 },
      [['Ocorrências que mudaram de situação', '—', '2'], ['Conta banida', 'Não', 'Sim'], ['Ocorrências em que a conta participou', '—', '3']]],
    ['banir quem estava suspenso: antes havia uma penalidade', { banido: false, em_observacao: false, suspensao_substituida: 41 }, { banido: true, tipo: 'banimento', problemas: 1, problemas_mudaram: 0 },
      [['Ocorrências que mudaram de situação', '—', '0'], ['Conta banida', 'Não', 'Sim'], ['Ocorrências em que a conta participou', '—', '1']]],
    ['reverter uma suspensão', { banido: false, tipo: 'suspensao', dias: 7, termina_em: FIM }, { banido: false, em_observacao: true },
      [['Penalidade', 'Suspensão', '—'], ['Duração', '7 dias', '—'], ['Término', data, '—']]],
    ['reverter um banimento', { banido: true, tipo: 'banimento' }, { banido: false, em_observacao: false, problemas_mudaram: 2 },
      [['Ocorrências que mudaram de situação', '—', '2'], ['Conta banida', 'Sim', 'Não'], ['Penalidade', 'Banimento', '—']]],
    ['a suspensão que chega ao fim', { tipo: 'suspensao', dias: 7 }, { tipo: null, termina_em: FIM },
      [['Penalidade', 'Suspensão', '—'], ['Duração', '7 dias', '—']]],
    ['devolver aos moradores', { situacao: 'validacao' }, { situacao: 'aberto', ocorrencias_mudaram: 1, pessoas: 2, pontos: 25 },
      [['Situação', 'Em validação', 'Em aberto'], ['Ocorrências que mudaram de situação', '—', '1'], ['Pessoas que receberam pontos', '—', '2'], ['Pontos recebidos', '—', '25']]],
    ['decidir uma ocorrência', { status: 'pendente', situacao: 'validacao' }, { status: 'aberto', situacao: 'aberto', decisao: 'aprovar' },
      [['Situação', 'Em validação', 'Em aberto'], ['Decisão', '—', 'Aprovar']]],
    ['decidir uma conta', { em_observacao: false }, { em_observacao: true, decisao: 'colocada', sinais_revisados: 1, problemas_mudaram: 0 },
      [['Decisão', '—', 'Conta colocada em observação'], ['Em observação', 'Não', 'Sim'], ['Sinais revisados', '—', '1'], ['Ocorrências que mudaram de situação', '—', '0']]],
    ['decidir um relato', { oculto: false, denuncias_abertas: 2 }, { oculto: true, denuncias_abertas: 0, decisao: 'ocultado' },
      [['Decisão', '—', 'Relato ocultado'], ['Oculto no aplicativo', 'Não', 'Sim'], ['Denúncias abertas', '2', '0']]],
    ['criar um cadastro', null, { nome: 'Ana', email: 'ana@teste.local', perfil: 'consulta', permissoes: { geral: 'R' } },
      [['Nome', '—', 'Ana'], ['E-mail', '—', 'ana@teste.local'], ['Perfil', '—', 'Consulta'], ['Visão geral', expect.any(String), expect.any(String)]]],
    ['definir o proprietário', null, { proprietario: true }, []],
    ['o acesso ligado pelo perfil antigo', null, { ativo: true }, []],
    ['salvar as regras', { 'Consertos para resolver': '3' }, { 'Consertos para resolver': '2', 'Ocorrências resolvidas': 4, 'Ocorrências enviadas para análise': 1 },
      [['Consertos para resolver', '3', '2'], ['Ocorrências resolvidas', '—', '4'], ['Ocorrências enviadas para análise', '—', '1']]],
    ['a função antiga que muda uma regra', { chave: 'confirmacoes_para_resolver', valor: 3 }, { chave: 'confirmacoes_para_resolver', valor: 2, problemas_mudaram: 4, 'Ocorrências enviadas para análise': 1 },
      expect.arrayContaining([['Confirmar conserto', '3', '2'], ['Ocorrências que mudaram de situação', '—', '4'], ['Ocorrências enviadas para análise', '—', '1']])],
    ['a função antiga que libera uma conta', { em_observacao: true }, { em_observacao: false, problemas_mudaram: 1 }, [['Em observação', 'Sim', 'Não'], ['Ocorrências que mudaram de situação', '—', '1']]],
    ['a função antiga que decide uma análise', { status: 'pendente', em_analise: true, analise_motivo: 'publicacao' }, { status: 'pendente', em_analise: false, aprovar: false }, [['Em análise', 'Sim', 'Não'], ['Decisão', '—', 'Recusar']]],
    ['a função antiga que decide uma verificação', { status: 'aberto', em_analise: true, analise_motivo: 'verificacao' }, { status: 'aberto', em_analise: false, decisao: 'continua' }, [['Em análise', 'Sim', 'Não'], ['Decisão', '—', 'Continua aberto']]],
    ['a função antiga que decide uma denúncia', null, { decisao: 'dispensado', oculto: false }, [['Decisão', '—', 'Denúncia dispensada']]],
    ['a função antiga que oculta um relato', null, { oculto: true }, []],
  ])('%s', (_acao, antes, depois, esperado) => {
    expect(mudancasDe(antes, depois)).toEqual(esperado)
    expect(haSemNome(antes, depois), 'um campo omitido não é "outra mudança"').toBe(false)
  })
})

describe('o alvo de uma exportação', () => {
  const linha = (area, tipo, formato) => ({ acao: 'exportacao', area, objeto_tipo: 'exportacao', objeto_id: tipo, alvo: `${area} · ${tipo} · ${formato}` })
  it('a tela, o conteúdo e o formato, com os nomes do painel', () => {
    expect(alvoDe(linha('lista', 'all', 'CSV'))).toBe('Central de ocorrências · Ocorrências detalhadas · CSV')
    expect(alvoDe(linha('estatisticas', 'insight-hours', 'JSON'))).toBe('Inteligência e Estatísticas · Dias e horários · JSON')
    expect(alvoDe(linha('relatorios', 'ocorrencias', 'XLSX'))).toBe('Central de Relatórios · Ocorrências · Excel')
    expect(alvoDe(linha('relatorios', 'relatorio', 'PDF'))).toBe('Central de Relatórios · PDF')
  })
  it('tudo o que o servidor deixa exportar tem nome', () => {
    const sql = readFileSync(new URL('../../../../supabase/migrations/20261222000810_admin_exportar_moderacao.sql', import.meta.url), 'utf8')
    const corpo = sql.slice(sql.indexOf('function app.exportacoes_permitidas()')).split('$$')[1]
    const blocos = corpo.split('union all')
    const tipos = (b) => [...b.matchAll(/\('([a-z-]+)', (?:true|false)\)/g)].map((m) => m[1])
    const pares = [...['geral', 'mapa', 'lista'].flatMap((a) => tipos(blocos[0]).map((t) => [a, t])), ...[...blocos[1].matchAll(/\('([a-z]+)', '([a-z]+)'/g)].map((m) => [m[1], m[2]]),
      ...tipos(blocos[2]).map((t) => ['estatisticas', t]), ...tipos(blocos[3]).map((t) => ['relatorios', t])]
    expect(pares).toHaveLength(26)
    for (const [area, tipo] of pares) {
      const partes = alvoDe(linha(area, tipo, 'CSV')).split(' · ')
      expect(partes, `${area} ${tipo}`).toHaveLength(tipo === 'relatorio' ? 2 : 3)
      for (const p of partes) expect([area, tipo]).not.toContain(p)
    }
  })
  it('código que o painel não conhece não aparece', () => {
    expect(alvoDe(linha('lista', 'tipo-novo', 'CSV'))).toBe('Central de ocorrências · CSV')
    expect(alvoDe(linha('lista', 'constructor', 'ODS'))).toBe('Central de ocorrências')
    expect(alvoDe(linha('area_nova', 'all', 'CSV'))).toBe('CSV')
    expect(alvoDe(linha('area_nova', 'x', 'ODS'))).toBe('—')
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
