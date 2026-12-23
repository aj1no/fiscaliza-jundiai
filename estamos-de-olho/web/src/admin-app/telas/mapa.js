// Tela B · Mapa (kit: dash.js:104-323; capturas 03 a 06 e 36). Três modos (?camada=calor|bairros): pontos reais
// agrupados, calor e bairros por quantidade ou taxa. Os pontos entram por fontes e camadas do MapLibre; só os
// grupos visíveis são elementos da página. Bairro sem contorno no cadastro nunca ganha um desenho: vai para a
// lista "Sem contorno no mapa" com os números (D4).
import { no } from '../../dom.js'
import { DESLOCAMENTO_PINO, CENTRO_DO_PINO, PINO, pinoMaisPerto } from '../../v5/pinos.js'
import { criarBloco, criarConsulta } from '../bloco.js'
import { abrirDetalhe, arte, etiqueta } from '../detalhe.js'
import { paraServidor } from '../filtros.js'
import { SEM_BAIRRO, contagem, dias, numero, parte, plural, rotuloCategoria, rotuloSituacao } from '../formato.js'
import { icone } from '../icones.js'
import { SEM_DADOS, bairroDoPonto, criarEscala, pontosParaMapa, resumoDosPontos, separarContornos, tamanhoDoGrupo } from '../mapa-classes.js'
import { botao, caixa, carregando, estadoDoErro, itemDeRanking, linhaInfo, posicao, vazio } from '../pecas.js'
import { registrarCache } from '../sessao.js'

const MODOS = [['points', 'Ocorrências', 'map-pin'], ['heat', 'Mapa de calor', 'flame'], ['areas', 'Bairros', 'layers']]
const CAMADA_DO_MODO = { points: null, heat: 'calor', areas: 'bairros' }
export const modoDaCamada = (camada) => ({ calor: 'heat', bairros: 'areas' }[camada] ?? 'points')
const CENTRO = [-46.88, -23.187]
const ESCALA_DO_PINO = 40 / 58 // o pino do kit tem 40 px de largura; o desenho tem 58
const TOLERANCIA = 36

// Os contornos não mudam com o filtro: uma leitura por sessão.
const contornos = registrarCache(new Map())

export function textoDoModo({ modo, taxa, contagemBairros }) {
  if (modo !== 'areas') return 'No mapa de calor, clique em uma mancha para selecionar o bairro do ponto mais próximo. A intensidade depende dos filtros e do zoom.'
  const { bairros, comContorno, semContorno } = contagemBairros
  return [
    `${contagem(comContorno, 'bairro tem', 'bairros têm')} contorno no cadastro, de ${numero(bairros)}.`,
    semContorno.length ? 'Os demais com ocorrências estão em “Sem contorno no mapa”.' : 'Os demais não têm ocorrências neste recorte.',
    taxa ? 'Taxa = resolvidos ÷ total registrado no período e na categoria, incluindo todas as situações.' : 'A escala acompanha o maior total filtrado.',
    'Passe o mouse para consultar e clique para filtrar.',
  ].join(' ')
}
export function notaDoMapa(situacoes) {
  const e = situacoes.expirado ?? 0
  return ['Por data de registro. Resolvidos são ocorrências do período já concluídas.',
    e ? `Inclui ${contagem(e, 'expirada', 'expiradas')} sem confirmação.` : '', 'Recusadas não entram.'].filter(Boolean).join(' ')
}
// Taxa: da maior para a menor, e pelo total no empate (kit: rateList).
export const porTaxa = (l) => [...l].sort((a, b) => b.resolvidos / b.total - a.resolvidos / a.total || b.total - a.total)

