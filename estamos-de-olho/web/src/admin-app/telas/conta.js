// A atividade de uma conta (kit: accountLink, inspectAccount e accountMap, dash.js:947-1148; captura 12): a lista em quatro
// abas e, no mapa, os trechos de um dia. Só relatos e confirmações de conserto têm ponto; "Eu também vi" fica na lista.
// Cada leitura registra uma consulta na auditoria: a atividade é lida uma vez por abertura e cada dia, uma vez.
import { no } from '../../dom.js'
import { arte, etiqueta } from '../detalhe.js'
import { abrirCamada } from '../dialogo.js'
import { SEM_BAIRRO, dataDoDia, diaDe, diasEntre, hora, numero, protocoloTexto, rotuloCategoria } from '../formato.js'
import { icone } from '../icones.js'
import { criarMapaDeTrechos } from '../mapa-trechos.js'
import { botao, carregando, estadoDoErro, pintarAvisoDoMapa, vazio } from '../pecas.js'
import { registrarCache } from '../sessao.js'
import { LIMITE_KMH, intervalo, marcarAlertas, textoDaDistancia, textoDaDuracao, textoDaVelocidade } from '../trecho.js'
import { nomeDoAutor, quando } from './ficha-linha.js'

const DIAS = 365
const TIPOS = {
  relato: { nome: 'Relato enviado', curto: 'Relato', icone: 'file-text', tom: 0 },
  apoio: { nome: 'Eu também vi', icone: 'eye', tom: 1 },
  confirmacao: { nome: 'Conserto confirmado', curto: 'Conserto', icone: 'circle-check', tom: 2 },
}
const ABAS = [
  ['Tudo', () => true, (c) => c.relatos + c.confirmacoes + c.apoios],
  ['Relatos', (e) => e.tipo === 'relato', (c) => c.relatos],
  ['Confirmações', (e) => e.tipo !== 'relato', (c) => c.confirmacoes + c.apoios],
  ['Ligadas ao alerta', (e) => e.alerta, (_c, pontas) => pontas.size],
]
const DE_QUEM = 'Descrição da ocorrência, do primeiro relato à vista. Pode ser de outra pessoa.'
const SUMIU = 'O trecho deste alerta não está mais entre os alertas da conta.'
const CRITERIO = `Entre ações consecutivas, a linha vermelha indica média superior a ${LIMITE_KMH} km/h em linha reta, mesmo com um minuto extra de margem para os horários sem segundos. O cálculo usa os locais dos problemas relatados ou com conserto confirmado; “Eu também vi” aparece só na lista. Um alerta pede revisão e não altera a conta.`
// Texto aprovado pelo proprietário (D3).
export const avisoDoTraco = (n) => `O traço liga locais de problemas relatados ou confirmados. Não prova a posição nem a velocidade da pessoa. A distância pode variar até ${numero(n)} m por causa do raio de presença e do GPS.`

// ===== os botões que a abrem =====
const parar = (agir) => (e) => { e.stopPropagation?.(); agir() }
export function botaoDaConta(conta, abrir) {
  const nome = nomeDoAutor(conta)
  const b = botao('account-link', icone('user-round'), nome, icone('arrow-up-right'))
  b.setAttribute('aria-label', 'Ver histórico da ' + nome.replace(/^C/, 'c'))
  b.addEventListener('click', parar(abrir))
  return b
}
export function botaoDoTrecho(conta, abrir) {
  const b = botao('travel-link', icone('map'), 'Ver trecho')
  b.setAttribute('aria-label', 'Ver trecho no mapa da ' + nomeDoAutor(conta).replace(/^C/, 'c'))
  b.addEventListener('click', parar(abrir))
  return b
}

// Troca de conta ou perda de acesso: o conteúdo some na hora, antes do evento do diálogo.
let aberta = null
registrarCache({ clear: () => aberta?.esvaziar() })

