// Isolamento do CSS entre as telas da v5 e as telas antigas.
//
// A raiz do documento (<html>) recebe a classe `v5` enquanto uma tela da v5 está aberta.
// - modo 'v5': cada seletor passa a valer só dentro de `.v5`.
// - modo 'antigo': cada seletor passa a valer só fora de `.v5`.
// O prefixo usa :where(), que não soma especificidade: a cascata de cada folha fica igual à original.
// Seletores que começam na raiz (`:root`, `html`) recebem o filtro no próprio composto; na v5, a
// classe de tema `.noite`, que fica no <html>, também. @media/@supports/@container/@layer são
// percorridos; @import, @font-face, @keyframes e demais at-rules passam sem mudança.
//
// Uso: node scripts/v5/escopo-css.mjs  (gera web/src/v5/escopo/*.css a partir das cópias da v5)

import { pathToFileURL } from 'node:url'

const MARCAS = { v5: ':where(.v5)', antigo: ':where(:root:not(.v5))' }
const NA_RAIZ = { v5: ':where(.v5)', antigo: ':where(:not(.v5))' }
const JA_ESCOPADO = { v5: [':where(.v5)', ':where(:root.v5)'], antigo: [':where(:root:not(.v5))', ':where(:not(.v5))'] }
const CLASSES_DA_RAIZ = ['noite']
const RECURSIVAS = new Set(['media', 'supports', 'container', 'layer', 'document', 'scope'])

// Avança sobre comentário ou string que começa em i; devolve o índice seguinte, ou i se não houver.
function pular(css, i) {
  if (css.startsWith('/*', i)) {
    const fim = css.indexOf('*/', i + 2)
    return fim < 0 ? css.length : fim + 2
  }
  const c = css[i]
  if (c === '"' || c === "'") {
    let j = i + 1
    while (j < css.length && css[j] !== c) j += css[j] === '\\' ? 2 : 1
    return j + 1
  }
  return i
}

// Índice do `}` que fecha o bloco aberto em `inicio` (que aponta para o `{`).
function fimDoBloco(css, inicio) {
  let prof = 0
  for (let i = inicio; i < css.length; ) {
    const j = pular(css, i)
    if (j !== i) { i = j; continue }
    if (css[i] === '{') prof++
    else if (css[i] === '}' && --prof === 0) return i
    i++
  }
  throw new Error('CSS com bloco sem fechamento')
}

// Divide no separador em profundidade zero (fora de parênteses, colchetes, strings e comentários).
function dividir(texto, sep) {
  const partes = []
  let prof = 0
  let ini = 0
  for (let i = 0; i < texto.length; ) {
    const j = pular(texto, i)
    if (j !== i) { i = j; continue }
    const c = texto[i]
    if (c === '(' || c === '[') prof++
    else if (c === ')' || c === ']') prof--
    else if (c === sep && prof === 0) { partes.push(texto.slice(ini, i)); ini = i + 1 }
    i++
  }
  partes.push(texto.slice(ini))
  return partes
}

// Fim do primeiro composto do seletor (antes do primeiro combinador em profundidade zero).
function fimDoComposto(sel) {
  let prof = 0
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i]
    if (c === '(' || c === '[') prof++
    else if (c === ')' || c === ']') prof--
    else if (prof === 0 && /[\s>+~]/.test(c)) return i
  }
  return sel.length
}

