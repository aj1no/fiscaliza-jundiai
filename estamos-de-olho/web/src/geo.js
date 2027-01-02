import { ErroApp } from './erros.js'

const R = 6371008.8
const rad = (g) => (g * Math.PI) / 180

export function distanciaMetros(a, b) {
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function obterPosicao({ timeoutMs = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined
    if (!geo) return reject(new ErroApp('sem_gps'))
    // instante: o relógio deste aparelho quando a leitura chega (maximumAge 0 garante leitura nova),
    // e não p.timestamp, que pode vir com o relógio do GPS ou do sistema adiantado ou atrasado.
    geo.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy, instante: Date.now() }),
      (e) => reject(new ErroApp(e && e.code === 1 ? 'gps_negado' : 'sem_gps')),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    )
  })
}

// Acompanha a posição (precisão baixa basta) e chama aoMudar a cada leitura. Não pede permissão
// por conta própria: chame só depois de já ter obtido uma posição. Erros são ignorados.
// Devolve a função que para de acompanhar.
export function observarPosicao(aoMudar) {
  const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined
  if (!geo || typeof geo.watchPosition !== 'function') return () => {}
  let id = geo.watchPosition(
    (p) => aoMudar({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy }),
    () => {},
    { enableHighAccuracy: false, maximumAge: 30000 },
  )
  return () => {
    if (id == null) return
    geo.clearWatch(id)
    id = null
  }
}
