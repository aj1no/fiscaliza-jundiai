// admin-v1:comparar [ids…] [--tema=inverso] [--gravar] — o produto contra o kit, com tolerância zero fora das
// regiões explicadas em docs/admin-v1/divergencias.json (regras em regioes.mjs).
// - Referência (referencia.mjs): $KIT/capturas/<id>.png quando o Edge é o que a fez. No tema inverso (o kit não
//   traz imagens) e com outra versão do Edge, o próprio kit capturado aqui (admin-v1:capturar -- --alvo=kit). Nas
//   telas com `ajustes`, o kit com os textos declarados (--alvo=kit-ajustado).
// - O resumo guarda também, sem folga nem região, quanto o produto difere da imagem oficial e do kit daqui, e
//   quanto o kit daqui difere da oficial (`bruto`): é o tamanho do que foi explicado.
// - Roda também o provas/comparar.py do kit, sem alteração, e guarda a saída (reprova por qualquer pixel e
//   pelas telas que ainda não existem: serve de registro, não de aceite).
// - Escreve lado a lado e diff na pasta temporária; --gravar põe a captura do produto, o diff e o resumo em
//   docs/admin-v1/provas/ (com ids, na captura ou aqui, troca só esses no resumo; sem ids, troca o resumo inteiro).
// - Uma tela com `pendentes` em divergencias.json reprova sempre e não é gravada, mesmo sem diferença: ESPERA O PROPRIETÁRIO se
//   for só isso (regioes.mjs, esperaDoDono).
// - Reprova se a captura teve erro, com ou sem --gravar.
//   O lado a lado fica de fora: metade dele é a tela do kit, com contas que não são @teste.local.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ajustesDe, casosDoKit, lerArgumentos, lerExplicacoes, pastaDe, pendentesDe, regioesDe } from './capturar.mjs'
import { DIR_TRABALHO, ehPrincipal, ErroCurto, exigirKit, RAIZ, rodar } from './comum.mjs'
import { gravarPng, lerPng } from './png.mjs'
import { quantoDifere, referenciaPara } from './referencia.mjs'
import { caixaDoQueFalta, comparar, desenharDiff, esperaDoDono, ladoALado } from './regioes.mjs'

const PROVAS = join(RAIZ, 'docs', 'admin-v1', 'provas')

