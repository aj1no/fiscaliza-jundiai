// Tela `mapa` sob demanda: o MapLibre, v5/base.js e telas/mapa.js só são baixados quando a rota
// abre, e ficam fora do pacote da home. O desmontar devolvido funciona mesmo antes de o módulo
// chegar: cancela a montagem e não deixa nada para trás.
import { no } from '../dom.js'
import { telaAnterior } from '../v5/casca.js'

export const FALHA_AO_CARREGAR = 'Não foi possível abrir o mapa. Confira a conexão e recarregue a página.'

export function criarCarregador(importar) {
  return function montar(el, params) {
    // Medido agora: quando o módulo chegar, a troca para `mapa` já terá sido registrada.
    const primeiraTela = telaAnterior() === null
    let cancelado = false
    let desmontar = null
    importar()
      .then((modulo) => {
        if (cancelado) return
        desmontar = modulo.montar(el, params, { primeiraTela }) ?? null
      })
      .catch((e) => {
        if (cancelado) return
        console.error(e)
        el.replaceChildren(no('p', 'aviso', FALHA_AO_CARREGAR))
      })
    return () => {
      cancelado = true
      if (typeof desmontar === 'function') desmontar()
      desmontar = null
    }
  }
}

export const montar = criarCarregador(() => import('./mapa.js'))