// conta: { conta_id, apelido }. alerta: { rotulo, dia, evidencia }, o motivo da revisão, se houver.
// trecho: { de_evento, ate_evento }, o que levou à revisão; a evidência do alerta é a dele. direto: abre no mapa, nele.
// principal: { rotulo, agir }, o botão do rodapé; sem ele, volta à ficha de onde veio.
export function abrirAtividade(conta, { dados, alerta = null, trecho = null, direto = false, principal = { rotulo: 'Voltar à ficha' }, foco, reserva, importar = () => import('../mapa-base.js') }) {
  if (aberta) return
  const controle = new AbortController()
  const dias = new Map() // dia → a leitura dele, para não registrar outra
  let atividade = null
  let pontas = new Set()
  let alvo = null
  let sumiu = false // o trecho do alerta não existe mais: a tela diz, e nenhum dia abre sozinho
  let aba = 0
  let noMapa = direto
  let dia = null
  let mapa = null
  let vez = 0
  let seguir = false

  // ===== moldura =====
  const d = no('dialog')
  d.id = 'account-review'
  d.setAttribute('aria-labelledby', 'account-title')
  const figura = no('div', 'avatar')
  figura.append(icone('user-round'))
  const titulo = no('h2', null, nomeDoAutor(conta))
  titulo.id = 'account-title'
  titulo.tabIndex = -1
  const textos = no('div')
  textos.append(no('small', null, ['Histórico da conta', conta.apelido].filter(Boolean).join(' · ')), titulo)
  const nome = no('div', 'name')
  nome.append(figura, textos)
  const trocar = botao('')
  trocar.id = 'switchActivity'
  trocar.addEventListener('click', () => { noMapa = !noMapa; pintar() })
  const dispensar = botao('close', icone('x'))
  dispensar.setAttribute('aria-label', 'Fechar histórico')
  const ferramentas = no('div', 'tools')
  ferramentas.append(trocar, dispensar)
  const topo = no('div', 'row')
  topo.append(nome, ferramentas)
  const cabeca = no('div', 'acct-head')
  cabeca.append(topo)
  const diaDoAlerta = no('small')
  const evidencia = no('p')
  if (alerta) {
    const linha = no('div')
    linha.append(icone('shield-alert'), no('b', null, alerta.rotulo))
    if (alerta.dia) linha.append(diaDoAlerta)
    diaDoAlerta.textContent = alerta.dia ? dataDoDia(alerta.dia) : ''
    const caixa = no('div', 'acct-alert')
    caixa.append(linha)
    if (alerta.evidencia && !trecho) evidencia.textContent = alerta.evidencia + '.'
    if (alerta.evidencia || trecho) caixa.append(evidencia)
    cabeca.append(caixa)
  }
  const abas = no('div', 'case-tabs')
  const totais = ABAS.map(([rotulo], i) => {
    const total = no('b', null, '—')
    const b = botao('', rotulo + ' ', total)
    b.dataset.group = String(i)
    b.addEventListener('click', () => { aba = i; pintar() })
    abas.append(b)
    return total
  })
  cabeca.append(abas)
  const lista = no('section', 'acct-list')
  lista.setAttribute('aria-label', 'Atividades da conta')
  const recorte = no('small', null, `Últimos ${DIAS} dias · Todos os bairros`)
  const agir = botao('primary', principal.rotulo, icone('arrow-right'))
  const pe = no('div', 'row acct-foot')
  pe.append(recorte, agir)
  d.append(cabeca, lista, pe)

  function soltarMapa() { vez++; mapa?.remover(); mapa = null }

  // ===== leitura =====
  async function ler() {
    pintar()
    let r
    let erro
    try { r = await dados.rpc('admin_conta_atividade', { p_usuario: conta.conta_id, p_grupo: 'tudo', p_dias: DIAS }, { sinal: controle.signal }) } catch (e) { erro = e }
    if (controle.signal.aborted) return
    if (erro) {
      lista.removeAttribute('aria-busy')
      return lista.replaceChildren(estadoDoErro(erro, () => { titulo.focus({ preventScroll: true }); ler() }))
    }
    atividade = r
    pontas = new Set(r.alertas.flatMap((t) => [t.de_evento, t.ate_evento]))
    if (trecho) {
      alvo = r.alertas.find((t) => t.ate_evento === trecho.ate_evento && t.de_evento === trecho.de_evento) ?? null
      sumiu = !alvo
      evidencia.textContent = sumiu ? SUMIU : alerta?.evidencia ? alerta.evidencia + '.' : ''
    }
    if (alvo) diaDoAlerta.textContent = dataDoDia(alvo.dia) // o sinal pode ter sido gravado em outro dia
    ABAS.forEach(([, , contar], i) => { totais[i].textContent = numero(contar(r.contagens, pontas)) })
    if (r.total > r.itens.length) recorte.append(no('br'), `Na lista, as ${numero(r.itens.length)} mais recentes de ${numero(r.total)}`)
    pintar()
  }
  function lerDia(qual) {
    if (!dias.has(qual)) {
      const p = dados.rpc('admin_conta_trechos', { p_usuario: conta.conta_id, p_dia: qual }, { sinal: controle.signal })
      dias.set(qual, p)
      p.catch(() => dias.delete(qual)) // só a que falhou pode ser pedida de novo
    }
    return dias.get(qual)
  }

  // ===== desenho =====
  function pintar() {
    soltarMapa()
    d.classList.toggle('is-geo', noMapa)
    trocar.replaceChildren(icone(noMapa ? 'list' : 'map'), noMapa ? 'Ver lista' : 'Ver mapa')
    for (const b of abas.children) b.setAttribute('aria-pressed', String(b.dataset.group === String(aba)))
    if (!atividade) { lista.setAttribute('aria-busy', 'true'); return lista.replaceChildren(carregando()) }
    lista.removeAttribute('aria-busy')
    const itens = atividade.itens.filter(ABAS[aba][1])
    if (!itens.length) return lista.replaceChildren(vazio('Nenhuma atividade neste grupo.'))
    lista.replaceChildren(...(noMapa ? pintarGeo(itens) : pintarLista(itens)))
    lista.scrollTop = 0
  }

  function pintarLista(itens) {
    return itens.flatMap((e, i) => [...(itens[i - 1]?.dia === e.dia ? [] : [no('h3', null, dataDoDia(e.dia))]), linhaDaLista(e)])
  }
  function linhaDaLista(e) {
    const t = TIPOS[e.tipo]
    const resumo = no('summary')
    const desenho = no('span', 'act-icon t' + t.tom)
    desenho.append(icone(t.icone))
    const oque = no('span', 'act-name')
    oque.append(no('b', null, t.nome), no('small', null, `${rotuloCategoria(e.categoria)} · ${e.bairro ?? SEM_BAIRRO}`))
    resumo.append(no('time', null, hora(e.criado_em)), desenho, oque)
    if (e.alerta) {
      const marca = no('span', 'alert-tag')
      marca.append(icone('flag'), 'Alerta')
      resumo.append(marca)
    }
    resumo.append(no('span', 'act-id', protocoloTexto(e.protocolo)), icone('chevron-down'))
    const onde = no('div', 'name')
    onde.append(arte(e.categoria), e.bairro ?? SEM_BAIRRO, etiqueta(e.situacao))
    const corpo = no('div', 'act-body')
    // Só no relato o texto é da própria conta: nos outros, a tela não pode deixar parecer que é.
    corpo.append(onde, ...(e.tipo !== 'relato' && e.descricao ? [no('small', null, DE_QUEM)] : []), ...(e.oculto ? [no('small', null, 'Oculto no aplicativo pela moderação.')] : []), no('p', null, e.descricao || 'Sem descrição.'), no('small', null, `${protocoloTexto(e.protocolo)} · Registrado em ${quando(e.registrado_em)}`))
    const linha = no('details', 'activity')
    linha.append(resumo, corpo)
    return linha
  }

  // ===== mapa =====
  function pintarGeo(itens) {
    const doAlerta = atividade.alertas.map((t) => t.dia)
    // Um alerta mais velho que as atividades da lista também tem o dia dele.
    const opcoes = [...new Set([...itens.filter((e) => e.ponto).map((e) => e.dia), ...(aba === 0 || aba === 3 ? doAlerta : [])])].sort().reverse()
    if (!opcoes.length) return [vazio('Nenhuma atividade com local neste grupo.')]
    if (!opcoes.includes(dia)) dia = sumiu ? null : [alvo?.dia, ...doAlerta, opcoes[0]].find((x) => opcoes.includes(x))
    const geo = no('div', 'geo-activity')
    const quais = no('select')
    quais.id = 'point-day'
    quais.setAttribute('aria-label', 'Data da atividade')
    const nenhum = no('option', null, 'Escolha uma data')
    nenhum.value = ''
    if (!dia) quais.append(nenhum)
    for (const x of opcoes) { const o = no('option', null, dataDoDia(x) + (doAlerta.includes(x) ? ' · Dia do alerta' : '')); o.value = x; quais.append(o) }
    quais.value = dia ?? ''
    quais.addEventListener('change', () => { if (!quais.value) return; dia = quais.value; nenhum.remove(); pintarDia(geo, barra) })
    const legenda = no('div')
    for (const t of [TIPOS.relato, TIPOS.confirmacao]) { const s = no('span'); s.append(no('i', 'tone' + t.tom), t.curto); legenda.append(s) }
    const ver = botao('', icone('maximize-2'), 'Ver todos')
    ver.id = 'point-reset'
    ver.addEventListener('click', () => mapa?.todos())
    const barra = no('div', 'point-bar')
    barra.append(quais, legenda, ver)
    pintarDia(geo, barra)
    return [geo]
  }

  async function pintarDia(geo, barra) {
    soltarMapa()
    const minha = vez
    const qual = dia
    // A barra fica: o foco de quem trocou o dia não se perde.
    for (const x of [...geo.children]) if (x !== barra) x.remove()
    if (!barra.isConnected) geo.append(barra)
    if (!qual) return geo.append(vazio(SUMIU + ' Escolha uma data para ver outros trechos.'))
    const espera = carregando()
    geo.append(espera)
    let r
    let erro
    try { r = await lerDia(qual) } catch (e) { erro = e }
    if (minha !== vez || controle.signal.aborted) return
    espera.remove()
    if (erro) return geo.append(estadoDoErro(erro, () => { barra.children[0].focus({ preventScroll: true }); pintarDia(geo, barra) }))
    const eventos = marcarAlertas(r.pontos, r.trechos).map((e) => ({ ...e, alerta: e.alerta || pontas.has(e.evento) })).filter(ABAS[aba][1])
    if (!eventos.length) return geo.append(vazio('Nenhuma atividade com local neste dia.'))
    geo.append(...pintarTrechos(eventos, r))
    lista.scrollTop = 0
  }

  function pintarTrechos(eventos, r) {
    const minha = vez
    const ultimo = eventos.length - 1
    const seguidos = (i, j) => j === i + 1 && eventos[j].trecho?.de === eventos[i].evento
    const vermelhos = eventos.flatMap((e, j) => (j && seguidos(j - 1, j) && e.trecho.alerta ? [j] : []))
    const data = (e) => (e.do_dia ? '' : dataDoDia(diaDe(e.criado_em)).slice(0, 5) + ' · ')
    const rotulo = (e) => `${hora(e.criado_em)} · ${e.bairro ?? SEM_BAIRRO}`
    const bola = (j) => no('span', 'point-num tone' + TIPOS[eventos[j].tipo].tom, String(j + 1))

    // trechos sinalizados e critério
    const quantos = no('span')
    quantos.append(icone('triangle-alert'), vermelhos.length ? `${numero(vermelhos.length)} ${vermelhos.length === 1 ? 'trecho' : 'trechos'} para revisar` : 'Nenhum trecho sinalizado neste recorte')
    const pernas = vermelhos.map((j) => {
      const b = botao('', `${j} → ${j + 1}`)
      b.dataset.leg = String(j)
      b.setAttribute('aria-label', `Ver trecho ${j} a ${j + 1}`)
      b.addEventListener('click', () => irAoTrecho(j))
      return b
    })
    const regra = no('div', null, CRITERIO)
    regra.id = 'leg-rule'
    regra.hidden = true
    const ajuda = botao('', icone('info'), 'Critério')
    ajuda.id = 'leg-help'
    ajuda.setAttribute('aria-expanded', 'false')
    ajuda.setAttribute('aria-controls', 'leg-rule')
    ajuda.addEventListener('click', () => { regra.hidden = !regra.hidden; ajuda.setAttribute('aria-expanded', String(!regra.hidden)) })
    const barra = no('div', 'speed-bar')
    barra.append(quantos, ...pernas, ajuda)

    // mapa e lista
    const caixa = no('div')
    caixa.id = 'point-map'
    const pontos = no('div', 'point-list')
    const linhas = eventos.map((e, j) => {
      const texto = no('span')
      const antes = e.do_dia ? null : diasEntre(diaDe(e.criado_em), r.dia) === 1 ? 'Véspera' : 'Atividade anterior'
      texto.append(no('b', null, `${data(e)}${hora(e.criado_em)} · ${TIPOS[e.tipo].curto}`), no('small', null, `${e.bairro ?? SEM_BAIRRO} · ${protocoloTexto(e.protocolo)}`),
        no('small', null, [rotuloCategoria(e.categoria), antes].filter(Boolean).join(' · ')))
      const b = botao('', bola(j), texto)
      if (vermelhos.includes(j)) b.append(no('strong', 'leg-label', `${j} → ${j + 1}`))
      else if (e.alerta) b.append(icone('flag'))
      b.dataset.point = String(j)
      b.addEventListener('click', () => escolher(j))
      return b
    })
    pontos.append(...linhas)
    const grade = no('div', 'point-grid')
    grade.append(caixa, pontos)

    // A e B
    const seletor = (id, texto, mudou) => {
      const s = no('select')
      s.id = id
      eventos.forEach((e, j) => { const o = no('option', null, `${j + 1} · ${data(e)}${rotulo(e)}`); o.value = String(j); s.append(o) })
      s.addEventListener('change', () => { mudou(Number(s.value)); comparar(true) })
      const l = no('label', null, texto)
      l.append(s)
      return [s, l]
    }
    const [deA, rotuloA] = seletor('from-act', 'Atividade A', (j) => { a = j })
    const [ateB, rotuloB] = seletor('to-act', 'Atividade B', (j) => { b = j })
    const escolhas = no('div')
    escolhas.append(rotuloA, rotuloB)
    const medidas = no('div', 'point-stats')
    medidas.setAttribute('aria-live', 'polite')
    const par = no('div', 'pair')
    par.hidden = !ultimo
    par.append(escolhas, medidas)

    // Começa no trecho que levou à revisão, no primeiro em alerta ou na primeira atividade ligada a um.
    const doAlvo = alvo ? vermelhos.find((j) => eventos[j].evento === alvo.ate_evento) : null
    const inicio = vermelhos.length ? (doAlvo ?? vermelhos[0]) - 1 : eventos.findIndex((e) => e.alerta)
    let a = Math.max(0, Math.min(inicio, ultimo - 1))
    let b = Math.min(a + 1, ultimo)

    function comparar(aproximar) {
      const [i, j] = [Math.min(a, b), Math.max(a, b)]
      const t = seguidos(i, j) ? eventos[j].trecho : intervalo(eventos[i], eventos[j])
      const emAlerta = vermelhos.includes(j) && i === j - 1
      for (const x of pernas) x.setAttribute('aria-pressed', String(emAlerta && x.dataset.leg === String(j)))
      deA.value = String(a)
      ateB.value = String(b)
      for (const [s, outro] of [[deA, b], [ateB, a]]) [...s.children].forEach((o, k) => { o.disabled = k === outro })
      medidas.classList.toggle('speed-alert', emAlerta)
      medidas.replaceChildren(...[
        ['Em linha reta', textoDaDistancia(t.metros)], ['Intervalo', textoDaDuracao(t.minutos)], ['Média teórica', textoDaVelocidade(t.kmh)],
        ...(emAlerta ? [['Com margem', textoDaVelocidade(t.kmh_margem)]] : []),
      ].map(([k, v]) => { const x = no('div'); x.append(no('small', null, k), no('strong', null, v)); return x }))
      linhas.forEach((x, k) => x.setAttribute('aria-pressed', String(k === a || k === b)))
      pontos.scrollTop = Math.max(0, linhas[b].offsetTop - pontos.clientHeight / 2)
      mapa?.comparar(a, b)
      if (aproximar) mapa?.enquadrar([a, b])
    }
    function irAoTrecho(j) { a = j - 1; b = j; comparar(true) }
    function escolher(j) {
      a = Math.max(0, j - 1)
      b = j || Math.min(1, ultimo)
      comparar(false)
      mapa?.mostrar(j)
    }

    async function abrirMapa() {
      const espera = no('div', 'loading-geo')
      pintarAvisoDoMapa(espera)
      caixa.replaceChildren(espera)
      try {
        const base = await importar()
        if (minha !== vez) return
        caixa.replaceChildren()
        mapa = criarMapaDeTrechos(base, caixa, {
          pontos: eventos.map((e, j) => ({ lat: e.lat, lng: e.lng, titulo: `${j + 1} · ${data(e)}${rotulo(e)}`, numero: () => bola(j) })),
          alertas: vermelhos, aoPonto: escolher, aoTrecho: irAoTrecho,
        })
        mapa.todos()
        comparar(direto && vermelhos.length > 0)
        direto = false
      } catch (e) {
        if (minha !== vez) return
        console.error(e)
        mapa?.remover()
        mapa = null
        pintarAvisoDoMapa(espera, abrirMapa)
        caixa.replaceChildren(espera)
      }
    }
    comparar(false)
    abrirMapa()
    return [barra, regra, grade, par, no('small', 'geo-caution', avisoDoTraco(r.incerteza_m))]
  }

  // ===== abrir e fechar =====
  const encerrar = () => { controle.abort(); soltarMapa(); if (aberta === eu) aberta = null }
  const eu = { esvaziar() { encerrar(); seguir = false; d.replaceChildren() } }
  aberta = eu
  const fechar = abrirCamada(d, { foco, reserva, aoFechar() { encerrar(); if (seguir) principal.agir?.() } })
  dispensar.addEventListener('click', fechar)
  agir.addEventListener('click', () => { seguir = true; fechar() })
  ler()
}
