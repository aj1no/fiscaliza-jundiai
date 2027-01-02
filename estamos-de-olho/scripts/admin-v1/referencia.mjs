// Com o que cada captura do produto é comparada, e o que muda no kit antes de ele servir de referência.
//
// 1. Navegador. As imagens de $KIT/capturas saíram de uma versão do Edge (resultados.json do kit). Outra versão
//    desenha a mesma página do kit com milhares de pixels diferentes. Por isso a imagem oficial só vale quando o
//    produto foi capturado pela mesma versão; senão, a referência é o próprio kit, capturado aqui pelo mesmo Edge.
// 2. Ajustes. Uma diferença de texto que muda a quebra de linha ou a largura de uma tabela desloca o resto da
//    tela. Em vez de cobrir a tela com regiões, o texto novo entra no kit (só na memória da página; o kit é só
//    leitura) e o navegador refaz a tela dele: depois disso todo pixel tem de ser igual. Cada ajuste está em
//    divergencias.json com motivo e `tipo`. Nem todos trocam só texto, e o tipo diz o que mais mudou:
//    - `texto`: só o texto que a pessoa lê. O código e os elementos ficam iguais;
//    - `layout`: entra, sai ou muda um elemento da página;
//    - `dado`: muda o código que escolhe ou escreve um dado (contornos, pontos, um número);
//    - `estado`: muda o código que decide o estado da tela (o que ainda não existe, o que depende de corrida).
//    O que muda é lido da própria troca, e tem de bater com o declarado. Só não dá para distinguir `dado` de
//    `estado` pela troca: os dois mudam código, e a escolha é conferida na revisão. A conferência lê o
//    texto da troca e recusa a que põe, tira ou muda classe, estilo ou CSS, também por código (className, classList,
//    style). Não prova que um `dado` novo não faça o código do kit escolher outra classe: isso é da revisão. Só um `layout` pode tirar uma classe,
//    e só junto com o elemento dela: um elemento inteiro, com o conteúdo, e nada mais no mesmo ajuste.
//    A folha de fotos (FOLHA) é a única imagem que se troca, sempre como `dado`.
import { ErroCurto } from './comum.mjs'

