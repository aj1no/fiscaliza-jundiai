// Diálogos do painel: um <dialog> por camada (showModal deixa o resto inerte, então o foco fica contido).
// Escape fecha só o de cima (comportamento nativo). Ao fechar, o foco volta para quem abriu.
import { no } from '../dom.js'
import { icone } from './icones.js'

const pilha = []
let seq = 0

// Põe um <dialog> já montado (a ficha, a foto ampliada) na pilha e devolve como fechar. foco(): para onde o
// foco volta, quando quem abriu pode ter sido redesenhado; reserva(): quando os dois já não existem.
export function abrirCamada(d, { aoFechar, foco, reserva } = {}) {
  const anterior = document.activeElement
  d.addEventListener('close', () => {
    const i = pilha.indexOf(d)
    if (i >= 0) pilha.splice(i, 1)
    d.remove()
    const serve = (e) => typeof e?.focus === 'function' && e.isConnected && !e.disabled && e !== document.body
    const volta = [() => foco?.(), () => anterior, () => reserva?.()].map((f) => f()).find(serve)
    volta?.focus({ preventScroll: true })
    aoFechar?.()
  })
  document.body.append(d)
  pilha.push(d)
  d.showModal()
  return () => { if (d.open) d.close() }
}

// abrirDialogo({titulo, corpo: [nós], classe, aoFechar, foco, reserva}) → {dialogo, conteudo, fechar}. Mesmo desenho do kit
// (dash.js:42-46): .row com h2 e o botão .close, depois o corpo.
export function abrirDialogo({ titulo, corpo = [], classe = '', aoFechar, foco, reserva } = {}) {
  const d = no('dialog', classe || null)
  const id = `dlg-${++seq}`
  d.setAttribute('aria-labelledby', id)
  const conteudo = no('div', 'modal')
  const linha = no('div', 'row')
  const h2 = no('h2', null, titulo)
  h2.id = id
  const fecharBotao = no('button', 'close')
  fecharBotao.type = 'button'
  fecharBotao.setAttribute('aria-label', 'Fechar')
  fecharBotao.append(icone('x'))
  linha.append(h2, fecharBotao)
  // O resultado de outra coisa que chega com este diálogo aberto (o aviso comum ficaria atrás dele).
  const recado = no('p', 'recado ficha-aviso')
  recado.setAttribute('role', 'alert')
  recado.hidden = true
  conteudo.append(linha, recado, ...corpo)
  d.append(conteudo)
  const fechar = abrirCamada(d, { aoFechar, foco, reserva })
  fecharBotao.addEventListener('click', fechar)
  return { dialogo: d, conteudo, fechar }
}

// confirmar({titulo, texto, botao}) → Promise<boolean>.
export function confirmar({ titulo, texto, botao }) {
  return new Promise((resolver) => {
    let ok = false
    const p = no('p', 'tm-copy', texto)
    const b = no('button', 'primary', botao)
    b.type = 'button'
    const { fechar } = abrirDialogo({ titulo, corpo: [p, b], aoFechar: () => resolver(ok) })
    b.addEventListener('click', () => { ok = true; fechar() })
  })
}

export function fecharTodos() {
  for (const d of [...pilha].reverse()) if (d.open) d.close()
  pilha.length = 0
}

export const dialogosAbertos = () => pilha.length
// Diz o texto dentro do diálogo de cima. false: não há diálogo, ou o de cima não tem onde.
export function dizerNoDialogo(texto, { certo = false } = {}) {
  const p = pilha.filter((d) => d.open).at(-1)?.querySelector('p.recado')
  if (!p) return false
  p.className = 'recado ficha-aviso' + (certo ? ' certo' : '')
  p.hidden = false
  p.textContent = texto
  return true
}
