// Mesma cartografia do atlas. A seleção é local e não consulta ocorrências públicas.
import maplibregl from 'maplibre-gl'
import { criarMapa } from './base.js'
import { carregarDados, estiloCidade, circulo } from './cartografia.js'
import { adicionarLocais, filtrar } from './lugares.js'
import { CONSULTA_TEMA } from './atlas.js'

export function abrirMarcacao(container, avisar) {
  const tema = matchMedia(CONSULTA_TEMA)
  const mapa = criarMapa(container, {
    // O observador abaixo distingue o redimensionamento da folha de um movimento do usuário.
    trackResize: false,
    style: estiloCidade(tema.matches),
    locale: {
      'NavigationControl.ZoomIn': 'Aproximar',
      'NavigationControl.ZoomOut': 'Afastar',
      'Map.Title': 'Local do problema. Mova o mapa com as setas.',
    },
  })
  mapa.touchZoomRotate.disableRotation()
  mapa.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
  mapa.addControl(
    new maplibregl.AttributionControl({
      compact: false,
      customAttribution:
        '<a href="https://jundiai.sp.gov.br/planejamento-e-meio-ambiente/geoinformacao/" target="_blank" rel="noopener">GeoJundiaí</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>',
    }),
  )
  let vivo = true
  let estiloPronto = false
  let dados
  let marcador
  let limite
  const mudar = () => {
    estiloPronto = false
    mapa.setStyle(estiloCidade(tema.matches), { diff: false })
  }
  function camadas() {
    if (!estiloPronto || !vivo) return
    if (dados && !mapa.getSource('pontos')) {
      adicionarLocais(mapa, dados.lista, dados.imagens, tema.matches)
      filtrar(mapa)
    }
    if (!limite || mapa.getSource('raio-relato')) return
    mapa.addSource('raio-relato', { type: 'geojson', data: limite })
    mapa.addLayer({
      id: 'raio-relato',
      type: 'line',
      source: 'raio-relato',
      paint: {
        'line-color': tema.matches ? '#82eda6' : '#03594d',
        'line-width': 2,
        'line-dasharray': [3, 2],
      },
    })
  }
  mapa.on('style.load', () => {
    estiloPronto = true
    camadas()
  })
  mapa.on('error', () => avisar('Falha ao carregar parte do mapa. Confira a conexão.'))
  carregarDados()
    .then((d) => {
      dados = d
      camadas()
    })
    .catch(() => {
      if (vivo) avisar('Alguns pontos de referência estão indisponíveis.')
    })
  tema.addEventListener('change', mudar)
  // Evitar nova medição dentro da própria notificação do navegador.
  let quadro
  const ajustar = new ResizeObserver(() => {
    cancelAnimationFrame(quadro)
    quadro = requestAnimationFrame(() => mapa.resize({ ajusteLayout: true }))
  })
  ajustar.observe(container)
  mapa.on('remove', () => {
    vivo = false
    ajustar.disconnect()
    cancelAnimationFrame(quadro)
    tema.removeEventListener('change', mudar)
    marcador?.remove()
  })
  function marcar(pos, raio) {
    const pt = [pos.lng, pos.lat]
    const ponto = document.createElement('div')
    ponto.className = 'relatar-gps'
    ponto.setAttribute('aria-label', 'Sua localização')
    ponto.setAttribute('role', 'img')
    marcador = new maplibregl.Marker({ element: ponto }).setLngLat(pt).addTo(mapa)
    limite = circulo(pt, 'limite', raio)
    camadas()
    return () => {
      marcador.remove()
      limite = null
      if (mapa.getLayer('raio-relato')) mapa.removeLayer('raio-relato')
      if (mapa.getSource('raio-relato')) mapa.removeSource('raio-relato')
    }
  }
  return { mapa, marcar }
}
