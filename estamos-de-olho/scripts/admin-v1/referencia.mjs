// Com o que cada captura do produto é comparada, e o que muda no kit antes de ele servir de referência.
//
// 1. Navegador. As imagens de $KIT/capturas saíram de uma versão do Edge (resultados.json do kit). Outra versão
//    desenha a mesma página do kit com milhares de pixels diferentes. Por isso a imagem oficial só vale quando o
//    produto foi capturado pela mesma versão; senão, a referência é o próprio kit, capturado aqui pelo mesmo Edge.
// 2. Ajustes. Uma diferença de texto que muda a quebra de linha ou a largura de uma tabela desloca o resto da
//    tela. Em vez de cobrir a tela com regiões, o texto novo entra no kit (só na memória da página; o kit é só
//    leitura) e o navegador refaz a tela dele: depois disso todo pixel tem de ser igual. Cada ajuste está em
//    divergencias.json com motivo e troca só texto: classe e estilo não podem mudar, nem o CSS do kit.
import { ErroCurto } from './comum.mjs'

const ARQUIVOS = ['index.html', 'dash.js']
const vezesEm = (texto, de) => texto.split(de).length - 1
const desenho = (t) => (t.match(/\b(?:class|style)="[^"]*"/g) ?? []).sort().join()

export function errosDosAjustes(ajustes) {
  return ajustes.flatMap((x) => [
    ...(!x.id || !x.motivo ? [`ajuste sem id ou motivo: ${JSON.stringify(x)}`] : []),
    ...(!ARQUIVOS.includes(x.arquivo) ? [`${x.id}: arquivo que não se ajusta (${x.arquivo})`] : []),
    ...(!x.de || x.de === x.para ? [`${x.id}: não muda nada`] : []),
    ...(desenho(x.de ?? '') !== desenho(x.para ?? '') || /<style|<link|<script|\.style\b/.test(x.para ?? '') ? [`${x.id}: um ajuste troca só texto, não classe nem estilo`] : []),
  ])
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
