// Diálogos do painel: um <dialog> por camada (showModal deixa o resto inerte, então o foco fica contido).
// Escape fecha só o de cima (comportamento nativo). Ao fechar, o foco volta para quem abriu.
import { no } from '../dom.js'
import { icone } from './icones.js'

const pilha = []
let seq = 0

// abrirDialogo({titulo, corpo: [nós], classe}) → {dialogo, conteudo, fechar}. Mesmo desenho do kit
// (dash.js:42-46): .row com h2 e o botão .close, depois o corpo.
export function abrirDialogo({ titulo, corpo = [], classe = '', aoFechar } = {}) {
  const anterior = document.activeElement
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
  conteudo.append(linha, ...corpo)
  d.append(conteudo)
  const fechar = () => { if (d.open) d.close() }
  fecharBotao.addEventListener('click', fechar)
  d.addEventListener('close', () => {
    const i = pilha.indexOf(d)
    if (i >= 0) pilha.splice(i, 1)
    d.remove()
    if (anterior && typeof anterior.focus === 'function' && anterior.isConnected) anterior.focus({ preventScroll: true })
    aoFechar?.()
  })
  document.body.append(d)
  pilha.push(d)
  d.showModal()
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
