import { base } from './base.js'
import { urlDoPmtiles } from './atlas.js'
import { sprites } from './lugares.js'

// Dados públicos da v5 em web/public/juntos/, relativos à base do app.
const pastaJuntos = () => new URL(import.meta.env.BASE_URL + 'juntos/', location.href)
// SHA-256 curto de public/juntos/jundiai.pmtiles, gravado no build (vite.config.js).
const VERSAO_PMTILES = typeof __VERSAO_PMTILES__ === 'string' ? __VERSAO_PMTILES__ : ''

export function estiloCidade(escuro, divisas = false, nomes = true) {
  const estilo = base(escuro, divisas, nomes)
  estilo.sources.cidade.url = urlDoPmtiles(pastaJuntos(), VERSAO_PMTILES)
  return estilo
}

// Lugares, índice, linhas e ícones: lidos uma vez por página, como o `dados` da v5. Uma falha
// libera nova tentativa na próxima entrada no mapa.
let dados = null
export function carregarDados() {
  if (!dados) {
    const ler = async (nome) => {
      const r = await fetch(new URL(nome + '.json', pastaJuntos()))
      if (!r.ok) throw Error(nome)
      return r.json()
    }
    dados = Promise.all([ler('locais'), ler('busca'), ler('linhas'), ler('paradas'), sprites()]).then(
      ([l, b, linhas, pontos, imagens]) => {
        const lista = l.concat(
          pontos.map(([lng, lat, nome, osm]) => ({
            pt: [lng, lat],
            nome: nome || 'Parada de ônibus',
            cat: 'parada',
            rank: 10,
            osm,
          })),
        )
        lista.forEach((p, id) => (p.id = id))
        const indice = lista.concat(
          b.map(([nome, cat, x, y]) => ({ nome, cat, pt: [x, y], rank: cat === 'bairro' ? 2 : 12 })),
        )
        return { lista, indice, linhas, imagens }
      },
    )
    dados.catch(() => {
      dados = null
    })
  }
  return dados
}

export function circulo([x, y], tipo, metros) {
  const delta = ((metros / 6371000) * 180) / Math.PI
  const pontos = Array.from({ length: 96 }, (_, i) => {
    const angulo = (i * Math.PI) / 48
    return [x + (delta * Math.cos(angulo)) / Math.cos((y * Math.PI) / 180), y + delta * Math.sin(angulo)]
  })
  pontos.push(pontos[0])
  return { type: 'Feature', properties: { tipo }, geometry: { type: 'Polygon', coordinates: [pontos] } }
}
