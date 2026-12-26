// Tela F · Comunidade (kit: people, wirePeople e directory, dash.js:1373-1420; capturas 16 a 19). Indicadores, diretório,
// contagens, ordem e páginas são do servidor. As contagens dizem o que a pessoa fez, inclusive no que depois foi recusado,
// ocultado ou contestado, e a tela avisa. Enquanto uma lista nova é lida, as linhas da anterior não abrem o perfil. O que a pessoa escolheu aqui continua ao voltar, até a troca de conta.
import { no } from '../../dom.js'
import { criarBloco } from '../bloco.js'
import { abrirDialogo } from '../dialogo.js'
import { ErroPainel } from '../erros.js'
import { SEM_BAIRRO, contagem, numero, rotuloSituacaoConta, somarDias } from '../formato.js'
import { icone } from '../icones.js'
import { botao, carregando, estadoDoErro, linhaInfo, paginaCerta, vazio } from '../pecas.js'
import { registrarCache } from '../sessao.js'
import { avatarDaConta, haQuanto, medalha, nomeNaTela, pilulaDaConta } from './comunidade-pecas.js'
import { nomeDoAutor } from './ficha-linha.js'
import { abrirPerfil } from './perfil.js'

const PAGINA = 10
const ESPERA_BUSCA = 300
const ORDENS = [['recente', 'Atividade recente'], ['participativos', 'Mais participativos'], ['emblemas', 'Mais emblemas'], ['penalidades', 'Mais penalidades']]
const SITUACOES = ['regular', 'em_analise', 'em_observacao', 'suspensa', 'banida']
const CARTOES = [
  ['contas', 'users', 'Contas cadastradas', 'Todas as contas'],
  ['ativos_30d', 'activity', 'Participantes ativos', 'Últimos 30 dias'],
  ['confirmacoes_365d', 'badge-check', 'Confirmações', 'De consertos em 365 dias'],
  ['com_emblemas', 'award', 'Com emblemas', 'Ao menos uma conquista'],
]
const COLUNAS = ['Participante', 'Situação', 'Relatos', 'Consertos', 'Emblemas', 'Última atividade']
const NOTA = 'Relatos, consertos e apoios dos últimos 365 dias, incluindo relatos ocultos, ações em ocorrências recusadas e confirmações anuladas. O filtro de bairro inclui quem relatou na região nesse período. A tabela mostra o bairro da última atividade, de qualquer data. “Com emblemas” não conta as contas banidas.'

