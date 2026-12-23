// O mapa grande (kit: mountGeo, dash.js:238-323): câmera, camadas, grupos, pinos, calor e contornos. Lê da
// tela só o que está em `vista` {modo, taxa, bairro, d}; d é nulo enquanto não há resposta que valha.
import { no } from '../dom.js'
import { pinoMaisPerto } from '../v5/pinos.js'
import { SEM_BAIRRO, contagem, numero, parte, rotuloCategoria, rotuloSituacao } from './formato.js'
import { SEM_DADOS, criarEscala, maiorTotal, pontosParaMapa, tamanhoDoGrupo } from './mapa-classes.js'
import { botao } from './pecas.js'

const CENTRO = [-46.88, -23.187]
const ESCALA_DO_PINO = 40 / 58 // o pino do kit tem 40 px de largura; o desenho tem 58
const TOLERANCIA = 36
const NADA = { type: 'FeatureCollection', features: [] }
const CONTORNO = ['area-label', 'district-fill', 'district-stroke']

export function criarControleDoMapa({ caixa, aviso, vista, contornos, avisar, aoAbrirPonto, aoEscolherNoCalor, aoEscolherArea, importar = () => import('./mapa-base.js') }) {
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
  let dica = null

  const limparMarcas = () => { for (const x of marcas.values()) x.remove(); marcas = new Map() }

  // O mapa de agora sai da página, com a dica e os grupos dele.
  function soltar() {
    dica?.remove()
    limparMarcas()
    m?.remove()
    m = null
    pronto = false
  }

  function limites() {
    const b = new base.maplibregl.LngLatBounds()
    const comGeo = vista.modo === 'areas' ? (contornos.get('geo')?.features ?? []) : []
    const incluir = (c) => { if (typeof c[0] === 'number') b.extend(c); else for (const x of c) incluir(x) }
    if (vista.bairro != null) {
      const f = comGeo.find((x) => x.properties.bairro_id === vista.bairro)
      if (f) incluir(f.geometry.coordinates)
      else for (const p of vista.d.pontos) b.extend([p.lng, p.lat])
      const c = vista.d.bairros.find((x) => x.bairro_id === vista.bairro)?.centro
      if (b.isEmpty() && c) b.extend([c.lng, c.lat])
      return b
    }
    const comDados = new Set(vista.d.bairros.filter((x) => x.total).map((x) => x.bairro_id))
    for (const f of comGeo) if (comDados.has(f.properties.bairro_id)) incluir(f.geometry.coordinates)
    for (const x of vista.d.bairros) if (x.total && x.centro) b.extend([x.centro.lng, x.centro.lat])
    return b
  }
  function enquadrar(animado = false) {
    if (!m || !vista.d) return
    const b = limites()
    if (b.isEmpty()) return m.jumpTo({ center: CENTRO, zoom: 12.45 })
    const [[o, s], [l, n]] = b.toArray()
    if (o === l && s === n) return m.jumpTo({ center: [o, s], zoom: 14.3 })
    m.fitBounds(b, {
      maxZoom: 15, duration: animado ? 400 : 0,
      padding: vista.modo === 'areas' ? { left: 24, right: 30, top: 120, bottom: 90 } : { left: 69, right: 69, top: 119, bottom: 99 },
    })
  }

  // Um elemento por grupo visível; os pinos soltos são uma camada.
  function sincronizar() {
    if (!m || !pronto) return
    // Com a fonte ainda por carregar, os grupos são os dos dados antigos: o próximo 'render' volta aqui.
    if (vista.modo === 'points' && !m.isSourceLoaded('events')) return
    const visiveis = new Set()
    if (vista.modo === 'points') {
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

  // Pelo protocolo: o desenho na tela pode ser da lista anterior.
  const pontoDe = (f) => vista.d?.pontos.find((p) => p.protocolo === f.properties.protocolo)
  function abrirPonto(p) {
    if (p) aoAbrirPonto(p)
  }
  function escolherNoCalor(e) {
    let melhor = TOLERANCIA
    let achado = null
    for (const p of vista.d.pontos) {
      const q = m.project([p.lng, p.lat])
      const dist = Math.hypot(q.x - e.point.x, q.y - e.point.y)
      if (dist < melhor) { melhor = dist; achado = p }
    }
    const id = achado?.bairro_id
    if (id == null) return
    aoEscolherNoCalor(id)
  }

  const visivel = (v) => (v ? 'visible' : 'none')
  function montarCamadas() {
    base.porImagens(m, imagens)
    m.addSource('events', { type: 'geojson', data: NADA, cluster: true, clusterRadius: 36, clusterMaxZoom: 16 })
    m.addLayer({ id: 'anchor', source: 'events', type: 'circle', paint: { 'circle-radius': 1, 'circle-opacity': 0 } })
    const emblema = ['==', ['slice', ['get', 'img'], 0, 7], 'emblema']
    m.addLayer({
      id: 'pinos', source: 'events', type: 'symbol', filter: ['!', ['has', 'point_count']],
      layout: {
        'icon-image': ['get', 'img'], 'icon-allow-overlap': true, 'icon-ignore-placement': true,
        'icon-size': ['case', emblema, 1, ESCALA_DO_PINO],
      },
    })
    m.addSource('density', { type: 'geojson', data: NADA })
    m.addLayer({
      id: 'heat', type: 'heatmap', source: 'density',
      paint: {
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 10, 19, 12, 34, 14, 43, 17, 65],
        'heatmap-opacity': 0.84,
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(36,172,185,0)', 0.05, 'rgba(24,170,183,0.4)', 0.17, '#13bdac', 0.32, '#8fe379', 0.48, '#ffe665', 0.66, '#ff9d38', 0.83, '#fa5240', 1, '#c91f51'],
      },
    }, 'bairro')
    m.addSource('limits', { type: 'geojson', data: NADA })
    m.addLayer({ id: 'district-fill', source: 'limits', type: 'fill', paint: { 'fill-opacity': 0.79, 'fill-color': SEM_DADOS } }, 'bairro')
    m.addLayer({ id: 'district-stroke', source: 'limits', type: 'line', paint: { 'line-color': '#ffffff', 'line-width': 1.65 } }, 'bairro')
    m.addSource('area-centers', { type: 'geojson', data: NADA })
    m.addLayer({
      id: 'area-label', type: 'symbol', source: 'area-centers',
      layout: { 'symbol-sort-key': ['get', 'rank'], 'text-field': ['get', 'name'], 'text-font': ['Arial'], 'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10, 13, 13, 16, 17], 'text-max-width': 8, 'text-padding': 2 },
      paint: { 'text-color': '#073b33', 'text-halo-color': '#ffffff', 'text-halo-width': 1.8 },
    })
    pronto = true
  }

  function ouvir() {
    const tela = m.getCanvas()
    m.on('render', () => { sincronizar() })
    m.on('moveend', () => { camera = { center: m.getCenter(), zoom: m.getZoom(), bairro: vista.bairro } })
    m.on('mousemove', 'pinos', (e) => {
      const p = pontoDe(e.features[0])
      tela.style.cursor = 'pointer'
      if (p) tela.title = `${rotuloCategoria(p.categoria)} · ${p.bairro ?? SEM_BAIRRO} · ${rotuloSituacao(p.situacao)}`
    })
    m.on('mouseleave', 'pinos', () => { tela.style.cursor = ''; tela.title = '' })
    m.on('click', 'pinos', (e) => abrirPonto(pontoDe(e.features[0])))
    // Teclado: Enter abre o pino mais perto do centro (como no app).
    tela.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || vista.modo !== 'points' || !pronto || !vista.d) return
      const cx = tela.clientWidth / 2
      const cy = tela.clientHeight / 2
      const perto = m.queryRenderedFeatures([[cx - 40, cy - 40], [cx + 40, cy + 40]], { layers: ['pinos'] })
      const itens = perto.map((f) => { const q = m.project(f.geometry.coordinates); return { xy: [q.x, q.y], valor: f } })
      const f = pinoMaisPerto(itens, [cx, cy])
      if (!f) return
      e.preventDefault() // senão o mesmo Enter aperta o botão de fechar do diálogo, que recebe o foco
      abrirPonto(pontoDe(f))
    })
    m.on('click', (e) => { if (vista.modo === 'heat' && vista.d) escolherNoCalor(e) })

    dica = new base.maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'area-tip' })
    const ler = (e) => {
      const { bairro_id: id, nome } = e.features[0].properties
      return { id, nome, ...(vista.d.bairros.find((b) => b.bairro_id === id) ?? { total: 0, resolvidos: 0 }) }
    }
    m.on('mousemove', 'district-fill', (e) => {
      if (!vista.d) return // trocando de recorte: o total antigo não vale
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
      const x = vista.d ? ler(e) : { total: 0 }
      if (x.total) aoEscolherArea(x.id)
    })
    let avisou = false
    m.on('error', (e) => {
      console.error(e.error)
      if (!avisou) { avisou = true; avisar('Falha ao carregar parte do mapa. Confira a conexão.') }
    })
  }

  function pintarModo() {
    if (!pronto) return
    const areas = vista.modo === 'areas'
    m.setLayoutProperty('bairro', 'visibility', visivel(!areas))
    // Sem resposta que valha, sem contornos: a cor seria a do recorte anterior, e cinza quer dizer "Sem dados".
    for (const id of CONTORNO) m.setLayoutProperty(id, 'visibility', visivel(areas && vista.d))
    m.setLayoutProperty('heat', 'visibility', visivel(vista.modo === 'heat'))
    m.setLayoutProperty('pinos', 'visibility', visivel(vista.modo === 'points'))
    creditar(areas)
    if (areas && vista.d) {
      const escala = criarEscala({ taxa: vista.taxa, maior: maiorTotal(vista.d.bairros) })
      const cores = vista.d.bairros.filter((b) => b.tem_contorno).flatMap((b) => [b.bairro_id, escala.cor(b.total, b.resolvidos)])
      m.setPaintProperty('district-fill', 'fill-color', cores.length ? ['match', ['get', 'bairro_id'], ...cores, SEM_DADOS] : SEM_DADOS)
      const geo = contornos.get('geo')
      if (geo && geoNoMapa !== geo) { m.getSource('limits').setData(geo); geoNoMapa = geo }
    }
    sincronizar()
  }

  function pintarDados() {
    if (!pronto) return
    if (!vista.d) return pintarModo()
    const dadosDosPontos = pontosParaMapa(vista.d.pontos)
    limparMarcas()
    m.getSource('events').setData(dadosDosPontos)
    m.getSource('density').setData(dadosDosPontos)
    const forca = Math.min(2.8, Math.max(0.018, 1.16 / Math.sqrt(Math.max(1, vista.d.pontos.length))))
    m.setPaintProperty('heat', 'heatmap-intensity', ['interpolate', ['exponential', 1.7], ['zoom'], 10, forca * 0.28, 12, forca, 14, forca * 2.8, 17, 1.9, 19, 2.4])
    m.getSource('area-centers').setData({
      type: 'FeatureCollection',
      features: vista.d.bairros.filter((b) => b.tem_contorno && b.centro).map((b, i) => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [b.centro.lng, b.centro.lat] }, properties: { name: b.nome, rank: i },
      })),
    })
    pintarModo()
  }

  function criar() {
    soltar()
    geoNoMapa = null
    avisoDeEspera()
    caixa.replaceChildren()
    const novo = base.criarMapaDoPainel(caixa, { center: CENTRO, zoom: 12.45 })
    m = novo.mapa
    creditar = novo.creditarBairros
    const deste = m
    ouvir()
    if (camera && camera.bairro === vista.bairro) m.jumpTo(camera)
    else enquadrar()
    m.on('load', () => {
      if (m !== deste) return
      montarCamadas()
      pintarDados()
      m.once('idle', () => { aviso.hidden = true })
    })
  }

  function avisoDeEspera() {
    aviso.hidden = false
    aviso.setAttribute('role', 'status')
    aviso.replaceChildren()
    aviso.textContent = 'Carregando mapa…'
  }
  function aoNaoAbrir(e) {
    console.error(e)
    if (!ativo) return
    soltar()
    falhou = true
    aviso.hidden = false
    aviso.setAttribute('role', 'alert')
    const outra = no('button', 'btn', 'Tentar novamente')
    outra.type = 'button'
    outra.addEventListener('click', () => { falhou = false; avisoDeEspera(); mostrar() })
    aviso.replaceChildren(no('span', null, 'Não foi possível abrir o mapa. Confira a conexão e tente de novo ou recarregue a página.'), outra)
  }
  // Dados novos: recorta a câmera só quando o bairro mudou (kit: camera.b).
  async function mostrar() {
    if (falhou) return
    try {
      if (!base) {
        const mod = await importar()
        imagens = await mod.carregarImagens()
        if (!ativo) return
        base = mod
      }
      if (!m) return criar()
      if (!camera || camera.bairro !== vista.bairro) enquadrar()
      pintarDados()
    } catch (e) { aoNaoAbrir(e) }
  }

  return {
    esquecerCamera() { camera = null },
    enquadrar,
    pintarModo,
    mostrar,
    // A leitura falhou: nada do recorte anterior fica no mapa. O aviso de que o mapa não abriu continua.
    vazio() {
      if (!falhou) aviso.hidden = true
      if (!pronto) return
      dica?.remove()
      limparMarcas()
      for (const f of ['events', 'density']) m.getSource(f).setData(NADA)
      pintarModo()
    },
    recriar() { if (m) try { criar() } catch (e) { aoNaoAbrir(e) } },
    dispose() { ativo = false; soltar() },
  }
}
