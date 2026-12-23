// Tela A · Visão geral (kit: dash.js:54-103, 325-373; capturas 01, 02 e 35). Quatro leituras do mesmo recorte,
// cada caixa com a sua: admin_painel_geral (cartões, rankings e nota), admin_painel_serie, admin_painel_ultimas
// e admin_mapa_bairros. Todo número vem do servidor; "Sem comparação" quando ele não compara.
import { no } from '../../dom.js'
import { criarBloco } from '../bloco.js'
import { abrirDetalhe, arte, etiqueta } from '../detalhe.js'
import { paraServidor } from '../filtros.js'
import { SEM_BAIRRO, contagem, data, dataDoDia, dias, numero, plural, rotuloCategoria } from '../formato.js'
import { PASSOS, SERIES, alternarSerie, desenharGrafico, tabelaDaSerie, temAnterior } from '../graficos.js'
import { icone } from '../icones.js'
import { montarMini } from '../mapa-mini.js'
import { botao, botaoLink, caixa, carregando, estadoDoErro, itemDeRanking, linhaInfo, pintarAvisoDoMapa, posicao, vazio } from '../pecas.js'

// D24: o painel conta ocorrências (problemas), não relatos.
const CARTOES = [
  { chave: 'recebidos', rotulo: 'Ocorrências recebidas', icone: 'files', situacao: null },
  { chave: 'abertos', rotulo: 'Em aberto', icone: 'circle-alert', situacao: 'aberto', pioraSubindo: true },
  { chave: 'validacao', rotulo: 'Em validação', icone: 'clock-3', situacao: 'validacao', pioraSubindo: true },
  { chave: 'resolvidos', rotulo: 'Resolvidos', icone: 'circle-check-big', situacao: 'resolvido' },
]
const COLUNAS = [['protocolo', 'Protocolo'], ['registro', 'Registro'], ['categoria', 'Categoria'], ['bairro', 'Bairro'], ['situacao', 'Situação'], ['dias', 'Resolução']]
const NO_RANKING = 5

// {texto, piora} da variação de um cartão; null = "Sem comparação" (base zero ou sem período anterior).
export function descreverVariacao(v, pioraSubindo = false) {
  if (v == null) return null
  return { texto: (v > 0 ? '↗ ' : v < 0 ? '↘ ' : '') + numero(Math.abs(v)) + '%', piora: pioraSubindo ? v > 0 : v < 0 }
}
export function motivoSemComparacao(g) {
  if (g.motivo_sem_comparacao === 'antes_do_inicio') {
    return g.inicio_dados ? `O período anterior começa antes do primeiro registro (${dataDoDia(g.inicio_dados)}).` : 'Ainda não há registros.'
  }
  return 'O período anterior não teve este tipo de ocorrência.'
}

// Nota do rodapé, com os números do recorte.
export function notaDoRecorte(g) {
  const c = g.consertos_no_periodo
  const e = g.atual.expirados
  return [
    'Por data de registro. Resolvidos são ocorrências do período já concluídas.',
    `No mesmo período, ${contagem(c, 'conserto foi concluído', 'consertos foram concluídos')}.`,
    e ? `Inclui ${contagem(e, 'expirada', 'expiradas')} sem confirmação.` : '',
    'Recusadas não entram.',
    `Tempo médio até a resolução: ${dias(g.atual.tempo_medio)}.`,
    g.comparavel ? 'A comparação usa a situação de hoje nos dois períodos.' : '',
  ].filter(Boolean).join(' ')
}