export function montarMapa({ raiz, dados, can, recorte, rota, navegar, mudar, avisar, definirBairros, travarSituacao, guardarCamada, exportarDados }) {
  const controle = new AbortController()
  const sinal = controle.signal
  let modo = modoDaCamada(rota.consulta.camada)
  let taxa = false
  const inicial = recorte.atual()
  let dimensao = inicial.bairro != null && inicial.categoria == null ? 'c' : 'b'
  let d = null // {pontos, bairros, matriz, resumo}, sempre do mesmo recorte

  const veLista = can('lista', 'r')

  // ===== moldura =====
  const leiaute = no('div', 'geo-layout')
  const geobox = no('div', 'geobox')
  const caixaMapa = no('div', 'map')
  caixaMapa.id = 'map'
  const aviso = no('div', 'loading-geo', 'Carregando mapa…')
  aviso.setAttribute('role', 'status')
  const seletor = no('div', 'switcher')
  const abas = no('div', 'geo-tabs')
  seletor.append(abas)
  const medida = no('div', 'geo-tabs')
  medida.id = 'metricGeo'
  medida.hidden = true
  const centralizar = botao('', icone('locate-fixed'))
  centralizar.id = 'recenter'
  centralizar.title = 'Centralizar mapa'
  centralizar.setAttribute('aria-label', 'Centralizar mapa')
  const legenda = no('div', 'scale')
  const semNada = no('div', 'no-geo', 'Sem ocorrências neste recorte')
  semNada.hidden = true
  geobox.append(caixaMapa, aviso, seletor, medida, centralizar, legenda, semNada)
  const lateral = no('section', 'box')
  lateral.id = 'sidegeo'
  lateral.append(carregando())
  leiaute.append(geobox, lateral)
  const info = no('p', 'info geo-info')
  const semContorno = caixa('Sem contorno no mapa', null, 'section')
  semContorno.id = 'sem-contorno'
  semContorno.hidden = true
  const corpoSemContorno = no('div')
  semContorno.append(corpoSemContorno)
  let exportarTabela = null
  if (can('mapa', 'x')) {
    exportarTabela = botao('', icone('download'), 'Exportar tabela')
    exportarTabela.id = 'export-matrix'
    exportarTabela.addEventListener('click', () => abrirExportar('matrix'))
  }
  const matriz = caixa('Bairros por categoria', exportarTabela, 'section')
  const corpoMatriz = no('div')
  corpoMatriz.append(carregando())
  matriz.append(corpoMatriz)
  const nota = no('div')
  raiz.replaceChildren(leiaute, info, semContorno, matriz, nota)

  const abrirExportar = (tipo) => exportarDados({ total: d?.pontos.length ?? null, tipo })
  const naTaxa = () => modo === 'areas' && taxa

  // Escolher um bairro mostra as categorias dele, e o contrário (kit: pick).
  function filtrar(chave, id) {
    if (id != null) dimensao = chave === 'bairro' ? 'c' : 'b'
    mudar({ [chave]: id })
  }

  // ===== lateral =====
  function pintarLateral() {
    if (!d) return
    const r = recorte.atual()
    const total = d.pontos.length
    const chave = dimensao === 'b' ? 'bairro' : 'categoria'
    const conta = no('div', 'sidecount')
    const quanto = no('div')
    quanto.append(
      no('strong', null, naTaxa() ? parte(d.resumo.situacoes.resolvido ?? 0, total) : numero(total)),
      no('span', null, naTaxa() ? ` de ${numero(total)} ${plural(total, 'resolvida', 'resolvidas')}` : ' ' + plural(total, 'ocorrência', 'ocorrências')),
    )
    conta.append(quanto)
    if (veLista) {
      const ver = botao('', 'Ver lista')
      ver.addEventListener('click', () => navegar('lista'))
      conta.append(ver)
    }
    const troca = no('div', 'geo-tabs')
    for (const [k, t] of [['b', 'Por bairro'], ['c', 'Por categoria']]) {
      const b = botao('', t)
      b.dataset.dim = k
      b.setAttribute('aria-pressed', String(dimensao === k))
      b.addEventListener('click', () => { dimensao = k; pintarLateral(); lateral.querySelector(`[data-dim=${k}]`).focus() })
      troca.append(b)
    }
    let itens = dimensao === 'b'
      ? d.bairros.filter((b) => b.total).map((b) => ({ id: b.bairro_id, nome: b.nome ?? SEM_BAIRRO, total: b.total, resolvidos: b.resolvidos }))
      : d.resumo.categorias.map((c) => ({ id: c.categoria, nome: rotuloCategoria(c.categoria), total: c.total, resolvidos: c.resolvidos }))
    if (naTaxa()) itens = porTaxa(itens)
    const lista = no('div', 'rank georank')
    lista.append(...itens.map((x, i) => itemDoGrupo(x, i, { chave, dim: dimensao, total, maior: itens[0].total, atual: r[chave] })))
    if (!itens.length) lista.append(vazio())
    lateral.replaceChildren(conta, troca, lista)
    if (r.bairro != null && r.categoria != null) lateral.append(situacoes(r))
  }

  const escalaDaTaxa = criarEscala({ taxa: true, maior: 0 })
  function itemDoGrupo(x, i, { chave, dim, total, maior, atual }) {
    const comTaxa = naTaxa()
    const b = itemDeRanking({
      classe: 'group-line', figura: dim === 'c' ? arte(x.id) : posicao(i), nome: x.nome,
      valor: comTaxa ? parte(x.resolvidos, x.total) : numero(x.total),
      detalhe: comTaxa ? `${numero(x.resolvidos)}/${numero(x.total)}` : parte(x.total, total),
      barra: comTaxa ? (100 * x.resolvidos) / x.total : (100 * x.total) / maior,
      cor: comTaxa ? escalaDaTaxa.cor(x.total, x.resolvidos) : null,
    })
    b.dataset.place = x.id ?? ''
    b.disabled = x.id == null
    const marcado = x.id != null && atual === x.id
    b.setAttribute('aria-pressed', String(marcado))
    b.title = x.id == null ? 'Ocorrências fora dos bairros cadastrados'
      : comTaxa ? `${x.nome} · ${numero(x.resolvidos)} ${plural(x.resolvidos, 'resolvida', 'resolvidas')} de ${numero(x.total)}`
        : `${marcado ? 'Remover filtro' : 'Filtrar'} · ${x.nome}`
    b.addEventListener('click', () => {
      if (marcado) { dimensao = dim === 'b' ? 'c' : 'b'; mudar({ [chave]: null }) } else filtrar(chave, x.id)
    })
    return b
  }

  // Com bairro e categoria escolhidos: a situação das ocorrências e, para quem vê a Visão geral, o tempo médio.
  const consultaTempo = criarConsulta(sinal)
  function situacoes(r) {
    const mais = no('div', 'geo-more')
    mais.append(no('h3', null, 'Situação das ocorrências'))
    const chaves = ['aberto', 'validacao', 'resolvido', ...(d.resumo.situacoes.expirado ? ['expirado'] : [])]
    for (const s of chaves) {
      const b = botao('row', etiqueta(s), no('b', null, numero(d.resumo.situacoes[s] ?? 0)))
      b.dataset.status = s
      b.disabled = !veLista || (r.situacao != null && r.situacao !== s)
      b.addEventListener('click', () => navegar('lista', { situacao: s }))
      mais.append(b)
    }
    if (can('geral', 'r')) {
      const linha = no('div', 'row')
      const valor = no('b', null, '…')
      linha.append(no('span', null, 'Tempo médio de conserto'), valor)
      mais.append(linha)
      consultaTempo((s) => dados.rpc('admin_painel_geral', { p_filtros: paraServidor(r) }, { sinal: s }))
        .then((x) => { if (!x.velha) valor.textContent = dias(x.dados.atual.tempo_medio) }, () => { valor.textContent = 'Indisponível' })
    }
    return mais
  }

  // ===== sem contorno (D4) =====
  function pintarSemContorno() {
    semContorno.hidden = true
    if (!d || modo !== 'areas') return
    const s = separarContornos(d.bairros)
    if (!s.semContorno.length) return
    const itens = s.semContorno.map((b) => ({ id: b.bairro_id, nome: b.nome ?? SEM_BAIRRO, total: b.total, resolvidos: b.resolvidos }))
    const lista = no('div', 'rank sem-contorno')
    const total = d.pontos.length
    const atual = recorte.atual().bairro
    const ordenados = naTaxa() ? porTaxa(itens) : itens
    lista.append(...ordenados.map((x, i) => itemDoGrupo(x, i, { chave: 'bairro', dim: 'b', total, maior: itens[0].total, atual })))
    corpoSemContorno.replaceChildren(
      no('p', 'info', `Estes bairros têm ocorrências, mas o cadastro ainda não tem o contorno deles.${s.vazios ? ` Outros ${numero(s.vazios)} sem contorno não têm ocorrências neste recorte.` : ''}`),
      lista,
    )
    semContorno.hidden = false
  }

  // ===== matriz =====
  function pintarMatriz() {
    const m = d.matriz
    if (exportarTabela) exportarTabela.disabled = !m.total
    if (!m.total) return corpoMatriz.replaceChildren(vazio())
    const cats = m.categorias.map((c) => c.categoria)
    const pico = Math.max(1, ...m.linhas.flatMap((l) => cats.map((c) => l.celulas[c])))
    const th = (texto, escopo) => { const e = no('th', null, texto); if (escopo) e.scope = escopo; return e }
    const topo = no('tr')
    topo.append(th('Bairro', 'col'), ...cats.map((c) => { const e = th('', 'col'); e.append(arte(c), rotuloCategoria(c)); return e }), th('Total', 'col'))
    const thead = no('thead')
    thead.append(topo)
    const tbody = no('tbody')
    for (const l of m.linhas) {
      const nome = l.nome ?? SEM_BAIRRO
      const tr = no('tr')
      tr.append(th(nome, 'row'))
      for (const c of cats) {
        const v = l.celulas[c]
        const a = v / pico
        const b = botao(v && l.bairro_id == null ? 'sem-filtro' : '', numero(v))
        b.disabled = !v || l.bairro_id == null
        b.dataset.cross = `${l.bairro_id ?? ''},${c}`
        b.setAttribute('aria-label', `${nome}, ${rotuloCategoria(c)}, ${numero(v)}`)
        b.style.background = `hsl(155 51% ${96 - 74 * a}%)`
        b.style.color = a > 0.66 ? 'white' : '#06372b'
        b.addEventListener('click', () => { mapa.esquecerCamera(); mudar({ bairro: l.bairro_id, categoria: c }); window.scrollTo(0, 0) })
        const td = no('td')
        td.append(b)
        tr.append(td)
      }
      tr.append(th(numero(l.total)))
      tbody.append(tr)
    }
    const fim = no('tr')
    fim.append(th('Total', 'row'), ...m.categorias.map((c) => th(numero(c.total))), th(numero(m.total)))
    tbody.append(fim)
    const tabela = no('table', 'matrix')
    tabela.append(thead, tbody)
    const rolagem = no('div', 'scroll')
    rolagem.append(tabela)
    corpoMatriz.replaceChildren(no('p', 'info', 'Selecione um valor para localizar as ocorrências no mapa. Quanto mais escuro o verde, maior o total.'), rolagem)
  }

  // ===== mapa =====
  const mapa = (() => {
    let ativo = true
    let base = null
    let m = null
    let creditar = () => {}
    let pronto = false // camadas no lugar
    let camera = null
    let marcas = new Map()
    let imagens = null
    let geoNoMapa = null
    let falhou = false

    const limparMarcas = () => { for (const x of marcas.values()) x.remove(); marcas = new Map() }

    function limites() {
      const r = recorte.atual()
      const b = new base.maplibregl.LngLatBounds()
      const comGeo = modo === 'areas' ? (contornos.get('geo')?.features ?? []) : []
      const incluir = (c) => { if (typeof c[0] === 'number') b.extend(c); else for (const x of c) incluir(x) }
      if (r.bairro != null) {
        const f = comGeo.find((x) => x.properties.bairro_id === r.bairro)
        if (f) incluir(f.geometry.coordinates)
        else for (const p of d.pontos) b.extend([p.lng, p.lat])
        const c = d.bairros.find((x) => x.bairro_id === r.bairro)?.centro
        if (b.isEmpty() && c) b.extend([c.lng, c.lat])
        return b
      }
      const comDados = new Set(d.bairros.filter((x) => x.total).map((x) => x.bairro_id))
      for (const f of comGeo) if (comDados.has(f.properties.bairro_id)) incluir(f.geometry.coordinates)
      for (const x of d.bairros) if (x.total && x.centro) b.extend([x.centro.lng, x.centro.lat])
      return b
    }
    function enquadrar(animado = false) {
      if (!m || !d) return
      const b = limites()
      if (b.isEmpty()) return m.jumpTo({ center: CENTRO, zoom: 12.45 })
      const [[o, s], [l, n]] = b.toArray()
      if (o === l && s === n) return m.jumpTo({ center: [o, s], zoom: 14.3 })
      m.fitBounds(b, {
        maxZoom: 15, duration: animado ? 400 : 0,
        padding: modo === 'areas' ? { left: 24, right: 30, top: 120, bottom: 90 } : { left: 69, right: 69, top: 119, bottom: 99 },
      })
    }

    // Um elemento por grupo visível; os pinos soltos são uma camada.
    function sincronizar() {
      if (!m || !pronto) return
      const visiveis = new Set()
      if (modo === 'points') {
        for (const f of m.querySourceFeatures('events', { filter: ['has', 'point_count'] })) {
          const { cluster_id: id, point_count: n } = f.properties
          const pt = f.geometry.coordinates
          const chave = `${id}:${n}`
          visiveis.add(chave)
          if (marcas.has(chave)) continue
          const el = botao('bubble', numero(n))
          el.title = `Ampliar grupo · ${contagem(n, 'ocorrência', 'ocorrências')}`
          el.setAttribute('aria-label', el.title)
          el.style.width = el.style.height = tamanhoDoGrupo(n, 1.38, 60) + 'px'
          const deste = m
          el.addEventListener('click', async () => {
            const zoom = await deste.getSource('events').getClusterExpansionZoom(id).catch(() => null)
            if (zoom != null && m === deste) m.easeTo({ center: pt, zoom: Math.min(19, zoom + 0.3) })
          })
          marcas.set(chave, base.marcador(el, pt, m))
        }
      }
      for (const [k, x] of marcas) if (!visiveis.has(k)) { x.remove(); marcas.delete(k) }
    }

    const pontoDe = (f) => d?.pontos[f.properties.i]
    function abrirPonto(p) {
      if (p) abrirDetalhe(p, { can, navegar, avisar, bairroId: bairroDoPonto(p, d.bairros) })
    }
    function escolherNoCalor(e) {
      let melhor = TOLERANCIA
      let achado = null
      for (const p of d.pontos) {
        const q = m.project([p.lng, p.lat])
        const dist = Math.hypot(q.x - e.point.x, q.y - e.point.y)
        if (dist < melhor) { melhor = dist; achado = p }
      }
      const id = achado && bairroDoPonto(achado, d.bairros)
      if (id == null) return
      if (recorte.atual().bairro === id) { if (veLista) navegar('lista') } else filtrar('bairro', id)
    }

    const visivel = (v) => (v ? 'visible' : 'none')
    function montarCamadas() {
      base.porImagens(m, imagens)
      const nada = { type: 'FeatureCollection', features: [] }
      m.addSource('events', { type: 'geojson', data: nada, cluster: true, clusterRadius: 36, clusterMaxZoom: 16 })
      m.addLayer({ id: 'anchor', source: 'events', type: 'circle', paint: { 'circle-radius': 1, 'circle-opacity': 0 } })
      const emblema = ['==', ['slice', ['get', 'img'], 0, 7], 'emblema']
      m.addLayer({
        id: 'pinos', source: 'events', type: 'symbol', filter: ['!', ['has', 'point_count']],
        layout: {
          'icon-image': ['get', 'img'], 'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'icon-size': ['case', emblema, 1, ESCALA_DO_PINO],
          'icon-anchor': ['case', emblema, 'center', 'bottom'],
          'icon-offset': ['case', emblema, ['literal', [0, 0]], ['literal', [0, DESLOCAMENTO_PINO]]],
        },
      })
      m.addSource('density', { type: 'geojson', data: nada })
      m.addLayer({
        id: 'heat', type: 'heatmap', source: 'density',
        paint: {
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 10, 19, 12, 34, 14, 43, 17, 65],
          'heatmap-opacity': 0.84,
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(36,172,185,0)', 0.05, 'rgba(24,170,183,0.4)', 0.17, '#13bdac', 0.32, '#8fe379', 0.48, '#ffe665', 0.66, '#ff9d38', 0.83, '#fa5240', 1, '#c91f51'],
        },
      }, 'bairro')
      m.addSource('limits', { type: 'geojson', data: nada })
      m.addLayer({ id: 'district-fill', source: 'limits', type: 'fill', paint: { 'fill-opacity': 0.79, 'fill-color': SEM_DADOS } }, 'bairro')
      m.addLayer({ id: 'district-stroke', source: 'limits', type: 'line', paint: { 'line-color': '#ffffff', 'line-width': 1.65 } }, 'bairro')
      m.addSource('area-centers', { type: 'geojson', data: nada })
      m.addLayer({
        id: 'area-label', type: 'symbol', source: 'area-centers',
        layout: { 'symbol-sort-key': ['get', 'rank'], 'text-field': ['get', 'name'], 'text-font': ['Arial'], 'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10, 13, 13, 16, 17], 'text-max-width': 8, 'text-padding': 2 },
        paint: { 'text-color': '#073b33', 'text-halo-color': '#ffffff', 'text-halo-width': 1.8 },
      })
      pronto = true
    }

    function ouvir() {
      const tela = m.getCanvas()
      m.on('render', () => { if (pronto && m.isSourceLoaded('events')) sincronizar() })
      m.on('moveend', () => { camera = { center: m.getCenter(), zoom: m.getZoom(), bairro: recorte.atual().bairro } })
      m.on('mousemove', 'pinos', (e) => {
        const p = pontoDe(e.features[0])
        tela.style.cursor = 'pointer'
        if (p) tela.title = `${rotuloCategoria(p.categoria)} · ${p.bairro ?? SEM_BAIRRO} · ${rotuloSituacao(p.situacao)}`
      })
      m.on('mouseleave', 'pinos', () => { tela.style.cursor = ''; tela.title = '' })
      m.on('click', 'pinos', (e) => abrirPonto(pontoDe(e.features[0])))
      // Teclado: Enter abre o pino mais perto do centro (como no app).
      tela.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || modo !== 'points' || !pronto || !d) return
        const cx = tela.clientWidth / 2
        const cy = tela.clientHeight / 2
        const perto = m.queryRenderedFeatures([[cx - 40, cy - 40], [cx + 40, cy + 40 + PINO.altura]], { layers: ['pinos'] })
        const itens = perto.map((f) => { const q = m.project(f.geometry.coordinates); return { xy: [q.x, q.y - CENTRO_DO_PINO], valor: f } })
        const f = pinoMaisPerto(itens, [cx, cy])
        if (!f) return
        e.preventDefault() // senão o mesmo Enter aperta o botão de fechar do diálogo, que recebe o foco
        abrirPonto(pontoDe(f))
      })
      m.on('click', (e) => { if (modo === 'heat' && d) escolherNoCalor(e) })

      const dica = new base.maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'area-tip' })
      const ler = (e) => {
        const { bairro_id: id, nome } = e.features[0].properties
        return { id, nome, ...(d.bairros.find((b) => b.bairro_id === id) ?? { total: 0, resolvidos: 0 }) }
      }
      m.on('mousemove', 'district-fill', (e) => {
        if (!d) return // trocando de recorte: o total antigo não vale
        const x = ler(e)
        tela.style.cursor = x.total ? 'pointer' : ''
        const texto = no('div')
        texto.append(no('strong', null, x.nome), no('br'))
        if (x.total) texto.append(contagem(x.total, 'ocorrência', 'ocorrências'), no('br'), `${contagem(x.resolvidos, 'resolvida', 'resolvidas')} · ${parte(x.resolvidos, x.total)}`)
        else texto.append('Sem dados neste recorte')
        dica.setLngLat(e.lngLat).setDOMContent(texto).addTo(m)
        m.setPaintProperty('district-stroke', 'line-width', ['case', ['==', ['get', 'bairro_id'], x.id], 3, 1.65])
      })
      m.on('mouseleave', 'district-fill', () => { tela.style.cursor = ''; dica.remove(); m.setPaintProperty('district-stroke', 'line-width', 1.65) })
      m.on('click', 'district-fill', (e) => {
        const x = d ? ler(e) : { total: 0 }
        if (x.total) filtrar('bairro', recorte.atual().bairro === x.id ? null : x.id)
      })
      m.on('remove', () => dica.remove())
      let avisou = false
      m.on('error', (e) => {
        console.error(e.error)
        if (!avisou) { avisou = true; avisar('Falha ao carregar parte do mapa. Confira a conexão.') }
      })
    }

    function pintarModo() {
      if (!pronto) return
      const areas = modo === 'areas'
      m.setLayoutProperty('bairro', 'visibility', visivel(!areas))
      for (const id of ['area-label', 'district-fill', 'district-stroke']) m.setLayoutProperty(id, 'visibility', visivel(areas))
      m.setLayoutProperty('heat', 'visibility', visivel(modo === 'heat'))
      m.setLayoutProperty('pinos', 'visibility', visivel(modo === 'points'))
      creditar(areas)
      if (areas && d) {
        const escala = criarEscala({ taxa, maior: maiorBairro() })
        const cores = d.bairros.filter((b) => b.tem_contorno).flatMap((b) => [b.bairro_id, escala.cor(b.total, b.resolvidos)])
        m.setPaintProperty('district-fill', 'fill-color', cores.length ? ['match', ['get', 'bairro_id'], ...cores, SEM_DADOS] : SEM_DADOS)
        const geo = contornos.get('geo')
        if (geo && geoNoMapa !== geo) { m.getSource('limits').setData(geo); geoNoMapa = geo }
      }
      sincronizar()
    }

    function pintarDados() {
      if (!pronto || !d) return
      const dadosDosPontos = pontosParaMapa(d.pontos)
      limparMarcas()
      m.getSource('events').setData(dadosDosPontos)
      m.getSource('density').setData(dadosDosPontos)
      const forca = Math.min(2.8, Math.max(0.018, 1.16 / Math.sqrt(Math.max(1, d.pontos.length))))
      m.setPaintProperty('heat', 'heatmap-intensity', ['interpolate', ['exponential', 1.7], ['zoom'], 10, forca * 0.28, 12, forca, 14, forca * 2.8, 17, 1.9, 19, 2.4])
      m.getSource('area-centers').setData({
        type: 'FeatureCollection',
        features: d.bairros.filter((b) => b.tem_contorno && b.centro).map((b, i) => ({
          type: 'Feature', geometry: { type: 'Point', coordinates: [b.centro.lng, b.centro.lat] }, properties: { name: b.nome, rank: i },
        })),
      })
      pintarModo()
    }

    function criar() {
      m?.remove()
      limparMarcas()
      pronto = false
      geoNoMapa = null
      aviso.hidden = false
      caixaMapa.replaceChildren()
      const novo = base.criarMapaDoPainel(caixaMapa, { center: CENTRO, zoom: 12.45 })
      m = novo.mapa
      creditar = novo.creditarBairros
      const deste = m
      ouvir()
      if (camera && camera.bairro === recorte.atual().bairro) m.jumpTo(camera)
      else enquadrar()
      m.on('load', () => {
        if (m !== deste) return
        montarCamadas()
        pintarDados()
        m.once('idle', () => { aviso.hidden = true })
      })
    }

    return {
      esquecerCamera() { camera = null },
      enquadrar,
      pintarModo,
      // Dados novos: recorta a câmera só quando o bairro mudou (kit: camera.b).
      async mostrar() {
        if (falhou) return
        try {
          if (!base) {
            const mod = await import('../mapa-base.js')
            imagens = await mod.carregarImagens()
            if (!ativo) return
            base = mod
          }
          if (!m) return criar()
          if (!camera || camera.bairro !== recorte.atual().bairro) enquadrar()
          pintarDados()
        } catch (e) {
          console.error(e)
          if (!ativo) return
          falhou = true
          aviso.hidden = false
          aviso.setAttribute('role', 'alert')
          aviso.textContent = 'Não foi possível abrir o mapa. Confira a conexão e recarregue a página.'
        }
      },
      vazio() { limparMarcas(); if (pronto) for (const f of ['events', 'density']) m.getSource(f).setData({ type: 'FeatureCollection', features: [] }) },
      recriar() { if (m) criar() },
      dispose() { ativo = false; limparMarcas(); m?.remove(); m = null },
    }
  })()

  const maiorBairro = () => Math.max(0, ...d.bairros.filter((b) => b.bairro_id != null).map((b) => b.total))

  // ===== modos =====
  function pintarModo() {
    abas.replaceChildren(...MODOS.map(([k, t, ic]) => {
      const b = botao('', icone(ic), t)
      b.dataset.layer = k
      b.setAttribute('aria-pressed', String(modo === k))
      b.addEventListener('click', () => { trocarModo(k); abas.querySelector(`[data-layer=${k}]`).focus() })
      return b
    }))
    const areas = modo === 'areas'
    geobox.classList.toggle('byArea', areas)
    medida.hidden = !areas
    medida.replaceChildren(...[['total', 'Quantidade', false], ['rate', 'Taxa de resolução', true]].map(([k, t, v]) => {
      const b = botao('', t)
      b.dataset.measure = k
      b.setAttribute('aria-pressed', String(taxa === v))
      b.addEventListener('click', () => {
        taxa = v
        if (v && recorte.atual().situacao != null) { avisar('A taxa inclui todas as situações.'); mudar({ situacao: null }) }
        pintarModo()
        medida.querySelector(`[data-measure=${k}]`).focus()
      })
      return b
    }))
    travarSituacao(naTaxa())
    pintarLegenda()
    info.textContent = d ? textoDoModo({ modo, taxa, contagemBairros: separarContornos(d.bairros) }) : ''
    pintarLateral()
    pintarSemContorno()
    mapa.pintarModo()
  }
  function pintarLegenda() {
    if (modo === 'points') {
      const expiradas = d?.resumo.situacoes.expirado
      return legenda.replaceChildren(no('span', null, 'Toque nos grupos para ampliar e nos pinos para ver detalhes.' + (expiradas ? ' Emblema sem pino: expirada.' : '')))
    }
    if (modo === 'heat') return legenda.replaceChildren(no('span', null, 'Menor'), no('b'), no('span', null, 'Maior concentração'))
    const chaves = no('div', 'keys')
    const chave = (cor, t) => { const s = no('span'); const i = no('i'); i.style.background = cor; s.append(i, t); return s }
    const e = d ? criarEscala({ taxa, maior: maiorBairro() }) : null
    if (e && d.pontos.length) chaves.append(...e.rotulos.map((t, i) => chave(e.cores[i], t)))
    chaves.append(chave(SEM_DADOS, 'Sem dados'))
    legenda.replaceChildren(no('strong', null, taxa ? 'Taxa de resolução' : 'Quantidade de ocorrências'), chaves)
  }
  function trocarModo(k) {
    modo = k
    taxa = false
    guardarCamada(CAMADA_DO_MODO[k])
    pintarModo()
  }
  centralizar.addEventListener('click', () => mapa.enquadrar(true))

  // ===== dados =====
  // Pontos, bairros e matriz juntos: a tela troca de uma vez, sempre com os três do mesmo recorte.
  const bloco = criarBloco({
    alvos: [leiaute, matriz, semContorno],
    sinal,
    async pedir(s) {
      d = null
      consultaTempo.cancelar()
      const args = { p_filtros: paraServidor(recorte.atual()) }
      const [pontos, bairros, m, geo] = await Promise.all([
        dados.rpc('admin_mapa_pontos', args, { sinal: s }),
        dados.rpc('admin_mapa_bairros', { ...args, p_area: 'mapa' }, { sinal: s }),
        dados.rpc('admin_matriz_bairro_categoria', args, { sinal: s }),
        contornos.get('geo') ?? dados.rpc('admin_bairros_contornos', {}, { sinal: s }),
      ])
      return { pontos: pontos.pontos, bairros, matriz: m, geo }
    },
    pintar({ geo, ...r }) {
      contornos.set('geo', geo)
      d = { ...r, resumo: resumoDosPontos(r.pontos) }
      definirBairros(d.bairros)
      semNada.hidden = d.pontos.length > 0
      nota.replaceChildren(linhaInfo(notaDoMapa(d.resumo.situacoes)))
      pintarMatriz()
      pintarModo()
      mapa.mostrar()
    },
    // Nada do recorte anterior fica na tela como se fosse deste.
    aoFalhar(e, tentar) {
      mapa.vazio()
      semNada.hidden = true
      semContorno.hidden = true
      lateral.replaceChildren(estadoDoErro(e, tentar))
      corpoMatriz.replaceChildren(vazio('Indisponível.'))
      nota.replaceChildren()
      pintarLegenda()
      aviso.hidden = true
    },
  })
  pintarModo()
  bloco.carregar()

  return {
    aoMudarRecorte: bloco.carregar,
    aoMudarTema: () => mapa.recriar(),
    exportar: () => abrirExportar(),
    dispose() { controle.abort(); mapa.dispose(); travarSituacao(false) },
  }
}
