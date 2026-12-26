// Pinos das ocorrências no mapa da v5. Os desenhos são os do dono, em public/juntos/pinos/
// (pino-<estado>-<categoria>.svg, 116 x 120 px, viewBox 58 x 60): a categoria no centro e a
// situação num sinal no canto (relógio em validação, exclamação em aberto, visto em resolvido), de
// modo que a situação não depende só da cor. Na v5 cada pino é um Marker de DOM; aqui vira uma
// imagem de uma camada GeoJSON, porque a área visível pode trazer centenas de pinos. Se um arquivo
// não carregar, aquele pino usa o desenho antigo (svgDoPino), feito aqui mesmo.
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

// Imagem do pino: 58 x 60 px lógicos (116 x 120 em pixelRatio 2). No desenho do dono a ponta
// (com o contorno) fica em y = 47 e o centro da cabeça em y = 23,5; embaixo sobra espaço para a
// sombra. A camada usa `icon-anchor: bottom` com o deslocamento de 13 px, para a ponta tocar o
// ponto; o centro da cabeça fica então CENTRO_DO_PINO px acima do ponto (Enter pelo teclado).
// Os campos x, y, lado e borda são do desenho antigo (svgDoPino), que fica de reserva.
export const PINO = { largura: 58, altura: 60, ponta: 47, cabeca: 23.5, x: 9, y: 7, lado: 40, borda: 3 }
export const DESLOCAMENTO_PINO = PINO.altura - PINO.ponta
export const CENTRO_DO_PINO = PINO.ponta - PINO.cabeca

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

// SVG do pino antigo (texto), em resolução dupla: a reserva quando o arquivo do dono não carrega.
// Puro, para testar sem DOM. Mesma caixa (58 x 60) e mesma ponta (y = 47) do desenho do dono.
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

// Endereço do desenho do dono, relativo à base do app (o mesmo que o worker guarda).
export const urlDoPino = (estado, cat, base = import.meta.env.BASE_URL) => `${base}juntos/pinos/${nomeImagem(estado, cat)}.svg`
// Os 27 nomes (estado x categoria), na ordem em que as imagens são carregadas.
export const NOMES_PINOS = Object.keys(TONS).flatMap((estado) => CATEGORIAS_PINO.map((cat) => nomeImagem(estado, cat)))

async function rasterizar(src) {
  const img = new Image()
  img.src = src
  await img.decode()
  const w = PINO.largura * 2
  const h = PINO.altura * 2
  const ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d')
  ctx.drawImage(img, 0, 0, w, h)
  return ctx.getImageData(0, 0, w, h)
}
const desenhoAntigo = (estado, cat) =>
  'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgDoPino(estado, cat))

// Uma imagem: o arquivo do dono; se falhar, o desenho antigo; se também falhar, nenhuma (o pino
// daquela combinação não aparece, e o resto do mapa segue). `carregar` é trocável nos testes.
export async function imagemDoPino(estado, cat, carregar = rasterizar) {
  try {
    return await carregar(new URL(urlDoPino(estado, cat), location.href).href)
  } catch (e) {
    console.warn('Pino', nomeImagem(estado, cat), 'sem o desenho novo; usando o antigo.', e)
  }
  try {
    return await carregar(desenhoAntigo(estado, cat))
  } catch {
    return null
  }
}

// Imagens de todos os pinos ({ nome: ImageData }), lidas uma vez por página. Uma imagem que não
// carregou fica de fora; se nenhuma carregou, a promessa falha e libera nova tentativa.
let imagens = null
export function desenharPinos(carregar = rasterizar) {
  if (!imagens) {
    imagens = Promise.all(
      Object.keys(TONS).flatMap((estado) =>
        CATEGORIAS_PINO.map(async (cat) => [nomeImagem(estado, cat), await imagemDoPino(estado, cat, carregar)]),
      ),
    ).then((pares) => {
      const ok = pares.filter(([, dados]) => dados)
      if (!ok.length) throw new Error('nenhuma imagem de pino carregou')
      return Object.fromEntries(ok)
    })
    imagens.catch(() => {
      imagens = null
    })
  }
  return imagens
}

// Símbolo da categoria como elemento SVG (para o cartão e a pergunta, dentro de `.f-icon`).
export const simboloDaCategoria = (cat) =>
  createElement(SIMBOLOS[categoriaDoPino(cat)], { 'aria-hidden': 'true', 'stroke-width': 2 })
