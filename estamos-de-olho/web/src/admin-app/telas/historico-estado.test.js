// Histórico de atividades com a ficha por cima: o que a decisão mostra, o que o servidor registra e o que fica como estava ao fechar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { assentar, comDado, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { criarDados } from '../dados.js'
import { desmontarTudo, configurarDesmontagem } from '../sessao.js'
import { fecharTodos } from '../dialogo.js'

vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.dataset.icone = n; return e } }))
vi.mock('../mapa-base.js', () => ({ criarMapaDaFicha: () => ({ remove() {}, resize() {} }) }))
const LINHAS = [['section', 'au-head'], ['div', 'row'], ['h2'], ['div', 'au-alvo'], ['button', null, 'au-actor'], ['b'], ['span', 'au-ator-nome'], ['small'], ['div', 'au-mudancas'], ['div', 'au-extra'], ['button', null, 'au-filter'], ['span', 'au-filter-texto']]
vi.mock('../shell.js', () => ({ modelo: (id) => {
  const f = document.createElement('div')
  const por = (pai, [tag, classe, nome]) => { const e = document.createElement(tag); if (classe) e.className = classe; if (nome) e.id = nome; pai.append(e); return e }
  if (id === 'tpl-historico') {
    for (const nome of ['au-person', 'au-kind', 'au-period']) { const s = por(f, ['select', null, nome]); Object.defineProperty(s, 'options', { get: () => s.children }); s.value = nome === 'au-period' ? 'tudo' : '' }
    for (const nome of ['au-query', 'au-start', 'au-end']) por(f, ['input', null, nome]).value = ''
    for (const nome of ['au-dates', 'au-events']) por(f, ['div', null, nome])
    por(f, ['span', null, 'au-count']); por(f, ['div', 'au-nav']); por(f, ['section', 'au-detail'])
    return f
  }
  const feitos = LINHAS.map((l) => por(f, l))
  const achar = f.querySelector.bind(f)
  const atalhos = { '.au-head .row': 1, '.au-head h2': 2, '#au-actor b': 5, '#au-actor small': 7 }
  f.querySelector = (s) => (s in atalhos ? feitos[atalhos[s]] : achar(s))
  return f
} }))
const { montarHistorico } = await import('./historico.js')

const DIA = '2026-12-22'
const evento = (n, extra = {}) => ({ id: n, dia: DIA, criado_em: `${DIA}T15:${String(n).padStart(2, '0')}:00Z`, acao: n % 2 ? 'aprovacao' : 'recusa', ator: 'u1', ator_nome: 'Ana', motivo: 'Motivo da lista', objeto_tipo: 'problema', objeto_id: 'p' + n, protocolo: n, protocolo_texto: 'JO-0000' + n, ...extra })
const relato = { relato_id: 'r', autor: { excluida: true }, descricao: 'Texto', foto_path: null, oculto: false, criado_em: `${DIA}T10:00:00Z` }
const fichaDe = (n) => ({ protocolo: n, categoria: 'buraco', bairro: 'Centro', situacao: 'resolvido', registrado_em: `${DIA}T10:00:00Z`, apoios: 1, ponto: { lat: -23, lng: -46 }, relatos: [relato],
  linha_do_tempo: { eventos: [], ciclos: [], decisoes: [] }, notas: [], acompanhando: false, possiveis_duplicatas: [{ problema_id: 'dup', protocolo: 77, situacao: 'aberto', distancia_m: 10, registrado_em: `${DIA}T10:00:00Z` }] })
const gravada = (n) => ({ auditoria_id: n, acao: n % 2 ? 'aprovacao' : 'recusa', rotulo: null, ator: 'u1', ator_nome: 'Ana Gravada', em: `${DIA}T15:${String(n).padStart(2, '0')}:00Z`, motivo: 'Motivo gravado ' + n, antes: { situacao: 'validacao' }, depois: { situacao: 'aberto' } })

