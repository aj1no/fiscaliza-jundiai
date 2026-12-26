// O mapa de um par das recorrências (kit: geometry, center e mount, recorrencias.js): A é o conserto, B é a ocorrência nova, com a
// linha entre eles e o círculo do raio em volta de A. Só desenha: quem escolhe o par é telas/recorrencias.js. Baixado sob demanda.
import { no } from '../dom.js'
import { criarMapaDaConta, maplibregl } from './mapa-base.js'

const JUNDIAI = [-46.885, -23.186] // o centro do kit, sem par escolhido
const feicao = (type, coordinates) => ({ type: 'Feature', properties: {}, geometry: { type, coordinates } })

// aoAbrir(lado) ou nulo: sem acesso à lista os marcadores não são botões.
export function criarMapaDoPar(caixa, { aoAbrir }) {
  const m = criarMapaDaConta(caixa, JUNDIAI)
  m.scrollZoom.disable()
  m.addControl(new maplibregl.ScaleControl({ maxWidth: 84, unit: 'metric' }), 'bottom-left')
  let par = null
  let pinos = []
  const dados = () => ({ type: 'FeatureCollection', features: par ? [feicao('Polygon', [par.circulo]), feicao('LineString', [par.a, par.b].map((p) => [p.lng, p.lat]))] : [] })
  m.on('load', () => {
    m.addSource('pair', { type: 'geojson', data: dados() })
    const camada = (id, type, forma, paint) => m.addLayer({ id, type, source: 'pair', filter: ['==', '$type', forma], paint })
    camada('radius', 'fill', 'Polygon', { 'fill-color': '#00a875', 'fill-opacity': 0.16 })
    camada('radius-border', 'line', 'Polygon', { 'line-color': '#00976c', 'line-width': 2, 'line-dasharray': [3, 2] })
    camada('pair-line', 'line', 'LineString', { 'line-color': '#844ec1', 'line-width': 3 })
  })
  function enquadrar() {
    if (!par) return
    const limites = new maplibregl.LngLatBounds()
    for (const p of [[par.a.lng, par.a.lat], [par.b.lng, par.b.lat], ...par.circulo]) limites.extend(p)
    m.fitBounds(limites, { padding: { top: 56, right: 48, bottom: 44, left: 50 }, maxZoom: 19, duration: 0 })
  }
  const observador = new ResizeObserver(() => { m.resize(); enquadrar() })
  observador.observe(caixa)

  return {
    enquadrar,
    // { a, b, circulo, titulos: [A, B] } ou nulo; a e b têm lat e lng.
    mostrar(novo) {
      par = novo
      for (const p of pinos) p.remove()
      pinos = []
      m.getSource('pair')?.setData(dados())
      if (!par) return m.jumpTo({ center: JUNDIAI, zoom: 11 })
      enquadrar()
      pinos = [par.a, par.b].map((p, lado) => {
        const e = no(aoAbrir ? 'button' : 'span', 'recur-marker')
        e.append(no('span', 'recur-dot' + (lado ? ' newer' : ''), lado ? 'B' : 'A'))
        e.title = par.titulos[lado]
        if (aoAbrir) { e.type = 'button'; e.addEventListener('click', () => aoAbrir(lado)) }
        const pino = new maplibregl.Marker({ element: e, anchor: lado ? 'top' : 'bottom' }).setLngLat([p.lng, p.lat]).addTo(m)
        e.setAttribute('aria-label', (aoAbrir ? 'Abrir ' : '') + par.titulos[lado]) // depois do marcador, que põe o dele
        if (!aoAbrir) e.setAttribute('role', 'img')
        return pino
      })
    },
    remover() { observador.disconnect(); m.remove() },
  }
}
