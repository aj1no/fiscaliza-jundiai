import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import { politicaCsp } from './src/csp.js'
import { gerar as gerarLicencas } from '../scripts/v5/licencas.mjs'

// Só no build: põe a CSP no index.html publicado.
const csp = (env) => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml: (html) => html.replace(
    '<meta charset="UTF-8" />',
    `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${politicaCsp(env)}" />`,
  ),
})

// Só no build: grava no sw.js publicado uma versão derivada dos nomes (com hash) dos arquivos gerados,
// para que cada build novo troque o cache e o worker antigo seja descartado, e a lista dos pedaços
// carregados sob demanda (que o HTML não cita) e dos desenhos dos pinos e mascotes, para o worker guardá-los
// na instalação.
// O painel administrativo (admin.html, D1) é outra entrada: os pedaços que só ele alcança (e todo arquivo
// assets/admin-*) ficam fora da lista, para o aparelho do cidadão nunca guardar o painel.
const ehEntradaDoPainel = (s) => /(^|[\\/])admin\.html$/.test(s.facadeModuleId ?? '') || s.name === 'admin'
const ehDoPainel = (arquivo) => /(^|\/)admin-/.test(arquivo)
export const pedacosSobDemanda = (bundle) => {
  const pedacos = Object.entries(bundle).filter(([, s]) => s.type === 'chunk')
  const doCidadao = new Set()
  const visitar = (arquivo) => {
    if (doCidadao.has(arquivo) || !bundle[arquivo]) return
    doCidadao.add(arquivo)
    for (const f of [...(bundle[arquivo].imports ?? []), ...(bundle[arquivo].dynamicImports ?? [])]) visitar(f)
  }
  for (const [arquivo, s] of pedacos) if (s.isEntry && !ehEntradaDoPainel(s)) visitar(arquivo)
  const soDoPainel = new Set(arquivosDoPainel(bundle))
  return pedacos
    .filter(([arquivo, s]) => !s.isEntry && s.isDynamicEntry && doCidadao.has(arquivo))
    .flatMap(([arquivo, s]) => [arquivo, ...(s.imports ?? []), ...(s.viteMetadata?.importedCss ?? [])])
    .filter((f) => !ehDoPainel(f) && !soDoPainel.has(f))
    .sort()
}
// Arquivos que só o painel alcança, pelo grafo e não pelo nome: os pedaços (e o vendor de node_modules) que
// só a entrada admin.html importa, o CSS que eles emitem e os arquivos (fontes, imagens) que esse CSS, o HTML
// ou os pedaços citam. É o que a entrada do painel alcança menos o que as entradas do cidadão alcançam; um
// arquivo que nenhuma das duas alcança (licencas.json, por exemplo) fica de fora. A lista vai para o sw.js
// (marcador __SO_DO_PAINEL__), que não guarda nada dela, tenha o nome que tiver.
const textoDe = (s) => (typeof s?.source === 'string' ? s.source : s?.source instanceof Uint8Array ? Buffer.from(s.source).toString('utf8') : '')
const ehHtml = (arquivo) => /\.html$/.test(arquivo)
const ehHtmlDoPainel = (arquivo) => /(^|\/)admin\.html$/.test(arquivo)
export const arquivosDoPainel = (bundle) => {
  const nomes = Object.keys(bundle)
  // Também pelo texto (JS, CSS e HTML): fontes citadas no CSS e workers (new URL) não vêm nos metadados do
  // pedaço. Páginas nunca contam como citadas: um link do app para admin.html não põe o painel no cidadão.
  const citadosPor = (arquivo) => {
    const s = bundle[arquivo]
    const texto = s.type === 'chunk' ? s.code ?? '' : /\.(css|html|m?js)$/.test(arquivo) ? textoDe(s) : ''
    return [
      ...(s.imports ?? []), ...(s.dynamicImports ?? []),
      ...(s.viteMetadata?.importedCss ?? []), ...(s.viteMetadata?.importedAssets ?? []),
      ...(texto ? nomes.filter((n) => n !== arquivo && texto.includes(n.split('/').pop())) : []),
    ].filter((n) => !ehHtml(n))
  }
  const alcance = (raizes) => {
    const vistos = new Set()
    const pilha = [...raizes]
    while (pilha.length) {
      const a = pilha.pop()
      if (vistos.has(a) || !bundle[a]) continue
      vistos.add(a)
      pilha.push(...citadosPor(a))
    }
    return vistos
  }
  const ehRaiz = (painel) => ([a, s]) => (s.type === 'chunk'
    ? s.isEntry && ehEntradaDoPainel(s) === painel
    : ehHtml(a) && ehHtmlDoPainel(a) === painel)
  const raizesDe = (painel) => Object.entries(bundle).filter(ehRaiz(painel)).map(([a]) => a)
  const doCidadao = alcance(raizesDe(false))
  return [...alcance(raizesDe(true))].filter((a) => !doCidadao.has(a)).sort()
}
// Nome dos pedaços: os do painel (algum módulo de src/admin-app) levam o prefixo admin-, que o service
// worker barra; os do cidadão nunca começam por admin- (o antigo telas/admin.js, carregado sob demanda
// pelo #/admin, vira legado-*).
export const nomeDoPedaco = (pedaco) => {
  if ((pedaco.moduleIds ?? []).some((id) => /[\\/]src[\\/]admin-app[\\/]/.test(id))) return 'assets/admin-[name]-[hash].js'
  if (/^admin/.test(pedaco.name ?? '')) return 'assets/legado-[hash].js'
  return 'assets/[name]-[hash].js'
}
// Lista e texto de licenças da página Sobre ("Licenças e créditos"): gerados do lockfile e das pastas de
// node_modules, emitidos no build e servidos no dev, e guardados pelo service worker na instalação.
export const ARQUIVOS_LICENCAS = ['licencas.json', 'licencas.txt']
const TIPOS_LICENCAS = { 'licencas.json': 'application/json; charset=utf-8', 'licencas.txt': 'text/plain; charset=utf-8' }
const licencas = () => {
  let gerado
  let marca = -1
  // Recalcula quando o lockfile muda (o dev server fica aberto durante um npm install).
  const obter = () => {
    const m = statSync(resolve(import.meta.dirname, 'package-lock.json')).mtimeMs
    if (!gerado || m !== marca) { gerado = gerarLicencas(import.meta.dirname); marca = m }
    return gerado
  }
  const conteudo = (nome) => (nome === 'licencas.json' ? obter().json : obter().txt)
  return {
    name: 'licencas',
    generateBundle() {
      for (const nome of ARQUIVOS_LICENCAS) this.emitFile({ type: 'asset', fileName: nome, source: conteudo(nome) })
    },
    configureServer(servidor) {
      servidor.middlewares.use((req, res, next) => {
        const base = servidor.config.base ?? '/'
        const caminho = (req.url ?? '').split('?')[0]
        const nome = caminho.startsWith(base) ? caminho.slice(base.length) : ''
        if (!ARQUIVOS_LICENCAS.includes(nome)) return next()
        res.setHeader('Content-Type', TIPOS_LICENCAS[nome])
        res.end(conteudo(nome))
      })
    },
  }
}
// Desenhos dos pinos (public/juntos/pinos/*.svg), mascotes dos emblemas (public/juntos/emblemas/*.svg), as
// artes dos 36 níveis (emblemas/niveis/*.svg) e a marca da página Eu (marca/bairro.svg): ficam fora do pacote
// do Vite, então entram na lista à parte, e o conteúdo deles entra na versão (desenho novo troca o cache).
const PASTAS_DESENHOS = ['pinos', 'emblemas', 'emblemas/niveis', 'marca']
const PUBLICO_JUNTOS = resolve(import.meta.dirname, 'public/juntos')
export const desenhosDaPasta = (pasta) => {
  try {
    return readdirSync(pasta).filter((f) => f.endsWith('.svg')).sort()
  } catch (e) {
    if (e?.code === 'ENOENT') return []
    throw e
  }
}
// Caminhos relativos à base ('juntos/pinos/…', 'juntos/emblemas/…'), em ordem.
export const desenhosPublicos = (raiz = PUBLICO_JUNTOS, pastas = PASTAS_DESENHOS) =>
  pastas.flatMap((p) => desenhosDaPasta(resolve(raiz, p)).map((f) => `juntos/${p}/${f}`))
