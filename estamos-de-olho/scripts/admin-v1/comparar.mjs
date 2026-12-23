// admin-v1:comparar [ids…] [--tema=inverso] [--gravar] — o produto contra o kit, com tolerância zero fora das
// regiões explicadas em docs/admin-v1/divergencias.json (regras em regioes.mjs).
// - Referência: $KIT/capturas/<id>.png. No tema inverso o kit não traz imagens: vale a captura do próprio
//   kit (admin-v1:capturar -- --alvo=kit --tema=inverso).
// - Roda também o provas/comparar.py do kit, sem alteração, e guarda a saída (reprova por qualquer pixel e
//   pelas telas que ainda não existem: serve de registro, não de aceite).
// - Escreve lado a lado e diff na pasta temporária; --gravar põe a captura do produto, o diff e o resumo em
//   docs/admin-v1/provas/. O lado a lado fica de fora: metade dele é a tela do kit, com contas que não são @teste.local.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { casosDoKit, lerArgumentos, pastaDe } from './capturar.mjs'
import { DIR_TRABALHO, ehPrincipal, ErroCurto, exigirKit, RAIZ, rodar } from './comum.mjs'
import { gravarPng, lerPng } from './png.mjs'
import { caixaDoQueFalta, comparar, desenharDiff, ladoALado } from './regioes.mjs'

export const EXPLICACOES = join(RAIZ, 'docs', 'admin-v1', 'divergencias.json')
const PROVAS = join(RAIZ, 'docs', 'admin-v1', 'provas')

export const regioesDe = (explicacoes, id) => [...explicacoes.todas, ...(explicacoes.telas[id] ?? [])]

const repeticoes = (pasta, id) => {
  const rep = join(pasta, 'rep')
  return existsSync(rep) ? readdirSync(rep).filter((f) => f.startsWith(id + '.')).sort().map((f) => join(rep, f)) : []
}

// O comparar.py do kit, como está. Devolve a lista dele.
export function compararDoKit(kit, pasta) {
  const r = spawnSync('python', [join(kit, 'provas', 'comparar.py'), pasta], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } })
  try { return JSON.parse(r.stdout) } catch { throw new ErroCurto('comparar.py do kit falhou: ' + String(r.stderr || r.error?.message).slice(0, 200)) }
}

export function compararTudo({ ids = [], inverso = false, gravar = false } = {}) {
  const kit = exigirKit()
  const produto = pastaDe('produto', inverso)
  const kitDaqui = pastaDe('kit', inverso)
  const referencia = inverso ? kitDaqui : join(kit, 'capturas')
  const feitas = existsSync(produto) ? readdirSync(produto).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)).sort() : []
  const alvo = ids.length ? ids : feitas
  if (!alvo.length) throw new ErroCurto('Sem capturas do produto: rode admin-v1:capturar antes.')
  const explicacoes = JSON.parse(readFileSync(EXPLICACOES, 'utf8'))
  const saida = join(DIR_TRABALHO, 'comparacao')
  for (const d of ['produto', 'lado', 'diff']) mkdirSync(join(saida, d), { recursive: true })
  const resumo = []
  for (const id of alvo) {
    const nome = id + (inverso ? '-inverso' : '')
    const ref = join(referencia, id + '.png')
    if (!feitas.includes(id) || !existsSync(ref)) { resumo.push({ id: nome, ok: false, erros: [feitas.includes(id) ? 'sem referência do kit' : 'sem captura do produto'] }); continue }
    const p = lerPng(join(produto, id + '.png'))
    const k = lerPng(ref)
    const repsDoKit = [...(inverso ? [] : [join(kitDaqui, id + '.png')].filter((f) => existsSync(f))), ...repeticoes(kitDaqui, id)]
    const regioes = regioesDe(explicacoes, id)
    const r = comparar([p, ...repeticoes(produto, id).map(lerPng)], [k, ...repsDoKit.map(lerPng)], regioes)
    copyFileSync(join(produto, id + '.png'), join(saida, 'produto', nome + '.png'))
    gravarPng(join(saida, 'lado', nome + '.png'), ladoALado(k, p))
    gravarPng(join(saida, 'diff', nome + '.png'), desenharDiff(p, r, regioes))
    const { mapa, ...resto } = r
    resumo.push({ id: nome, ...resto, falta: caixaDoQueFalta({ mapa }, p.largura) })
  }
  const doKit = inverso ? null : compararDoKit(kit, produto)
  if (gravar) {
    if (resumo.some((x) => !x.ok)) return { resumo, doKit, gravado: false }
    for (const d of ['produto', 'diff']) {
      mkdirSync(join(PROVAS, d), { recursive: true })
      for (const x of resumo) copyFileSync(join(saida, d, x.id + '.png'), join(PROVAS, d, x.id + '.png'))
    }
    writeFileSync(join(PROVAS, inverso ? 'resumo-inverso.json' : 'resumo.json'), JSON.stringify(resumo, null, 2) + '\n')
    if (doKit) writeFileSync(join(PROVAS, 'comparar-kit.json'), JSON.stringify(doKit, null, 2) + '\n')
  }
  return { resumo, doKit, gravado: gravar }
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const args = process.argv.slice(2)
    const { ids, inverso } = lerArgumentos(args.filter((a) => a !== '--gravar'), casosDoKit())
    const { resumo, doKit, gravado } = compararTudo({ ids, inverso, gravar: args.includes('--gravar') })
    const n = (v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 4 })
    for (const x of resumo) {
      if (x.total == null) { console.log(`${x.id}: REPROVOU — ${x.erros.join('; ')}`); continue }
      console.log(`${x.id}: ${x.ok ? 'OK' : 'REPROVOU'} — fora das regiões ${n(x.pct_fora)}% (${x.fora} px); no total ${n(x.pct_total)}% (${x.total} px); oscilam no navegador ${x.oscilam} px; curva deslocada ${x.curva} px; regiões livres ${n(x.pct_livre)}% da tela${x.ok ? '' : ` — ${x.erros.join('; ')}; caixa ${JSON.stringify(x.falta)}`}`)
    }
    if (doKit) console.log(`comparar.py do kit: ${doKit.filter((x) => x.erro === 'ausente').length} ausentes; ${doKit.filter((x) => x.erro !== 'ausente').map((x) => `${x.arquivo} ${x.erro ?? x.percentual + '%'}`).join('; ')}`)
    if (gravado) console.log('Provas gravadas em docs/admin-v1/provas/.')
    if (resumo.some((x) => !x.ok)) throw new ErroCurto('Há diferença sem explicação.')
  })
}
