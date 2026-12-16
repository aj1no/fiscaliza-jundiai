// Decisões puras do mapa, portadas de juntos-verde/src/main.js (sem DOM nem MapLibre).

// key() da v5: identifica um lugar nos favoritos (`edo-salvos`) e no link `?local=`.
export const chaveLugar = (p) => p.cat + '|' + p.nome + '|' + p.pt.join(',')

// ponto() da v5: um ponto livre do mapa, com 6 casas.
export const ponto = (pt) => ({ cat: 'pin', nome: 'Ponto marcado', pt: pt.map((x) => +x.toFixed(6)) })

// distanciaTexto() da v5, a partir dos metros.
export const textoDistancia = (metros) =>
  metros < 1000
    ? Math.round(metros) + ' m'
    : (metros / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' km'

// posInicial() da v5. `pontoCentral` é o pixel que a v5 passa a map.unproject() para deslocar o
// centro (o painel ocupa a esquerda no computador e o topo no celular).
export function posInicial({ largura, altura, mobile, centro }) {
  const offset = mobile ? [0, 62] : [155, 0]
  return {
    center: centro,
    zoom: mobile ? 12.9 : Math.min(14.22, Math.log2(((largura - 425) * 360) / 16.6)),
    offset,
    pontoCentral: [largura / 2 - offset[0], altura / 2 - offset[1]],
  }
}

// Link de consulta (`?local=<chave>` ou `?p=lng,lat`): o lugar do índice, o ponto dentro do
// recorte ou null. Nunca vale como ponto de relato.
export function lerLinkDeLocal(search, indice, dentroDoRecorte) {
  const link = new URLSearchParams(search)
  const local = link.get('local')
  const p = local !== null && indice.find((x) => chaveLugar(x) === local)
  if (p) return p
  if (link.has('p')) {
    const pt = link.get('p').split(',').map(Number)
    if (pt.length === 2 && pt.every(Number.isFinite) && dentroDoRecorte(pt)) return ponto(pt)
  }
  return null
}