const swVersao = () => ({
  name: 'sw-versao',
  apply: 'build',
  writeBundle(opcoes, bundle) {
    const desenhos = desenhosPublicos()
    const hash = createHash('sha256').update(Object.keys(bundle).sort().join('\n'))
    for (const f of ARQUIVOS_LICENCAS) if (bundle[f]) hash.update('\n' + f + '\n').update(bundle[f].source)
    for (const f of desenhos) hash.update('\n' + f + '\n').update(readFileSync(resolve(PUBLICO_JUNTOS, f.slice('juntos/'.length))))
    const versao = hash.digest('hex').slice(0, 10)
    const arquivo = resolve(opcoes.dir || 'dist', 'sw.js')
    const fonte = readFileSync(arquivo, 'utf8')
    if (!fonte.includes('__VERSAO__')) throw new Error('sw.js sem o marcador __VERSAO__')
    if (!fonte.includes('/* __SOB_DEMANDA__ */')) throw new Error('sw.js sem o marcador __SOB_DEMANDA__')
    const lista = [...pedacosSobDemanda(bundle), ...ARQUIVOS_LICENCAS, ...desenhos]
      .map((f) => JSON.stringify(f))
      .join(', ')
    if (!fonte.includes('/* __SO_DO_PAINEL__ */')) throw new Error('sw.js sem o marcador __SO_DO_PAINEL__')
    const painel = arquivosDoPainel(bundle).map((f) => JSON.stringify(f)).join(', ')
    writeFileSync(arquivo, fonte.replace('__VERSAO__', versao).replace('/* __SOB_DEMANDA__ */', lista).replace('/* __SO_DO_PAINEL__ */', painel))
  },
})

