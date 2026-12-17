// Pinos das ocorrências no mapa da v5. O desenho segue o `.pino-relato` de fiscalizacao.css
// (40 px, borda branca de 3 px, sombra, cantos 50% 50% 50% 12%, ícone da categoria em branco) e as
// cores de `.pendente`, `.aberto` e `.resolvido`. Na v5 cada pino é um Marker de DOM; aqui vira uma
// imagem de uma camada GeoJSON, porque a área visível pode trazer centenas de pinos.
// Os símbolos por categoria são os de juntos-verde/src/fiscalizacao.js.
import {
  createElement,
  Construction,
  Sprout,
  Lightbulb,
  Trash2,
  Footprints,
  Signpost,
  TreeDeciduous,
  Droplets,
  MessageCircle,
} from 'lucide'

// Rótulos de `estados` em juntos-verde/src/ciclo.js.
export const ESTADOS = { pendente: 'Em validação', aberto: 'Em aberto', resolvido: 'Resolvido' }
// --tom de .pendente, .aberto e .resolvido em fiscalizacao.css.
export const TONS = { pendente: '#835009', aberto: '#963441', resolvido: '#036143' }

const SIMBOLOS = {
  buraco: Construction,
  mato_alto: Sprout,
  iluminacao: Lightbulb,
  lixo_entulho: Trash2,
  calcada: Footprints,
  sinalizacao: Signpost,
  arvore: TreeDeciduous,
  vazamento_esgoto: Droplets,
  outros: MessageCircle,
}
export const CATEGORIAS_PINO = Object.keys(SIMBOLOS)

export const estadoDoStatus = (status) => (Object.hasOwn(TONS, status) ? status : 'aberto')
export const categoriaDoPino = (cat) => (Object.hasOwn(SIMBOLOS, cat) ? cat : 'outros')
export const nomeImagem = (estado, cat) => `pino-${estadoDoStatus(estado)}-${categoriaDoPino(cat)}`

// Cor, rótulo e se desenha a área (só pendente com ponto aproximado).
export function estiloDoPino(status, aproximado) {
  const estado = estadoDoStatus(status)
  return { estado, tom: TONS[estado], rotulo: ESTADOS[estado], area: estado === 'pendente' && aproximado === true }
}

const valida = (l) => l && l.id != null && Number.isFinite(l.lat) && Number.isFinite(l.lng)

// Linhas de problemas_na_area -> pontos com o que a camada e o cartão precisam.
export function featuresDosPinos(linhas) {
  return {
    type: 'FeatureCollection',
    features: (linhas ?? []).filter(valida).map((l) => {
      const est = estiloDoPino(l.status, l.aproximado)
      const categoria = categoriaDoPino(l.categoria)
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [l.lng, l.lat] },
        properties: {
          id: String(l.id),
          categoria,
          status: l.status,
          estado: est.estado,
          aproximado: l.aproximado === true,
          img: nomeImagem(est.estado, categoria),
        },
      }
    }),
  }
}

// Círculo da área de um pendente aproximado (raio_m em volta do centro aproximado).
export function circulo([x, y], metros, passos = 64) {
  const delta = ((metros / 6371000) * 180) / Math.PI
  const pontos = Array.from({ length: passos }, (_, i) => {
    const a = (i * 2 * Math.PI) / passos
    return [x + (delta * Math.cos(a)) / Math.cos((y * Math.PI) / 180), y + delta * Math.sin(a)]
  })
  pontos.push(pontos[0])
  return { type: 'Polygon', coordinates: [pontos] }
}

export function areasDosPinos(linhas) {
  return {
    type: 'FeatureCollection',
    features: (linhas ?? [])
      .filter((l) => valida(l) && estiloDoPino(l.status, l.aproximado).area && l.raio_m > 0)
      .map((l) => ({
        type: 'Feature',
        geometry: circulo([l.lng, l.lat], l.raio_m),
        properties: { id: String(l.id), tom: TONS.pendente },
      })),
  }
}

