// admin-v1:conferir-kit — confere por SHA-256 os ativos do Kit Administrativo V1 que o app usa.
// 1. Inventário: cada arquivo de referencia/conta/**, referencia/juntos/**, referencia/licencas.txt e
//    referencia/painel/bairros.json do kit é procurado, pelo conteúdo, em web/src, web/public e nas
//    fontes de web/node_modules/@fontsource-variable. Com par = idêntico byte a byte; sem par = listado.
//    Hoje: 86 idênticos e 6 sem par. Menos idênticos que o esperado (--esperado, padrão 86) reprova.
// 2. Cópias declaradas (COPIAS): cada arquivo copiado do kit pelos lotes seguintes entra na lista
//    [caminho no kit, caminho no app]; qualquer byte diferente ou arquivo ausente reprova.
// O kit é só leitura; o caminho vem de KIT.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { ehPrincipal, ErroCurto, exigirKit, rodar, WEB } from './comum.mjs'

export const ESPERADO = 86
export const CONJUNTOS_KIT = ['referencia/conta', 'referencia/juntos', 'referencia/licencas.txt', 'referencia/painel/bairros.json']
export const PASTAS_APP = ['src', 'public', 'node_modules/@fontsource-variable']
// [caminho no kit (a partir da raiz do kit), caminho no app (a partir de web/)] — preenchido pelos lotes.
export const COPIAS = [
  ['referencia/painel/vendor/exceljs.min.js', 'src/admin-app/vendor/exceljs.min.js'],
  ['referencia/painel/vendor/exceljs-LICENSE.txt', 'src/admin-app/vendor/exceljs-LICENSE.txt'],
]

const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')
const barra = (p) => p.split('\\').join('/')

export function arquivos(raiz) {
  if (!existsSync(raiz)) return []
  if (statSync(raiz).isFile()) return [raiz]
  const saida = []
  for (const e of readdirSync(raiz, { withFileTypes: true })) {
    const p = join(raiz, e.name)
    if (e.isDirectory()) saida.push(...arquivos(p))
    else if (e.isFile()) saida.push(p)
  }
  return saida.sort()
}

export function conferirKit(kit, web = WEB, copias = COPIAS) {
  const porHash = new Map()
  const porNome = new Map()
  for (const pasta of PASTAS_APP) {
    for (const f of arquivos(join(web, pasta))) {
      const r = barra(relative(web, f))
      const h = sha(f)
      if (!porHash.has(h)) porHash.set(h, [])
      porHash.get(h).push(r)
      porNome.set(basename(f), r)
    }
  }
  const identicos = []
  const semPar = []
  for (const conjunto of CONJUNTOS_KIT) {
    for (const f of arquivos(join(kit, conjunto))) {
      const r = barra(relative(kit, f))
      const par = porHash.get(sha(f))
      if (par) identicos.push({ kit: r, app: par[0] })
      else semPar.push({ kit: r, mesmoNome: porNome.get(basename(f)) ?? null })
    }
  }
  const erros = []
  for (const [k, a] of copias) {
    const origem = join(kit, k)
    const destino = join(web, a)
    if (!existsSync(origem)) erros.push(`${k}: ausente no kit`)
    else if (!existsSync(destino)) erros.push(`${a}: ausente no app`)
    else if (sha(origem) !== sha(destino)) erros.push(`${a}: diverge de ${k}`)
  }
  return { identicos, semPar, erros, copias: copias.length }
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const kit = exigirKit()
    const i = process.argv.indexOf('--esperado')
    const esperado = i > 0 ? Number(process.argv[i + 1]) : ESPERADO
    const r = conferirKit(kit)
    console.log(`${r.identicos.length} arquivos do kit idênticos no app (SHA-256).`)
    console.log(`${r.semPar.length} sem par:`)
    for (const s of r.semPar) console.log(`  ${s.kit}${s.mesmoNome ? ` (mesmo nome, conteúdo diferente: ${s.mesmoNome})` : ''}`)
    console.log(`${r.copias} cópias declaradas conferidas${r.erros.length ? `, ${r.erros.length} com problema` : ''}.`)
    for (const e of r.erros) console.error('FALHA ' + e)
    if (r.identicos.length < esperado) throw new ErroCurto(`Esperava ${esperado} idênticos, achei ${r.identicos.length}.`)
    if (r.erros.length) throw new ErroCurto('Há cópias divergentes.')
  })
}