// Versão da cartografia: os 10 primeiros hexadecimais do SHA-256 de public/juntos/jundiai.pmtiles.
// Vai para o endereço do PMTiles (telas/mapa.js, `?v=`), para um arquivo novo não sair do cache
// HTTP do arquivo antigo. Como o código do mapa muda, o pedaço do mapa e o sw.js também mudam.
// Sem o arquivo (um clone sem os dados grandes, por exemplo), a versão fica vazia em vez de
// derrubar a configuração inteira (testes, dev e build).
export const versaoDoPmtiles = (arquivo = resolve(import.meta.dirname, 'public/juntos/jundiai.pmtiles')) => {
  try {
    return createHash('sha256').update(readFileSync(arquivo)).digest('hex').slice(0, 10)
  } catch (e) {
    if (e?.code === 'ENOENT') return ''
    throw e
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [csp(loadEnv(mode, process.cwd(), 'VITE_')), licencas(), swVersao()],
  define: { __VERSAO_PMTILES__: JSON.stringify(versaoDoPmtiles()) },
  build: {
    // Fontes sempre como arquivo: a CSP (default-src 'self', sem font-src) barra fontes em data:.
    assetsInlineLimit: (arquivo) => (arquivo.endsWith('.woff2') ? false : undefined),
    // Duas páginas: o app cidadão e o painel administrativo (D1). A CSP do plugin vale para as duas.
    rollupOptions: {
      input: { main: resolve(import.meta.dirname, 'index.html'), admin: resolve(import.meta.dirname, 'admin.html') },
      output: { chunkFileNames: nomeDoPedaco },
    },
  },
  test: {
    environment: 'node',
    // os testes dos scripts de dados de teste ficam fora de web/
    include: ['src/**/*.test.js', '../scripts/teste/*.test.js', '../scripts/fotos/*.test.js', '../scripts/v5/*.test.js', '../scripts/admin-v1/*.test.js'],
  },
}))