const ARQUIVOS = ['index.html', 'dash.js', 'inteligencia.js', 'recorrencias.js', 'relatorios.js', 'configuracoes.js', 'administradores.js', 'historico.js']
// A folha de fotos ilustrativas do kit: trocada inteira pelas fotos sintéticas que estão no banco (fotos-prova.mjs).
export const FOLHA = 'exemplos.png'
const vezesEm = (texto, de) => texto.split(de).length - 1
const etiquetas = (t) => t.match(/<\/?[a-z][^>]*>?/gi) ?? []
const atributos = (t) => (t.match(/\b(?:class|style)\s*=\s*(?:\\?"[^"]*"|\\?'[^']*'|[^\s"'>]+)/gi) ?? []).sort().join()
// Cada classe ou estilo com o elemento que o leva: a classe que passa de um para outro também é mudança.
const desenho = (t) => etiquetas(t).filter(atributos).map((e) => /^<\/?\w+/.exec(e)[0] + atributos(e)).sort().join() + atributos(t)
// Código que mexe em classe, estilo ou CSS, e os elementos que trazem CSS ou código.
const MEXE_NO_ESTILO = /<\/?(?:style|link|script)\b|\b(?:className|classList|cssText|styleSheets?|adoptedStyleSheets)\b|[.\]]\s*style\b|\[\s*\\?['"`](?:class|style)\b|Attribute(?:NS|Node)?\([^)]*['"`](?:class|style)\b/i

// O trecho é um elemento só, da abertura ao fechamento dele, com o conteúdo? Em HTML, <b/> é só a abertura de <b>:
// a barra só fecha dentro de um <svg>.
const VAZIOS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'meta', 'source', 'track', 'wbr'])
function umElemento(t) {
  const abertas = []
  let fim = -1 // onde o primeiro elemento acaba
  for (const m of t.matchAll(/<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)) {
    if (fim >= 0 || (!abertas.length && m.index !== 0)) return false
    const nome = m[2].toLowerCase()
    if (m[1]) {
      if (abertas.pop() !== nome) return false
    } else if (!VAZIOS.has(nome) && !(m[3].endsWith('/') && (nome === 'svg' || abertas.includes('svg')))) abertas.push(nome)
    if (!abertas.length) fim = m.index + m[0].length
  }
  return fim === t.length
}
// `para` é `de` sem um elemento inteiro, e mais nada mudou. O mesmo resultado pode sair de cortes deslocados
// (`<b>a</b><b>b</b>`): basta um deles ser o elemento.
function tiraUmElemento(de, para) {
  const n = de.length - para.length
  if (n <= 0) return false
  for (let i = 0; i <= para.length && de.slice(0, i) === para.slice(0, i); i++) {
    if (de.slice(i + n) === para.slice(i) && umElemento(de.slice(i, i + n))) return true
  }
  return false
}
function mudaDesenho({ tipo, de = '', para = '' }) {
  if (MEXE_NO_ESTILO.test(de) || MEXE_NO_ESTILO.test(para)) return true
  return desenho(de) !== desenho(para) && !([tipo].flat().includes('layout') && tiraUmElemento(de, para))
}

const TIPOS = ['texto', 'dado', 'estado', 'layout']

const elementos = (html) => (html.match(/<\/?[a-z][^>]*>?/gi) ?? []).join('')
const semElementos = (html) => html.replace(/<\/?[a-z][^>]*>?/gi, ' ')
// Texto de gente: só pontuação, ou tem maiúscula ou espaço e não é seletor, endereço nem pedaço de código.
const legivel = (t) => !/[\p{L}\d]/u.test(t) || (/\p{Lu}|\S\s+\S/u.test(t) && !/^\s*[#[+,;)\]?:&|=]|^\s*\.\S|[{};=]|:\/\/|\w\(/.test(t))

// Separa um trecho de JavaScript em código e strings. O trecho tem de começar no código: começando dentro de
// uma string, a troca sai como mudança de código, e o ajuste é recusado como texto.
function partes(js) {
  let codigo = ''
  const strings = []
  for (let i = 0; i < js.length; i++) {
    const aspa = js[i]
    if (!`'"\``.includes(aspa)) { codigo += aspa; continue }
    let t = ''
    for (i++; i < js.length && js[i] !== aspa; i++) { t += js[i]; if (js[i] === '\\') t += js[++i] ?? '' }
    codigo += aspa + aspa
    strings.push(aspa === '`' && t.includes('${') ? { codigo: t } : { t })
  }
  return { codigo, strings }
}

// O que uma troca muda além do texto: { codigo, elementos }.
export function mudancaDe({ arquivo, de = '', para = '' }) {
  if (arquivo === 'index.html') return { codigo: false, elementos: elementos(de) !== elementos(para) }
  const [a, b] = [partes(de), partes(para)]
  const todas = (x) => x.strings.map((s) => elementos(s.t ?? '')).join('')
  let codigo = a.codigo !== b.codigo
  if (!codigo) {
    codigo = a.strings.some((x, i) => {
      const y = b.strings[i]
      if (JSON.stringify(x) === JSON.stringify(y)) return false
      return x.codigo !== undefined || y.codigo !== undefined || !legivel(semElementos(x.t)) || !legivel(semElementos(y.t))
    })
  }
  return { codigo, elementos: todas(a) !== todas(b) }
}

function erroDoTipo(x) {
  const tipos = [x.tipo ?? []].flat()
  if (!tipos.length || tipos.some((t) => !TIPOS.includes(t))) return `${x.id}: sem tipo declarado (${TIPOS.join(', ')})`
  if (tipos.includes('texto') && tipos.length > 1) return `${x.id}: "texto" quer dizer que nada mais muda`
  const m = mudancaDe(x)
  const declarado = { codigo: tipos.includes('dado') || tipos.includes('estado'), elementos: tipos.includes('layout') }
  if (m.codigo && !declarado.codigo) return `${x.id}: muda código, e o tipo declarado é ${tipos.join(' e ')}: tem de ser dado ou estado`
  if (m.elementos && !declarado.elementos) return `${x.id}: muda elementos da página, e o tipo declarado é ${tipos.join(' e ')}: tem de ser layout`
  if ((declarado.codigo && !m.codigo) || (declarado.elementos && !m.elementos)) return `${x.id}: o tipo declarado (${tipos.join(' e ')}) diz mais do que a troca muda`
  return null
}

export function errosDosAjustes(ajustes) {
  return ajustes.flatMap((x) => (x.arquivo === FOLHA ? [
    !x.id || !x.motivo ? `ajuste sem id ou motivo: ${JSON.stringify(x)}` : null,
    x.tipo !== 'dado' ? `${x.id}: trocar as fotos é dado` : null,
    'de' in x || 'para' in x ? `${x.id}: a folha de fotos não se edita, só se troca pela das provas` : null,
  ] : [
    !x.id || !x.motivo ? `ajuste sem id ou motivo: ${JSON.stringify(x)}` : null,
    !ARQUIVOS.includes(x.arquivo) ? `${x.id}: arquivo que não se ajusta (${x.arquivo})` : null,
    !x.de || x.de === x.para ? `${x.id}: não muda nada` : null,
    mudaDesenho(x) ? `${x.id}: um ajuste não muda classe, estilo nem CSS` : null,
    erroDoTipo(x),
  ]).filter(Boolean))
}

// Um ajuste que não acha o texto dele (ou acha mais lugares que o declarado) reprova.
export function ajustarArquivo(texto, ajustes) {
  for (const x of ajustes) {
    const n = vezesEm(texto, x.de)
    if (n !== (x.vezes ?? 1)) throw new ErroCurto(`${x.id}: "${x.de.slice(0, 60)}" aparece ${n} vezes, esperado ${x.vezes ?? 1}`)
    texto = texto.replaceAll(x.de, () => x.para)
  }
  return texto
}

// O MapLibre faz os nomes do mapa surgirem aos poucos, e a última etapa desenhada varia de uma carga para outra
// (até 24/255 nos nomes, também no kit). Sem a transição, as cargas saem idênticas. É o que `animations:
// 'disabled'` do Playwright faz com o CSS. Vale igual para o produto e o kit. null: não é o MapLibre.
export function semTransicaoNosNomes(js) {
  const n = vezesEm(js, 'fadeDuration:300')
  if (!n) return null
  if (n > 1) throw new ErroCurto(`fadeDuration:300 aparece ${n} vezes no MapLibre: confira a versão`)
  return js.replace('fadeDuration:300', 'fadeDuration:0')
}

// Versões do Edge que fizeram cada pasta (null = não capturada) → { alvo } ou { erro }.
export function referenciaPara({ ajustada, inverso, produto, oficial, kit, kitAjustado }) {
  if (!ajustada && !inverso && produto === oficial) return { alvo: 'oficial' }
  const alvo = ajustada ? 'kit-ajustado' : 'kit'
  const versao = ajustada ? kitAjustado : kit
  if (versao !== produto) return { erro: `o ${alvo} não foi capturado pelo mesmo navegador do produto (${versao ?? 'sem captura'} × ${produto}): rode admin-v1:capturar -- --alvo=${alvo}` }
  return { alvo }
}

// Pixels diferentes, sem folga; o que sobra de uma imagem mais alta conta como diferente.
export function quantoDifere(a, b) {
  if (a.largura !== b.largura) return null
  const comum = Math.min(a.altura, b.altura) * a.largura * 3
  let n = Math.abs(a.altura - b.altura) * a.largura
  for (let i = 0; i < comum; i += 3) if (a.px[i] !== b.px[i] || a.px[i + 1] !== b.px[i + 1] || a.px[i + 2] !== b.px[i + 2]) n++
  return n
}