let chamadas, raiz, tela, listar, ficha, can, itemDoServidor
const nomes = () => chamadas.map((c) => c.nome)
const sheet = () => document.querySelector('dialog#sheet')
const clicar = (b) => { const target = b; const antes = target.closest; target.closest = () => target; raiz.disparar('click', { target }); target.closest = antes }
const linha = (i) => comDado(raiz, 'audit', i)
const ligar = async (rota = {}) => {
  raiz = document.createElement('div')
  const cabecalho = document.createElement('div')
  document.body.append(cabecalho, raiz)
  const cliente = { rpc: (nome, args) => { chamadas.push({ nome, args }); return Promise.resolve().then(() => responder(nome, args)).then((data) => ({ data }), (e) => ({ error: { message: e.message } })) } }
  tela = montarHistorico({ raiz, cabecalho, cliente, dados: criarDados({ cliente }), can, avisar() {}, sessao: { agora: `${DIA}T18:30:00Z` }, rota: { params: {}, ...rota } })
  await assentar()
}
function responder(nome, a) {
  if (nome === 'admin_equipe_listar') return { membros: [{ id: 'm1', nome: 'Ana' }, { id: 'm2', nome: 'Bia' }] }
  if (nome === 'admin_auditoria_listar') return listar(a)
  if (nome === 'admin_auditoria_item') return itemDoServidor
  if (nome === 'admin_auditoria_decisoes') return [5, 4, 3].map((n) => ({ auditoria_id: n, problema_id: 'p' + n, protocolo: n }))
  if (nome === 'admin_auditoria_ficha') return ficha(a.p_auditoria)
  if (nome === 'admin_ocorrencia_ficha') return { ...fichaDe(77), moderacao: null }
  throw new Error('inesperada: ' + nome)
}
beforeEach(() => {
  chamadas = []
  can = () => true
  itemDoServidor = { antes: null, depois: null, contexto: {} }
  listar = ({ p_pagina: p }) => ({ itens: p === 1 ? Array.from({ length: 10 }, (_, i) => evento(20 - i)) : [evento(5), evento(4)], total: 12 })
  ficha = (n) => ({ decisao: gravada(n), ficha: fichaDe(n) })
  instalarDom()
  vi.stubGlobal('innerWidth', 1440)
  configurarDesmontagem({ fecharDialogos: fecharTodos, revogar() {} })
})
afterEach(async () => { tela?.dispose?.(); desmontarTudo(); await assentar(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const naPagina2 = async () => {
  await ligar()
  raiz.querySelector('input#au-query').value = 'JO-'
  clicar(raiz.querySelector('button#au-next'))
  await assentar()
}

describe('a ficha de uma decisão', () => {
  it('vem de admin_auditoria_ficha, com a sequência numa leitura só e nenhuma consulta registrada pela tela', async () => {
    await naPagina2()
    chamadas = []
    clicar(linha(0))
    await assentar()
    expect(nomes().sort()).toEqual(['admin_auditoria_decisoes', 'admin_auditoria_ficha', 'admin_auditoria_item'])
    expect(sheet().textContent).toContain('Ficha 1 de 3')
    sheet().querySelector('button#nextrec').click()
    await assentar()
    expect(sheet().textContent).toContain('Ficha 2 de 3')
    expect(nomes().filter((n) => n === 'admin_auditoria_ficha')).toHaveLength(2)
    expect(nomes()).not.toContain('admin_ocorrencia_ficha')
    expect(nomes()).not.toContain('admin_registrar_acesso')
  })
  it('a faixa diz o que foi gravado, e não a situação de hoje nem o texto da lista', async () => {
    await naPagina2()
    clicar(linha(0))
    await assentar()
    const faixa = sheet().querySelector('div.au-decision')
    for (const t of ['Relato aprovado', 'Ana Gravada', 'Motivo gravado 5']) expect(faixa.textContent).toContain(t)
    expect(sheet().textContent).not.toContain('Motivo da lista')
    sheet().querySelector('button#nextrec').click()
    await assentar()
    expect(sheet().querySelector('div.au-refused').textContent).toContain('Relato recusado')
    for (const t of ['Histórico', 'Notas']) { comDado(sheet(), 'pane', t).click(); expect(sheet().querySelector('div.au-refused').textContent).toContain('Motivo gravado 4') }
  })
  it('não oferece decisão, devolução nem outra escrita que o kit não tenha: só acompanhar e a nota', async () => {
    await naPagina2()
    clicar(linha(0))
    await assentar()
    expect(sheet().querySelector('div#review-box')).toBe(null)
    expect(sheet().querySelector('div#devolucao')).toBe(null)
    expect(sheet().querySelector('button.mark')).not.toBe(null)
  })
  it('sem a ficha, a decisão continua à vista e o motivo de faltar é dito', async () => {
    for (const [codigo, texto] of [['sem_protocolo', 'Ficha indisponível para este protocolo.'], ['sem_permissao', 'Você não tem permissão para ver esta ficha.']]) {
      ficha = (n) => ({ decisao: gravada(n), indisponivel: codigo })
      await naPagina2()
      clicar(linha(0))
      await assentar()
      expect(sheet().textContent).toContain(texto)
      expect(sheet().querySelector('div.au-decision').textContent).toContain('Motivo gravado 5')
      expect(comTexto(sheet(), 'button', 'Tentar novamente').hidden).toBe(true) // só o da posição, que não falhou
      sheet().close()
      tela.dispose()
      raiz.remove()
    }
  })
  it('uma possível duplicata abre como ocorrência, sem a faixa da decisão', async () => {
    await naPagina2()
    clicar(linha(0))
    await assentar()
    sheet().querySelector('button.duplicata').click()
    await assentar()
    expect(nomes().at(-1)).toBe('admin_ocorrencia_ficha')
    expect(sheet().querySelector('div.au-decision')).toBe(null)
    expect(sheet().textContent).toContain('Fora do histórico')
  })
})

describe('ao fechar', () => {
  for (const [como, fechar] of [['pelo X', () => sheet().querySelector('button#dismiss').click()], ['por Voltar ao histórico', () => sheet().querySelector('button#back-member').click()], ['por Escape', () => sheet().close()]]) {
    it(`${como}: seleção, página, busca, filtros e foco como estavam, sem reler a lista`, async () => {
      await naPagina2()
      raiz.querySelector('select#au-kind').value = 'recusa'
      const escolhida = linha(1)
      clicar(escolhida)
      await assentar()
      sheet().querySelector('button#prevrec').click()
      await assentar()
      chamadas = []
      fechar()
      await assentar()
      expect(sheet()).toBe(null)
      expect(document.activeElement).toBe(escolhida)
      expect(escolhida.getAttribute('aria-pressed')).toBe('true')
      expect(raiz.textContent).toContain('Página 2 de 2')
      expect(raiz.querySelector('input#au-query').value).toBe('JO-')
      expect(raiz.querySelector('select#au-kind').value).toBe('recusa')
      expect(chamadas).toEqual([])
    })
  }
})

describe('o que a lista diz', () => {
  it('conta excluída: nada liga uma linha à outra', async () => {
    listar = () => ({ total: 2, itens: [1, 2].map((n) => ({ id: n, dia: DIA, criado_em: `${DIA}T15:00:00Z`, acao: 'suspensao', ator: 'u1', ator_nome: 'Ana', objeto_tipo: 'conta', excluida: true, area: 'penalidades' })) })
    await ligar()
    expect(linha(0).textContent).toContain('Ana · Conta excluída')
    expect(linha(1).textContent.replace('1', '')).toBe(linha(0).textContent.replace('1', ''))
    expect(raiz.querySelector('div.au-alvo').textContent).toBe('Conta excluída')
  })
  it('#historico?admin=<id> já chega filtrado por essa pessoa', async () => {
    await ligar({ params: { admin: 'm2' } })
    expect(chamadas.find((c) => c.nome === 'admin_auditoria_listar').args.p_filtros).toEqual({ periodo: 'tudo', ator: 'm2' })
  })
  it('cadastro sem nenhuma atividade ligada: diz onde ela pode estar; com outro filtro, a frase comum', async () => {
    listar = () => ({ itens: [], total: 0 })
    await ligar({ params: { admin: 'm2' } })
    const texto = () => raiz.querySelector('div#au-events').textContent
    expect(texto()).toContain('Nenhuma atividade ligada a este cadastro. Se a pessoa excluiu a conta, o que ela fez pode estar em Toda a equipe, com o nome dela.')
    const tipo = raiz.querySelector('select#au-kind')
    tipo.value = 'recusa'
    tipo.disparar('change', {})
    await assentar()
    expect(texto()).toContain('Nenhuma atividade com esses filtros.')
  })
  it('um campo que o painel não conhece é dito, sem o código', async () => {
    listar = () => ({ itens: [evento(1)], total: 1 })
    itemDoServidor = { antes: { campo_novo: 1, situacao: 'validacao' }, depois: { campo_novo: 2, situacao: 'aberto' }, contexto: {} }
    await ligar()
    const mudancas = raiz.querySelector('div.au-mudancas').textContent
    expect(mudancas).toContain('Situação')
    expect(mudancas).toContain('Há outra mudança registrada que o painel ainda não sabe nomear.')
    expect(mudancas).not.toContain('campo_novo')
  })
})
