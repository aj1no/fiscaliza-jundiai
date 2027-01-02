// "Ver como": a guarda de escrita, o que o servidor esconderia da pessoa, o menu e o endereço, a entrada e a saída com o rascunho.
import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { criarDados } from './dados.js'
import { PERFIS } from './permissoes.js'
import { AVISO_AREA, decidirRota, lerRota, MENU } from './rotas.js'
import { criarPrevia, LEITURAS, pessoaDaPrevia } from './previa.js'
import { configurarDesmontagem, desmontarTudo, isolarCaches, registrarCache, sinalGlobal } from './sessao.js'
import { criarRecorte } from './filtros.js'

const ler = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')
// O catálogo do servidor: a prova 63 exige um caso, com a linha na auditoria, para cada função admin_* que pode escrever.
const catalogo = ler('../../../supabase/tests/63_admin_negacoes.test.sql')
const volateis = [...new Set([...catalogo.matchAll(/tests\.caso\('(admin_[a-z_]+)'/g)].map((m) => m[1]))]
// As que só registram a consulta, em nome de quem está na sessão, e que as telas precisam ler.
const CONSULTAS = ['admin_ocorrencia_ficha', 'admin_penalidade_detalhe', 'admin_conta_atividade', 'admin_conta_trechos', 'admin_perfil']
const SO_DO_DONO = ['admin_equipe_listar', 'admin_auditoria_listar', 'admin_auditoria_item', 'admin_auditoria_decisoes', 'admin_auditoria_ficha']

const ligar = (matriz, responder = () => ({})) => {
  const cliente = { rpc: vi.fn(async (nome, args) => ({ data: structuredClone(responder(nome, args)) })) }
  const aoPerderAcesso = vi.fn()
  const pintarFaixa = vi.fn()
  const previa = criarPrevia({ pintarFaixa })
  const dados = criarDados({ cliente, aoPerderAcesso, guarda: previa.guarda })
  previa.entrar({ nome: 'Camila Rocha', perfil: 'moderacao', matriz }, null)
  return { cliente, aoPerderAcesso, pintarFaixa, previa, dados }
}
const TUDO = PERFIS.gestao
const so = (...areas) => Object.fromEntries(areas.map((a) => [a, 'R']))
configurarDesmontagem({ revogar() {} })
afterEach(() => desmontarTudo())

describe('nada é escrito na prévia', () => {
  it('o catálogo foi lido: as 27 funções que podem escrever', () => {
    expect(volateis).toHaveLength(27)
    for (const c of CONSULTAS) expect(volateis).toContain(c)
  })
  for (const nome of volateis.filter((n) => !CONSULTAS.includes(n))) {
    it(`${nome} é recusada sem chegar ao servidor, também sem a marca de escrita`, async () => {
      const { cliente, dados, aoPerderAcesso } = ligar(TUDO)
      for (const opcoes of [{}, { escrita: true }]) await expect(dados.rpc(nome, { p_area: 'geral' }, opcoes)).rejects.toMatchObject({ name: 'ErroPainel' })
      expect(cliente.rpc).not.toHaveBeenCalled()
      expect(aoPerderAcesso).not.toHaveBeenCalled()
    })
  }
  it('uma função que ninguém marcou, ou uma leitura pedida como escrita, também', async () => {
    const { cliente, dados } = ligar(TUDO)
    for (const [nome, opcoes] of [['admin_apagar_tudo', {}], ['toString', {}], ['constructor', {}], ['admin_painel_geral', { escrita: true }]]) {
      await expect(dados.rpc(nome, {}, opcoes)).rejects.toMatchObject({ codigo: 'previa', message: 'A prévia não salva alterações.' })
    }
    expect(cliente.rpc).not.toHaveBeenCalled()
  })
  it('exportar diz que é exportar', async () => {
    const { dados } = ligar(TUDO)
    for (const nome of ['admin_exportacao_registrar', 'admin_exportar']) await expect(dados.rpc(nome)).rejects.toMatchObject({ codigo: 'previa_exportar', message: 'A prévia não gera arquivos.' })
  })
  it('a equipe e o histórico são só do dono, e a prévia nunca é ele', async () => {
    const { cliente, dados } = ligar(TUDO)
    for (const nome of SO_DO_DONO) await expect(dados.rpc(nome)).rejects.toMatchObject({ codigo: 'sem_permissao' })
    expect(cliente.rpc).not.toHaveBeenCalled()
  })
  it('toda chamada das telas é conhecida: ou a prévia lê, ou recusa de propósito', () => {
    const arquivos = readdirSync(new URL('.', import.meta.url), { recursive: true }).map(String).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js') && !/vendor|sessao\.js|previa\.js/.test(f))
    const usadas = new Set(arquivos.flatMap((f) => [...ler('./' + f.replaceAll('\\', '/')).matchAll(/'(admin_[a-z_]+)'/g)].map((m) => m[1])))
    expect(usadas.size).toBeGreaterThan(40)
    expect([...usadas].filter((n) => !Object.hasOwn(LEITURAS, n) && !volateis.includes(n) && !SO_DO_DONO.includes(n) && n !== 'admin_exportar')).toEqual([])
  })
  it('fora da prévia, tudo passa como antes', async () => {
    const { cliente, dados, previa } = ligar(TUDO)
    previa.sair()
    await dados.rpc('admin_nota_adicionar', { p_texto: 'x' }, { escrita: true, operacao: 'o' })
    expect(cliente.rpc).toHaveBeenCalledWith('admin_nota_adicionar', { p_texto: 'x', p_operacao: 'o' })
  })
})

describe('o que o servidor recusaria', () => {
  // A letra de cada leitura sai do servidor: a última definição da função nas migrações.
  const pasta = new URL('../../../supabase/migrations/', import.meta.url)
  const sql = readdirSync(pasta).sort().map((f) => readFileSync(new URL(f, pasta), 'utf8')).join('\n')
  const exige = (nome) => {
    const i = [...sql.matchAll(new RegExp(`create (?:or replace )?function public\\.${nome}\\(`, 'gi'))].at(-1).index
    return sql.slice(i).match(/exigir_permissao\((p_area|'([a-z]+)'), 'r'\)/)
  }
  for (const nome of Object.keys(LEITURAS)) {
    it(`${nome}: passa com a letra que o servidor exige, e só com ela`, async () => {
      const [, cru, area = 'mapa'] = exige(nome)
      const args = cru === 'p_area' ? { p_area: area } : {}
      const com = ligar(area === 'moderacao' ? so('lista', 'moderacao') : so(area))
      await com.dados.rpc(nome, args)
      expect(com.cliente.rpc).toHaveBeenCalledTimes(1)
      const resto = { ...TUDO, [area]: '' }
      const sem = ligar(resto)
      await expect(sem.dados.rpc(nome, args)).rejects.toMatchObject({ codigo: 'sem_permissao' })
      expect(sem.cliente.rpc).not.toHaveBeenCalled()
      expect(sem.aoPerderAcesso).not.toHaveBeenCalled()
    })
  }
})

describe('o que o servidor esconderia', () => {
  const pedir = async (matriz, nome, resposta, args = {}) => ligar(matriz, () => resposta).dados.rpc(nome, args)
  const SEM_MAPA = { lista: 'RW', moderacao: 'RW', penalidades: 'RW', comunidade: 'R', estatisticas: 'R', relatorios: 'R' }
  it('a lista: sem Moderação, nada sinalizado; e o que o dono acompanha não é da pessoa', async () => {
    const r = { itens: [{ protocolo: 1, sinalizada: true, motivo_sinal: 'Denúncia', acompanhando: true }], total: 1, abas: {} }
    expect((await pedir(so('lista'), 'admin_ocorrencias_listar', r)).itens).toEqual([{ protocolo: 1, sinalizada: false, motivo_sinal: null, acompanhando: null }])
    expect((await pedir(SEM_MAPA, 'admin_ocorrencias_listar', r)).itens).toEqual([{ protocolo: 1, sinalizada: true, motivo_sinal: 'Denúncia', acompanhando: null }])
  })
  it('"só as que acompanho" não mostra as do dono: diz que a prévia não sabe', async () => {
    const { dados, cliente } = ligar(TUDO)
    for (const nome of ['admin_ocorrencias_listar', 'admin_ocorrencia_vizinhas']) {
      await expect(dados.rpc(nome, { p_filtros: { exibir: 'acompanhadas' } })).rejects.toMatchObject({ codigo: 'previa_acompanhadas' })
    }
    expect(cliente.rpc).not.toHaveBeenCalled()
  })
  it('"sinalizadas" exige a Moderação', async () => {
    const { dados } = ligar(so('lista'))
    await expect(dados.rpc('admin_ocorrencias_listar', { p_filtros: { exibir: 'sinalizadas' } })).rejects.toMatchObject({ codigo: 'sem_permissao' })
  })
  it('a ficha: a moderação só com R, decidir só com W, e a marca não é a do dono', async () => {
    const r = { moderacao: { itens: [1], pode_decidir: true }, acompanhando: true, notas: ['n'] }
    expect(await pedir(so('lista'), 'admin_ocorrencia_ficha', r)).toEqual({ moderacao: null, acompanhando: null, notas: ['n'] })
    expect(await pedir(so('lista', 'moderacao'), 'admin_ocorrencia_ficha', r)).toEqual({ moderacao: { itens: [1], pode_decidir: false }, acompanhando: null, notas: ['n'] })
    expect((await pedir(SEM_MAPA, 'admin_ocorrencia_ficha', r)).moderacao.pode_decidir).toBe(true)
    expect((await pedir(so('lista', 'moderacao'), 'admin_ocorrencia_ficha', { ...r, moderacao: null })).moderacao).toBe(null)
  })
  it('penalidade e devolução: reverter e devolver só com W', async () => {
    const leitor = so('lista', 'moderacao', 'penalidades')
    for (const [nome, chave] of [['admin_penalidade_detalhe', 'pode_reverter'], ['admin_devolucao_ocorrencia', 'pode_devolver']]) {
      expect(await pedir(leitor, nome, { [chave]: true, x: 1 })).toEqual({ [chave]: false, x: 1 })
      expect(await pedir(SEM_MAPA, nome, { [chave]: true })).toEqual({ [chave]: true })
      expect(await pedir(SEM_MAPA, nome, { [chave]: false })).toEqual({ [chave]: false })
    }
  })
  it('o perfil: cada bloco com a sua área, e as fotos com a das Ocorrências', async () => {
    const r = { apelido: 'ana', moderacao: {}, penalidades: {}, recentes: [{ evento: 'e', foto_path: 'f.jpg' }] }
    expect(await pedir(so('comunidade'), 'admin_perfil', r)).toEqual({ apelido: 'ana', recentes: [{ evento: 'e', foto_path: null }] })
    expect(await pedir(SEM_MAPA, 'admin_perfil', r)).toEqual(r)
    expect(await pedir(so('comunidade'), 'admin_perfil_atividades', { itens: [{ foto_path: 'f' }], total: 1 })).toEqual({ itens: [{ foto_path: null }], total: 1 })
  })
  it('recorrências e relatório: sem Mapa, sem coordenadas', async () => {
    const ponta = { protocolo: 1, lat: -23, lng: -46 }
    const limpa = { protocolo: 1, lat: null, lng: null }
    expect(await pedir(so('estatisticas'), 'admin_recorrencias', { com_pontos: true, pares: [{ novo: ponta, conserto: ponta, metros: 3 }] }))
      .toEqual({ com_pontos: false, pares: [{ novo: limpa, conserto: limpa, metros: 3 }] })
    expect(await pedir(so('estatisticas'), 'admin_recorrencia_candidatos', { com_pontos: true, novo: ponta, candidatos: [{ conserto: ponta }] }))
      .toEqual({ com_pontos: false, novo: limpa, candidatos: [{ conserto: limpa }] })
    expect(await pedir(so('relatorios'), 'admin_relatorio_dados', { mapa: { com_pontos: true, pontos: [[1, 2]], bairros: [1] }, total: 2 }))
      .toEqual({ mapa: { com_pontos: false, pontos: null, bairros: [1] }, total: 2 })
    expect(await pedir(so('relatorios'), 'admin_relatorio_dados', { total: 2 })).toEqual({ total: 2 })
    expect((await pedir(so('mapa', 'estatisticas'), 'admin_recorrencias', { com_pontos: true, pares: [{ novo: ponta, conserto: ponta }] })).pares[0].novo).toEqual(ponta)
  })
  it('todo lugar em que o servidor olha a permissão de quem pede está na guarda', () => {
    const pasta = new URL('../../../supabase/migrations/', import.meta.url)
    const sql = readdirSync(pasta).sort().map((f) => readFileSync(new URL(f, pasta), 'utf8')).join('\n')
    const ultimas = new Map([...sql.matchAll(/create (?:or replace )?function ((?:app|public)\.[a-z_0-9]+)\(([\s\S]*?)\n\$(?:function)?\$;/gi)].map((m) => [m[1], m[2]]))
    // Uma função nova aqui precisa de decisão: esconder na guarda, ou dizer por que não.
    expect([...ultimas].filter(([, corpo]) => corpo.includes('membro_tem(')).map(([nome]) => nome).sort()).toEqual([
      'app.admin_lista_exportar', 'app.admin_lista_ordenada', 'app.admin_lista_posicoes', 'app.comunidade_atividades', 'app.ficha_moderacao', 'app.fila_item_json', 'public.foto_legivel',
      'app.relatorio_exportar', 'public.admin_auditoria_ficha', 'public.admin_devolucao_ocorrencia', 'public.admin_exportar', 'public.admin_ocorrencia_ficha',
      'public.admin_ocorrencias_listar', 'public.admin_penalidade_detalhe', 'public.admin_perfil', 'public.admin_recorrencia_candidatos', 'public.admin_recorrencias',
      'public.admin_relatorio_dados'].sort())
  })
})

describe('menu e endereço', () => {
  const can = (matriz) => ligar(matriz).previa.can(() => true)
  it('o menu é o da pessoa, sem Administradores', () => {
    expect(MENU.filter((m) => can(PERFIS.moderacao)(m.tela, 'r')).map((m) => m.tela)).toEqual(['geral', 'mapa', 'lista', 'moderacao', 'penalidades', 'comunidade'])
    expect(MENU.filter((m) => can(TUDO)(m.tela, 'r')).map((m) => m.tela)).not.toContain('administradores')
  })
  it('endereço direto e Voltar: uma área que ela não tem leva à primeira dela, com o aviso', () => {
    for (const hash of ['#administradores', '#historico?admin=m1', '#estatisticas', '#configuracoes']) {
      expect(decidirRota(lerRota({ hash }), can(PERFIS.moderacao))).toEqual({ tela: 'geral', historico: false, destino: '#geral', aviso: AVISO_AREA })
    }
    expect(decidirRota(lerRota({ hash: '#lista?bairro=3' }), can(PERFIS.moderacao)).tela).toBe('lista')
  })
  it('a pessoa do menu é ela: o primeiro nome e o perfil do rascunho', () => {
    const { previa } = ligar(PERFIS.moderacao)
    expect(previa.membro({ nome: 'Dono', proprietario: true })).toEqual({ nome: 'Camila', perfil: 'moderacao', proprietario: false })
  })
})

describe('abrir', () => {
  const rascunho = (extra) => ({ nome: 'Ana Lima', perfil: 'personalizado', matriz: { lista: 'RW' }, ...extra })
  it('sem nenhuma área, o erro do kit; sem nome, "Novo administrador"', () => {
    expect(() => pessoaDaPrevia(rascunho({ matriz: {} }))).toThrow('Selecione pelo menos uma área para testar.')
    expect(pessoaDaPrevia(rascunho({ nome: '' })).nome).toBe('Novo administrador')
  })
  it('a matriz passa pelas regras do servidor: é com ela que a pessoa entraria', () => {
    expect(pessoaDaPrevia(rascunho({ matriz: { lista: 'R', penalidades: 'RW' } })).matriz).toEqual({ lista: 'R', penalidades: 'R' })
  })
})

describe('entrar e sair', () => {
  it('a faixa entra com o nome inteiro e sai; o rascunho volta como estava', () => {
    const pintarFaixa = vi.fn()
    const previa = criarPrevia({ pintarFaixa })
    const retomada = { rascunho: { nome: 'x' }, sujo: true }
    previa.entrar({ nome: 'Ana Lima', perfil: 'consulta', matriz: so('geral') }, retomada)
    expect(pintarFaixa).toHaveBeenLastCalledWith('Ana Lima')
    expect(previa.ativa()).toBe(true)
    expect(previa.sair()).toBe(retomada)
    expect(pintarFaixa).toHaveBeenLastCalledWith(null)
    expect(previa.ativa()).toBe(false)
    const dono = () => true
    expect(previa.can(dono)).toBe(dono)
    expect(previa.sair()).toBe(null)
  })
  it('o que o dono tinha em andamento não aparece na prévia, e volta; o que se digitou nela some', () => {
    const notas = registrarCache(new Map([['p1', 'nota do dono']]))
    const escolhas = registrarCache({ aba: 2, clear() { this.aba = 0 } })
    const recorte = registrarCache(criarRecorte({ hoje: '2026-12-22' }))
    recorte.mudar({ bairro: 7 })
    const previa = criarPrevia({ pintarFaixa() {} })
    const sinalDoDono = sinalGlobal()
    previa.entrar({ nome: 'A', perfil: 'consulta', matriz: so('geral') }, null)
    expect(sinalDoDono.aborted).toBe(true)
    expect([notas.size, escolhas.aba, recorte.atual().bairro]).toEqual([0, 0, null])
    notas.set('p1', 'da prévia'); notas.set('p2', 'outra'); escolhas.aba = 1; recorte.mudar({ bairro: 9, categoria: 'buraco' })
    const sinalDaPrevia = sinalGlobal()
    previa.sair()
    expect(sinalDaPrevia.aborted).toBe(true)
    expect([...notas]).toEqual([['p1', 'nota do dono']])
    expect([escolhas.aba, recorte.atual().bairro, recorte.atual().categoria]).toEqual([2, 7, null])
  })
  it('o dia vira durante a prévia: o período do dono anda junto', () => {
    const recorte = registrarCache(criarRecorte({ hoje: '2026-12-22' }))
    const voltar = isolarCaches()
    recorte.definirHoje('2026-12-23')
    voltar()
    expect([recorte.hoje(), recorte.atual().ate]).toEqual(['2026-12-23', '2026-12-23'])
  })
  it('sair da conta ou perder o acesso encerra tudo: nem prévia, nem rascunho, nem o que era do dono', () => {
    const notas = registrarCache(new Map([['p1', 'nota do dono']]))
    const previa = criarPrevia({ pintarFaixa() {} })
    configurarDesmontagem({ esvaziar: () => previa.encerrar() })
    previa.entrar({ nome: 'A', perfil: 'consulta', matriz: so('geral') }, { rascunho: {} })
    desmontarTudo()
    configurarDesmontagem({ esvaziar() {} })
    expect(previa.ativa()).toBe(false)
    expect(previa.sair()).toBe(null)
    expect(notas.size).toBe(0)
  })
  it('a resposta de uma leitura da prévia que chega depois de sair continua sem o que a pessoa não veria', async () => {
    let responder
    const previa = criarPrevia({ pintarFaixa() {} })
    const dados = criarDados({ cliente: { rpc: () => new Promise((ok) => { responder = ok }) }, guarda: previa.guarda })
    previa.entrar({ nome: 'A', perfil: 'x', matriz: so('lista') }, null)
    const p = dados.rpc('admin_ocorrencia_ficha', {})
    previa.sair()
    responder({ data: { moderacao: {}, acompanhando: true } })
    expect(await p).toEqual({ moderacao: null, acompanhando: null })
  })
})

describe('uma escrita em andamento', () => {
  it('dados sabe que há uma, até a resposta', async () => {
    let responder
    const dados = criarDados({ cliente: { rpc: () => new Promise((ok) => { responder = ok }) } })
    expect(dados.escrevendo()).toBe(false)
    const p = dados.rpc('admin_nota_adicionar', {}, { escrita: true })
    expect(dados.escrevendo()).toBe(true)
    responder({ error: { message: 'nota_invalida' } })
    await expect(p).rejects.toMatchObject({ codigo: 'nota_invalida' })
    expect(dados.escrevendo()).toBe(false)
  })
})