export function montarGeral({ raiz, dados, can, recorte, navegar, mudar, avisar, definirBairros, exportarDados }) {
  const controle = new AbortController()
  const sinal = controle.signal
  let ligadas = [true, true, false]
  let ordem = 'protocolo'
  let direcao = -1
  let geral = null
  let caixas = null
  let passo = 1 // o das caixas à mostra, que pode ser o do pedido anterior
  let emTabela = false

  const abrirLista = (mudancas) => navegar('lista', mudancas)
  const veLista = can('lista', 'r')

  // ===== moldura =====
  const cartoes = no('div', 'metrics')
  const agrupar = no('select', 'compact')
  agrupar.id = 'group'
  agrupar.setAttribute('aria-label', 'Agrupar ocorrências')
  for (const [v, t] of [['D', 'Diário'], ['S', 'Semanal'], ['M', '30 dias']]) { const o = no('option', null, t); o.value = v; agrupar.append(o) }
  const evolucao = caixa('Evolução das ocorrências', agrupar)
  const legenda = no('div', 'legend')
  const grafico = no('div', 'graph')
  const tabela = no('div', 'scroll serie-tabela')
  tabela.id = 'serie-tabela'
  tabela.hidden = true
  const parcial = no('p', 'info parcial')
  parcial.hidden = true
  evolucao.append(legenda, grafico, parcial, tabela)

  const verEstatisticas = (t) => can('estatisticas', 'r') && botaoLink(t, () => navegar('estatisticas'))
  const porCategoria = caixa('Por categoria', verEstatisticas('Ver todas'))
  const listaCategorias = no('div', 'corpo')
  porCategoria.append(listaCategorias)
  const porBairro = caixa('Por bairro', verEstatisticas('Ver todos'))
  const listaBairros = no('div', 'corpo')
  porBairro.append(listaBairros)

  const links = no('div', 'mapLinks')
  if (can('mapa', 'r')) {
    const calor = botao('', icone('flame'), 'Mapa de calor')
    calor.dataset.openheat = '1'
    calor.addEventListener('click', () => navegar('mapa', {}, { camada: 'calor' }))
    links.append(calor, botaoLink('Ampliar', () => navegar('mapa', {}, { camada: null })))
  }
  const distribuicao = caixa('Distribuição no mapa', links)
  const caixaMapa = no('div', 'map')
  caixaMapa.id = 'map'
  const foraDoMapa = no('p', 'info')
  foraDoMapa.hidden = true
  distribuicao.append(caixaMapa, foraDoMapa)

  const ultimas = caixa('Últimas ocorrências', veLista && botaoLink('Ver todas', () => abrirLista({})))
  const tabelaUltimas = no('div', 'corpo')
  ultimas.append(tabelaUltimas)
  const nota = no('div')
  const duo = (a, b) => { const g = no('div', 'grid'); g.append(a, b); return g }
  for (const el of [listaCategorias, listaBairros, tabelaUltimas]) el.append(carregando())
  grafico.append(carregando())
  cartoes.append(...CARTOES.map((c) => cartao(c, null)))
  raiz.replaceChildren(cartoes, duo(evolucao, porCategoria), duo(distribuicao, porBairro), ultimas, nota)

  const mini = montarMini(caixaMapa, {
    // Como no kit: escolhe o bairro no mapa grande; o bairro já escolhido abre as ocorrências dele.
    aoEscolher: (id) => (recorte.atual().bairro === id ? veLista && abrirLista({}) : can('mapa', 'r') ? navegar('mapa', { bairro: id }) : mudar({ bairro: id })),
    aoFalhar(tentar) {
      const aviso = no('div', 'loading-geo')
      pintarAvisoDoMapa(aviso, () => { pintarAvisoDoMapa(aviso); tentar() })
      caixaMapa.replaceChildren(aviso)
    },
  })

  // ===== cartões, rankings e nota =====
  function cartao(c, g) {
    const b = botao('metric')
    b.dataset.status = c.situacao ?? ''
    b.disabled = !g || !veLista
    if (!b.disabled) b.title = 'Abrir ocorrências deste grupo'
    const topo = no('span')
    topo.append(icone(c.icone), c.rotulo)
    const pe = no('small')
    if (g) {
      const v = descreverVariacao(g.variacao?.[c.chave], c.pioraSubindo)
      if (v) pe.append(no('b', v.piora ? 'neg' : null, v.texto), ' vs. período anterior')
      else { pe.textContent = 'Sem comparação'; pe.title = motivoSemComparacao(g) }
    }
    b.append(topo, no('strong', null, g ? numero(g.atual[c.chave]) : '…'), pe)
    b.addEventListener('click', () => abrirLista(c.situacao ? { situacao: c.situacao } : {}))
    return b
  }

  function ranking(itens, tipo) {
    if (!itens.length) return vazio()
    const lista = no('div', tipo === 'c' ? 'rank' : 'rank reg')
    itens.slice(0, NO_RANKING).forEach((x, i) => {
      const id = tipo === 'c' ? x.categoria : x.bairro_id
      const nome = tipo === 'c' ? rotuloCategoria(id) : x.nome ?? SEM_BAIRRO
      const b = itemDeRanking({
        figura: tipo === 'c' ? arte(id) : posicao(i), nome, valor: numero(x.total),
        detalhe: Math.round((100 * x.total) / geral.atual.recebidos) + '%', barra: (100 * x.total) / itens[0].total,
      })
      b.dataset.rank = tipo
      b.dataset.id = id ?? ''
      b.disabled = id == null
      b.title = id == null ? 'Ocorrências fora dos bairros cadastrados' : 'Filtrar por ' + nome
      b.addEventListener('click', () => mudar(tipo === 'c' ? { categoria: id } : { bairro: id }))
      lista.append(b)
    })
    return lista
  }

  const blocoGeral = criarBloco({
    alvos: [cartoes, porCategoria, porBairro],
    sinal,
    pedir(s) {
      geral = null // o total antigo não vale para o filtro novo (diálogo de exportação)
      return dados.rpc('admin_painel_geral', { p_filtros: paraServidor(recorte.atual()) }, { sinal: s })
    },
    pintar(g) {
      geral = g
      cartoes.className = 'metrics'
      cartoes.replaceChildren(...CARTOES.map((c) => cartao(c, g)))
      listaCategorias.replaceChildren(ranking(g.por_categoria, 'c'))
      listaBairros.replaceChildren(ranking(g.por_bairro, 'b'))
      nota.replaceChildren(linhaInfo(notaDoRecorte(g)))
    },
    aoFalhar(e, tentar) {
      geral = null
      cartoes.className = ''
      cartoes.replaceChildren(estadoDoErro(e, tentar))
      for (const l of [listaCategorias, listaBairros]) l.replaceChildren(vazio('Indisponível.'))
      nota.replaceChildren()
    },
  })

  // ===== evolução =====
  // Clique num intervalo: a lista daquele período (kit: dash.js:102).
  const abrirCaixa = (c) => { if (veLista) abrirLista({ de: c.de, ate: c.ate }) }
  function pintarSerie() {
    if (!caixas) return
    const itens = SERIES.map((s, k) => {
      if (k === 2 && !temAnterior(caixas)) return null
      const ponto = no('span', k === 1 ? 'dot alt' : 'dot')
      if (k === 2) ponto.style.background = s.cor
      const b = botao(ligadas[k] ? '' : 'off', ponto, s.rotulo)
      b.dataset.series = String(k)
      b.setAttribute('aria-pressed', String(ligadas[k]))
      b.addEventListener('click', () => {
        ligadas = alternarSerie(ligadas, k)
        pintarSerie()
        legenda.querySelector(`[data-series="${k}"]`)?.focus()
      })
      return b
    }).filter(Boolean)
    const ver = botao('ver-tabela', emTabela ? 'Ocultar tabela' : 'Ver em tabela')
    ver.setAttribute('aria-expanded', String(emTabela))
    ver.setAttribute('aria-controls', tabela.id)
    ver.addEventListener('click', () => { emTabela = !emTabela; pintarSerie(); legenda.querySelector('.ver-tabela').focus() })
    legenda.replaceChildren(...itens, ver)
    const o = { caixas, ligadas, passo, aoEscolher: abrirCaixa, nota: parcial }
    desenharGrafico(grafico, o)
    tabela.hidden = !emTabela
    tabela.replaceChildren(...(emTabela ? [tabelaDaSerie(veLista ? o : { ...o, aoEscolher: null })] : []))
  }
  const blocoSerie = criarBloco({
    alvos: [evolucao],
    sinal,
    async pedir(s) {
      const r = recorte.atual()
      agrupar.value = r.agrupamento
      const p = PASSOS[r.agrupamento]
      return { p, c: await dados.rpc('admin_painel_serie', { p_filtros: paraServidor(r), p_passo: p }, { sinal: s }) }
    },
    pintar({ p, c }) {
      caixas = c
      passo = p
      if (!temAnterior(c) && ligadas[2]) ligadas = [true, true, false]
      pintarSerie()
    },
    aoFalhar(e, tentar) {
      caixas = null
      legenda.replaceChildren()
      tabela.hidden = true
      parcial.hidden = true
      grafico.onclick = grafico.onpointermove = null
      grafico.replaceChildren(estadoDoErro(e, tentar))
    },
  })
  agrupar.addEventListener('change', () => { recorte.mudar({ agrupamento: agrupar.value }); blocoSerie.carregar() })
  const observador = new ResizeObserver(() => { if (caixas) desenharGrafico(grafico, { caixas, ligadas, passo, aoEscolher: abrirCaixa, nota: parcial }) })
  observador.observe(grafico)

  // ===== últimas =====
  function pintarUltimas(linhas) {
    if (!linhas.length) return tabelaUltimas.replaceChildren(vazio())
    const topo = no('tr')
    for (const [chave, rotulo] of COLUNAS) {
      const th = no('th')
      th.scope = 'col'
      const ativa = ordem === chave
      if (ativa) th.setAttribute('aria-sort', direcao === 1 ? 'ascending' : 'descending')
      const b = botao('', rotulo, icone(ativa ? (direcao === 1 ? 'arrow-up' : 'arrow-down') : 'arrow-up-down'))
      b.dataset.sort = chave
      b.addEventListener('click', async () => {
        direcao = ordem === chave ? -direcao : 1
        ordem = chave
        await blocoUltimas.carregar()
        tabelaUltimas.querySelector(`[data-sort="${chave}"]`)?.focus()
      })
      th.append(b)
      topo.append(th)
    }
    const thead = no('thead')
    thead.append(topo)
    const tbody = no('tbody')
    for (const x of linhas) {
      const tr = no('tr')
      const abrir = botao('', x.protocolo_texto, icone('arrow-up-right'))
      abrir.dataset.detail = String(x.protocolo)
      abrir.addEventListener('click', () => abrirDetalhe(x, { can, navegar, avisar }))
      const nome = no('span', 'name')
      nome.append(arte(x.categoria), rotuloCategoria(x.categoria))
      for (const v of [abrir, data(x.criado_em), nome, x.bairro ?? SEM_BAIRRO, etiqueta(x.situacao), dias(x.dias_conserto)]) {
        const td = no('td')
        td.append(v)
        tr.append(td)
      }
      tbody.append(tr)
    }
    const t = no('table')
    t.append(thead, tbody)
    const rolagem = no('div', 'scroll')
    rolagem.append(t)
    tabelaUltimas.replaceChildren(rolagem)
  }
  const blocoUltimas = criarBloco({
    alvos: [ultimas],
    sinal,
    pedir: (s) => dados.rpc('admin_painel_ultimas', { p_filtros: paraServidor(recorte.atual()), p_ordem: ordem, p_dir: direcao, p_limite: 5 }, { sinal: s }),
    pintar: pintarUltimas,
    aoFalhar: (e, tentar) => tabelaUltimas.replaceChildren(estadoDoErro(e, tentar)),
  })

  // ===== minimapa =====
  const blocoMapa = criarBloco({
    alvos: [distribuicao],
    sinal,
    pedir: (s) => dados.rpc('admin_mapa_bairros', { p_filtros: paraServidor(recorte.atual()), p_area: 'geral' }, { sinal: s }),
    pintar(lista) {
      definirBairros(lista)
      const fora = lista.filter((b) => !b.centro).reduce((n, b) => n + b.total, 0)
      foraDoMapa.hidden = !fora
      foraDoMapa.textContent = `${contagem(fora, 'ocorrência', 'ocorrências')} sem bairro ${plural(fora, 'não aparece', 'não aparecem')} neste mapa.`
      mini.mostrar(lista, recorte.atual().bairro)
    },
    // Sem os números novos, as bolhas do recorte anterior não podem ficar.
    aoFalhar(e, tentar) {
      mini.mostrar([], null)
      foraDoMapa.hidden = false
      foraDoMapa.replaceChildren(estadoDoErro(e, tentar))
    },
  })

  const carregar = () => { for (const b of [blocoGeral, blocoSerie, blocoUltimas, blocoMapa]) b.carregar() }
  carregar()

  return {
    aoMudarRecorte: carregar,
    aoMudarTema: () => mini.recriar(),
    exportar: () => exportarDados({ total: geral?.atual.recebidos ?? null }),
    dispose() { controle.abort(); observador.disconnect(); mini.dispose() },
  }
}
