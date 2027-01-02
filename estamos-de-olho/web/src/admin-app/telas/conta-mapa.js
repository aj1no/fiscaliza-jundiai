// O mapa da atividade de uma conta: o seletor de dia, os trechos, a lista de pontos e a comparação entre A e B (kit:
// accountMap, dash.js:1035-1148; captura 12). É o mesmo no histórico da conta (telas/conta.js) e na aba Mapa do perfil
// (telas/perfil.js). Só relatos e confirmações de conserto têm ponto. Cada leitura registra uma consulta na auditoria: a
// atividade é lida uma vez por abertura e cada dia, uma vez.
import { no } from '../../dom.js'
import { SEM_BAIRRO, dataDoDia, diaDe, diasEntre, hora, numero, protocoloTexto, rotuloCategoria } from '../formato.js'
import { icone } from '../icones.js'
import { criarMapaDeTrechos } from '../mapa-trechos.js'
import { botao, carregando, estadoDoErro, pintarAvisoDoMapa, vazio } from '../pecas.js'
import { LIMITE_KMH, intervalo, marcarAlertas, textoDaDistancia, textoDaDuracao, textoDaVelocidade } from '../trecho.js'

export const DIAS = 365
export const lerAtividade = (dados, conta_id, sinal) => dados.rpc('admin_conta_atividade', { p_usuario: conta_id, p_grupo: 'tudo', p_dias: DIAS }, { sinal })
export const TIPOS = {
  relato: { nome: 'Relato enviado', curto: 'Relato', icone: 'file-text', tom: 0 },
  apoio: { nome: 'Eu também vi', icone: 'eye', tom: 1 },
  confirmacao: { nome: 'Conserto confirmado', curto: 'Conserto', icone: 'circle-check', tom: 2 },
}
export const SUMIU = 'O trecho deste alerta não está mais entre os alertas da conta.'
const CRITERIO = `Entre ações consecutivas, a linha vermelha indica média superior a ${LIMITE_KMH} km/h em linha reta, mesmo com um minuto extra de margem para os horários sem segundos. O cálculo usa os locais dos problemas relatados ou com conserto confirmado; “Eu também vi” aparece só na lista. Um alerta pede revisão e não altera a conta.`
// Texto aprovado pelo proprietário (D3).
const avisoDoTraco = (n) => `O traço liga locais de problemas relatados ou confirmados. Não prova a posição nem a velocidade da pessoa. A distância pode variar até ${numero(n)} m por causa do raio de presença e do GPS.`

// direto: abre aproximado no trecho. aoPintar(): o conteúdo mudou, e a rolagem volta ao começo.
export function criarMapaDaAtividade({ conta_id, dados, sinal, direto = false, aoPintar = () => {}, importar = () => import('../mapa-base.js') }) {
  const dias = new Map() // dia → a leitura dele, para não registrar outra
  let atividade = null
  let pontas = new Set()
  let alvo = null
  let sumiu = false // o trecho do alerta não existe mais: a tela diz, e nenhum dia abre sozinho
  let filtro = () => true
  let dia = null
  let mapa = null
  let vez = 0

  function soltar() { vez++; mapa?.remover(); mapa = null }

  // trecho: { de_evento, ate_evento }, o que levou à revisão. Devolve o que se achou dele.
  function receber(r, trecho = null) {
    atividade = r
    pontas = new Set(r.alertas.flatMap((t) => [t.de_evento, t.ate_evento]))
    alvo = trecho ? r.alertas.find((t) => t.ate_evento === trecho.ate_evento && t.de_evento === trecho.de_evento) ?? null : null
    sumiu = Boolean(trecho) && !alvo
    return { alvo, sumiu, pontas }
  }
  // No trecho, qualquer que fosse o dia à vista.
  function mirar(r, trecho) { dia = null; direto = true; return receber(r, trecho) }

  function lerDia(qual) {
    if (!dias.has(qual)) {
      const p = dados.rpc('admin_conta_trechos', { p_usuario: conta_id, p_dia: qual }, { sinal })
      dias.set(qual, p)
      p.catch(() => dias.delete(qual)) // só a que falhou pode ser pedida de novo
    }
    return dias.get(qual)
  }

  function pintar(itens, novoFiltro, comAlertas) {
    soltar()
    filtro = novoFiltro
    const doAlerta = atividade.alertas.map((t) => t.dia)
    // Um alerta mais velho que as atividades da lista também tem o dia dele.
    const opcoes = [...new Set([...itens.filter((e) => e.ponto).map((e) => e.dia), ...(comAlertas ? doAlerta : [])])].sort().reverse()
    if (!opcoes.length) {
      // As com local podem ser mais velhas que as que o servidor mandou.
      const cortou = comAlertas && atividade.total > atividade.itens.length && !atividade.itens.some((e) => e.ponto)
      return [vazio(cortou ? `Nenhuma atividade com local entre as ${numero(atividade.itens.length)} mais recentes.` : 'Nenhuma atividade com local neste grupo.')]
    }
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
    soltar()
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
    if (minha !== vez || sinal.aborted) return
    espera.remove()
    if (erro) return geo.append(estadoDoErro(erro, () => { barra.children[0].focus({ preventScroll: true }); pintarDia(geo, barra) }))
    const eventos = marcarAlertas(r.pontos, r.trechos).map((e) => ({ ...e, alerta: e.alerta || pontas.has(e.evento) })).filter(filtro)
    if (!eventos.length) return geo.append(vazio('Nenhuma atividade com local neste dia.'))
    geo.append(...pintarTrechos(eventos, r))
    aoPintar()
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

  return { receber, mirar, pintar, soltar, pontas: () => pontas }
}
