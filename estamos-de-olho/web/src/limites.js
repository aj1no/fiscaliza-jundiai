const FOLGA = 0.02

export function opcoesMapa(config) {
  const [[sul, oeste], [norte, leste]] = config.limites
  return {
    maxBounds: [[sul - FOLGA, oeste - FOLGA], [norte + FOLGA, leste + FOLGA]],
    maxBoundsViscosity: 1.0,
    minZoom: config.zoomMinimo,
  }
}
