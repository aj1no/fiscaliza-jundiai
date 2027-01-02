// v5:conferir — compara o SHA-256 dos ativos copiados da v5 com o SHA256SUMS.txt do pacote.
// O caminho do pacote vem de V5_DIR.
import { createHash } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const V5 = process.env.V5_DIR
if (!V5) throw new Error('Defina V5_DIR com a pasta do pacote da v5 (Juntos-de-Olho-v5-Claude-Code).')
const WEB = fileURLToPath(new URL('../../web/', import.meta.url))

// [pasta no pacote, pasta no módulo, arquivos]
const GRUPOS = [
  ['juntos-verde/public', 'public/juntos',
    ['jundiai.pmtiles', 'locais.json', 'paradas.json', 'linhas.json', 'busca.json', 'creditos.txt', 'olho.svg', 'bairro.svg']],
  ['juntos-verde/src', 'src/v5',
    ['estilo.css', 'verde.css', 'controles.css', 'fiscalizacao.css', 'projeto.css',
      'base.js', 'lugares.js', 'presenca.js', 'fiscalizacao.js']],
]

const sums = new Map()
for (const linha of readFileSync(join(V5, 'SHA256SUMS.txt'), 'utf8').split('\n')) {
  const m = linha.replace(/\r$/, '').match(/^([0-9a-f]{64})  (.+)$/)
  if (m) sums.set(m[2], m[1])
}

let ok = 0
const erros = []
for (const [origem, destino, arquivos] of GRUPOS) {
  for (const nome of arquivos) {
    const chave = `${origem}/${nome}`
    const esperado = sums.get(chave)
    const caminho = join(WEB, destino, nome)
    if (!esperado) { erros.push(`${chave}: sem linha no SHA256SUMS.txt`); continue }
    if (!existsSync(caminho)) { erros.push(`${destino}/${nome}: arquivo ausente`); continue }
    const real = createHash('sha256').update(readFileSync(caminho)).digest('hex')
    if (real !== esperado) { erros.push(`${destino}/${nome}: divergente`); continue }
    ok++
  }
}
for (const e of erros) console.error('ERRO', e)
console.log(`${ok} arquivos conferidos`)
if (erros.length) process.exit(1)
