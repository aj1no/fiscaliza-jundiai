// Inventário de licenças do app, gerado do lockfile de web/ (inclusive as dependências transitivas
// e as ferramentas de teste). O plugin `licencas()` de web/vite.config.js emite licencas.json (a lista
// que a página Sobre carrega sob demanda) e licencas.txt (o download) a partir daqui.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

export const GRUPOS = [
  'Dados da cidade e transporte',
  'Mapa e navegação',
  'Fontes e ícones',
  'Serviços da aplicação',
  'Outras dependências',
  'Desenvolvimento e testes',
]

export const SEM_TEXTO = 'O pacote não inclui o texto da licença.'
export const SEM_LICENCA = 'Não declarada'

// Os dados da cidade e do transporte não vêm do npm: o texto fica aqui e o mesmo conteúdo (com links)
// está no HTML da página Sobre.
export const CREDITOS_CIDADE = [
  'Ruas, bairros, áreas verdes e equipamentos públicos: GeoJundiaí, Prefeitura de Jundiaí.',
  'https://jundiai.sp.gov.br/planejamento-e-meio-ambiente/geoinformacao/',
  'Linhas por terminal: SITU. https://situ.jundiai.sp.gov.br/',
  'Paradas de ônibus: © colaboradores do OpenStreetMap, ODbL 1.0.',
  'https://www.openstreetmap.org/copyright',
  'https://opendatacommons.org/licenses/odbl/1-0/',
  'Extração via Geofabrik. https://download.geofabrik.de/south-america/brazil.html',
].join('\n')

const ARQ_LICENCA = /^(LICEN[CS]E|COPYING)/i
const ARQ_AVISO = /^NOTICE/i
const ordem = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

const nomeDaChave = (chave) => chave.slice(chave.lastIndexOf('node_modules/') + 'node_modules/'.length)

export function grupoDe(nome, dev) {
  if (dev) return 'Desenvolvimento e testes'
  if (nome === 'maplibre-gl' || nome === 'pmtiles' || nome.startsWith('@mapbox/')) return 'Mapa e navegação'
  if (nome.startsWith('@fontsource-variable/') || nome === 'lucide') return 'Fontes e ícones'
  if (nome.startsWith('@supabase/')) return 'Serviços da aplicação'
  return 'Outras dependências'
}

// lock: o package-lock.json lido; lerPacote(chave) devolve { nomeDoArquivo: texto } com os arquivos de
// licença e de aviso da pasta do pacote (chave é a do lockfile, "node_modules/x").
export function inventario(lock, lerPacote) {
  const itens = []
  for (const [chave, v] of Object.entries(lock.packages ?? {})) {
    if (!chave.includes('node_modules/') || v.link) continue
    const nome = nomeDaChave(chave)
    const arquivos = lerPacote(chave) ?? {}
    const nomes = Object.keys(arquivos).sort(ordem)
    const licenca = nomes.find((n) => ARQ_LICENCA.test(n))
    itens.push({
      nome,
      versao: v.version ?? '',
      licenca: v.license ?? SEM_LICENCA,
      grupo: grupoDe(nome, v.dev === true),
      avisos: nomes.filter((n) => ARQ_AVISO.test(n)).map((n) => arquivos[n]),
      texto: licenca ? arquivos[licenca] : SEM_TEXTO,
    })
  }
  return itens.sort((a, b) => ordem(a.nome, b.nome) || ordem(a.versao, b.versao))
}

export const titulo = (i) => `${i.nome} ${i.versao} · ${i.licenca}`

// licencas.json: só os grupos que vêm do lockfile, na ordem de GRUPOS (o primeiro é fixo no HTML).
export function paraJson(itens) {
  const grupos = GRUPOS.map((nome) => ({ nome, itens: itens.filter((i) => i.grupo === nome) })).filter((g) => g.itens.length)
  return { total: itens.length, grupos }
}

export function paraTxt(itens, creditosCidade) {
  const partes = [`${GRUPOS[0]}\n\n${creditosCidade}`]
  for (const g of paraJson(itens).grupos) {
    partes.push(g.nome.toLocaleUpperCase('pt-BR'))
    for (const i of g.itens) {
      partes.push([titulo(i), ...i.avisos, i.texto].join('\n\n'))
    }
  }
  return partes.join('\n\n\n') + '\n'
}

// Lê, da pasta do pacote em `raiz` (web/), só os arquivos de licença e de aviso.
export function lerPacoteDoDisco(raiz) {
  return (chave) => {
    const pasta = join(raiz, chave)
    let nomes
    try { nomes = readdirSync(pasta) } catch { return {} }
    const saida = {}
    for (const n of nomes) {
      if (!ARQ_LICENCA.test(n) && !ARQ_AVISO.test(n)) continue
      const f = join(pasta, n)
      if (!statSync(f).isFile()) continue
      saida[n] = readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
    }
    return saida
  }
}

// licencas.json e licencas.txt prontos (texto), a partir do lockfile e das pastas de web/.
export function gerar(raiz) {
  const lock = JSON.parse(readFileSync(join(raiz, 'package-lock.json'), 'utf8'))
  const itens = inventario(lock, lerPacoteDoDisco(raiz))
  return { json: JSON.stringify(paraJson(itens)), txt: paraTxt(itens, CREDITOS_CIDADE) }
}