// Enter no mapa: dos pinos achados perto do centro ({ xy: [x, y] em pixels, valor }), o de ponto
// mais perto do centro (empate: o primeiro). null sem nenhum.
export function pinoMaisPerto(itens, [cx, cy]) {
  let melhor = null
  let menor = Infinity
  for (const item of itens ?? []) {
    const [x, y] = item?.xy ?? []
    const d = Math.hypot(x - cx, y - cy)
    if (Number.isFinite(d) && d < menor) {
      menor = d
      melhor = item.valor
    }
  }
  return melhor
}

// Imagem do pino: 58 x 60 px lógicos; o pino de 40 px fica em (9, 7) e sobra espaço para a
// sombra. A camada usa `icon-anchor: bottom` com este deslocamento, para a ponta tocar o ponto.
export const PINO = { largura: 58, altura: 60, x: 9, y: 7, lado: 40, borda: 3 }
export const DESLOCAMENTO_PINO = PINO.altura - PINO.y - PINO.lado

function forma(x, y, l, [tl, tr, br, bl]) {
  return (
    `M${x + tl},${y}H${x + l - tr}A${tr},${tr} 0 0 1 ${x + l},${y + tr}V${y + l - br}` +
    `A${br},${br} 0 0 1 ${x + l - br},${y + l}H${x + bl}A${bl},${bl} 0 0 1 ${x},${y + l - bl}` +
    `V${y + tl}A${tl},${tl} 0 0 1 ${x + tl},${y}Z`
  )
}

const atributos = (attrs) =>
  Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${String(v).replace(/[&<>"]/g, '')}"`)
    .join('')

// SVG do pino (texto), em resolução dupla. Puro, para testar sem DOM.
export function svgDoPino(estado, cat) {
  const { largura: w, altura: h, x, y, lado, borda } = PINO
  const raio = lado / 2
  const canto = lado * 0.12
  const fora = forma(x, y, lado, [raio, raio, raio, canto])
  const i = lado - 2 * borda
  const dentro = forma(x + borda, y + borda, i, [raio - borda, raio - borda, raio - borda, Math.max(0, canto - borda)])
  const icone = SIMBOLOS[categoriaDoPino(cat)]
    .map(([tag, attrs]) => `<${tag}${atributos(attrs)}/>`)
    .join('')
  const ix = x + lado / 2 - 12
  const iy = y + lado / 2 - 12
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}">` +
    `<defs><filter id="s" x="-50%" y="-50%" width="200%" height="200%">` +
    `<feDropShadow dx="0" dy="2" stdDeviation="4.5" flood-color="#002b24" flood-opacity=".4"/></filter></defs>` +
    `<path d="${fora}" fill="#fff" filter="url(#s)"/>` +
    `<path d="${dentro}" fill="${TONS[estadoDoStatus(estado)]}"/>` +
    `<svg x="${ix}" y="${iy}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff"` +
    ` stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icone}</svg></svg>`
  )
}

// Imagens de todos os pinos (estado x categoria), lidas uma vez por página. Uma falha libera nova
// tentativa.
let imagens = null
export function desenharPinos() {
  if (!imagens) {
    imagens = Promise.all(
      Object.keys(TONS).flatMap((estado) =>
        CATEGORIAS_PINO.map(async (cat) => {
          const img = new Image()
          img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgDoPino(estado, cat))
          await img.decode()
          const w = PINO.largura * 2
          const h = PINO.altura * 2
          const ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d')
          ctx.drawImage(img, 0, 0, w, h)
          return [nomeImagem(estado, cat), ctx.getImageData(0, 0, w, h)]
        }),
      ),
    ).then(Object.fromEntries)
    imagens.catch(() => {
      imagens = null
    })
  }
  return imagens
}

// Símbolo da categoria como elemento SVG (para o cartão e a pergunta, dentro de `.f-icon`).
export const simboloDaCategoria = (cat) =>
  createElement(SIMBOLOS[categoriaDoPino(cat)], { 'aria-hidden': 'true', 'stroke-width': 2 })
