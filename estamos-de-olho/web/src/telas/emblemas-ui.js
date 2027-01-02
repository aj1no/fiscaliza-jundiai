// Peças da coleção e da ficha dos emblemas (conta/perfil.js do kit), usadas pela página Eu e pelo perfil público.
// O DOM é montado com no() e textContent.
import { no } from '../dom.js'
import { icone } from '../icone-linha.js'
import { SELOS, arteDe, rotuloNivel } from '../selos.js'
import { abrirPreviaStory } from '../story.js'
import { passosProgresso, textoFalta, degraus, notaSemanas, textoPublico, ROMANOS, quantia, unidadeSegundoCriterio } from '../eu-regras.js'

export const etiquetaNivel = (e) => (SELOS[e.codigo].unica && e.nivel ? 'Conquista única' : rotuloNivel(e.nivel))

// Arte do emblema: em cor quando conquistado; em cinza, com cadeado, quando ainda falta.
export function arte(codigo, nivel, aberto = nivel > 0) {
  const span = no('span', aberto ? 'arte' : 'arte bloqueado')
  const img = no('img')
  img.src = arteDe(codigo, nivel)
  img.alt = ''
  span.append(img)
  if (!aberto) {
    const cadeado = no('span', 'cadeado')
    cadeado.append(icone('lock', 16))
    span.append(cadeado)
  }
  return span
}

// Barras da próxima meta, uma por critério. Conquista única sem o emblema: só o aviso.
export function progresso(e) {
  if (SELOS[e.codigo].unica) {
    const feito = no('span', 'feito', e.nivel ? 'Primeiro relato publicado' : 'Aguardando o primeiro relato publicado')
    if (e.nivel) feito.prepend(icone('ok', 17))
    return feito
  }
  const passos = passosProgresso(e)
  if (!passos.length) {
    const feito = no('span', 'feito', 'Nível máximo')
    feito.prepend(icone('ok', 17))
    return feito
  }
  const raiz = no('span', 'progresso')
  raiz.append(no('span', 'sr', `Para o nível ${ROMANOS[e.nivel + 1]}`))
  for (const p of passos) {
    const conta = no('span', 'conta', p.texto)
    if (p.cumprido) conta.append(icone('ok', 15))
    const barra = no('span')
    barra.style.width = `${p.pct}%`
    const trilho = no('span', 'trilho')
    trilho.setAttribute('aria-hidden', 'true')
    trilho.append(barra)
    const passo = no('span', 'passo')
    passo.append(conta, trilho)
    raiz.append(passo)
  }
  return raiz
}

export const etiqueta = (e) => no('span', `tag cor${e.nivel}`, etiquetaNivel(e))

// Cartão da coleção. `publico`: sem as barras de progresso (o perfil público não mostra metas).
export function cartao(e, { publico = false, aoAbrir }) {
  const b = no('button', 'selo')
  b.type = 'button'
  b.setAttribute('aria-haspopup', 'dialog')
  const info = no('span', 'info')
  info.append(etiqueta(e), no('span', 'nomeSelo', SELOS[e.codigo].nome))
  if (!publico) info.append(progresso(e))
  const seta = no('span', 'seta')
  seta.append(icone('right', 18))
  b.append(arte(e.codigo, e.nivel), info, seta)
  b.addEventListener('click', () => aoAbrir(e, b))
  return b
}

// Abre a prévia do Story do emblema (o PNG leva só a arte do nível, a faixa e o nome do emblema).
export const abrirStoryDoEmblema = (e, origem) => abrirPreviaStory({
  codigo: e.codigo, nivel: e.nivel, nome: SELOS[e.codigo].nome, faixa: etiquetaNivel(e), arteUrl: arteDe(e.codigo, e.nivel), origem,
})

// "Compartilhar conquista" (botaoStory do kit): só para o titular, em emblema já ganho.
export function botaoCompartilhar(e, rotulo = 'Compartilhar conquista') {
  const b = no('button', 'story-action', rotulo)
  b.type = 'button'
  b.setAttribute('aria-haspopup', 'dialog')
  b.prepend(icone('share', 20))
  b.addEventListener('click', () => abrirStoryDoEmblema(e, b))
  return b
}

// Ficha pública: arte, nome, etiqueta e uma frase. Sem degraus, progresso nem compartilhar.
export function fichaPublica(e) {
  return [arte(e.codigo, e.nivel), no('h2', null, SELOS[e.codigo].nome), etiqueta(e), no('p', null, textoPublico(e.codigo))].map(marcarTitulo)
}

// Ficha de quem está logado. `acoes(e)` devolve botões extras (o compartilhar entra aqui).
export function fichaPessoal(e, acoes = () => []) {
  const s = SELOS[e.codigo]
  if (s.unica) {
    return [arte(e.codigo, e.nivel), no('h2', null, s.nome), etiqueta(e), no('p', null, s.descricao), ...acoes(e)].map(marcarTitulo)
  }
  const nos = [no('h2', null, s.nome), no('p', null, s.acao)]
  const ol = no('ol', 'degraus')
  for (const d of degraus(e)) {
    const li = no('li', d.estado === 'Seu nível' ? 'atual' : '')
    li.append(arte(e.codigo, d.nivel, e.nivel >= d.nivel), no('strong', null, d.rotulo))
    for (const r of d.requisitos) li.append(no('span', null, r))
    li.append(no('b', null, d.estado))
    ol.append(li)
  }
  nos.push(ol)
  const resumo = no('div', 'resumo')
  const falta = textoFalta(e)
  if (falta) resumo.append(no('h3', null, falta))
  if (e.nivel < 3) resumo.append(progresso(e))
  else resumo.append(no('p', null, `${quantia(e.total, s.unidade)} em ${quantia(e.variedade, unidadeSegundoCriterio(e.codigo))}.`))
  nos.push(resumo)
  const nota = notaSemanas(e)
  if (nota) nos.push(no('p', 'nota', nota))
  nos.push(...acoes(e))
  return nos.map(marcarTitulo)
}

// O h2 da ficha é o nome do diálogo (aria-labelledby="tituloFicha").
function marcarTitulo(n) {
  if (n.tagName === 'H2') n.id = 'tituloFicha'
  return n
}

// Abre a ficha no <dialog>. Ao fechar (Escape, X ou clique fora), o foco volta ao cartão que a abriu.
export function abrirFicha(dialogo, nos, origem) {
  dialogo.querySelector('#conteudo').replaceChildren(...nos)
  dialogo.addEventListener('close', () => { if (origem?.isConnected) origem.focus() }, { once: true })
  dialogo.showModal()
  dialogo.scrollTop = 0
}

// Clique no fundo do diálogo (fora da caixa) fecha; o X também.
export function ligarFicha(dialogo, botaoFechar) {
  botaoFechar.replaceChildren(icone('close', 22))
  botaoFechar.addEventListener('click', () => dialogo.close())
  dialogo.addEventListener('click', (ev) => {
    const r = dialogo.getBoundingClientRect()
    if (ev.target === dialogo && (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom)) dialogo.close()
  })
}
