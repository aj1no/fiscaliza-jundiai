// Tela C · Central de moderação (kit: moderationCenter, queueTable e wireQueue, dash.js:893-945; capturas 09 a 11).
// Fila, histórico, contagens e páginas são do servidor (admin_fila_listar). A fila mostra todas as pendências, de
// qualquer data; o período vale só para o histórico (decisão do proprietário, 24/12/2026). O que a pessoa escolheu
// aqui continua ao voltar para a tela, como no kit, até a troca de conta.
import { no } from '../../dom.js'
import { criarBloco } from '../bloco.js'
import { arte, etiqueta } from '../detalhe.js'
import { abrirDialogo } from '../dialogo.js'
import { SEM_BAIRRO, contagem, data, diaDe, diasEntre, numero, protocoloTexto, rotuloCategoria } from '../formato.js'
import { icone } from '../icones.js'
import { botao, carregando, estadoDoErro, linhaInfo, paginaCerta } from '../pecas.js'
import { registrarCache } from '../sessao.js'
import { paraServidor } from '../filtros.js'
import { textoDoTrecho } from '../trecho.js'
import { abrirAtividade, botaoDaConta, botaoDoTrecho } from './conta.js'
import { TIPOS_DA_FILA, iconeDaFila, nomeDaConta, nomeDoTipo, rotuloDaRevisao } from './decisao.js'
import { abrirConta } from './ficha-conta.js'
import { abrirFicha } from './ficha.js'
import { quando } from './ficha-linha.js'

const PAGINA = 10
const ESPERA_BUSCA = 300
const ACOES = { aprovacao: 'Aprovado', recusa: 'Recusado', decisao: 'Decisão da equipe', suspensao: 'Conta suspensa', banimento: 'Conta banida' }
const PADRAO = { tipo: null, historico: false, antigas: false, busca: '', observadas: false, doEndereco: false }
const fila = registrarCache({ ...PADRAO, clear() { Object.assign(this, PADRAO) } })
// O perfil abre a tela já no caso dele.
export const prepararFila = (escolha) => Object.assign(fila, PADRAO, { doEndereco: true }, escolha)

