import {
  House,
  createElement,
  Star,
  Sun,
  Moon,
  Search,
  X,
  Layers,
  Expand,
  Plus,
  Minus,
  LocateFixed,
  BusFront,
  Trees,
  School,
  Landmark,
  HeartPulse,
  Building2,
  Grape,
  Drama,
  Blocks,
  MapPin,
  ChevronRight,
  ArrowUpRight,
  Share2,
  Signpost,
  Map,
  TreePine,
  Flag,
  Check,
} from 'lucide'

const icons = {
  home: House,
  star: Star,
  sun: Sun,
  moon: Moon,
  search: Search,
  x: X,
  layers: Layers,
  expand: Expand,
  plus: Plus,
  minus: Minus,
  locate: LocateFixed,
  terminal: BusFront,
  parada: BusFront,
  praca: Trees,
  parque: TreePine,
  escola: School,
  cultura: Landmark,
  saude: HeartPulse,
  servico: Building2,
  grape: Grape,
  drama: Drama,
  blocks: Blocks,
  pin: MapPin,
  next: ChevronRight,
  link: ArrowUpRight,
  share: Share2,
  rua: Signpost,
  bairro: Map,
  flag: Flag,
  check: Check,
}
export const icon = (id) =>
  createElement(icons[id] || MapPin, {
    'aria-hidden': 'true',
    'stroke-width': 2,
  })
export const rotulos = {
  praca: 'Praça',
  parque: 'Parque',
  escola: 'Educação',
  cultura: 'Cultura',
  terminal: 'Terminal',
  saude: 'Saúde',
  servico: 'Serviço público',
  parada: 'Parada de ônibus',
  rua: 'Logradouro',
  bairro: 'Bairro',
  pin: 'Ponto no mapa',
}
export const cores = {
  praca: '#096046',
  parque: '#026643',
  escola: '#855125',
  terminal: '#135379',
  parada: '#185a79',
  cultura: '#61518a',
  saude: '#9b3547',
  servico: '#00626a',
  rua: '#536076',
  bairro: '#52627c',
  pin: '#202839',
}
export const cor = (p) => cores[p.cat]
export const normal = (s) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\bavenida\b/g, 'av')
    .replace(/\bnove\b/g, '9')
    .replace(/\bpraca\b/g, 'praca')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
export const distancia = (a, b) => {
  const r = Math.PI / 180,
    d1 = (b[1] - a[1]) * r,
    d2 = (b[0] - a[0]) * r
  return (
    12742000 *
    Math.asin(
      Math.sqrt(
        Math.sin(d1 / 2) ** 2 +
          Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(d2 / 2) ** 2,
      ),
    )
  )
}
export function buscar(lista, valor, linhas) {
  const q = normal(valor)
  const terms = q.split(' ')
  const cod = q.replace(/^linha /, '')
  return lista
    .map((p) => {
      const nome = normal(p.nome)
      const linha =
        /^\d+$/.test(cod) &&
        linhas[p.terminal]?.some(([n]) => parseInt(n) === Number(cod))
      if (linha) return [p, -1]
      const texto =
        nome +
        ' ' +
        normal(
          [
            p.bairro,
            p.outro,
            rotulos[p.cat],
            p.cat === 'terminal' ? 'onibus' : '',
          ].join(' '),
        )
      if (!terms.every((k) => texto.includes(k))) return null
      return [
        p,
        nome === q
          ? 0
          : nome.startsWith(q)
            ? 1
            : nome.includes(q)
              ? 2
              : terms.every((k) => nome.includes(k))
                ? 3
                : 4,
      ]
    })
    .filter(Boolean)
    .sort((a, b) => a[1] - b[1] || a[0].rank - b[0].rank)
    .map((a) => a[0])
}