// `html`, `:root` e `::view-transition*` só fazem sentido no primeiro composto: o prefixo vai antes
// do seletor, então depois de um combinador eles nunca casariam e a regra ficaria morta em silêncio.
// Tira strings e atributos para não confundir `[href$=".html"]` com o elemento.
function conferirRaiz(corpo, primeiro, resto) {
  const limpo = (t) => t.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""').replace(/\[[^\]]*\]/g, '[]')
  const RAIZ = /(?<![\w\-.#:\\])(html)(?![\w-])|(:root)(?![\w-])|(::view-transition)/
  const emResto = RAIZ.exec(limpo(resto))
  if (emResto) {
    throw new Error(`escopo-css: "${emResto[1] || emResto[2] || emResto[3]}" fora do primeiro composto no seletor "${corpo.trim()}"; a regra ficaria morta com o prefixo .v5`)
  }
  if (/^::view-transition/.test(limpo(primeiro))) {
    throw new Error(`escopo-css: "::view-transition" sem html/:root antes no seletor "${corpo.trim()}"; a regra ficaria morta com o prefixo .v5`)
  }
}

function seletor(sel, modo) {
  const m = sel.match(/^(\s*)([\s\S]*?)(\s*)$/)
  const [, antes, corpo, depois] = m
  if (!corpo || JA_ESCOPADO[modo].some((x) => corpo.includes(x))) return sel
  const fim = fimDoComposto(corpo)
  const primeiro = corpo.slice(0, fim)
  conferirRaiz(corpo, primeiro, corpo.slice(fim))
  let novo
  if (/^(:root|html)(?![\w-])/.test(primeiro)) {
    // o filtro vai antes do primeiro pseudo-elemento (`html::view-transition…`): depois dele seria inválido
    const pe = primeiro.indexOf('::')
    const corte = pe < 0 ? primeiro.length : pe
    novo = primeiro.slice(0, corte) + NA_RAIZ[modo] + primeiro.slice(corte) + corpo.slice(fim)
  } else if (modo === 'v5' && CLASSES_DA_RAIZ.some((c) => new RegExp(`^\\.${c}(?![\\w-])`).test(primeiro))) {
    novo = ':where(:root.v5)' + corpo
  } else {
    novo = MARCAS[modo] + ' ' + corpo
  }
  return antes + novo + depois
}

function listaDeSeletores(prelude, modo) {
  return dividir(prelude, ',').map((s) => seletor(s, modo)).join(',')
}

// Modo 'conta' (página Eu, a folha conta/perfil.css do kit): o escopo é `.conta-v5`, não `.v5`, porque a
// página mora na casca antiga do app. Os temas do kit vêm da classe `.dark` no <html> da prévia; no app
// seguem o sistema (prefers-color-scheme), então os seletores `.dark X` saem do lugar e vão, na mesma
// ordem, para um bloco @media (prefers-color-scheme: dark) no fim, como :where(.conta-v5) X.
const CONTA = ':where(.conta-v5)'
const CONTA_PAGINA = ':where(.conta-v5.conta-pagina)'
const FONTES_CONTA = { Spartan: "'League Spartan Variable'", Manrope: "'Manrope Variable'" }

function seletorConta(sel) {
  const corpo = sel.trim()
  if (!corpo) return null
  if (/^\.dark(?![\w-])/.test(corpo)) {
    const resto = corpo.slice('.dark'.length)
    if (!resto.trim()) return { escuro: true, texto: CONTA }
    if (!/^\s/.test(resto)) throw new Error(`escopo-css: seletor .dark sem combinador de descendente: "${corpo}"`)
    return { escuro: true, texto: CONTA + ' ' + resto.trim() }
  }
  if (/(^|[^\w-])\.dark(?![\w-])/.test(corpo)) throw new Error(`escopo-css: ".dark" fora do início do seletor "${corpo}"`)
  if (corpo === '*') return { escuro: false, texto: `${CONTA} *,${CONTA}` }
  const m = corpo.match(/^(:root|body)(?![\w-])([\s\S]*)$/)
  if (m) return { escuro: false, texto: (m[1] === ':root' ? CONTA : CONTA_PAGINA) + m[2] }
  return { escuro: false, texto: CONTA + ' ' + corpo }
}

function escoparConta(css, nivel, escuros) {
  let saida = ''
  let i = 0
  while (i < css.length) {
    const j = pular(css, i)
    if (j !== i && css.startsWith('/*', i)) { saida += css.slice(i, j); i = j; continue }
    if (/\s/.test(css[i])) { saida += css[i++]; continue }
    let k = i
    let prof = 0
    while (k < css.length) {
      const p = pular(css, k)
      if (p !== k) { k = p; continue }
      const c = css[k]
      if (c === '(' || c === '[') prof++
      else if (c === ')' || c === ']') prof--
      else if (prof === 0 && (c === '{' || c === ';' || c === '}')) break
      k++
    }
    const prelude = css.slice(i, k)
    if (k >= css.length || css[k] !== '{') {
      saida += css.slice(i, Math.min(k + 1, css.length))
      i = k + 1
      continue
    }
    const fim = fimDoBloco(css, k)
    const corpo = css.slice(k + 1, fim)
    if (prelude.startsWith('@')) {
      const nome = (prelude.match(/^@([\w-]+)/) || [])[1]
      if (nome === 'font-face') { /* as fontes do app vêm do @fontsource */ }
      else saida += prelude + '{' + (RECURSIVAS.has(nome) ? escoparConta(corpo, nivel + 1, escuros) : corpo) + '}'
    } else {
      const normais = []
      const doEscuro = []
      for (const s of dividir(prelude, ',')) {
        const r = seletorConta(s)
        if (!r) continue
        if (r.escuro && nivel > 0) throw new Error(`escopo-css: ".dark" dentro de um at-rule em "${prelude.trim()}"; a regra ficaria morta`)
        ;(r.escuro ? doEscuro : normais).push(r.texto)
      }
      if (normais.length) saida += normais.join(',') + '{' + corpo + '}'
      if (doEscuro.length) escuros.push(doEscuro.join(',') + '{' + corpo + '}')
    }
    i = fim + 1
  }
  return saida
}

function escoparFolhaConta(css) {
  const escuros = []
  let saida = escoparConta(css, 0, escuros)
  saida = saida
    .replace(/(?<![\w'"\/-])(Spartan|Manrope)(?![\w'"-])/g, (_, n) => FONTES_CONTA[n])
    .replace(/url\(\s*(['"]?)marca\//g, 'url($1/juntos/marca/')
  if (escuros.length) saida += '@media (prefers-color-scheme: dark){' + escuros.join('\n') + '}'
  return saida
}

export function escopar(css, modo) {
  if (modo === 'conta') return escoparFolhaConta(css)
  if (!MARCAS[modo]) throw new Error(`modo desconhecido: ${modo}`)
  let saida = ''
  let i = 0
  while (i < css.length) {
    // espaços e comentários entre regras passam como estão
    const j = pular(css, i)
    if (j !== i && css.startsWith('/*', i)) { saida += css.slice(i, j); i = j; continue }
    if (/\s/.test(css[i])) { saida += css[i++]; continue }
    // lê o prelúdio até `{` ou `;` em profundidade zero
    let k = i
    let prof = 0
    while (k < css.length) {
      const p = pular(css, k)
      if (p !== k) { k = p; continue }
      const c = css[k]
      if (c === '(' || c === '[') prof++
      else if (c === ')' || c === ']') prof--
      else if (prof === 0 && (c === '{' || c === ';' || c === '}')) break
      k++
    }
    const prelude = css.slice(i, k)
    if (k >= css.length || css[k] !== '{') {
      saida += css.slice(i, Math.min(k + 1, css.length))
      i = k + 1
      continue
    }
    const fim = fimDoBloco(css, k)
    const corpo = css.slice(k + 1, fim)
    if (prelude.startsWith('@')) {
      const nome = (prelude.match(/^@([\w-]+)/) || [])[1]
      saida += prelude + '{' + (RECURSIVAS.has(nome) ? escopar(corpo, modo) : corpo) + '}'
    } else {
      saida += listaDeSeletores(prelude, modo) + '{' + corpo + '}'
    }
    i = fim + 1
  }
  return saida
}

export const ARQUIVOS_V5 = ['estilo.css', 'verde.css', 'controles.css', 'fiscalizacao.css', 'projeto.css', 'expandir.css']

export const CABECALHO = (nome) => `/* GERADO por scripts/v5/escopo-css.mjs a partir de web/src/v5/${nome} (cópia byte a byte da v5).
   Não edite: rode \`npm run v5:escopo\`. Técnica: cada seletor ganha o prefixo :where(.v5), que não
   soma especificidade, e só vale com a classe \`v5\` no <html> (telas da v5). :root/html recebem
   :where(.v5) no próprio composto; .noite (tema, no <html>) vira :where(:root.v5).noite. */
`

export function gerar(original, nome) {
  return CABECALHO(nome) + escopar(original, 'v5')
}

// A página Eu compartilha a casca antiga (telas antigas, `:root:not(.v5)`): regras como `#tela h1` ou
// `:is(button, .btn):not(...)` têm mais especificidade que :where(.conta-v5), e venceriam o kit dentro da
// página. O reforço `:root:not(#a):not(#b)` soma (2,1,0) a cada seletor (nenhum elemento tem esses ids), na
// mesma medida para todas as regras da folha: a cascata entre elas fica igual à do kit. Vale também nos
// diálogos fora da casca (comemoração) e nas telas da v5, porque não depende de `.v5` nem de #tela.
export const REFORCO_CONTA = ':root:not(#a):not(#b) '
// Início de todo seletor da página Eu depois do reforço. QUALQUER CSS novo da página (ajustes à mão, Tarefa 8
// coleção/ficha, Tarefa 9 comemoração) tem de começar por ele, ou perde para o CSS das telas antigas.
export const PREFIXO_CONTA = REFORCO_CONTA + ':where(.conta-v5)'

export const CABECALHO_CONTA = `/* GERADO por scripts/v5/escopo-css.mjs a partir de web/src/v5/conta/perfil.css (cópia byte a byte do kit).
   Não edite: rode \`npm run v5:escopo\`. Técnica: o escopo é :where(.conta-v5), reforçado com
   :root:not(#a):not(#b) (ver REFORCO_CONTA) para vencer o CSS das telas antigas; :root, body e * viram o
   próprio .conta-v5; o tema escuro (.dark do kit) segue o sistema, num bloco prefers-color-scheme. */
`

// perfil.css (cópia byte a byte do kit) traz uma linha em branco com CRLF; a folha gerada sai só com LF.
export function gerarConta(original) {
  return CABECALHO_CONTA + escopar(original.replaceAll('\r\n', '\n'), 'conta').replaceAll(/:where\(\.conta-v5(?:\.conta-pagina)?\)/g, (m) => REFORCO_CONTA + m)
}

// Execução direta: regrava web/src/v5/escopo/*.css.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { readFileSync, writeFileSync, mkdirSync } = await import('node:fs')
  const { fileURLToPath } = await import('node:url')
  const V5 = fileURLToPath(new URL('../../web/src/v5/', import.meta.url))
  mkdirSync(V5 + 'escopo', { recursive: true })
  for (const nome of ARQUIVOS_V5) {
    writeFileSync(V5 + 'escopo/' + nome, gerar(readFileSync(V5 + nome, 'utf8'), nome))
    console.log('escopo/' + nome)
  }
  writeFileSync(V5 + 'escopo/conta.css', gerarConta(readFileSync(V5 + 'conta/perfil.css', 'utf8')))
  console.log('escopo/conta.css')
}