// A tela escreve "Conta #abcdef12"; o servidor procura a conta por "#abcdef12".
const buscaDaConta = (t) => t.trim().replace(/^conta\s+(?=#)/i, '')
const rotuloDaDecisao = (x) => x.rotulo ?? ACOES[x.acao] ?? 'Decisão da equipe'
const causaDe = (x) => x.causa_detalhe_rotulo ?? x.causa_rotulo // no histórico, a causa específica vem ao lado da geral
const chaveDe = (x) => (x.id != null ? 'decisao:' + x.id : x.item)

export function montarModeracao({ raiz, dados, cliente, can, recorte, rota, mudar, avisar, aoDecidir, definirBairros, personalizarFiltros, exportarDados }) {
  const controle = new AbortController()
  const sinal = controle.signal
  let pagina = 1
  let espera
  let lida = null // { chave, total }: a última leitura da fila, e a escolha dela
  if (rota.consulta?.fila === 'contas' && !fila.doEndereco) Object.assign(fila, { tipo: 'conta', historico: false, observadas: false })
  fila.doEndereco = true

  // ===== barra de filtros =====
  const campo = no('input')
  campo.id = 'qfind'
  campo.type = 'search'
  campo.maxLength = 100
  campo.placeholder = 'Protocolo, conta ou motivo'
  campo.setAttribute('aria-label', 'Buscar na moderação')
  campo.value = fila.busca
  const buscar = no('label', 'case-search')
  buscar.append(icone('search'), campo)
  const limparTudo = botao('clear-report', 'Limpar')
  limparTudo.addEventListener('click', limpar)
  const desfazer = personalizarFiltros({ classe: 'in-moderacao', antes: [buscar], depois: [limparTudo] })
  // Só os nomes para o seletor. Quem vê a Moderação vê a lista (regra 4 das permissões).
  dados.rpc('admin_mapa_bairros', { p_filtros: {}, p_area: 'lista' }, { sinal })
    .then((l) => { if (!sinal.aborted) definirBairros(l) }).catch(() => {})
  const recomecar = () => { clearTimeout(espera); pagina = 1; return bloco.carregar() }
  campo.addEventListener('input', () => { fila.busca = campo.value; clearTimeout(espera); espera = setTimeout(recomecar, ESPERA_BUSCA) })
  campo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); recomecar() } })
  function limpar() {
    Object.assign(fila, { busca: '', tipo: null, observadas: false })
    campo.value = ''
    recorte.limpar()
    pintarEscolhas()
    mudar({})
  }

  // ===== moldura =====
  const escolher = (mudanca) => { Object.assign(fila, mudanca); pintarEscolhas(); recomecar() }
  const cartoes = no('div', 'qcards')
  const totais = {}
  for (const [tipo, rotulo, desenho] of TIPOS_DA_FILA) {
    const b = botao('qcard')
    const i = no('i')
    i.append(icone(desenho))
    totais[tipo] = no('strong', null, '—')
    b.append(no('span', null, rotulo), totais[tipo], i)
    b.dataset.tipo = tipo
    b.addEventListener('click', () => escolher({ tipo: fila.tipo === tipo ? null : tipo, observadas: false }))
    cartoes.append(b)
  }
  const abas = no('div', 'case-tabs')
  for (const [historico, rotulo, desenho] of [[false, 'Fila de revisão', 'inbox'], [true, 'Histórico de decisões', 'history']]) {
    const b = botao('', icone(desenho), rotulo)
    b.dataset.aba = historico ? 'historico' : 'pendentes'
    b.addEventListener('click', () => escolher({ historico, tipo: null, observadas: false }))
    abas.append(b)
  }
  if (can('penalidades', 'r')) {
    const a = no('a', 'to-penalties')
    a.href = '#penalidades'
    a.append(icone('user-round-x'), 'Penalidades')
    abas.append(a)
  }
  const todas = botao('qreset', icone('layers'), 'Todas as filas')
  todas.addEventListener('click', () => escolher({ tipo: null, observadas: false }))
  const molduraDasAbas = no('div', 'qtop')
  molduraDasAbas.append(abas, todas)
  const area = no('div')
  area.id = 'qresults'
  area.append(carregando())
  const caixa = no('section', 'box central')
  caixa.append(molduraDasAbas, area)
  const NOTA = 'A fila mostra todas as pendências, de qualquer data. O período escolhido vale só para o histórico de decisões. Contas e fraudes usam a data do último alerta; denúncias, a da primeira em aberto; validações, a de registro.'
  const NOTA_OBSERVADAS = 'Contas em observação com todos os sinais já revisados. Não são pendências, por isso não entram nas contagens. A busca, os filtros e o período não valem nesta lista.'
  const nota = linhaInfo(NOTA)
  raiz.replaceChildren(cartoes, caixa, nota)
  function pintarEscolhas() {
    for (const b of cartoes.children) b.setAttribute('aria-pressed', String(b.dataset.tipo === fila.tipo))
    for (const b of abas.querySelectorAll('button')) b.setAttribute('aria-pressed', String((b.dataset.aba === 'historico') === fila.historico))
    nota.children[1].textContent = fila.observadas ? NOTA_OBSERVADAS : NOTA
  }
  pintarEscolhas()

  // ===== leitura =====
  // O que está escolhido na hora do pedido: a ficha aberta continua andando por ele.
  const escolha = () => {
    const { bairro, categoria, de, ate } = paraServidor(recorte.atual())
    return {
      p_filtros: { de, ate, bairro, categoria, busca: buscaDaConta(fila.busca) || null },
      p_aba: fila.historico ? 'historico' : 'pendentes', p_tipo: fila.tipo, p_ordem: fila.antigas ? 'antigas' : 'recentes',
    }
  }
  const listar = (e, p, s) => dados.rpc('admin_fila_listar', { ...e, p_pagina: p }, { sinal: s })
  const observar = (p, s) => dados.rpc('admin_contas_em_observacao', { p_pagina: p }, { sinal: s })
  const bloco = criarBloco({
    alvos: [caixa],
    sinal,
    async pedir(s) {
      const { observadas } = fila
      const e = escolha()
      const [r, obs] = await Promise.all([
        listar(e, observadas ? 1 : pagina, s),
        // Sem o número delas, a fila continua; na própria lista, a falha é dita.
        !observadas && (fila.tipo !== 'conta' || fila.historico) ? null : observar(observadas ? pagina : 1, s).catch((e) => { if (observadas) throw e; return null }),
      ])
      lida = { chave: JSON.stringify(e), total: r.total }
      return { r, obs, observadas }
    },
    pintar,
    aoFalhar(e, tentar) {
      lida = null
      for (const t of Object.values(totais)) t.textContent = '—'
      area.replaceChildren(estadoDoErro(e, tentar))
    },
  })

  // ===== tabela =====
  const comFoco = (el, chave) => { el.dataset.foco = chave; return el }
  const acharFoco = (chave) => [...area.querySelectorAll('button')].find((b) => b.dataset.foco === chave)

  function pintar({ r, obs, observadas }) {
    const lista = observadas ? obs : r
    const paginas = Math.max(1, Math.ceil(lista.total / PAGINA))
    // Uma decisão encolheu a fila enquanto a pessoa estava no fim dela.
    if (pagina > paginas) { pagina = paginas; bloco.carregar(); return }
    for (const [t, el] of Object.entries(totais)) el.textContent = numero(r.contagens[t])
    const chave = area.contains(document.activeElement) ? document.activeElement.dataset.foco : null
    const linhas = lista.itens.map(observadas ? linhaObservada : fila.historico ? linhaDoHistorico : linhaDaFila)
    area.replaceChildren(pintarContagem(lista, obs, observadas), ...(linhas.length ? [pintarTabela(linhas, observadas), pintarPe(lista.total, paginas)] : [pintarVazio(observadas)]))
    if (!chave) return
    const vivo = [acharFoco(chave), acharFoco('anterior'), acharFoco('proxima'), acharFoco('observadas'), acharFoco('ordem')].find((b) => b && !b.disabled)
    vivo?.focus({ preventScroll: true })
  }

  function pintarContagem(lista, obs, observadas) {
    const linha = no('div', 'row qcount')
    const nome = observadas ? 'Em observação sem pendência' : fila.tipo ? nomeDoTipo(fila.tipo) : fila.historico ? 'Decisões' : 'Pendências'
    const acoes = no('div', 'qacoes')
    if (fila.tipo === 'conta' && !fila.historico && (observadas || obs?.total !== 0)) {
      // As contas em observação já revisadas não são pendências: ficam a um clique, dentro de "Contas suspeitas".
      const b = comFoco(observadas ? botao('', icone('arrow-left'), 'Voltar às pendências') : botao('', icone('eye'), 'Em observação sem pendência' + (obs ? ' · ' + numero(obs.total) : '')), 'observadas')
      b.addEventListener('click', () => escolher({ observadas: !observadas }))
      acoes.append(b)
    }
    if (!observadas) {
      const ordem = comFoco(botao('', icone('arrow-up-down'), fila.antigas ? 'Mais antigas' : 'Mais recentes'), 'ordem')
      ordem.id = 'qsort'
      ordem.addEventListener('click', () => escolher({ antigas: !fila.antigas }))
      acoes.append(ordem)
    }
    linha.append(no('span', null, `${nome} · ${numero(lista.total)}`), acoes)
    return linha
  }

  function pintarTabela(linhas, observadas) {
    const topo = no('tr')
    const nomes = observadas ? ['Conta', 'Motivo da revisão', 'Última revisão', 'Em observação desde'] : ['Ocorrência', 'Motivo da revisão', fila.historico ? 'Decisão' : 'Situação', fila.historico ? 'Decidido em' : 'Registro']
    for (const n of nomes) { const th = no('th', null, n); th.scope = 'col'; topo.append(th) }
    const acao = no('th')
    acao.setAttribute('aria-label', 'Ações')
    topo.append(acao)
    const thead = no('thead')
    thead.append(topo)
    const tbody = no('tbody')
    tbody.append(...linhas)
    const t = no('table', 'cases qtable')
    t.append(thead, tbody)
    const rolagem = no('div', 'scroll')
    rolagem.append(t)
    return rolagem
  }

  // celulas: cada uma é [nó ou texto, …]. extras: o que vem antes do botão da ação. A linha toda abre, como na lista.
  function linhaDe(chave, principal, celulas, acao, abrir, extras = []) {
    const tr = no('tr')
    tr.dataset.review = chave
    const clicar = (e) => { e.stopPropagation?.(); abrir() }
    tr.addEventListener('click', clicar)
    comFoco(principal, 'abrir-' + chave).addEventListener('click', clicar)
    const b = comFoco(botao('btn', acao, icone('arrow-up-right')), 'acao-' + chave)
    b.setAttribute('aria-label', `${acao}: ${principal.dataset.nome}`)
    b.addEventListener('click', clicar)
    for (const c of [[principal], ...celulas, [...extras, b]]) { const td = no('td'); td.append(...c); tr.append(td) }
    return tr
  }
  function botaoPrincipal(figura, titulo, detalhe) {
    const texto = no('span', null, titulo)
    texto.append(no('small', null, detalhe))
    const b = botao('opencase', figura, texto)
    b.dataset.nome = `${titulo}, ${detalhe}`
    return b
  }
  const figuraDaConta = () => { const s = no('span', 'act-icon'); s.append(icone('user-round')); return s }
  const principalDe = (x) => (x.problema
    ? botaoPrincipal(arte(x.problema.categoria), rotuloCategoria(x.problema.categoria), `${protocoloTexto(x.problema.protocolo)} · ${x.problema.bairro ?? SEM_BAIRRO}`)
    : botaoPrincipal(figuraDaConta(), x.conta ? nomeDaConta(x.conta) : nomeDoTipo(x.tipo), x.conta?.apelido ?? 'Sem ocorrência ligada'))
  function motivoDe(x, rodape) {
    const s = no('span', 'qtag q' + Math.max(0, TIPOS_DA_FILA.findIndex(([t]) => t === x.tipo)))
    s.append(icone(iconeDaFila(x)), causaDe(x) ?? nomeDoTipo(x.tipo))
    const quem = no('small', null, x.conta ? '' : nomeDoTipo(x.tipo))
    if (x.conta) quem.append(x.conta.excluida ? nomeDaConta(x.conta) : comFoco(botaoDaConta(x.conta, () => verAtividade(x, 'conta-', rodape)), 'conta-' + chaveDe(x)))
    const { deslocamento: t } = x
    return [s, quem, ...(t ? [no('small', null, textoDoTrecho(t))] : []), ...(t?.tambem.length ? [no('small', null, 'Também · ' + t.tambem.join(', '))] : [])]
  }
  const trechoDe = (x, rodape) => (x.deslocamento ? [comFoco(botaoDoTrecho(x.conta, () => verAtividade(x, 'trecho-', rodape, true)), 'trecho-' + chaveDe(x))] : [])
  // A atividade da conta, por cima da tela. rodape: { rotulo, agir }, o que o botão da linha faz.
  function verAtividade(x, foco, rodape, direto = false) {
    const t = x.deslocamento
    const dia = t?.dia ?? (x.data_fila ? diaDe(x.data_fila) : null)
    abrirAtividade(x.conta, {
      dados, direto, principal: rodape, foco: () => acharFoco(foco + chaveDe(x)), reserva: deVolta('').reserva,
      alerta: causaDe(x) ? { rotulo: causaDe(x), dia, evidencia: t ? textoDoTrecho(t) : null } : null,
      trecho: t ? { de_evento: t.de_evento, ate_evento: t.ate_evento } : null,
    })
  }
  function diaComHa(t) {
    const n = diasEntre(diaDe(t), recorte.hoje())
    return [data(t), no('small', null, n <= 0 ? 'Hoje' : n === 1 ? 'Ontem' : `Há ${numero(n)} dias`)]
  }

  function linhaDaFila(x, i) {
    const analisar = () => abrir(x, i)
    const rodape = { rotulo: 'Analisar conta', agir: analisar }
    return linhaDe(chaveDe(x), principalDe(x), [motivoDe(x, rodape), [x.problema ? etiqueta(x.problema.situacao) : '—'], diaComHa(x.data_fila)], 'Analisar', analisar, trechoDe(x, rodape))
  }
  function linhaDoHistorico(x, i) {
    const ver = () => abrir(x, i)
    return linhaDe(chaveDe(x), principalDe(x), [motivoDe(x, { rotulo: 'Ver decisão', agir: ver }), [rotuloDaDecisao(x)], [data(x.criado_em), no('small', null, x.ator_nome ?? 'Sistema')]], 'Ver histórico', ver)
  }
  function linhaObservada(x) {
    const u = x.ultima_revisao
    const analisar = () => abrirDaConta(x)
    return linhaDe(x.item, principalDe({ conta: x }), [
      motivoDe({ item: x.item, tipo: 'conta', causa: x.causa, causa_rotulo: x.causa_rotulo, conta: { conta_id: x.conta_id, apelido: x.apelido } }, { rotulo: 'Analisar conta', agir: analisar }),
      u ? [rotuloDaRevisao(u), no('small', null, data(u.criado_em))] : ['—'],
      x.observacao_desde ? diaComHa(x.observacao_desde) : ['—'],
    ], 'Analisar', analisar)
  }

  function pintarPe(total, paginas) {
    const inicio = (pagina - 1) * PAGINA
    const passo = (n, rotulo, chave, desenho) => {
      const b = comFoco(botao('', icone(desenho)), chave)
      b.setAttribute('aria-label', rotulo)
      b.disabled = pagina + n < 1 || pagina + n > paginas
      b.addEventListener('click', () => { pagina = paginaCerta(pagina + n, paginas); bloco.carregar(); caixa.scrollIntoView({ block: 'start' }) })
      return b
    }
    const ferramentas = no('div', 'tools')
    ferramentas.append(passo(-1, 'Página anterior', 'anterior', 'chevron-left'), `${numero(pagina)} / ${numero(paginas)}`, passo(1, 'Próxima página', 'proxima', 'chevron-right'))
    const pe = no('div', 'row footcase')
    pe.append(no('span', null, `${numero(inicio + 1)}–${numero(Math.min(total, inicio + PAGINA))} de ${numero(total)}`), ferramentas)
    return pe
  }
  function pintarVazio(observadas) {
    if (observadas) return no('div', 'empty', 'Nenhuma conta em observação fora da fila.')
    const v = no('div', 'empty', (fila.historico ? 'Nenhuma decisão encontrada neste período.' : 'Nenhuma pendência neste recorte.') + ' ')
    const b = botao('', 'Limpar filtros')
    b.addEventListener('click', limpar)
    v.append(b)
    return v
  }

  // ===== abrir =====
  const deVolta = (chave) => ({ foco: () => acharFoco('acao-' + chave), reserva: () => acharFoco('ordem') ?? acharFoco('observadas') ?? campo })
  function abrir(x, i) {
    if (x.problema) return abrirOcorrencia(x, (pagina - 1) * PAGINA + i + 1)
    if (!fila.historico && x.conta) return abrirDaConta({ item: x.item, ...x.conta })
    abrirDecisao(x)
  }
  function abrirDaConta(x) {
    abrirConta({ item: x.item, conta_id: x.conta_id, apelido: x.apelido }, { dados, can, avisar, aoDecidir, ...deVolta(x.item) })
  }
  // A decisão sobre uma conta não tem ficha: o que a auditoria guardou, sem nada que aponte para uma conta excluída.
  function abrirDecisao(x) {
    const observacao = (v) => (v?.em_observacao == null ? null : v.em_observacao ? 'Em observação' : 'Sem observação')
    const linhas = [
      ['Conta', x.conta ? nomeDaConta(x.conta) + (x.conta.apelido ? ' · ' + x.conta.apelido : '') : '—'], ['Motivo da revisão', causaDe(x)],
      ['Antes', observacao(x.antes)], ['Depois', observacao(x.depois)],
      ['Problemas que mudaram', x.depois?.problemas_mudaram == null ? null : numero(x.depois.problemas_mudaram)],
      ['Decidido por', x.ator_nome ?? 'Sistema'], ['Quando', quando(x.criado_em)],
    ]
    const corpo = linhas.filter(([, v]) => v).map(([k, v]) => { const l = no('div', 'row detail'); l.append(no('span', null, k), no('b', null, v)); return l })
    corpo.push(no('p', 'motivo-da-decisao', x.motivo ? 'Motivo: ' + x.motivo : 'Sem motivo registrado.'))
    abrirDialogo({ titulo: rotuloDaDecisao(x), corpo })
  }

  // Anterior e Próxima andam pela fila como ela estava escolhida ao abrir. Item sem ocorrência não tem ficha: é pulado.
  function abrirOcorrencia(x, posicaoInicial) {
    const e = escolha()
    const itemDe = (y, n) => ({ id: y.problema.problema_id, protocolo: y.problema.protocolo, chave: chaveDe(y), n })
    let ultima = posicaoInicial
    async function lugar(item, s) {
      const paginas = new Map()
      const ler = async (p) => { if (!paginas.has(p)) paginas.set(p, await listar(e, p, s)); return paginas.get(p) }
      const daPosicao = async (n) => (await ler(Math.ceil(n / PAGINA))).itens[(n - 1) % PAGINA]
      const { total } = await ler(1)
      const aPartirDe = async (n, passo) => {
        for (; n >= 1 && n <= total; n += passo) { const y = await daPosicao(n); if (!y) return null; if (y.problema) return itemDe(y, n) }
        return null
      }
      // Decisões e alertas novos deslocam a fila: procura na página onde estava e nas vizinhas.
      const perto = Math.ceil((item.n ?? ultima) / PAGINA)
      let n = null
      for (const p of item.chave ? [perto, perto - 1, perto + 1] : []) {
        if (p < 1 || (p - 1) * PAGINA >= total) continue
        const i = (await ler(p)).itens.findIndex((y) => chaveDe(y) === item.chave)
        if (i >= 0) { n = (p - 1) * PAGINA + i + 1; break }
      }
      if (n == null) {
        // Saiu da fila (foi decidida): Próxima é quem está agora no lugar dela.
        const aqui = Math.min(item.n ?? ultima, total + 1)
        return { anterior: await aPartirDe(aqui - 1, -1), proxima: await aPartirDe(aqui, 1), fora: true, rotulo: fila.historico ? 'Fora do filtro' : 'Fora da fila' }
      }
      ultima = n
      return { anterior: await aPartirDe(n - 1, -1), proxima: await aPartirDe(n + 1, 1), posicao: n, fora: false, rotulo: `${numero(n)} de ${numero(total)}` }
    }
    abrirFicha(itemDe(x, posicaoInicial), {
      modo: 'moderacao', abaInicial: fila.historico ? 'Histórico' : 'Resumo', dados, cliente, can, avisar, aoDecidir,
      foco: (item) => acharFoco('acao-' + item.chave),
      reserva: deVolta('').reserva,
      sequencia: {
        lugar,
        aoMostrar(_item, l) {
          const p = l.posicao ? Math.ceil(l.posicao / PAGINA) : pagina
          if (p !== pagina && !sinal.aborted) { pagina = p; bloco.carregar() }
        },
      },
    })
  }

  bloco.carregar()
  return {
    aoMudarRecorte: recomecar,
    aoDecidir: () => bloco.carregar(),
    // O que está escolhido, em todas as páginas. O kit não tem a lista das observadas, e o servidor não faz o arquivo dela.
    exportar() {
      if (fila.observadas) return avisar('Esta lista não tem exportação. Volte às pendências para exportar.')
      const e = escolha()
      const { de, ate, ...f } = e.p_filtros
      const periodo = fila.historico ? { de, ate } : null
      exportarDados({
        tipo: 'fila', recorte: periodo, total: lida?.chave === JSON.stringify(e) ? lida.total : null,
        filtros: { ...periodo, ...f, aba: e.p_aba, tipo: e.p_tipo, ordem: e.p_ordem },
      })
    },
    dispose() { clearTimeout(espera); controle.abort(); desfazer() },
  }
}