// Junta o resultado de agora ao gravado: troca só os itens refeitos, em ordem.
export function mesclar(gravado, novo, chave) {
  const m = new Map(gravado.map((x) => [x[chave], x]))
  for (const x of novo) m.set(x[chave], x)
  return [...m.values()].sort((a, b) => (a[chave] < b[chave] ? -1 : 1))
}
// Só a comparação completa (captura e comparação sem ids) troca tudo: o que não foi refeito não fica como atual.
export const resumoAGravar = (gravado, novo, chave, { completa }) => (completa ? novo : mesclar(gravado, novo, chave))
// Uma pendência aberta reprova a tela, com ou sem diferença.
export const comPendentes = (r, pendentes, ...a) => ({ ...r, ok: r.ok && !pendentes.length, espera: esperaDoDono(r, pendentes, ...a) })
export function motivosDeFalha({ resumo, errosDeCaptura }) {
  return [
    ...(errosDeCaptura.length ? [`A captura teve ${errosDeCaptura.length} erro(s): ${JSON.stringify(errosDeCaptura.slice(0, 5))}`] : []),
    ...(resumo.some((x) => !x.ok && !(x.espera && !x.espera.resto && !x.espera.outros)) ? ['Há diferença sem explicação.'] : []),
    ...resumo.flatMap((x) => (x.espera?.erros ?? []).map((e) => `${x.id}: ${e}.`)),
    ...(resumo.some((x) => x.espera) ? [`Sem aprovação do proprietário: ${resumo.filter((x) => x.espera).map((x) => x.id).join(', ')}.`] : []),
  ]
}
const lerJson = (arquivo, padrao) => (existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, 'utf8')) : padrao)
const gravarJson = (arquivo, v) => writeFileSync(arquivo, JSON.stringify(v, null, 2) + '\n')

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
  const ajustado = pastaDe('kit-ajustado', inverso)
  const oficiais = join(kit, 'capturas')
  const navegador = (pasta) => lerJson(join(pasta, 'resultados.json'), {}).browser ?? null
  const versoes = { oficial: navegador(oficiais), kit: navegador(kitDaqui), kitAjustado: navegador(ajustado), produto: navegador(produto) }
  const feitas = existsSync(produto) ? readdirSync(produto).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)).sort() : []
  const alvo = ids.length ? ids : feitas
  if (!alvo.length) throw new ErroCurto('Sem capturas do produto: rode admin-v1:capturar antes.')
  const captura = lerJson(join(produto, 'resultados.json'), { results: [], errors: ['sem resultados.json'] })
  const explicacoes = lerExplicacoes()
  const saida = join(DIR_TRABALHO, 'comparacao')
  for (const d of ['produto', 'lado', 'diff']) mkdirSync(join(saida, d), { recursive: true })
  const resumo = []
  for (const id of alvo) {
    const nome = id + (inverso ? '-inverso' : '')
    const ajustes = ajustesDe(explicacoes, id)
    const qual = referenciaPara({ ajustada: Boolean(ajustes), inverso, ...versoes })
    const pasta = { oficial: oficiais, kit: kitDaqui, 'kit-ajustado': ajustado }[qual.alvo]
    const ref = pasta && join(pasta, id + '.png')
    if (qual.erro || !feitas.includes(id) || !existsSync(ref)) { resumo.push({ id: nome, ok: false, erros: [qual.erro ?? (feitas.includes(id) ? 'sem referência do kit' : 'sem captura do produto')] }); continue }
    const p = lerPng(join(produto, id + '.png'))
    const k = lerPng(ref)
    // A imagem oficial é uma só; o mesmo Edge fez também as daqui, que dizem o que oscila nele.
    const repsDoKit = qual.alvo === 'oficial' ? [...(versoes.kit === versoes.oficial ? [join(kitDaqui, id + '.png')].filter((f) => existsSync(f)) : []), ...repeticoes(kitDaqui, id)] : repeticoes(pasta, id)
    const regioes = regioesDe(explicacoes, id, inverso)
    const r = comparar([p, ...repeticoes(produto, id).map(lerPng)], [k, ...repsDoKit.map(lerPng)], regioes, captura.results.find((x) => x.id === id)?.textos)
    copyFileSync(join(produto, id + '.png'), join(saida, 'produto', nome + '.png'))
    gravarPng(join(saida, 'lado', nome + '.png'), ladoALado(k, p))
    gravarPng(join(saida, 'diff', nome + '.png'), desenharDiff(p, r, regioes))
    const daPasta = (d) => { const f = join(d, id + '.png'); return existsSync(f) ? lerPng(f) : null }
    const pendentes = pendentesDe(explicacoes, id, inverso)
    const kitSem = Object.fromEntries(pendentes.filter((x) => x.sem).map((x) => [x.id, daPasta(join(ajustado, 'sem', x.id))]))
    const { mapa, ...resto } = comPendentes(r, pendentes, p, ajustes ?? [], kitSem, k, captura.results.find((x) => x.id === id)?.textos)
    const oficial = inverso ? null : daPasta(oficiais)
    const simples = daPasta(kitDaqui)
    const entre = (a, b) => (a && b ? quantoDifere(a, b) : null)
    const maior = [...regioes].filter((g) => !g.do_kit).sort((a, b) => b.w * b.h - a.w * a.h)[0]
    resumo.push({
      id: nome, referencia: qual.alvo, navegador: versoes.produto, ajustes: ajustes?.length ?? 0, altura: p.altura,
      bruto: { produto_oficial: entre(p, oficial), produto_kit: entre(p, simples), kit_oficial: entre(simples, oficial) },
      maior_regiao: maior ? { id: maior.id, pct: (100 * maior.w * maior.h) / (p.largura * p.altura) } : null, ...resto, falta: caixaDoQueFalta({ mapa }, p.largura),
    })
  }
  const doKit = inverso ? null : compararDoKit(kit, produto)
  if (gravar) {
    if (motivosDeFalha({ resumo, errosDeCaptura: captura.errors }).length) return { resumo, doKit, gravado: false, errosDeCaptura: captura.errors }
    const completa = !ids.length && captura.completa === true
    for (const d of ['produto', 'diff']) {
      mkdirSync(join(PROVAS, d), { recursive: true })
      for (const x of resumo) copyFileSync(join(saida, d, x.id + '.png'), join(PROVAS, d, x.id + '.png'))
    }
    const arqResumo = join(PROVAS, inverso ? 'resumo-inverso.json' : 'resumo.json')
    gravarJson(arqResumo, resumoAGravar(lerJson(arqResumo, []), resumo, 'id', { completa }))
    const arqKit = join(PROVAS, 'comparar-kit.json')
    if (doKit) gravarJson(arqKit, completa ? doKit : mesclar(lerJson(arqKit, doKit), doKit.filter((x) => alvo.includes(x.arquivo.slice(0, -4))), 'arquivo'))
  }
  return { resumo, doKit, gravado: gravar, errosDeCaptura: captura.errors }
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const args = process.argv.slice(2)
    const { ids, inverso } = lerArgumentos(args.filter((a) => a !== '--gravar'), casosDoKit())
    const { resumo, doKit, gravado, errosDeCaptura } = compararTudo({ ids, inverso, gravar: args.includes('--gravar') })
    const n = (v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 4 })
    for (const x of resumo) {
      if (x.total == null) { console.log(`${x.id}: REPROVOU — ${x.erros.join('; ')}`); continue }
      console.log(`${x.id}: ${x.ok ? 'OK' : x.espera?.so ? 'ESPERA O PROPRIETÁRIO' : 'REPROVOU'} —${x.espera ? ` sem decisão ${n(x.espera.pixels)} px (${x.espera.itens.map((i) => `${i.id} ${i.pixels}`).join(', ')}), além disso ${n(x.espera.resto)} px;` : ''} referência ${x.referencia}, ${x.ajustes} ajustes; fora das regiões ${n(x.pct_fora)}% (${x.fora} px); no total ${n(x.pct_total)}% (${x.total} px); oscilam no navegador ${x.oscilam} px; repetições × principal: produto ${x.repeticoes.join(', ') || '—'} px, kit ${x.repeticoes_kit.join(', ') || '—'} px; curva deslocada ${x.curva} px; regiões não deslocadas ${n(x.pct_livre)}% da tela (maior: ${x.maior_regiao ? `${x.maior_regiao.id} ${n(x.maior_regiao.pct)}%` : '—'}); sem explicar nada: produto × oficial ${x.bruto.produto_oficial ?? '—'} px, produto × kit daqui ${x.bruto.produto_kit ?? '—'} px, kit daqui × oficial ${x.bruto.kit_oficial ?? '—'} px${x.ok ? '' : ` — ${x.erros.join('; ')}; caixa ${JSON.stringify(x.falta)}`}`)
    }
    if (doKit) console.log(`comparar.py do kit: ${doKit.filter((x) => x.erro === 'ausente').length} ausentes; ${doKit.filter((x) => x.erro !== 'ausente').map((x) => `${x.arquivo} ${x.erro ?? x.percentual + '%'}`).join('; ')}`)
    if (gravado) console.log('Provas gravadas em docs/admin-v1/provas/.')
    const falhas = motivosDeFalha({ resumo, errosDeCaptura })
    if (falhas.length) throw new ErroCurto(falhas.join(' '))
  })
}
