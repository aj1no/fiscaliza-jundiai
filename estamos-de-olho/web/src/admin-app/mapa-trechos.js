// O mapa da atividade da conta (kit: accountMap, dash.js:1096-1146): um botão numerado por atividade, a linha tracejada
// entre A e B e, por cima, os trechos em alerta em vermelho com contorno branco. Só desenha: quem escolhe é telas/conta.js.
import { no } from '../dom.js'

const linha = (a, b, propriedades = {}) => ({ type: 'Feature', properties: propriedades, geometry: { type: 'LineString', coordinates: [[a.lng, a.lat], [b.lng, b.lat]] } })

// pontos: [{ lat, lng, titulo, numero: () => nó }]. alertas: os índices em que um trecho em alerta termina.
// base: mapa-base.js, já baixado.
export function criarMapaDeTrechos(base, caixa, { pontos, alertas, aoPonto, aoTrecho }) {
  const { maplibregl } = base
  const escuro = document.body.classList.contains('dark')
  const m = base.criarMapaDaConta(caixa, [pontos[0].lng, pontos[0].lat])
  let par = [0, Math.min(1, pontos.length - 1)]
  const pinos = pontos.map((p, j) => {
    const b = no('button', 'act-pin')
    b.type = 'button'
    b.append(p.numero())
    b.title = p.titulo
    b.addEventListener('click', () => aoPonto(j))
    base.marcador(b, [p.lng, p.lat], m)
    b.setAttribute('aria-label', p.titulo) // depois do marcador, que põe o dele
    return b
  })
  const balao = new maplibregl.Popup({ offset: 18, closeButton: false, maxWidth: '230px' })
  const doPar = () => linha(pontos[par[0]], pontos[par[1]])
  m.on('load', () => {
    m.addSource('compare', { type: 'geojson', data: doPar() })
    m.addLayer({ id: 'compare', type: 'line', source: 'compare', paint: { 'line-color': escuro ? '#ffdf84' : '#054f46', 'line-width': 3, 'line-dasharray': [2, 1.4] } })
    if (!alertas.length) return
    m.addSource('fast-legs', { type: 'geojson', data: { type: 'FeatureCollection', features: alertas.map((j) => linha(pontos[j - 1], pontos[j], { j })) } })
    for (const [id, largura, cor] of [['outline', 8, '#ffffff'], ['anomaly', 5, '#d51c37']]) {
      m.addLayer({ id, type: 'line', source: 'fast-legs', paint: { 'line-color': cor, 'line-width': largura } })
    }
    m.on('click', 'outline', (e) => aoTrecho(Number(e.features[0].properties.j)))
    m.on('mouseenter', 'outline', () => { m.getCanvas().style.cursor = 'pointer' })
    m.on('mouseleave', 'outline', () => { m.getCanvas().style.cursor = '' })
  })

  const enquadrar = (quais) => {
    const lados = quais.map((j) => pontos[j])
    const [lngs, lats] = [lados.map((p) => p.lng), lados.map((p) => p.lat)]
    m.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: Math.min(55, (caixa.clientHeight || 220) / 4), maxZoom: 16, duration: 0 })
  }
  return {
    comparar(a, b) {
      balao.remove()
      par = [a, b]
      pinos.forEach((p, j) => p.classList.toggle('chosen', par.includes(j)))
      m.getSource('compare')?.setData(doPar())
    },
    // O balão do ponto j; os dois do par ficam à vista.
    mostrar(j) {
      if (!par.every((i) => m.getBounds().contains([pontos[i].lng, pontos[i].lat]))) enquadrar(par)
      balao.setLngLat([pontos[j].lng, pontos[j].lat]).setText(pontos[j].titulo).addTo(m)
    },
    enquadrar,
    todos: () => enquadrar(pontos.map((_, j) => j)),
    remover: () => m.remove(),
  }
}
