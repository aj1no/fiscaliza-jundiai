import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import { politicaCsp } from './src/csp.js'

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
// carregados sob demanda (que o HTML não cita) e dos desenhos dos pinos, para o worker guardá-los
// na instalação.
export const pedacosSobDemanda = (bundle) =>
  Object.values(bundle)
    .filter((s) => s.type === 'chunk' && !s.isEntry && s.isDynamicEntry)
    .flatMap((s) => [s.fileName, ...(s.imports ?? []), ...(s.viteMetadata?.importedCss ?? [])])
    .sort()
// Desenhos dos pinos (public/juntos/pinos/*.svg): ficam fora do pacote do Vite, então entram na
// lista à parte, e o conteúdo deles entra na versão (desenho novo troca o cache).
const PASTA_PINOS = resolve(import.meta.dirname, 'public/juntos/pinos')
export const desenhosDosPinos = (pasta = PASTA_PINOS) => {
  try {
    return readdirSync(pasta).filter((f) => f.endsWith('.svg')).sort()
  } catch (e) {
    if (e?.code === 'ENOENT') return []
    throw e
  }
}
const swVersao = () => ({
  name: 'sw-versao',
  apply: 'build',
  writeBundle(opcoes, bundle) {
    const pinos = desenhosDosPinos()
    const hash = createHash('sha256').update(Object.keys(bundle).sort().join('\n'))
    for (const f of pinos) hash.update('\n' + f + '\n').update(readFileSync(resolve(PASTA_PINOS, f)))
    const versao = hash.digest('hex').slice(0, 10)
    const arquivo = resolve(opcoes.dir || 'dist', 'sw.js')
    const fonte = readFileSync(arquivo, 'utf8')
    if (!fonte.includes('__VERSAO__')) throw new Error('sw.js sem o marcador __VERSAO__')
    if (!fonte.includes('/* __SOB_DEMANDA__ */')) throw new Error('sw.js sem o marcador __SOB_DEMANDA__')
    const lista = [...pedacosSobDemanda(bundle), ...pinos.map((f) => 'juntos/pinos/' + f)]
      .map((f) => JSON.stringify(f))
      .join(', ')
    writeFileSync(arquivo, fonte.replace('__VERSAO__', versao).replace('/* __SOB_DEMANDA__ */', lista))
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
  plugins: [csp(loadEnv(mode, process.cwd(), 'VITE_')), swVersao()],
  define: { __VERSAO_PMTILES__: JSON.stringify(versaoDoPmtiles()) },
  // Fontes sempre como arquivo: a CSP (default-src 'self', sem font-src) barra fontes em data:.
  build: { assetsInlineLimit: (arquivo) => (arquivo.endsWith('.woff2') ? false : undefined) },
  test: {
    environment: 'node',
    // os testes dos scripts de dados de teste ficam fora de web/
    include: ['src/**/*.test.js', '../scripts/teste/*.test.js', '../scripts/fotos/*.test.js', '../scripts/v5/*.test.js'],
  },
}))
