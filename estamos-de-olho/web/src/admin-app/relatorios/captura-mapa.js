// A imagem do mapa do relatório (kit: capture() em relatorios.js): um MapLibre fora da vista, com a cartografia clara do painel, que vira
// um canvas de 1424 × 560 e sai da página. Só vale a captura do último pedido. Um pedaço do mapa que não veio é falha: a folha nunca
// leva um mapa pela metade.
import { no } from '../../dom.js'

export const PRAZO_MS = 16000
const [LARGURA, ALTURA] = [1424, 560]
const CENTRO = [-46.88, -23.187]
const velha = () => Object.assign(new Error('captura descartada'), { velha: true })

function camadas({ modo, pontos }) {
  if (modo === 'districts' || modo === 'resolution') {
    return [
      { id: 'relatorio-areas', type: 'fill', source: 'relatorio', paint: { 'fill-color': ['get', 'cor'], 'fill-opacity': 0.8 } },
      { id: 'relatorio-contornos', type: 'line', source: 'relatorio', paint: { 'line-color': '#16604c', 'line-width': 1.25 } },
    ]
  }
  if (modo === 'heat') {
    return [{
      id: 'relatorio-calor', type: 'heatmap', source: 'relatorio',
      paint: { 'heatmap-radius': 22, 'heatmap-intensity': Math.min(1, 36 / Math.max(1, pontos.length)), 'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.15, '#65dfb2', 0.5, '#ffc554', 1, '#eb5142'] },
    }]
  }
  return [{ id: 'relatorio-pontos', type: 'circle', source: 'relatorio', paint: { 'circle-radius': 4, 'circle-color': '#036256', 'circle-opacity': 0.7, 'circle-stroke-width': 1, 'circle-stroke-color': '#ffffff' } }]
}
const objetos = ({ modo, areas, pontos }) => (modo === 'districts' || modo === 'resolution'
  ? areas.map((a) => ({ type: 'Feature', geometry: a.geometria, properties: { cor: a.cor } }))
  : pontos.map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: {} })))

// O mapa já abre enquadrado: vindo de outro zoom, um nome do mapa de fundo às vezes ficava com o espaçamento de lá, e a folha mudava.
function vistaDe(base, { areas, pontos }) {
  const limites = new base.maplibregl.LngLatBounds()
  const incluir = (c) => { if (typeof c[0] === 'number') limites.extend(c); else for (const x of c) incluir(x) }
  incluir(pontos)
  for (const a of areas) incluir(a.geometria.coordinates)
  return limites.isEmpty() ? { center: CENTRO, zoom: 11 } : { bounds: limites, fitBoundsOptions: { padding: 20, maxZoom: 16 } }
}

// raiz: onde o mapa escondido fica enquanto é desenhado.
export function criarCaptura({ raiz, importar = () => import('../mapa-base.js') }) {
  let atual = null // { chave, promessa, largar }

  function capturar(desenho) {
    let largar
    const promessa = new Promise((ok, falhar) => {
      let mapa = null
      let fim = false
      const caixa = no('div', 'r-hidden-map')
      const encerrar = (fn) => {
        if (fim) return
        fim = true
        clearTimeout(prazo)
        try { fn() } catch (e) { falhar(e) }
        mapa?.remove() // largado ou com falha, é aqui que a leitura guardada do mapa de fundo é esquecida (mapa-base.js)
        caixa.remove()
      }
      const falha = () => encerrar(() => falhar(new Error('mapa indisponível')))
      const prazo = setTimeout(falha, PRAZO_MS)
      largar = () => encerrar(() => falhar(velha()))
      importar().then((base) => {
        if (fim) return
        raiz.append(caixa)
        mapa = base.criarMapaDoRelatorio(caixa, vistaDe(base, desenho))
        mapa.on('error', falha)
        mapa.on('load', () => {
          if (fim) return
          mapa.addSource('relatorio', { type: 'geojson', data: { type: 'FeatureCollection', features: objetos(desenho) } })
          for (const c of camadas(desenho)) mapa.addLayer(c)
          mapa.once('idle', () => encerrar(() => {
            const imagem = document.createElement('canvas')
            imagem.width = LARGURA
            imagem.height = ALTURA
            imagem.getContext('2d').drawImage(mapa.getCanvas(), 0, 0, LARGURA, ALTURA)
            ok(imagem)
          }))
        })
      }).catch(falha)
    })
    return { promessa, largar }
  }

  return {
    // chave: o que muda o desenho. A mesma devolve a captura feita ou em curso; outra descarta a de antes ({ velha: true }).
    pedir(chave, desenho) {
      if (atual?.chave === chave) return atual.promessa
      atual?.largar()
      const minha = { chave, ...capturar(desenho) }
      atual = minha
      minha.promessa.catch(() => { if (atual === minha) atual = null })
      return minha.promessa
    },
    dispose() { atual?.largar(); atual = null },
  }
}
