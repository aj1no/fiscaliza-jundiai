// Tela E · Penalidades de contas (kit: showPenalties, wirePenalties e penaltyDialog, dash.js:1238-1325; capturas 14
// e 15). Lista, contagens e páginas são do servidor (admin_penalidades_listar). A cada 60 s a lista é relida, sem
// mexer no foco nem no que a pessoa digita. O detalhe registra uma consulta por chamada: é pedido uma vez por
// abertura, nunca pela atualização automática.
import { no } from '../../dom.js'
import { criarBloco, criarConsulta } from '../bloco.js'
import { abrirDialogo, dialogosAbertos } from '../dialogo.js'
import { contagem, numero } from '../formato.js'
import { criarGesto } from '../gesto.js'
import { icone } from '../icones.js'
import { botao, carregando, estadoDoErro, linhaInfo, paginaCerta } from '../pecas.js'
import { escolhaDasPenalidades as escolha, momento, noAr, proporcao, restante } from '../penalidade.js'
import { registrarCache, sinalGlobal } from '../sessao.js'
import { LIMITE_MOTIVO, nomeDaConta } from './decisao.js'
import { dizerAVista } from './ficha-aberta.js'

const PAGINA = 10
const ESPERA_BUSCA = 300
const ATUALIZAR = 60000
const ABAS = [['ativas', 'Todas as ativas'], ['suspensas', 'Suspensas'], ['banidas', 'Banidas'], ['encerradas', 'Encerradas']]
const ABAS_DOS_CARTOES = { expiram_24h: 'Expiram em 24 h', revertidas: 'Revertidas' } // só enquanto escolhidas
const CARTOES = [['suspensas', 'Suspensas', 'circle-pause'], ['banidas', 'Banidas', 'ban'], ['expiram_24h', 'Expiram em 24 horas', 'clock-3'], ['revertidas', 'Revertidas', 'undo-2']]
const ORDENS = [['recentes', 'Mais recentes'], ['vencimento', 'Vencimento mais próximo']]
const NOTA = 'Todos os períodos. As decisões e reversões ficam no histórico administrativo.'
const OUTRA_PESSOA = 'Esta penalidade é da sua própria conta. Outra pessoa da equipe precisa revertê-la.'
const INCERTOS = new Set(['rede', 'desconhecido'])
const ENCERRAMENTOS = { revertida: 'Revertida', substituida: 'Substituída por banimento' }
const buscaDaConta = (t) => t.trim().replace(/^conta\s+(?=#)/i, '')

// O que a pessoa escreveu para reverter, por penalidade: { motivo, intencao, enviando, falha, parada }. Repetir o que
// falhou leva a mesma operação, ainda que o diálogo tenha sido fechado. Some na troca de conta.
const reversoes = registrarCache(new Map())

export function montarPenalidades({ raiz, dados, can, avisar, aoDecidir, personalizarFiltros, exportarDados }) {
  const controle = new AbortController()
  const sinal = controle.signal
  const altera = can('penalidades', 'w')
  let pagina = 1
  let resposta = null // { itens, total, contagens, agora } à vista
  let agora = null
  let pedida = null // os filtros do último pedido, e os da resposta à vista
  let lida = null
  let sozinha = false // o pedido em curso é a atualização automática
  let espera
  let aberto = null // { id, repintar, fechar }: o diálogo de uma penalidade. repintar(): o formulário mostrou como está?

  // ===== barra =====
  const campo = no('input')
  Object.assign(campo, { id: 'pen-search', type: 'search', maxLength: 100, placeholder: 'Buscar conta ou motivo', value: escolha.busca })
  campo.setAttribute('aria-label', 'Buscar conta ou motivo')
  const buscar = no('label', 'case-search')
  buscar.append(icone('search'), campo)
  const ordem = no('select')
  ordem.id = 'pen-order'
  ordem.setAttribute('aria-label', 'Ordenar penalidades')
  for (const [v, t] of ORDENS) { const o = no('option', null, t); o.value = v; ordem.append(o) }
  ordem.value = escolha.ordem
  const moderacao = no('a', 'btn')
  moderacao.href = '#moderacao'
  moderacao.append(icone('shield-check'), 'Moderação')
  const desfazer = personalizarFiltros({ classe: 'in-penalidades', antes: [buscar, ordem, ...(can('moderacao', 'r') ? [moderacao] : [])], depois: [], semRecorte: true })
  campo.addEventListener('input', () => { escolha.busca = campo.value; clearTimeout(espera); espera = setTimeout(recomecar, ESPERA_BUSCA) })
  campo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); recomecar() } })
  ordem.addEventListener('change', () => { escolha.ordem = ordem.value; recomecar() })

  // ===== moldura =====
  const comFoco = (el, chave) => { el.dataset.foco = chave; return el }
  const acharFoco = (chave) => [...raiz.querySelectorAll('button')].find((b) => b.dataset.foco === chave)
  const cartoes = no('div', 'metrics pen-metrics')
  const totais = {}
  for (const [aba, rotulo, desenho] of CARTOES) {
    const s = no('span')
    s.append(icone(desenho), rotulo)
    totais[aba] = no('strong', null, '—')
    const b = botao('metric', s, totais[aba])
    b.addEventListener('click', () => trocarAba(aba))
    cartoes.append(b)
  }
  const abas = no('div', 'case-tabs')
  const area = no('div')
  area.append(carregando())
  const caixa = no('section', 'box central')
  caixa.append(abas, area)
  const nota = linhaInfo(NOTA)
  nota.setAttribute('role', 'status')
  raiz.replaceChildren(cartoes, caixa, nota)

  // Como no kit, um cartão ou uma aba mostra tudo o que há nela: a busca sai.
  function trocarAba(aba) {
    Object.assign(escolha, { aba, busca: '' })
    campo.value = ''
    pintarAbas()
    recomecar()
  }
  function pintarAbas() {
    const chave = abas.contains(document.activeElement) ? document.activeElement.dataset.foco : null
    const doCartao = ABAS_DOS_CARTOES[escolha.aba]
    abas.replaceChildren(...[...ABAS, ...(doCartao ? [[escolha.aba, doCartao]] : [])].map(([aba, rotulo]) => {
      const b = comFoco(botao('', rotulo + ' ', no('b', null, resposta ? numero(resposta.contagens[aba]) : '—')), 'aba-' + aba)
      b.dataset.aba = aba
      b.setAttribute('aria-pressed', String(aba === escolha.aba))
      b.addEventListener('click', () => trocarAba(aba))
      return b
    }))
    if (chave) (acharFoco(chave) ?? acharFoco('aba-' + escolha.aba))?.focus({ preventScroll: true })
  }
  pintarAbas()

  // ===== leitura =====
  const filtros = () => ({ aba: escolha.aba, ordem: escolha.ordem, busca: buscaDaConta(escolha.busca) || null })
  const bloco = criarBloco({
    alvos: [caixa],
    sinal,
    pedir(s) {
      const p_filtros = filtros()
      pedida = JSON.stringify(p_filtros)
      return dados.rpc('admin_penalidades_listar', { p_filtros, p_pagina: pagina }, { sinal: s })
    },
    pintar(r) {
      const paginas = Math.max(1, Math.ceil(r.total / PAGINA))
      if (pagina > paginas) { pagina = paginas; bloco.carregar(); return }
      resposta = r
      lida = pedida
      agora = noAr(r.agora)
      dizerNota(NOTA)
      pintar()
    },
    aoFalhar(e) {
      if (sozinha) {
        dizerNota(`Não foi possível atualizar. Esta é a lista de ${momento(resposta.agora)}.`)
        return pintar()
      }
      resposta = null
      for (const t of Object.values(totais)) t.textContent = '—'
      pintarAbas()
      area.replaceChildren(estadoDoErro(e, carregar))
    },
  })
  function dizerNota(t) { if (nota.children[1].textContent !== t) nota.children[1].textContent = t }
  function carregar() { sozinha = false; return bloco.carregar() }
  function recomecar() { clearTimeout(espera); pagina = 1; return carregar() }
  const relogio = setInterval(() => {
    if (dialogosAbertos() || !resposta || caixa.getAttribute('aria-busy') === 'true') return
    sozinha = true
    bloco.carregar()
  }, ATUALIZAR)

  // ===== tabela =====
  function pintar() {
    const { itens, total, contagens } = resposta
    const chave = area.contains(document.activeElement) ? document.activeElement.dataset.foco : null
    for (const [aba, el] of Object.entries(totais)) el.textContent = numero(contagens[aba])
    pintarAbas()
    area.replaceChildren(...(itens.length ? [pintarTabela(itens), pintarPe(total)] : [pintarVazio()]))
    if (!chave) return
    const vivo = [chave, 'anterior', 'proxima', 'aba-' + escolha.aba].map(acharFoco).find((b) => b && !b.disabled)
    vivo?.focus({ preventScroll: true })
  }
  function pintarTabela(itens) {
    const topo = no('tr')
    const encerradas = escolha.aba === 'encerradas' || escolha.aba === 'revertidas'
    for (const n of ['Conta e aplicação', 'Penalidade', 'Motivo da decisão', encerradas ? 'Encerramento' : 'Tempo restante']) { const th = no('th', null, n); th.scope = 'col'; topo.append(th) }
    const acao = no('th')
    acao.setAttribute('aria-label', 'Ações')
    topo.append(acao)
    const thead = no('thead')
    thead.append(topo)
    const tbody = no('tbody')
    tbody.append(...itens.map(linhaDe))
    const t = no('table', 'cases qtable penalties')
    t.append(thead, tbody)
    const rolagem = no('div', 'scroll')
    rolagem.append(t)
    return rolagem
  }
  function linhaDe(p) {
    const ativa = p.situacao === 'ativa'
    const nome = nomeDaConta(p.conta)
    const conta = comFoco(botao('pen-account', icone('user-round'), nome), 'conta-' + p.penalidade_id)
    conta.addEventListener('click', () => abrir(p, false, 'conta-'))
    const reverte = ativa && altera
    const agir = comFoco(botao('btn', icone(reverte ? 'undo-2' : 'history'), reverte ? 'Reverter' : 'Histórico'), 'acao-' + p.penalidade_id)
    agir.setAttribute('aria-label', `${reverte ? 'Reverter' : 'Histórico'}: ${nome}`)
    agir.addEventListener('click', () => abrir(p, reverte, 'acao-'))
    const suspensao = p.tipo === 'suspensao'
    const tempo = [no('b', null, !ativa ? ENCERRAMENTOS[p.encerrada_motivo] ?? 'Expirada' : suspensao ? restante(Date.parse(p.termina_em) - agora()) : 'Permanente'),
      no('small', null, !ativa ? momento(p.encerrada_em) : suspensao ? momento(p.termina_em) : 'Sem vencimento')]
    if (ativa && suspensao) {
      const barra = no('progress')
      barra.max = 1
      barra.value = proporcao(p, agora())
      barra.setAttribute('aria-label', 'Proporção restante')
      tempo.push(barra)
    }
    const tr = no('tr')
    const celulas = [
      [conta, no('small', null, momento(p.inicio))],
      [no('span', 'pill ' + (suspensao ? 's1' : 's3'), suspensao ? 'Suspensão' : 'Banimento'), no('small', null, suspensao ? contagem(p.dias, 'dia', 'dias') : 'Definitivo')],
      [p.motivo], tempo, [agir],
    ]
    celulas.forEach((c, i) => { const td = no('td', i === 2 ? 'reason' : null); td.append(...c); tr.append(td) })
    return tr
  }
  function pintarPe(total) {
    const paginas = Math.max(1, Math.ceil(total / PAGINA))
    const passo = (n, rotulo, chave, desenho) => {
      const b = comFoco(botao('', icone(desenho)), chave)
      b.setAttribute('aria-label', rotulo)
      b.disabled = pagina + n < 1 || pagina + n > paginas
      b.addEventListener('click', () => { pagina = paginaCerta(pagina + n, paginas); carregar() })
      return b
    }
    const ferramentas = no('div', 'tools')
    ferramentas.append(passo(-1, 'Página anterior', 'anterior', 'chevron-left'), `${numero(pagina)} / ${numero(paginas)}`, passo(1, 'Próxima página', 'proxima', 'chevron-right'))
    const pe = no('div', 'row footcase')
    pe.append(no('span', null, contagem(total, 'registro', 'registros')), ferramentas)
    return pe
  }
  function pintarVazio() {
    const v = no('div', 'empty', 'Nenhuma penalidade neste filtro. ')
    const b = botao('', 'Ver ativas')
    b.addEventListener('click', () => trocarAba('ativas'))
    v.append(b)
    return v
  }

  // ===== detalhe e reversão =====
  function abrir(p, revertendo, veioDe) {
    const id = p.penalidade_id
    const nome = nomeDaConta(p.conta)
    const fim = new AbortController()
    const ler = criarConsulta(AbortSignal.any([sinal, fim.signal]))
    const corpo = no('div')
    let d = null
    const { conteudo, fechar } = abrirDialogo({
      titulo: revertendo ? tituloDaReversao(p) : 'Histórico da penalidade', corpo: [corpo],
      foco: () => acharFoco(veioDe + id), reserva: () => acharFoco('aba-' + escolha.aba),
      aoFechar() { fim.abort(); if (aberto === eu) aberto = null },
    })
    const eu = aberto = { id, fechar, repintar: () => false }
    const titulo = conteudo.querySelector('h2')
    buscarDetalhe()

    async function buscarDetalhe() {
      corpo.replaceChildren(carregando())
      let r
      try { r = await ler((s) => dados.rpc('admin_penalidade_detalhe', { p_penalidade: id }, { sinal: s })) } catch (e) {
        return corpo.replaceChildren(estadoDoErro(e, buscarDetalhe))
      }
      if (r.velha) return
      d = r.dados
      pintarDetalhe(revertendo)
    }
    function pintarDetalhe(reverter) {
      const ativa = d.situacao === 'ativa'
      if (!ativa) reversoes.delete(id)
      const formulario = reverter && ativa && d.pode_reverter
      titulo.textContent = formulario ? tituloDaReversao(d) : 'Histórico da penalidade'
      const suspensao = d.tipo === 'suspensao'
      const aplicou = d.historico.find((h) => h.acao === d.tipo)?.ator_nome ?? d.aplicada_por_nome ?? 'Autor não identificado'
      const partes = [registro(`${nome} · ${suspensao ? 'Suspensão' : 'Banimento definitivo'}`, `${aplicou} · ${momento(d.inicio)}`, d.motivo, suspensao && `Término previsto em ${momento(d.termina_em)}`)]
      if (d.situacao === 'revertida') {
        const quem = d.historico.find((h) => h.acao === 'reversao')?.ator_nome ?? d.revertida_por_nome ?? 'Autor não identificado'
        partes.push(registro('Decisão revertida', `${quem} · ${momento(d.revertida_em)}`, d.motivo_reversao))
      } else if (!ativa) {
        partes.push(no('p', null, d.encerrada_motivo === 'substituida' ? `Suspensão substituída por um banimento em ${momento(d.encerrada_em)}.` : `Suspensão encerrada em ${momento(d.encerrada_em)}.`))
      }
      let focar = null
      if (formulario) {
        const f = formularioDaReversao(d, nome)
        eu.repintar = () => { f.pintar(); return true }
        partes.push(f.form)
        focar = f.campo
      } else if (ativa && altera && d.pode_reverter) {
        const b = botao('primary', 'Reverter ' + (suspensao ? 'suspensão' : 'banimento'))
        b.id = 'revoke-now'
        b.addEventListener('click', () => pintarDetalhe(true))
        partes.push(b)
      } else if (ativa && altera) partes.push(no('p', null, OUTRA_PESSOA))
      corpo.replaceChildren(...partes)
      focar?.focus()
    }

    function formularioDaReversao(d, nome) {
      if (!reversoes.has(id)) reversoes.set(id, { motivo: '', intencao: dados.intencao(), enviando: false, falha: '', parada: false })
      const r = reversoes.get(id)
      if (!r.enviando) r.parada = false // a falha fica até a pessoa escrever, repetir ou cancelar
      const form = no('form')
      form.id = 'revoke-form'
      const campo = no('textarea')
      Object.assign(campo, { required: true, rows: 3, maxLength: LIMITE_MOTIVO, placeholder: 'Explique o que mudou após a revisão…', value: r.motivo })
      const rotulo = no('label', null, 'Motivo da reversão')
      rotulo.append(campo)
      const falha = no('p', 'exp-erro')
      falha.setAttribute('role', 'alert')
      const cancelar = botao('btn', 'Cancelar')
      cancelar.addEventListener('click', () => { reversoes.delete(id); fechar() })
      const confirmar = no('button', 'primary', 'Confirmar reversão')
      confirmar.type = 'submit'
      const pe = no('div', 'row')
      pe.append(cancelar, confirmar)
      form.append(no('p', null, efeitoDaReversao(d)), rotulo, falha, pe)
      const gesto = criarGesto(form)
      confirmar.addEventListener('click', (e) => { if (!gesto.vale(e)) e.preventDefault() })
      const pintar = () => {
        falha.textContent = r.falha
        campo.readOnly = r.enviando
        cancelar.disabled = r.enviando
        confirmar.disabled = r.enviando || r.parada || !campo.value.trim()
        if (r.enviando) form.setAttribute('aria-busy', 'true')
        else form.removeAttribute('aria-busy')
      }
      campo.addEventListener('input', () => { r.motivo = campo.value; if (!r.parada) r.falha = ''; pintar() })
      form.addEventListener('submit', (e) => {
        e.preventDefault()
        const motivo = campo.value.trim()
        if (r.enviando || r.parada || !motivo) return
        reverter(r, { p_penalidade: id, p_motivo: motivo, p_versao: d.versao }, nome)
      })
      pintar()
      return { form, campo, pintar }
    }
  }

  // A resposta pode chegar com o diálogo fechado ou reaberto.
  async function reverter(r, args, nome) {
    const id = args.p_penalidade
    const daConta = sinalGlobal()
    const meu = () => (aberto?.id === id ? aberto : null)
    Object.assign(r, { enviando: true, falha: '' })
    meu()?.repintar()
    let res
    try {
      res = await dados.rpc('admin_penalidade_reverter', args, { escrita: true, operacao: r.intencao.operacao(JSON.stringify(args)) })
    } catch (e) {
      if (daConta.aborted || e.codigo === 'abortado') return
      const incerta = INCERTOS.has(e.codigo)
      const texto = e.codigo === 'estado_mudou' ? 'As ocorrências desta conta mudaram enquanto você decidia. Tente de novo.' : e.codigo === 'alvo_da_equipe' ? OUTRA_PESSOA : e.message
      const mudou = e.codigo === 'penalidade_mudou' || e.codigo === 'nao_encontrado'
      Object.assign(r, { enviando: false, falha: incerta ? 'Não foi possível confirmar se a reversão foi registrada. ' + texto : 'A reversão não foi registrada. ' + texto, parada: mudou || e.codigo === 'alvo_da_equipe' })
      if (mudou || e.codigo === 'operacao_reutilizada') r.intencao.concluir()
      if (mudou || incerta) aoDecidir()
      if (!meu()?.repintar()) dizerAVista(incerta ? `Não foi possível confirmar se a reversão foi registrada: ${nome}. ${texto}` : `A reversão não foi registrada: ${nome}. ${texto}`, {}, avisar)
      return
    }
    if (daConta.aborted) return
    r.intencao.concluir()
    reversoes.delete(id)
    meu()?.fechar()
    dizerAVista(`Penalidade revertida · ${nome} · ${res.em_observacao ? 'A conta está em observação' : 'Veja em Encerradas'}`, { certo: true }, avisar)
    aoDecidir() // relê também esta lista
  }

  carregar()
  return {
    aoDecidir: carregar,
    exportar() {
      const f = filtros()
      exportarDados({ tipo: 'penalidades', recorte: null, filtros: f, total: resposta && lida === JSON.stringify(f) ? resposta.total : null })
    },
    dispose() { clearInterval(relogio); clearTimeout(espera); controle.abort(); desfazer() },
  }
}

const tituloDaReversao = (p) => `Reverter ${p.tipo === 'suspensao' ? 'suspensão' : 'banimento'}?`
// Só o que é verdade (docs/admin-v1/divergencias.md, "O que ainda não volta com a reversão"). Nesta ordem.
const EFEITO = {
  conta: 'A conta volta a poder relatar, confirmar e responder perguntas na hora.',
  ocorrencias: 'As ocorrências que o banimento mudou são reavaliadas, mas nem tudo volta ao que era.', // só no banimento
  suspensao: 'A suspensão que ele substituiu não retorna.', // só se houve
  historico: 'O histórico é preservado.',
}
const substituiu = (d) => d.outras.some((o) => o.encerrada_motivo === 'substituida' && o.encerrada_em === d.inicio)
const efeitoDaReversao = (d) => [EFEITO.conta, ...(d.tipo === 'banimento' ? [EFEITO.ocorrencias, substituiu(d) && EFEITO.suspensao] : []), EFEITO.historico].filter(Boolean).join(' ')

function registro(titulo, sub, texto, depois) {
  const r = no('div', 'pen-log')
  r.append(no('b', null, titulo), no('small', null, sub), no('p', null, texto ?? ''))
  if (depois) r.append(no('small', null, depois))
  return r
}
