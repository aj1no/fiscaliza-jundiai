// A aba Recorrências das Estatísticas (kit: recorrencias.js; captura 23): ocorrências registradas perto de um conserto anterior da
// mesma categoria. É proximidade, não prova. O servidor forma os pares, conta, ordena e corta em blocos de 40; aqui a pessoa
// escolhe raio, escopo e ordem, vê o par no mapa, compara com outro conserto e abre as duas fichas.
// Os pontos só vêm para quem tem mapa R; sem eles a aba funciona, sem o mapa.
import { no } from '../../dom.js'
import { criarBloco } from '../bloco.js'
import { arte } from '../detalhe.js'
import { SEM_BAIRRO, contagem, dataDoDia, dias, numero, rotuloCategoria, rotuloSituacao } from '../formato.js'
import { icone } from '../icones.js'
import { botao, carregando, estadoDoErro, pintarAvisoDoMapa, vazio } from '../pecas.js'
import { abrirFicha } from './ficha.js'
import { SEM_LISTA } from './perfil.js'

const BLOCO = 40
const RAIOS = [10, 25, 50, 100]
const ESCOPOS = ['dentro', 'fora', 'todos']
const ORDENS = [['recentes', 'Mais recentes'], ['curtos', 'Menor intervalo'], ['perto', 'Menor distância']]
const COMO = 'Para cada ocorrência nova do período e dos filtros atuais, buscamos o conserto mais recente da mesma categoria dentro do raio. Em caso de empate, usamos o mais próximo. A busca inclui consertos de qualquer data e pode atravessar limites de bairros. Sem conserto no raio, mostramos o mais próximo até 100 m, para conferência. O intervalo usa dias de calendário e exclui registros no dia do conserto. Cada ocorrência nova conta uma vez. Uma ocorrência reaberta não forma par com ela mesma. Recusadas não entram. Escolher outro conserto muda a comparação mostrada. A lista, os totais e a exportação usam o par automático. A posição aproximada e a categoria não comprovam que o defeito voltou.'
const PAR_AUTOMATICO = 'A lista, os totais e a exportação usam o par automático.'
const NAO_E_PROVA = 'A proximidade não confirma que o problema voltou.'
// Um relato novo perto de um conserto recente é juntado à mesma ocorrência, que reabre (relatar): vazio não é "nada voltou".
const VAZIO_NAO_E_PROVA = 'Isso não quer dizer que nenhum problema voltou: um relato perto de um conserto recente costuma reabrir a mesma ocorrência, e aí não há par.'
const SEM_MAPA = 'O mapa das recorrências só aparece para quem tem acesso a Mapa.'

// O servidor decide com duas casas: a segunda aparece quando arredondar poria o par do outro lado do raio.
export function textoDosMetros(m, raio) {
  if (m > 0 && m < 1) return '< 1 m'
  const curto = Math.round(m * 10) / 10
  return numero(curto <= raio === m <= raio ? curto : m) + ' m'
}
// O círculo do raio em graus, fechado, com o comprimento do grau em WGS84 na latitude do ponto.
export function circulo({ lat, lng }, raio) {
  const f = (lat * Math.PI) / 180
  const [porLat, porLng] = [111132.92 - 559.82 * Math.cos(2 * f), 111412.84 * Math.cos(f) - 93.5 * Math.cos(3 * f)]
  const pontos = Array.from({ length: 96 }, (_, j) => [lng + (raio * Math.cos((2 * Math.PI * j) / 96)) / porLng, lat + (raio * Math.sin((2 * Math.PI * j) / 96)) / porLat])
  return [...pontos, pontos[0]]
}
export const opcoesDeConserto = (candidatos, raio, escopo) => candidatos.filter((c) => escopo === 'todos' || c.metros <= raio === (escopo === 'dentro'))
const mesmoConserto = (a, b) => a.problema_id === b.problema_id && a.ciclo === b.ciclo
const depois = (d) => dias(d) + ' depois'

