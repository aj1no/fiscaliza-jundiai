// #/admin leva ao painel novo (admin.html, D1). #/admin?antigo mantém a tela anterior enquanto as métricas das
// perguntas não têm lugar no painel novo (D21, lote 09).
// Um service worker anterior ao painel atenderia admin.html com o index.html do cidadão e guardaria um no lugar do
// outro. Por isso, só troca de página com o worker novo já no comando. Sem essa certeza, abre a tela anterior.
import { no } from '../dom.js'

export const LIMITE = 8000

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
  const reg = await sw?.getRegistration()
  if (!reg?.active) return // nada no caminho: admin.html vem da rede
  await reg.update() // resolve quando o novo começa a instalar, e não quando assume
  await assumir(reg.installing ?? reg.waiting ?? reg.active)
}

export function criarPortaDoPainel(antiga, { local = globalThis.location, sw = globalThis.navigator?.serviceWorker } = {}) {
  return function montar(el, params) {
    if (/^#\/admin\?antigo$/.test(local.hash)) return antiga(el, params)
    let ativo = true
    let sairDaAntiga = null
    const aviso = no('p', 'dica', 'Abrindo a administração…')
    aviso.setAttribute('role', 'status')
    el.replaceChildren(aviso)
    let relogio
    const limite = new Promise((_, falha) => { relogio = setTimeout(() => falha(new Error('demorou')), LIMITE) })
    Promise.race([semWorkerAntigo(sw), limite])
      .then(() => { if (ativo) local.replace('admin.html#geral') }, () => { if (ativo) sairDaAntiga = antiga(el, params) })
      .finally(() => clearTimeout(relogio))
    return () => { ativo = false; clearTimeout(relogio); sairDaAntiga?.() }
  }
}
