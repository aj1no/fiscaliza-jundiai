import { categoria } from './categorias.js'
import { distanciaMetros } from './geo.js'

export const TEXTO_OBRIGADO = 'Obrigado! Sua resposta ajuda a manter o mapa certo.'
const DISTANCIA_MIN_M = 100
const INTERVALO_MIN_MS = 60000

export function textoPergunta({ tipo, categoria: cat }) {
  const objeto = categoria(cat).comArtigo
  return tipo === 'continua' ? `Ainda tem ${objeto} aqui?` : `Você vê ${objeto} aqui?`
}

// Sorteia de novo só se nunca sorteou, ou andou mais de 100 m e passou 60 s.
export function deveSortearDeNovo(ultima, atual, agoraMs, ultimaMs) {
  if (!ultima || ultimaMs == null) return true
  return distanciaMetros(ultima, atual) > DISTANCIA_MIN_M && agoraMs - ultimaMs >= INTERVALO_MIN_MS
}