// Ícones locais, rasterizados em resolução dupla com transparência para o MapLibre.
export async function sprites() {
  const imgs = {}
  await Promise.all(
    [...Object.keys(cores), 'blocks', 'grape', 'drama'].map(async (key) => {
      const color = cores[key] || cores[key === 'grape' ? 'parque' : 'cultura']
      const svg = icon(key)
      for (const [k, v] of Object.entries({
        x: 10,
        y: 10,
        width: 20,
        height: 20,
        stroke: '#fff',
        'stroke-width': 2.2,
      }))
        svg.setAttribute(k, String(v))
      const body =
        '<svg width="80" height="80" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg"><circle cx="20" cy="21.5" r="18.3" fill="#1f2c42" opacity=".19"/><circle cx="20" cy="20" r="16.6" fill="' +
        color +
        '" stroke="white" stroke-width="2.6"/>' +
        svg.outerHTML +
        '</svg>'
      const img = new Image()
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(body)
      await img.decode()
      const ctx = Object.assign(document.createElement('canvas'), {
        width: 80,
        height: 80,
      }).getContext('2d')
      ctx.drawImage(img, 0, 0)
      imgs[key] = ctx.getImageData(0, 0, 80, 80)
    }),
  )
  return imgs
}
export function adicionarLocais(map, lista, imgs, dark) {
  for (const [id, img] of Object.entries(imgs))
    if (!map.hasImage(id)) map.addImage(id, img, { pixelRatio: 2 })
  map.addSource('pontos', {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: lista.map((p) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: p.pt },
        properties: {
          id: p.id,
          cat: p.cat,
          k: p.rank,
          i: p.icone || p.cat,
          n: p.nome.length > 38 ? p.nome.slice(0, 35) + '…' : p.nome,
        },
      })),
    },
  })
  for (const [id, [min, max, minzoom, escala]] of Object.entries(regras)) {
    map.addLayer({
      id,
      minzoom,
      type: 'symbol',
      source: 'pontos',
      filter: ['all', ['>=', ['get', 'k'], min], ['<=', ['get', 'k'], max]],
      layout: {
        'symbol-sort-key': ['get', 'k'],
        'icon-image': ['get', 'i'],
        'icon-size': escala,
        'icon-padding': id === 'destaque' ? 2 : 10,
        'text-field': id === 'paradas' ? '' : ['get', 'n'],
        'text-font': ['Arial Bold', 'Arial'],
        'text-optional': id !== 'destaque',
        'text-anchor': 'top',
        'text-offset': [0, escala * 1.64],
        'text-max-width': id === 'destaque' ? 8 : 11,
        'text-size': id === 'destaque' ? 14 : id === 'publicos' ? 13 : 12,
        'text-padding': 6,
        'text-line-height': 1.16,
      },
      paint: {
        'text-color': dark
          ? '#fff'
          : [
              'match',
              ['get', 'cat'],
              'parque',
              '#03594d',
              'praca',
              '#03594d',
              'cultura',
              '#533e73',
              'terminal',
              '#124a66',
              'escola',
              '#6a471e',
              'saude',
              '#812f3d',
              '#215565',
            ],
        'text-halo-color': dark ? '#171f2c' : '#fff',
        'text-halo-width': 2.1,
      },
    })
  }
}
// Faixa de prioridade, zoom de entrada e escala. O MapLibre aplica o
// mesmo limite ao aproximar e afastar, sem recriar marcadores durante o gesto.
export const regras = {
  paradas: [10, 11, 15.6, 0.53],
  outros: [4, 9, 14.6, 0.65],
  publicos: [2, 3, 13.6, 0.79],
  destaque: [0, 1, 12.5, 1],
}
export function filtrar(map, selecionado) {
  for (const [id, [min, max]] of Object.entries(regras)) {
    if (!map.getLayer(id)) continue
    const filtros = [
      'all',
      ['>=', ['get', 'k'], min],
      ['<=', ['get', 'k'], max],
    ]
    if (selecionado !== undefined)
      filtros.push(['!=', ['get', 'id'], selecionado])
    map.setFilter(id, filtros)
  }
}
