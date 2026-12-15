const FOLGA = 0.02

// O ponto está dentro do retângulo de Jundiaí (bordas contam como dentro)?
export function dentroDosLimites(config, lat, lng) {
  const [[sul, oeste], [norte, leste]] = config.limites
  return lat >= sul && lat <= norte && lng >= oeste && lng <= leste
}

export function opcoesMapa(config) {
  const [[sul, oeste], [norte, leste]] = config.limites
  return {
    maxBounds: [[sul - FOLGA, oeste - FOLGA], [norte + FOLGA, leste + FOLGA]],
    maxBoundsViscosity: 1.0,
    minZoom: config.zoomMinimo,
  }
}
