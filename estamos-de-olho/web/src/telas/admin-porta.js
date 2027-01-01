// #/admin leva ao painel (admin.html, D1). O que vier depois de "?" não conta: #/admin?antigo, da tela anterior, também leva.
// Um service worker anterior ao painel atenderia admin.html com o index.html do cidadão e guardaria um no lugar do
// outro. Por isso, só troca de página com o worker novo já no comando. Sem essa certeza, diz e deixa tentar de novo:
// nada aqui recarrega nem repete sozinho.
import { no } from '../dom.js'

export const LIMITE = 8000
export const FALHA_AO_ABRIR = 'Não foi possível abrir a administração. Confira a conexão e tente de novo.'
// Numa janela anônima ou noutro navegador não há app guardado no caminho.
export const FALHA_DE_NOVO = 'Não foi possível abrir a administração. Se a conexão está boa, use uma janela anônima ou outro navegador.'

const assumir = (w) => new Promise((ok, falha) => {
  const ver = () => {
    if (w.state !== 'activated' && w.state !== 'redundant') return
    w.removeEventListener('statechange', ver)
    if (w.state === 'activated') ok()
    else falha(new Error('o service worker novo não instalou'))
  }
  w.addEventListener('statechange', ver)
  ver()
})
async function semWorkerAntigo(sw) {
  let reg
  try { reg = await sw?.getRegistration() } catch (e) {
    if (sw.controller) throw e // recusou a consulta, mas esta página veio de um: admin.html também viria
  }
  if (!reg?.active) return // nada no caminho: admin.html vem da rede
  await reg.update() // resolve quando o novo começa a instalar, e não quando assume
  await assumir(reg.installing ?? reg.waiting ?? reg.active)
}

export function criarPortaDoPainel({ local = globalThis.location, sw = globalThis.navigator?.serviceWorker } = {}) {
  return function montar(el) {
    let ativo = true
    let relogio
    function falhou(e, denovo) {
      console.error(e)
      const aviso = no('p', 'aviso', denovo ? FALHA_DE_NOVO : FALHA_AO_ABRIR)
      aviso.setAttribute('role', 'alert')
      const botao = no('button', null, 'Tentar de novo')
      botao.type = 'button'
      botao.addEventListener('click', () => tentar(true))
      const secao = no('section') // alinha o botão com o texto
      secao.append(aviso, botao)
      el.replaceChildren(secao)
      if (denovo) botao.focus()
    }
    function tentar(denovo = false) {
      const aviso = no('p', 'dica', 'Abrindo a administração…')
      aviso.setAttribute('role', 'status')
      el.replaceChildren(aviso)
      const limite = new Promise((_, falha) => { relogio = setTimeout(() => falha(new Error('o service worker novo demorou')), LIMITE) })
      Promise.race([semWorkerAntigo(sw), limite])
        .then(() => { if (ativo) local.replace('admin.html#geral') }, (e) => { if (ativo) falhou(e, denovo) })
        .finally(() => clearTimeout(relogio))
    }
    tentar()
    return () => { ativo = false; clearTimeout(relogio) }
  }
}
