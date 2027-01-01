import maplibregl from 'maplibre-gl'
import { Protocol, PMTiles, FileSource } from 'pmtiles'
const arquivo = globalThis.atlasLocal
  ? 'jundiai.pmtiles'
  : new URL('jundiai.pmtiles', document.baseURI).href
let embutido
if (globalThis.atlasLocal) {
  const bytes = Uint8Array.from(atob(globalThis.atlasLocal.pm), (s) =>
    s.charCodeAt(0),
  )
  delete globalThis.atlasLocal.pm
  embutido = new PMTiles(new FileSource(new File([bytes], arquivo)))
}
const criarLeitor = () => {
  const p = new Protocol()
  if (embutido) p.add(embutido)
  return { ler: p.tile, esperando: 0, leu: false }
}
let leitor = criarLeitor()
// O pmtiles guarda até a leitura que falhou, e lê o começo do arquivo sem o sinal de cancelar: sem trocar o leitor, todo mapa aberto depois
// repetiria o erro, ou esperaria pela leitura presa, até recarregar a página. Troca quando uma leitura falha e quando sai o último mapa que
// esperava por um começo que não veio. Nada é pedido de novo até alguém abrir um mapa, e quem ainda espera continua no leitor de antes.
maplibregl.addProtocol('pmtiles', async (pedido, cancelar) => {
  const { signal } = cancelar
  signal.throwIfAborted()
  const meu = leitor
  const trocar = () => {
    if (meu === leitor) leitor = criarLeitor()
  }
  const aoSair = () => {
    meu.esperando--
    if (!meu.leu && !meu.esperando) trocar()
  }
  meu.esperando++
  signal.addEventListener('abort', aoSair, { once: true })
  try {
    const resposta = await meu.ler(pedido, cancelar)
    meu.leu = true
    return resposta
  } catch (e) {
    if (e?.name !== 'AbortError') trocar()
    throw e
  } finally {
    signal.removeEventListener('abort', aoSair)
    if (!signal.aborted) meu.esperando--
  }
})
export const origem = [-46.8858, -23.189]
export const limite = [
  [-47.03, -23.33],
  [-46.785, -23.075],
]
export const dentroDoRecorte = ([x, y]) =>
  x >= limite[0][0] &&
  x <= limite[1][0] &&
  y >= limite[0][1] &&
  y <= limite[1][1]
