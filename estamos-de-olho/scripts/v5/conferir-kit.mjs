// v5:conferir-kit — compara o SHA-256 de cada ativo copiado do kit da referência final (18/12) com o
// original em $KIT/referencia/. O kit é só leitura; o caminho vem da variável de ambiente KIT.
// Sai com código 1 se algum par divergir ou faltar.
import { createHash } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const WEB = fileURLToPath(new URL('../../web/', import.meta.url))

const JUNTOS = ['bairro.svg', 'busca.json', 'creditos.txt', 'jundiai.pmtiles', 'linhas.json', 'locais.json', 'olho.svg', 'paradas.json']
const CATEGORIAS = ['arvore', 'buraco', 'calcada', 'iluminacao', 'lixo_entulho', 'mato_alto', 'outros', 'sinalizacao', 'vazamento_esgoto']
const ESTADOS = ['aberto', 'pendente', 'resolvido']
const MASCOTES = ['cacador_buracos', 'direcao_certa', 'guardiao_das_arvores', 'luz_na_rua', 'olhar_atento', 'olho_na_agua', 'olho_no_mato', 'passo_seguro', 'rua_limpa']
// Os 4 emblemas que não são de categoria (Tarefa 7) e os 3 níveis de cada um dos 12 que têm níveis.
const MASCOTES_EXTRAS = ['confirmador', 'fiscal_do_bairro', 'pioneiro', 'primeiro_relato']
const COM_NIVEIS = [...MASCOTES, 'confirmador', 'fiscal_do_bairro', 'pioneiro'].sort()

// [caminho no kit (a partir de referencia/), caminho no app (a partir de web/)]
export const ARQUIVOS_KIT = [
  ...JUNTOS.map((n) => [`juntos/${n}`, `public/juntos/${n}`]),
  ...ESTADOS.flatMap((e) => CATEGORIAS.map((c) => [`conta/pinos/pino-${e}-${c}.svg`, `public/juntos/pinos/pino-${e}-${c}.svg`])),
  ...MASCOTES.map((n) => [`conta/emblemas/${n}.svg`, `public/juntos/emblemas/${n}.svg`]),
  ['expandir.css', 'src/v5/expandir.css'],
  ...MASCOTES_EXTRAS.map((n) => [`conta/emblemas/${n}.svg`, `public/juntos/emblemas/${n}.svg`]),
  ...COM_NIVEIS.flatMap((n) => [1, 2, 3].map((k) => [`conta/emblemas/niveis/${n}-${k}.svg`, `public/juntos/emblemas/niveis/${n}-${k}.svg`])),
  ['conta/marca/bairro.svg', 'public/juntos/marca/bairro.svg'],
  ['conta/perfil.css', 'src/v5/conta/perfil.css'],
]

const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')

export function conferirKit(kit, web = WEB) {
  let ok = 0
  const erros = []
  for (const [k, a] of ARQUIVOS_KIT) {
    const origem = join(kit, 'referencia', k)
    const destino = join(web, a)
    if (!existsSync(origem)) { erros.push(`${k}: ausente no kit`); continue }
    if (!existsSync(destino)) { erros.push(`${a}: ausente no app`); continue }
    if (sha(origem) !== sha(destino)) { erros.push(`${a}: diverge de referencia/${k}`); continue }
    ok++
  }
  return { ok, erros }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const kit = process.env.KIT
  if (!kit) { console.error('Defina KIT com a pasta do kit da referência final (Juntos-de-Olho-Claude-Final).'); process.exit(1) }
  const { ok, erros } = conferirKit(kit)
  for (const e of erros) console.error('FALHA ' + e)
  console.log(`${ok} arquivos conferidos${erros.length ? `, ${erros.length} com problema` : ''}`)
  process.exit(erros.length ? 1 : 0)
}
