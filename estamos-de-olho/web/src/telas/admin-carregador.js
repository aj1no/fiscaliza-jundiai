// A administração antiga (#/admin) sob demanda: o pacote do cidadão não leva o código do painel. Se o
// pedaço não chega (sem rede, ou uma publicação nova que trocou os nomes), a tela diz isso em vez de ficar
// em branco. O navegador guarda a falha de um import(): tentar de novo é recarregar a página.
import { no } from '../dom.js'

export const FALHA_AO_CARREGAR_ADMIN = 'Não foi possível abrir a administração. Confira a conexão e tente de novo.'

export function criarCarregadorAdmin(importar, { recarregar = () => globalThis.location.reload() } = {}) {
  return function montar(el, params) {
    let ativo = true
    let desmontar = null
    importar().then((m) => { if (ativo) desmontar = m.montar(el, params) }).catch((e) => {
      if (!ativo) return
      console.error(e)
      const aviso = no('p', 'aviso', FALHA_AO_CARREGAR_ADMIN)
      aviso.setAttribute('role', 'alert')
      const botao = no('button', null, 'Tentar de novo')
      botao.type = 'button'
      botao.addEventListener('click', () => recarregar())
      el.replaceChildren(aviso, botao)
    })
    return () => {
      ativo = false
      if (typeof desmontar === 'function') desmontar()
    }
  }
}