export const interp = (...stops) => [
  'interpolate',
  ['linear'],
  ['zoom'],
  ...stops,
]
export const base = (escuro = false, divisas = false, nomes = true) => {
  const cor = (dia, noite) => (escuro ? noite : dia)
  const terra = cor('#e7eee4', '#0c322e'),
    fora = cor('#d7e9e1', '#082a26')
  const halo = cor('#f9f8f4', '#1a2128'),
    texto = cor('#365f55', '#bac3ce')
  const layers = [
    { id: 'fundo', type: 'background', paint: { 'background-color': fora } },
  ]
  function add(id, source, type, paint, layout = {}, opts = {}) {
    layers.push({
      id,
      source: 'cidade',
      'source-layer': source,
      type,
      paint,
      layout,
      ...opts,
    })
  }
  const fill = (id, col, opacity = 1) =>
    add(id, id, 'fill', { 'fill-color': col, 'fill-opacity': opacity })
  const line = (id, source, color, width, opts = {}, ex = {}) =>
    add(
      id,
      source,
      'line',
      { 'line-color': color, 'line-width': width, ...ex },
      { 'line-join': 'round', 'line-cap': 'round' },
      opts,
    )
  fill('bairros', terra)
  fill('verde', cor('#b3eac3', '#284c43'), 0.91)
  const verde = cor('#82eda6', '#326854')
  fill(
    'terrenos',
    [
      'match',
      ['get', 'cat'],
      'parque',
      verde,
      'praca',
      verde,
      'escola',
      cor('#d9eac9', '#5c4637'),
      'saude',
      cor('#f3dbca', '#573639'),
      'cultura',
      cor('#cededc', '#4b3a66'),
      cor('#bfdbd8', '#33475b'),
    ],
    interp(11, 0.34, 13, 0.85, 15, 1),
  )
  fill('agua', cor('#91d6d0', '#215676'))
  line(
    'rios',
    'rios',
    cor('#85d4d2', '#2a648b'),
    interp(10, 1.8, 13, 5.5, 16, 16, 19, 45),
  )
  const w = (v) =>
    interp(
      10,
      v * 0.18,
      12,
      v * 0.48,
      13,
      v * 0.75,
      14,
      v,
      16,
      v * 1.92,
      18,
      v * 4.9,
    )
  const widths = [3.6, 4.6, 6.3, 7.5, 8.7]
  // Nas vias urbanas desenhar as bordas primeiro. Assim uma borda de
  // avenida não atravessa a boca de uma rua. Manter rodovias em separado.
  for (const grupo of [[0, 1, 2, 3], [4]]) {
    for (const k of grupo) {
      line(
        'borda' + k,
        'vias',
        k >= 3 ? cor('#aaca9e', '#082821') : cor('#cfdcd1', '#102e2b'),
        w(widths[k] + 1.25),
        opcoesVia(k),
      )
    }
    for (const k of grupo) {
      const fill = [
        cor('#ffffff', '#2c5650'),
        cor('#ffffff', '#2c5650'),
        cor('#f9f8f4', '#345c54'),
        cor('#ddedbf', '#3c725c'),
        cor('#d0ebae', '#48866a'),
      ][k]
      line('rua' + k, 'vias', fill, w(widths[k]), opcoesVia(k))
    }
  }
  function opcoesVia(k) {
    const filter = ['==', ['get', 'k'], k]
    const minzoom = [11.9, 11.2, 10.5, 9, 9][k]
    return { filter, minzoom }
  }
  line(
    'trem',
    'ferrovia',
    cor('#83a393', '#74798a'),
    interp(11, 1, 14, 2.4, 18, 6),
    { minzoom: 11 },
  )
  line(
    'trilhos',
    'ferrovia',
    cor('#ffffff', '#252a33'),
    interp(11, 0.5, 14, 1.3, 18, 3),
    { minzoom: 11 },
    { 'line-dasharray': [3, 4] },
  )
  line(
    'limites',
    'bairros',
    cor('#65728a', '#b2caec'),
    1.5,
    {},
    { 'line-opacity': divisas ? 0.78 : 0, 'line-dasharray': [3, 4] },
  )
  const rotulo = (id, source, minzoom, opts = {}, paint = {}, filter) => {
    add(
      id,
      source,
      'symbol',
      {
        'text-color': texto,
        'text-halo-color': halo,
        'text-halo-width': 1.4,
        ...paint,
      },
      {
        'text-field': ['get', 'nome'],
        'text-font': ['Arial'],
        'text-size': 12,
        'text-padding': 6,
        visibility: nomes ? 'visible' : 'none',
        ...opts,
      },
      { minzoom, ...(filter ? { filter } : {}) },
    )
  }
  for (const [i, min] of [
    [1, 14.4],
    [2, 12.6],
    [3, 11.4],
  ]) {
    rotulo(
      'nome' + i,
      'legendas',
      min,
      {
        'symbol-placement': 'line',
        'text-size': interp(12, 10.5, 15, 12.5, 18, 15),
        'symbol-spacing': 370,
        'text-max-angle': 28,
      },
      {},
      ['==', ['get', 'k'], i],
    )
  }
  rotulo(
    'rio',
    'rios',
    12,
    {
      'symbol-placement': 'line',
      'text-letter-spacing': 0.1,
      'symbol-spacing': 650,
      'text-size': 11,
    },
    {
      'text-color': cor('#07565a', '#95dfff'),
      'text-halo-color': cor('#c6eafa', '#173a54'),
    },
  )
  rotulo(
    'bairro',
    'centros',
    10.5,
    {
      'text-transform': 'uppercase',
      'text-letter-spacing': 0.13,
      'text-size': interp(10, 10, 13.5, 13, 16, 16),
      'text-max-width': 14,
      'text-padding': 18,
    },
    {
      'text-color': cor('#446759', '#c4cddd'),
      'text-opacity': interp(10, 0.6, 13, 0.97, 15, 0.77, 16.4, 0),
      'text-halo-width': 1.8,
    },
  )
  return {
    version: 8,
    sources: { cidade: { type: 'vector', url: 'pmtiles://' + arquivo } },
    layers,
  }
}
export function criarMapa(container, opcoes = {}) {
  return new maplibregl.Map({
    container,
    style: base(),
    center: origem,
    zoom: 14,
    maxZoom: 19,
    minZoom: 9.5,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    renderWorldCopies: false,
    maxBounds: [
      [-47.15, -23.405],
      [-46.68, -23.005],
    ],
    ...opcoes,
  })
}
