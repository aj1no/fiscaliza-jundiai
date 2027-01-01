// MapLibre e a cartografia do app (v5/base.js, v5/cartografia.js), a mesma do kit. Este módulo só é baixado
// sob demanda (telas/mapa.js e mapa-mini.js): o MapLibre fica fora do JS inicial do painel.
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { Protocol } from 'pmtiles'
import { criarMapa as criarMapaDoApp } from '../v5/base.js'
import { estiloCidade } from '../v5/cartografia.js'
import { desenharPinos } from '../v5/pinos.js'
import { CATEGORIAS, srcMascote } from '../categorias.js'
import { no } from '../dom.js'
import { creditoDosBairros } from './mapa-classes.js'

export { maplibregl }

const LOCAL = { 'Map.Title': 'Mapa', 'NavigationControl.ZoomIn': 'Aproximar', 'NavigationControl.ZoomOut': 'Afastar', 'Marker.Title': 'Local da ocorrência' }

const link = (texto, href) => {
  const a = no('a', null, texto)
  a.href = href
  a.target = '_blank'
  a.rel = 'noopener'
  return a
}

// O pmtiles guarda até a leitura do cabeçalho que falhou: sem um leitor novo, todo mapa aberto depois repete o erro até recarregar a página.
const esquecerCartografia = () => maplibregl.addProtocol('pmtiles', new Protocol().tile)
// Todo mapa do painel nasce aqui: o que falhar numa leitura não estraga o próximo. Também ao sair: quem sai no meio da carga não fica sabendo
// se a leitura falhou depois.
function criarMapa(caixa, opcoes) {
  const m = criarMapaDoApp(caixa, opcoes)
  m.on('error', (e) => { console.error(e.error); esquecerCartografia() })
  m.on('remove', esquecerCartografia)
  return m
}

// Mapa com os controles e o crédito do kit (dash.js:253-254).
export function criarMapaDoPainel(caixa, opcoes) {
  const m = criarMapa(caixa, { ...opcoes, locale: LOCAL, style: estiloCidade(document.body.classList.contains('dark')) })
  // Na hora, como no kit (dash.js:104): o observador do MapLibre só reage 50 ms depois.
  const ajustar = () => m.resize()
  window.addEventListener('resize', ajustar)
  m.on('remove', () => window.removeEventListener('resize', ajustar))
  m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
  const credito = no('span', 'map-credit', 'GeoJundiaí · ')
  credito.append(link('© OpenStreetMap', 'https://www.openstreetmap.org/copyright'))
  const dosBairros = no('span')
  credito.append(dosBairros)
  caixa.append(credito)
  const creditarBairros = (fontes) => {
    dosBairros.replaceChildren(...creditoDosBairros(fontes).flatMap(({ texto, href }, i) => [i ? ' e ' : ' · Bairros: ', href ? link(texto, href) : texto]))
    dosBairros.normalize() // um texto só: partido, o navegador muda o espaço entre as letras
  }
  return { mapa: m, creditarBairros }
}

// O mapa pequeno da ficha (dash.js:851-853): um ponto só, sem controles; o crédito fica na linha embaixo dele.
export function criarMapaDaFicha(caixa, ponto) {
  const m = criarMapa(caixa, { center: ponto, zoom: 15.6, scrollZoom: false, locale: LOCAL, style: estiloCidade(document.body.classList.contains('dark')) })
  new maplibregl.Marker({ color: '#03594d' }).setLngLat(ponto).addTo(m)
  return m
}

// O mapa da atividade da conta (dash.js:1098-1100): zoom à esquerda e o crédito dentro dele.
export function criarMapaDaConta(caixa, ponto) {
  const m = criarMapa(caixa, { center: ponto, zoom: 14, locale: LOCAL, style: estiloCidade(document.body.classList.contains('dark')) })
  m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left')
  m.addControl(new maplibregl.AttributionControl({ compact: false, customAttribution: 'GeoJundiaí · © OpenStreetMap' }))
  return m
}

// O mapa dos relatórios (relatorios/captura-mapa.js): sempre claro, parado e com a tela legível, para virar imagem.
export const criarMapaDoRelatorio = (caixa, vista) => criarMapa(caixa, { ...vista, interactive: false, pixelRatio: 2, fadeDuration: 0, canvasContextAttributes: { preserveDrawingBuffer: true }, style: estiloCidade(false) })

export function marcador(elemento, ponto, mapa) {
  return new maplibregl.Marker({ element: elemento }).setLngLat(ponto).addTo(mapa)
}

// Emblemas das categorias (public/juntos/emblemas), para as ocorrências expiradas: não há pino para elas.
const LADO_EMBLEMA = 40
async function desenharEmblema(c) {
  const img = new Image()
  img.src = srcMascote(c)
  await img.decode()
  const lado = LADO_EMBLEMA * 2
  const ctx = Object.assign(document.createElement('canvas'), { width: lado, height: lado }).getContext('2d')
  ctx.drawImage(img, 0, 0, lado, lado)
  return [`emblema-${c.id}`, ctx.getImageData(0, 0, lado, lado)]
}
let emblemas = null
// Todas as imagens dos pontos, {nome: ImageData}, lidas uma vez por página. A que falhar fica de fora.
export async function carregarImagens() {
  emblemas ??= Promise.allSettled(CATEGORIAS.map(desenharEmblema))
    .then((l) => Object.fromEntries(l.filter((x) => x.status === 'fulfilled').map((x) => x.value)))
  const [pinos, extras] = await Promise.all([desenharPinos(), emblemas])
  return { ...pinos, ...extras }
}
export function porImagens(mapa, imagens) {
  for (const [nome, dados] of Object.entries(imagens)) if (!mapa.hasImage(nome)) mapa.addImage(nome, dados, { pixelRatio: 2 })
}
