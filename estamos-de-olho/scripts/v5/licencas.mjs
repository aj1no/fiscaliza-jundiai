// Inventário de licenças do app, gerado do lockfile de web/ (inclusive as dependências transitivas
// e as ferramentas de teste). O plugin `licencas()` de web/vite.config.js emite licencas.json (a lista
// que a página Sobre carrega sob demanda) e licencas.txt (o download) a partir daqui.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const GRUPOS = [
  'Dados da cidade e transporte',
  'Mapa e navegação',
  'Fontes e ícones',
  'Serviços da aplicação',
  'Outras dependências',
  'Painel administrativo',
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
  if (nome === 'pdf-lib' || nome.startsWith('@pdf-lib/')) return 'Painel administrativo'
  return 'Outras dependências'
}

// Licença declarada no package.json do pacote (campo `license` em texto ou objeto, ou o antigo `licenses`).
export function licencaDoPackageJson(texto) {
  let pkg
  try { pkg = JSON.parse(texto) } catch { return null }
  const um = (l) => (typeof l === 'string' ? l : l?.type)
  const unica = um(pkg.license)
  if (unica) return unica
  const lista = (Array.isArray(pkg.licenses) ? pkg.licenses : pkg.licenses ? [pkg.licenses] : []).map(um).filter(Boolean)
  if (!lista.length) return null
  return lista.length === 1 ? lista[0] : `(${lista.join(' OR ')})`
}

// Pacotes de plataforma sem texto próprio usam o do pacote principal.
const PRINCIPAL_DA_PLATAFORMA = [[/^lightningcss-/, 'lightningcss'], [/^@rolldown\/binding-/, 'rolldown']]

// lock: o package-lock.json lido; lerPacote(chave) devolve { nomeDoArquivo: texto } com os arquivos de
// licença e de aviso da pasta do pacote (chave é a do lockfile, "node_modules/x") e, se houver, o
// package.json. extras: { 'nome@versao': texto } para pacotes cujo tarball não traz o texto da licença;
// só vale quando o disco não tem nenhum.
export function inventario(lock, lerPacote, extras = {}) {
  const itens = []
  for (const [chave, v] of Object.entries(lock.packages ?? {})) {
    if (!chave.includes('node_modules/') || v.link) continue
    const nome = nomeDaChave(chave)
    const arquivos = lerPacote(chave) ?? {}
    const nomes = Object.keys(arquivos).sort(ordem)
    const licencas = nomes.filter((n) => ARQ_LICENCA.test(n))
    const versao = v.version ?? ''
    let texto = SEM_TEXTO
    if (licencas.length === 1) texto = arquivos[licencas[0]]
    else if (licencas.length > 1) texto = licencas.map((n) => `=== ${n} ===\n\n${arquivos[n]}`).join('\n\n')
    else if (extras[`${nome}@${versao}`]) texto = extras[`${nome}@${versao}`]
    itens.push({
      nome,
      versao,
      licenca: v.license ?? (arquivos['package.json'] && licencaDoPackageJson(arquivos['package.json'])) ?? SEM_LICENCA,
      grupo: grupoDe(nome, v.dev === true),
      avisos: nomes.filter((n) => ARQ_AVISO.test(n)).map((n) => arquivos[n]),
      texto,
    })
  }
  for (const i of itens) {
    if (i.texto !== SEM_TEXTO) continue
    const regra = PRINCIPAL_DA_PLATAFORMA.find(([re]) => re.test(i.nome))
    const principal = regra && itens.find((o) => o.nome === regra[1] && o.texto !== SEM_TEXTO)
    if (principal) i.texto = principal.texto
  }
  return itens.sort((a, b) => ordem(a.nome, b.nome) || ordem(a.versao, b.versao))
}

// Itens de produção (não dev) sem texto de licença: o build falha com eles.
export const semTextoDeProducao = (itens) => itens.filter((i) => i.grupo !== 'Desenvolvimento e testes' && i.texto === SEM_TEXTO)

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
      if (!ARQ_LICENCA.test(n) && !ARQ_AVISO.test(n) && n !== 'package.json') continue
      const f = join(pasta, n)
      if (!statSync(f).isFile()) continue
      saida[n] = readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
    }
    return saida
  }
}

const PASTA_EXTRAS = fileURLToPath(new URL('./licencas-extra/', import.meta.url))

// Textos versionados no repositório ("nome@versao.txt", com / do escopo trocado por __ se houver),
// para pacotes cujo tarball não traz a licença.
export function lerExtras(pasta = PASTA_EXTRAS) {
  const saida = {}
  for (const f of readdirSync(pasta)) {
    if (f.endsWith('.txt')) saida[f.slice(0, -4).replace('__', '/')] = readFileSync(join(pasta, f), 'utf8').replace(/\r\n?/g, '\n').trim()
  }
  return saida
}

// O que o painel leva copiado do kit, fora do npm: o ExcelJS (o dist/ do pacote 4.4.0) e o JSZip que vem dentro dele.
const PASTA_COPIADOS = 'src/admin-app/vendor'
export const COPIADOS = [
  { nome: 'ExcelJS', versao: '4.4.0', licenca: 'MIT', arquivo: 'exceljs-LICENSE.txt' },
  { nome: 'JSZip', versao: '3.10.1', licenca: '(MIT OR GPL-3.0-or-later)', arquivo: 'jszip-LICENSE.txt' },
]
export const lerCopiados = (raiz) => COPIADOS.map(({ arquivo, ...i }) => ({
  ...i, grupo: 'Painel administrativo', avisos: [], texto: readFileSync(join(raiz, PASTA_COPIADOS, arquivo), 'utf8').replace(/\r\n?/g, '\n').trim(),
}))

// licencas.json e licencas.txt prontos (texto), a partir do lockfile e das pastas de web/.
export function gerar(raiz) {
  const lock = JSON.parse(readFileSync(join(raiz, 'package-lock.json'), 'utf8'))
  const semCaixa = (i) => i.nome.toLowerCase()
  const itens = [...inventario(lock, lerPacoteDoDisco(raiz), lerExtras()), ...lerCopiados(raiz)]
    .sort((a, b) => ordem(semCaixa(a), semCaixa(b)) || ordem(a.versao, b.versao))
  const faltam = semTextoDeProducao(itens)
  if (faltam.length) throw new Error(`Sem texto de licença (acrescente em scripts/v5/licencas-extra/): ${faltam.map((i) => `${i.nome}@${i.versao}`).join(', ')}`)
  return { json: JSON.stringify(paraJson(itens)), txt: paraTxt(itens, CREDITOS_CIDADE) }
}