// pedido(): os filtros e a referência da tela. preferencias: { raio, escopo, ordem }, o que a pessoa escolheu, guardado por quem monta.
export function montarRecorrencias({ raiz, dados, cliente, can, avisar, pedido, preferencias, importar = () => import('../mapa-par.js') }) {
  const controle = new AbortController()
  const sinal = controle.signal
  const veLista = can('lista', 'r')
  let resposta = null
  let falhou = false
  let escopo = preferencias.escopo // o que está à vista: sem par no raio, a tela mostra todos sozinha
  let pagina = 1
  let par = null // o automático, da lista
  let comparado = null // { conserto, metros, dias } à vista: o do par ou outro escolhido
  let comPontos // o acesso a Mapa: o da conta ao abrir, e depois o que cada resposta diz
  let mapa = null
  let mapaPedido = false
  let vezDoMapa = 0

  // ===== moldura =====
  const painel = no('section', 'box recur-panel')
  const raio = no('select', 'compact')
  raio.id = 'repeat-radius'
  raio.append(...RAIOS.map((r) => { const o = no('option', null, `${r} m`); o.value = String(r); return o }))
  raio.value = String(preferencias.raio)
  const rotuloDoRaio = no('label', null, 'Raio de comparação')
  rotuloDoRaio.append(raio)
  const topo = no('div', 'row recur-title')
  topo.append(no('h2', null, 'Recorrências no mapa'), rotuloDoRaio)
  const resumo = no('div')
  resumo.id = 'repeat-summary'
  const escopos = ESCOPOS.map((e) => {
    const b = botao('')
    b.dataset.scope = e
    b.addEventListener('click', () => { preferencias.escopo = e; escolheuEscopo = true; recomecar() })
    return b
  })
  resumo.append(...escopos)
  const troca = no('p', 'recur-troca')
  troca.setAttribute('role', 'status')
  const quantos = no('strong')
  quantos.id = 'repeat-count'
  const ordem = no('select', 'compact')
  ordem.id = 'repeat-order'
  ordem.setAttribute('aria-label', 'Ordenar recorrências')
  ordem.append(...ORDENS.map(([v, t]) => { const o = no('option', null, t); o.value = v; return o }))
  ordem.value = preferencias.ordem
  const itens = no('div')
  itens.id = 'repeat-items'
  const topoDaLista = no('div', 'row')
  topoDaLista.append(quantos, ordem)
  const lateral = no('div', 'recur-side')
  lateral.append(topoDaLista, itens)
  const caixaDoMapa = no('div')
  caixaDoMapa.id = 'repeat-map'
  const semMapa = no('p', 'recur-sem-mapa', SEM_MAPA)
  const fatos = no('div')
  fatos.id = 'repeat-facts'
  const linhaDoPar = no('div', 'row pair-summary') // fica a mesma: é lida em voz alta quando muda
  linhaDoPar.setAttribute('aria-live', 'polite')
  const enquadrar = botao('', icone('maximize-2'), 'Enquadrar')
  enquadrar.id = 'fit-pair'
  enquadrar.addEventListener('click', () => mapa?.enquadrar())
  const pontas = no('div', 'point-facts')
  const escolha = no('div')
  const automatico = no('p', 'recur-auto', PAR_AUTOMATICO)
  automatico.setAttribute('role', 'status')
  const principal = no('div', 'recur-main')
  principal.append(caixaDoMapa, semMapa, fatos)
  const vista = no('div', 'recur-view')
  vista.append(lateral, principal)
  const como = no('details', 'recur-how')
  como.append(no('summary', null, 'Como os pontos são comparados?'), no('p', null, COMO))
  painel.append(topo, resumo, troca, vista, como)
  raiz.replaceChildren(painel)
  itens.append(carregando())
  pintarResumo()
  decidirMapa(can('mapa', 'r'))

  // O que está à vista durante uma leitura é do recorte anterior.
  const ocupada = () => vista.getAttribute('aria-busy') === 'true'

  // ===== leitura =====
  const ler = (s, e, p) => dados.rpc('admin_recorrencias', { ...pedido(), p_raio: preferencias.raio, p_escopo: e, p_ordem: preferencias.ordem, p_pagina: p, p_tamanho: BLOCO }, { sinal: s })
  let escolheuEscopo = false // a troca automática para "todos" só acontece quando não foi a pessoa que pediu "dentro"
  let doBloco = null // o escopo do bloco pedido por Próximos ou Anteriores, também o da troca automática; nulo: o que a pessoa escolheu
  let focar = false // depois de trocar de bloco, o botão que trocou não existe mais
  const bloco = criarBloco({
    alvos: [resumo, vista],
    sinal,
    async pedir(s) {
      resposta = null
      falhou = false
      // Os outros consertos são do par que está saindo: a resposta deles não tem mais onde entrar.
      blocoDeCandidatos.cancelar()
      escolha.removeAttribute('aria-busy')
      const e = doBloco ?? preferencias.escopo
      let r = await ler(s, e, pagina)
      if (!r.pares.length && r.total && pagina > 1) r = await ler(s, e, Math.ceil(r.total / BLOCO)) // a lista encolheu
      if (!escolheuEscopo && e === 'dentro' && !r.contagens.dentro && r.contagens.todos) return { r: await ler(s, 'todos', 1), trocou: true }
      return { r, trocou: doBloco != null && e !== preferencias.escopo }
    },
    pintar({ r, trocou }) {
      resposta = r
      escopo = r.escopo
      pagina = r.pagina
      decidirMapa(r.com_pontos)
      troca.textContent = trocou ? `Nenhum par até ${r.raio} m; mostrando todos até 100 m.` : ''
      pintarResumo()
      pintarLista()
    },
    aoFalhar(e, tentar) {
      falhou = true
      escopo = doBloco ?? preferencias.escopo
      troca.textContent = quantos.textContent = ''
      pintarResumo()
      if (itens.contains(document.activeElement) || fatos.contains(document.activeElement)) raio.focus({ preventScroll: true }) // o que tinha o foco sai
      itens.replaceChildren(estadoDoErro(e, () => { raio.focus({ preventScroll: true }); itens.replaceChildren(carregando()); tentar() }))
      escolher(null)
      fatos.replaceChildren()
    },
  })
  const recomecar = () => { pagina = 1; doBloco = null; focar = false; bloco.carregar() }
  raio.addEventListener('change', () => { preferencias.raio = Number(raio.value); recomecar() })
  ordem.addEventListener('change', () => { preferencias.ordem = ordem.value; par = null; recomecar() })

  // ===== totais e lista =====
  function pintarResumo() {
    const r = resposta
    const nomes = { dentro: `Dentro de ${preferencias.raio} m`, fora: 'Fora do raio', todos: 'Todos os pares' }
    for (const b of escopos) {
      const e = b.dataset.scope
      const texto = no('span', null, nomes[e])
      if (r?.referencia.contagens) texto.append(no('small', null, `Referência · ${numero(r.referencia.contagens[e])}`))
      b.setAttribute('aria-pressed', String(e === escopo))
      b.replaceChildren(no('strong', null, r ? numero(r.contagens[e]) : '—'), texto)
    }
  }
  function pintarLista() {
    const { pares, total, contagens } = resposta
    quantos.textContent = contagem(total, 'par', 'pares')
    const trocarBloco = (texto, p) => {
      const b = botao('', texto)
      b.dataset.offset = String(p)
      b.addEventListener('click', () => { if (ocupada()) return; pagina = p; par = null; focar = true; doBloco = escopo; bloco.carregar() })
      return b
    }
    const linhas = pares.map((x) => {
      const texto = no('span')
      texto.append(no('b', null, rotuloCategoria(x.novo.categoria)), no('small', null, `${x.novo.bairro ?? SEM_BAIRRO} · ${dataDoDia(x.novo.dia)}`), no('small', null, `${textoDosMetros(x.metros, resposta.raio)} · ${depois(x.dias)}`))
      const b = botao('', arte(x.novo.categoria), texto, icone('chevron-right'))
      b.dataset.pair = x.novo.problema_id
      b.addEventListener('click', () => { if (!ocupada()) escolher(x) })
      return b
    })
    if (linhas.length) {
      itens.replaceChildren(...[pagina > 1 && trocarBloco('↑ Anteriores', pagina - 1), ...linhas, pagina * BLOCO < total && trocarBloco('Próximos pares ↓', pagina + 1)].filter(Boolean))
    } else {
      itens.replaceChildren(vazio(contagens.todos ? 'Nenhum par neste recorte. Tente outro raio ou período.' : 'Nenhum par neste recorte. Tente outro período.'))
      if (!contagens.todos) itens.children[0].append(no('p', null, VAZIO_NAO_E_PROVA))
    }
    const mesmo = pares.findIndex((x) => x.novo.problema_id === par?.novo.problema_id)
    escolher(pares[Math.max(0, mesmo)] ?? null)
    itens.scrollTop = Math.max(0, (linhas[Math.max(0, mesmo)]?.offsetTop ?? 0) - 50)
    if (focar) linhas[0]?.focus({ preventScroll: true })
    focar = false
  }

  // ===== o par =====
  const blocoDeCandidatos = criarBloco({
    alvos: [escolha],
    sinal,
    pedir: (s) => dados.rpc('admin_recorrencia_candidatos', { p_problema: par.novo.problema_id }, { sinal: s }),
    pintar(r) {
      // O acesso a Mapa caiu depois da lista: estes consertos já vêm sem ponto.
      if (comPontos && !r.com_pontos) { decidirMapa(false); comparar(comparado) }
      trocarEscolha(() => pintarEscolha(opcoesDeConserto(r.candidatos, resposta.raio, escopo)))
    },
    aoFalhar(e, tentar) {
      const p = no('p', null, `Os outros consertos não carregaram. ${e.message} `)
      p.setAttribute('role', 'alert')
      const outra = botao('btn', 'Tentar novamente')
      outra.addEventListener('click', () => { if (!ocupada()) tentar() })
      trocarEscolha(() => escolha.replaceChildren(p, outra))
    },
  })
  // O que estava ali some: quem estava nele com o teclado continua no que chegou, ou no raio.
  function trocarEscolha(pintar) {
    const comFoco = escolha.contains(document.activeElement)
    pintar()
    if (comFoco) (escolha.querySelector('select') ?? escolha.querySelector('button') ?? raio).focus({ preventScroll: true })
  }
  function pintarEscolha(opcoes) {
    if (opcoes.length < 2) return escolha.replaceChildren()
    const s = no('select', 'compact')
    s.setAttribute('aria-label', 'Conserto anterior')
    s.append(...opcoes.map((o, i) => {
      const e = no('option', null, `${dataDoDia(o.conserto.dia)} · ${textoDosMetros(o.metros, resposta.raio)} · ${o.conserto.protocolo_texto}${mesmoConserto(o.conserto, par.conserto) ? ' (automático)' : ''}`)
      e.value = String(i)
      return e
    }))
    s.value = String(opcoes.findIndex((o) => mesmoConserto(o.conserto, comparado.conserto)))
    s.addEventListener('change', () => { if (!ocupada()) comparar(opcoes[Number(s.value)]) })
    const l = no('label', 'repeat-choices', 'Conserto anterior')
    l.append(s)
    escolha.replaceChildren(l)
  }

  function escolher(x) {
    blocoDeCandidatos.cancelar()
    escolha.replaceChildren()
    escolha.removeAttribute('aria-busy')
    par = x
    for (const b of itens.querySelectorAll('button')) if (b.dataset.pair) b.setAttribute('aria-pressed', String(b.dataset.pair === x?.novo.problema_id))
    if (!x) {
      comparado = null
      fatos.replaceChildren(no('p', null, 'Sem pontos para comparar.'))
      if (resposta) prepararMapa()
      mapa?.mostrar(null)
      return
    }
    if (linhaDoPar.parentElement !== fatos) fatos.replaceChildren(linhaDoPar, pontas, ...(veLista ? [] : [no('p', 'recur-hint', SEM_LISTA)]), escolha, automatico, no('small', 'recur-hint', NAO_E_PROVA))
    comparar(x)
    if (x.outros_candidatos) blocoDeCandidatos.carregar()
  }
  const lados = () => [
    { ...comparado.conserto, sigla: 'A', texto: `Conserto · ${dataDoDia(comparado.conserto.dia)}`, faixa: `A · Conserto em ${dataDoDia(comparado.conserto.dia)}`, icone: 'circle-check' },
    { ...par.novo, sigla: 'B', texto: `Novo relato · ${dataDoDia(par.novo.dia)}`, faixa: `B · Novo relato em ${dataDoDia(par.novo.dia)}`, icone: 'map-pin' },
  ]
  // c: o conserto do par ou outro anterior da mesma ocorrência. Só a comparação muda: a lista e os totais, não.
  function comparar(c) {
    comparado = { conserto: c.conserto, metros: c.metros, dias: c.dias }
    const dentro = c.metros <= resposta.raio
    linhaDoPar.replaceChildren(no('strong', null, depois(c.dias)), no('b', dentro ? 'within' : 'outside', `${textoDosMetros(c.metros, resposta.raio)} · ${dentro ? 'Dentro do raio' : 'Fora do raio'}`), ...(comPontos ? [enquadrar] : []))
    pontas.replaceChildren(...lados().map((p, i) => {
      const texto = no('span')
      texto.append(no('b', null, p.texto), no('small', null, p.bairro ?? SEM_BAIRRO), no('small', null, `${p.protocolo_texto} · ${rotuloSituacao(p.situacao)}${veLista ? ' ↗' : ''}`))
      const ponto = no('span', 'recur-dot' + (i ? ' newer' : ''), p.sigla)
      const e = veLista ? botao('') : no('div')
      e.append(ponto, texto)
      e.dataset.original = String(i)
      if (veLista) e.addEventListener('click', () => abrirPar(i))
      return e
    }))
    automatico.hidden = mesmoConserto(c.conserto, par.conserto)
    automatico.textContent = automatico.hidden ? '' : PAR_AUTOMATICO
    prepararMapa()
    mostrarNoMapa()
  }

  // As duas fichas, uma ao lado da outra. Nada daqui é relido: ao fechar, o par e o conserto escolhido continuam.
  function abrirPar(i) {
    if (ocupada() || !comparado) return
    const itensDaFicha = lados().map((p, lado) => ({ id: p.problema_id, protocolo: p.protocolo, lado, faixa: p.faixa, icone: p.icone }))
    abrirFicha(itensDaFicha[i], {
      modo: 'par', dados, cliente, can, avisar,
      contexto(item) {
        if (item.lado == null) return null // uma possível duplicata, aberta de dentro da ficha
        const faixa = no('div', 'activity-source')
        faixa.append(icone(item.icone), no('b', null, item.faixa))
        return faixa
      },
      foco: (item) => pontas.children[item.lado ?? i],
      reserva: () => raio,
      sequencia: {
        lugar: async (item) => (item.lado == null
          ? { anterior: itensDaFicha[0], proxima: itensDaFicha[1], fora: true, rotulo: 'Fora do par' }
          : { anterior: itensDaFicha[item.lado - 1] ?? null, proxima: itensDaFicha[item.lado + 1] ?? null, fora: false, rotulo: `${item.lado + 1} de 2` }),
      },
    })
  }

  // ===== mapa =====
  function mostrarNoMapa() {
    if (!mapa) return
    if (!comparado || !resposta || !comPontos) return mapa.mostrar(null)
    const [a, b] = lados()
    const titulo = (p) => `${p.sigla === 'A' ? 'Conserto' : 'Novo relato'} · ${p.protocolo_texto} · ${dataDoDia(p.dia)}`
    mapa.mostrar({ a, b, raio: resposta.raio, circulo: circulo(a, resposta.raio), titulos: [titulo(a), titulo(b)] })
  }
  function decidirMapa(pode) {
    comPontos = pode
    caixaDoMapa.hidden = !pode
    semMapa.hidden = pode
  }
  function prepararMapa() {
    if (!comPontos || mapaPedido) return
    mapaPedido = true
    abrirMapa()
  }
  async function abrirMapa() {
    const minha = ++vezDoMapa
    mapa?.remover()
    mapa = null
    const espera = no('div', 'loading-geo')
    pintarAvisoDoMapa(espera)
    caixaDoMapa.replaceChildren(espera)
    try {
      const { criarMapaDoPar } = await importar()
      if (minha !== vezDoMapa || sinal.aborted) return
      caixaDoMapa.replaceChildren()
      mapa = criarMapaDoPar(caixaDoMapa, { aoAbrir: veLista ? abrirPar : null })
      mostrarNoMapa()
    } catch (e) {
      if (minha !== vezDoMapa || sinal.aborted) return
      console.error(e)
      mapa?.remover()
      mapa = null
      pintarAvisoDoMapa(espera, abrirMapa)
      caixaDoMapa.replaceChildren(espera)
    }
  }

  return {
    // Outro período ou filtro: o par de antes não é procurado no novo.
    carregar() { par = null; escolheuEscopo = false; recomecar() },
    aoMudarTema() { if (mapa) abrirMapa() },
    falhou: () => falhou,
    // Nulo enquanto a lista do filtro à vista não chega.
    exportacao: () => resposta && { raio: resposta.raio, escopo, ordem: resposta.ordem, outroConserto: Boolean(comparado && !mesmoConserto(comparado.conserto, par.conserto)) },
    dispose() { controle.abort(); vezDoMapa++; mapa?.remover(); mapa = null },
  }
}
