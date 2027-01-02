// Contas do mapa, sem MapLibre: classes de cor (kit: dash.js:135-150), bairros com e sem contorno (D4),
// pontos para a fonte GeoJSON e o resumo que alimenta a lateral.
import { CATEGORIAS } from '../categorias.js'
import { nomeImagem } from '../v5/pinos.js'
import { numero } from './formato.js'

export const CORES_VOLUME = ['#b0edcc', '#62dba9', '#22b48b', '#047b69', '#024839']
export const CORES_TAXA = ['#da6048', '#feab54', '#ffde77', '#65d79f', '#00806b']
export const SEM_DADOS = '#b7c6c3'
const CORTES_TAXA = [0, 30, 40, 50, 60]
const ROTULOS_TAXA = ['<30%', '30 a <40%', '40 a <50%', '50 a <60%', '≥60%']

// Crédito dos contornos pelas fontes que o servidor diz (admin_bairros_contornos). O cadastro real é todo do
// OpenStreetMap; os bairros de teste da pilha descartável são do GeoJundiaí. Sem fonte gravada, a tela diz que falta.
const FONTES = { geojundiai: { texto: 'GeoJundiaí' }, nao_informada: { texto: 'fonte não informada' }, osm: { texto: '© OpenStreetMap (ODbL)', href: 'https://www.openstreetmap.org/copyright' } }
export const creditoDosBairros = (fontes = []) => fontes.map((f) => FONTES[f] ?? { texto: f })

// {rotulos, cores, cor(total, resolvidos)}. A quantidade tem até cinco classes iguais até o maior total do
// recorte; a taxa tem classes fixas. Total 0 é "Sem dados", diferente de taxa 0%.
export function criarEscala({ taxa, maior }) {
  const passo = Math.max(1, Math.ceil(maior / 5))
  const cortes = taxa ? CORTES_TAXA : Array.from({ length: Math.min(maior, 5) }, (_, i) => 1 + i * passo).filter((v) => v <= maior)
  const cores = taxa ? CORES_TAXA : CORES_VOLUME
  const rotulos = taxa ? ROTULOS_TAXA
    : cortes.map((v) => (passo === 1 || v === maior ? numero(v) : `${numero(v)}–${numero(Math.min(maior, v + passo - 1))}`))
  return {
    rotulos,
    cores: cores.slice(0, rotulos.length),
    cor(total, resolvidos) {
      if (!total) return SEM_DADOS
      const v = taxa ? (100 * resolvidos) / total : total
      return cores[cortes.filter((c) => c <= v).length - 1]
    },
  }
}

// Linhas de admin_mapa_bairros. semContorno: as que têm ocorrências e não podem ser desenhadas (também a
// linha "Sem bairro", de id nulo); vazios: quantos bairros sem contorno estão zerados.
export function separarContornos(lista) {
  const bairros = lista.filter((b) => b.bairro_id != null)
  return {
    bairros: bairros.length,
    comContorno: bairros.filter((b) => b.tem_contorno).length,
    semContorno: lista.filter((b) => !b.tem_contorno && b.total > 0),
    vazios: bairros.filter((b) => !b.tem_contorno && !b.total).length,
  }
}

// Situação do servidor → desenho do pino. Expirada não tem pino no projeto: leva o emblema da categoria, que
// não diz situação nenhuma. O mesmo vale para um código que a tela não conheça.
const PINO = { aberto: 'aberto', validacao: 'pendente', resolvido: 'resolvido' }
export const imagemDoPonto = (p) => (Object.hasOwn(PINO, p.situacao) ? nomeImagem(PINO[p.situacao], p.categoria) : `emblema-${p.categoria}`)

export const pontosParaMapa = (pontos) => ({
  type: 'FeatureCollection',
  features: pontos.map((p) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
    properties: { protocolo: p.protocolo, img: imagemDoPonto(p) },
  })),
})

// Empate entre categorias: a ordem do catálogo, a mesma do servidor.
const ordemNoCatalogo = new Map(CATEGORIAS.map((c, i) => [c.id, i]))
const posicao = (id) => ordemNoCatalogo.get(id) ?? CATEGORIAS.length

export function resumoDosPontos(pontos) {
  const cat = new Map()
  const situacoes = {}
  for (const p of pontos) {
    const c = cat.get(p.categoria) ?? { categoria: p.categoria, total: 0, resolvidos: 0 }
    c.total++
    if (p.situacao === 'resolvido') c.resolvidos++
    cat.set(p.categoria, c)
    situacoes[p.situacao] = (situacoes[p.situacao] ?? 0) + 1
  }
  return { total: pontos.length, situacoes, categorias: [...cat.values()].sort((a, b) => b.total - a.total || posicao(a.categoria) - posicao(b.categoria)) }
}

// Diâmetro da bolha (kit: min(teto, 31 + √n × fator)).
export const tamanhoDoGrupo = (n, fator, teto) => Math.min(teto, 31 + Math.sqrt(n) * fator)

// O maior total entre os bairros do cadastro: o teto da escala de quantidade.
export const maiorTotal = (bairros) => Math.max(0, ...bairros.filter((b) => b.bairro_id != null).map((b) => b.total))