const PADRAO = { busca: '', bairro: null, situacao: null, ordem: 'recente' }
const escolhas = registrarCache({ ...PADRAO, clear() { Object.assign(this, PADRAO) } })
// A tela escreve "Conta #abcdef12"; o servidor procura a conta por "#abcdef12".
const buscaDaConta = (t) => t.trim().replace(/^conta\s+(?=#)/i, '')

export function montarComunidade({ raiz, dados, cliente, can, recorte, navegar, avisar, personalizarFiltros, exportarDados }) {
  const controle = new AbortController()
  const sinal = controle.signal
  let pagina = 1
  let espera
  let atual = null // a página à vista: { r, p, f }, com os filtros com que foi pedida
  let bairros = null
  let exportando = false

  // ===== barra de filtros =====
  const campo = no('input')
  campo.id = 'member-query'
  campo.type = 'search'
  campo.maxLength = 100
  campo.placeholder = 'Buscar apelido ou número da conta'
  campo.setAttribute('aria-label', campo.placeholder)
  const buscar = no('label', 'case-search')
  buscar.append(icone('search'), campo)
  const seletor = (id, nome) => { const s = no('select'); s.id = id; s.setAttribute('aria-label', nome); return s }
  const opcao = (v, t) => { const o = no('option', null, t); o.value = v; return o }
  const sBairro = seletor('member-place', 'Bairro de participação')
  const sSituacao = seletor('member-state', 'Situação da conta')
  sSituacao.append(opcao('', 'Todas as situações'), ...SITUACOES.map((s) => opcao(s, rotuloSituacaoConta(s))))
  const limparTudo = botao('clear-report', 'Limpar')
  limparTudo.id = 'member-clear'
  const porBairro = botao('btn', icone('map-pin'), 'Por bairro')
  porBairro.id = 'member-regions'
  const desfazer = personalizarFiltros({ classe: 'in-comunidade', antes: [buscar, sBairro, sSituacao, limparTudo, porBairro], depois: [], semRecorte: true })

  const recomecar = () => { clearTimeout(espera); pagina = 1; return ler() }
  const escolher = (mudanca) => { Object.assign(escolhas, mudanca); pintarEscolhas(); recomecar() }
  campo.addEventListener('input', () => { escolhas.busca = campo.value; bloco.cancelar(); parar(); clearTimeout(espera); espera = setTimeout(recomecar, ESPERA_BUSCA) })
  campo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); escolhas.busca = campo.value; recomecar() } })
  sBairro.addEventListener('change', () => escolher({ bairro: sBairro.value ? Number(sBairro.value) : null }))
  sSituacao.addEventListener('change', () => escolher({ situacao: sSituacao.value || null }))
  const limpar = () => escolher(PADRAO)
  limparTudo.addEventListener('click', limpar)
  porBairro.addEventListener('click', abrirBairros)

  const nomeDoBairro = () => bairros?.find((b) => b.bairro_id === escolhas.bairro)?.bairro ?? null
  function pintarBairros() {
    const comNome = (bairros ?? []).filter((b) => b.bairro_id != null).sort((a, b) => a.bairro.localeCompare(b.bairro, 'pt-BR'))
    // O escolhido antes pode não ter chegado ainda, ou não ter mais relatos no período.
    const falta = escolhas.bairro != null && !comNome.some((b) => b.bairro_id === escolhas.bairro)
    sBairro.replaceChildren(opcao('', 'Todos os bairros'), ...comNome.map((b) => opcao(String(b.bairro_id), b.bairro)), ...(falta ? [opcao(String(escolhas.bairro), 'Bairro selecionado')] : []))
    sBairro.value = escolhas.bairro == null ? '' : String(escolhas.bairro)
  }
  async function lerBairros() {
    const r = await dados.rpc('admin_comunidade_bairros', {}, { sinal })
    if (sinal.aborted) return
    bairros = r
    pintarBairros()
  }

  // ===== moldura =====
  const cartoes = no('section', 'metrics member-stats')
  cartoes.setAttribute('aria-label', 'Indicadores da comunidade')
  const totais = {}
  for (const [chave, desenho, rotulo, detalhe] of CARTOES) {
    const topo = no('span')
    topo.append(icone(desenho), rotulo)
    totais[chave] = no('strong', null, '—')
    const c = no('div', 'metric')
    c.append(topo, totais[chave], no('small', null, detalhe))
    cartoes.append(c)
  }
  const falhaDosCartoes = no('div')
  const abas = no('div', 'case-tabs')
  for (const [ordem, rotulo] of ORDENS) {
    const b = botao('', rotulo)
    b.dataset.ordem = ordem
    b.addEventListener('click', () => escolher({ ordem }))
    abas.append(b)
  }
  const area = no('div')
  area.append(carregando())
  const caixa = no('section', 'box central')
  caixa.id = 'directory'
  caixa.setAttribute('aria-label', 'Diretório de participantes')
  caixa.append(abas, area)
  raiz.replaceChildren(cartoes, falhaDosCartoes, caixa, linhaInfo(NOTA))
  function pintarEscolhas() {
    campo.value = escolhas.busca
    sSituacao.value = escolhas.situacao ?? ''
    pintarBairros()
    for (const b of abas.children) b.setAttribute('aria-pressed', String(b.dataset.ordem === escolhas.ordem))
  }
  pintarEscolhas()

  // ===== leitura =====
  const filtros = () => ({ busca: buscaDaConta(escolhas.busca) || null, bairro: escolhas.bairro, situacao: escolhas.situacao })
  const listar = (p, s) => dados.rpc('admin_comunidade_listar', { p_filtros: filtros(), p_ordem: escolhas.ordem, p_pagina: p }, { sinal: s })
  const resumo = criarBloco({
    alvos: [cartoes],
    sinal,
    pedir: (s) => dados.rpc('admin_comunidade_resumo', {}, { sinal: s }),
    pintar(r) { falhaDosCartoes.replaceChildren(); for (const [k, el] of Object.entries(totais)) el.textContent = numero(r[k]) },
    aoFalhar(e, tentar) {
      for (const el of Object.values(totais)) el.textContent = '—'
      falhaDosCartoes.replaceChildren(estadoDoErro(e, tentar))
    },
  })
  const bloco = criarBloco({
    alvos: [caixa],
    sinal,
    async pedir(s) { const p = pagina; const f = filtros(); return { p, f, r: await listar(p, s) } },
    pintar({ p, f, r }) {
      const paginas = Math.max(1, Math.ceil(r.total / PAGINA))
      // A lista encolheu enquanto a pessoa estava no fim dela.
      if (p > paginas) { pagina = paginas; ler(); return }
      pintar(p, r, f)
    },
    aoFalhar(e, tentar) { atual = null; area.replaceChildren(estadoDoErro(e, tentar)) },
  })

  // Desde já as linhas à vista não respondem. Elas são refeitas quando a lista chega, e aí voltam. O foco fica onde está.
  function parar() {
    caixa.setAttribute('aria-busy', 'true')
    for (const tr of area.querySelectorAll('tr')) for (const b of tr.querySelectorAll('button')) b.setAttribute('aria-disabled', 'true')
  }
  const ler = () => { parar(); return bloco.carregar() }

  // ===== tabela =====
  const comFoco = (el, chave) => { el.dataset.foco = chave; return el }
  const acharFoco = (chave) => [...area.querySelectorAll('button')].find((b) => b.dataset.foco === chave)

  function pintar(p, r, f = filtros()) {
    pagina = p
    atual = { p, r, f }
    const chave = area.contains(document.activeElement) ? document.activeElement.dataset.foco : null
    area.replaceChildren(...(r.itens.length ? [pintarTabela(r), pintarPe(r.total)] : [pintarVazio()]))
    if (caixa.getAttribute('aria-busy') === 'true') parar() // outra leitura ainda está no ar
    if (!chave) return
    const vivo = [acharFoco(chave), acharFoco('anterior'), acharFoco('proxima'), campo].find((b) => b && !b.disabled)
    vivo.focus({ preventScroll: true })
  }
  function pintarTabela(r) {
    const topo = no('tr')
    for (const n of COLUNAS) { const th = no('th', null, n); th.scope = 'col'; topo.append(th) }
    const acao = no('th')
    acao.setAttribute('aria-label', 'Ações')
    topo.append(acao)
    const thead = no('thead')
    thead.append(topo)
    const tbody = no('tbody')
    tbody.append(...r.itens.map((c, i) => linhaDe(c, i, r.agora)))
    const t = no('table', 'cases members')
    t.append(thead, tbody)
    const rolagem = no('div', 'scroll')
    rolagem.append(t)
    return rolagem
  }
  function linhaDe(c, i, agora) {
    const n = (pagina - 1) * PAGINA + i + 1
    const abrir = (e) => { e.stopPropagation?.(); if (caixa.getAttribute('aria-busy') !== 'true') abrirDaLista(c, n) }
    const nome = nomeNaTela(c)
    const texto = no('span', null, nome)
    if (c.apelido) texto.append(no('small', null, nomeDoAutor(c)))
    const principal = comFoco(botao('member-name', avatarDaConta(c), texto), 'abrir-' + c.conta_id)
    const seta = comFoco(botao('', icone('chevron-right')), 'ver-' + c.conta_id)
    seta.setAttribute('aria-label', 'Abrir perfil de ' + nome)
    const medalhas = no('div', 'medals')
    medalhas.append(...(c.top3 ?? []).map((m) => medalha(m)))
    if (!c.emblemas) medalhas.append('—')
    else if (c.emblemas > c.top3.length) medalhas.append('+' + numero(c.emblemas - c.top3.length))
    const u = c.ultima_atividade
    const celulas = [
      [principal],
      [pilulaDaConta(c.situacao), ...(c.penalidades ? [no('small', null, contagem(c.penalidades, 'penalidade', 'penalidades'))] : [])],
      [numero(c.relatos)],
      [numero(c.consertos), no('small', null, contagem(c.apoios, 'apoio', 'apoios'))],
      [medalhas],
      u ? [haQuanto(u.em, agora), no('small', null, u.bairro ?? SEM_BAIRRO)] : ['Sem atividade'],
      [seta],
    ]
    const tr = no('tr')
    tr.dataset.member = c.conta_id
    for (const x of celulas) { const td = no('td'); td.append(...x); tr.append(td) }
    for (const el of [tr, principal, seta]) el.addEventListener('click', abrir)
    return tr
  }
  function pintarPe(total) {
    const paginas = Math.ceil(total / PAGINA)
    const inicio = (pagina - 1) * PAGINA
    const passo = (n, rotulo, chave, desenho) => {
      const b = comFoco(botao('', icone(desenho)), chave)
      b.setAttribute('aria-label', rotulo)
      b.disabled = pagina + n < 1 || pagina + n > paginas
      b.addEventListener('click', () => { pagina = paginaCerta(pagina + n, paginas); ler(); caixa.scrollIntoView({ block: 'start' }) })
      return b
    }
    const ferramentas = no('div', 'tools')
    ferramentas.append(passo(-1, 'Página anterior', 'anterior', 'chevron-left'), `${numero(pagina)} / ${numero(paginas)}`, passo(1, 'Próxima página', 'proxima', 'chevron-right'))
    const pe = no('div', 'row footcase')
    pe.append(no('span', null, `${numero(inicio + 1)}–${numero(Math.min(total, inicio + PAGINA))} de ${contagem(total, 'conta', 'contas')}`), ferramentas)
    return pe
  }
  function pintarVazio() {
    const v = vazio('Nenhuma conta encontrada. ')
    const b = botao('', 'Limpar filtros')
    b.addEventListener('click', () => { campo.focus({ preventScroll: true }); limpar() })
    v.append(b)
    return v
  }

  // ===== por bairro =====
  function abrirBairros() {
    const area = no('div')
    const texto = no('p', null, 'Autores de relatos nos últimos 365 dias, incluindo relatos ocultos e em ocorrências recusadas. Selecione um bairro para ver essas contas.')
    const { fechar, conteudo } = abrirDialogo({ titulo: 'Participação por bairro', corpo: [texto, area], foco: () => porBairro })
    const pintarLista = () => {
      if (!bairros.length) return area.replaceChildren(vazio('Nenhum relato das contas cadastradas nos últimos 365 dias.'))
      const topo = no('tr')
      for (const n of ['Bairro', 'Autores', 'Relatos', 'Média']) { const th = no('th', null, n); th.scope = 'col'; topo.append(th) }
      const thead = no('thead')
      thead.append(topo)
      const tbody = no('tbody')
      for (const b of bairros) {
        const nome = b.bairro_id == null ? SEM_BAIRRO : botao('', b.bairro)
        if (b.bairro_id != null) nome.addEventListener('click', () => { fechar(); escolher({ bairro: b.bairro_id, situacao: null, busca: '' }) })
        const tr = no('tr')
        for (const x of [nome, numero(b.autores), numero(b.relatos), numero(b.media)]) { const td = no('td'); td.append(x); tr.append(td) }
        tbody.append(tr)
      }
      const t = no('table')
      t.append(thead, tbody)
      const rolagem = no('div', 'scroll')
      rolagem.append(t)
      area.replaceChildren(rolagem)
    }
    const abrir = async () => {
      if (bairros) return pintarLista()
      area.replaceChildren(carregando())
      try { await lerBairros() } catch (e) {
        if (sinal.aborted) return
        return area.replaceChildren(estadoDoErro(e, () => { conteudo.querySelector('button').focus({ preventScroll: true }); abrir() }))
      }
      if (!sinal.aborted) pintarLista()
    }
    abrir()
  }

  // ===== perfil =====
  // A conta que está na posição n do diretório, como ele está escolhido. O diretório atrás acompanha a página. Se a posição
  // não existe mais, vale a última.
  async function contaNa(n, s) {
    for (let relida = false; ; relida = true) {
      const p = Math.ceil(n / PAGINA)
      const r = !relida && atual?.p === p ? atual.r : await listar(p, s)
      if (s?.aborted || sinal.aborted) throw new ErroPainel('abortado')
      const item = r.itens[(n - 1) % PAGINA]
      if (item) {
        if (r !== atual?.r) pintar(p, r)
        return { item, n, total: r.total }
      }
      if (!r.total || n <= 1) throw new ErroPainel('nao_encontrado')
      n = Math.min(n - 1, r.total)
    }
  }
  function abrirDaLista(c, n) {
    abrirPerfil(c, {
      n, total: atual.r.total, contaNa, dados, cliente, can, avisar, navegar,
      foco: (item) => acharFoco('abrir-' + item.conta_id), reserva: () => campo,
    })
  }

  const lerTudo = () => { resumo.carregar(); ler(); lerBairros().catch(() => {}) } // sem os bairros, "Por bairro" diz e tenta de novo
  lerTudo()
  return {
    aoDecidir: lerTudo,
    async exportar() {
      // O arquivo diz o nome do bairro: sem os nomes, eles são lidos agora.
      if (escolhas.bairro != null && !bairros) {
        if (exportando) return
        exportando = true
        try { await lerBairros() } catch (e) { if (!sinal.aborted) avisar(e.message); return } finally { exportando = false }
        if (sinal.aborted) return
      }
      const hoje = recorte.hoje()
      const f = filtros()
      exportarDados({ total: atual && JSON.stringify(atual.f) === JSON.stringify(f) ? atual.r.total : null, tipo: 'diretorio', filtros: f, nomeBairro: nomeDoBairro(), recorte: { de: somarDias(hoje, -364), ate: hoje, bairro: f.bairro, situacao: f.situacao } })
    },
    dispose() { clearTimeout(espera); controle.abort(); desfazer() },
  }
}
