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

// "Ver ponto no mapa" do detalhe: `?p=<lng>,<lat>#mapa` com o ponto que o detalhe mostra
// (aproximado, se for o caso), nunca a posição de quem consulta. null sem ponto.
export function linkDoPonto(d) {
  if (!Number.isFinite(d?.lng) || !Number.isFinite(d?.lat)) return null
  const n = (v) => String(+v.toFixed(6))
  return `?p=${n(d.lng)},${n(d.lat)}#mapa`
}

// Marca no history.state da entrada criada por esse link: o mapa aplica o ?p= dela mesmo sem
// ser a primeira tela da página.
export const ESTADO_PONTO_NO_MAPA = 'pontoNoMapa'
export const vemDoLinkDoPonto = (estado) => estado?.[ESTADO_PONTO_NO_MAPA] === true

// Tema do mapa (`escuro`), como o main.js da v5 de 17/12/2026 (08:28): o tema efetivo do app,
// que aqui é o do aparelho (o estilo.css antigo segue `prefers-color-scheme` e não guarda escolha).
// Sem botão próprio nem chave local; `esquema` é o MediaQueryList (ou o evento `change` dele).
export const CONSULTA_TEMA = '(prefers-color-scheme: dark)'
export const temaDoAparelho = (esquema) => esquema?.matches === true
// Chave da escolha manual do tema (etapa 2 antes de 17/12 08:26), apagada ao abrir o mapa.
export const CHAVE_TEMA_ANTIGA = 'jdo-verde-tema'

// Fonte `pmtiles://` do mapa com a versão do arquivo na consulta (`?v=`). Uma cartografia nova
// muda o endereço, e o navegador não reaproveita os pedaços do arquivo antigo no cache HTTP.
export function urlDoPmtiles(pasta, versao) {
  const url = new URL('jundiai.pmtiles', pasta)
  if (versao) url.searchParams.set('v', versao)
  return 'pmtiles://' + url.href
}
