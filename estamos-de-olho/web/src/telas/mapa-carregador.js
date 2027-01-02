// Tela `mapa` sob demanda: o MapLibre, v5/base.js e telas/mapa.js só são baixados quando a rota
// abre, e ficam fora do pacote da home. O desmontar devolvido funciona mesmo antes de o módulo
// chegar: cancela a montagem e não deixa nada para trás.
import { no } from '../dom.js'
import { telaAnterior } from '../v5/casca.js'

export const FALHA_AO_CARREGAR = 'Não foi possível abrir o mapa. Confira a conexão e recarregue a página.'

// Depois de uma publicação nova, uma página aberta antes dela ainda cita o pedaço antigo do mapa
// (mapa-<hash antigo>.js), que o servidor já não tem e o worker novo já tirou do cache. Recarregar
// a página traz o index.html novo, que cita o pedaço novo. A marca na sessionStorage faz isso uma
// vez só: se o import falhar de novo logo depois (sem rede, por exemplo), a tela mostra o aviso
// em vez de recarregar sem parar. Um carregamento bem-sucedido apaga a marca.
export const MARCA_RECARGA = 'jdo-mapa-recarregou'

function armazenamento() {
  try { return globalThis.sessionStorage ?? null } catch { return null }
}

// Devolve true quando pediu a recarga (e então a tela não deve mostrar o aviso).
export function recarregarUmaVez(guardar = armazenamento(), recarregar = () => globalThis.location?.reload()) {
  if (!guardar) return false
  try {
    if (guardar.getItem(MARCA_RECARGA)) return false
    guardar.setItem(MARCA_RECARGA, '1')
  } catch {
    return false
  }
  recarregar()
  return true
}

function esquecerRecarga(guardar = armazenamento()) {
  try { guardar?.removeItem(MARCA_RECARGA) } catch { /* sem armazenamento: nada a apagar */ }
}

export function criarCarregador(importar, { guardar = armazenamento(), recarregar } = {}) {
  return function montar(el, params) {
    // Medido agora: quando o módulo chegar, a troca para `mapa` já terá sido registrada.
    const primeiraTela = telaAnterior() === null
    let cancelado = false
    let desmontar = null
    // Só a falha do import pode recarregar. Um erro de montar (sem WebGL, por exemplo) se repetiria
    // a cada recarga: mostra o aviso e não recarrega. A marca só sai depois de montar dar certo.
    importar().then(
      (modulo) => {
        if (cancelado) return
        try {
          desmontar = modulo.montar(el, params, { primeiraTela }) ?? null
        } catch (e) {
          console.error(e)
          el.replaceChildren(no('p', 'aviso', FALHA_AO_CARREGAR))
          return
        }
        esquecerRecarga(guardar)
      },
      (e) => {
        if (cancelado) return
        console.error(e)
        if (recarregarUmaVez(guardar, recarregar)) return
        el.replaceChildren(no('p', 'aviso', FALHA_AO_CARREGAR))
      },
    )
    return () => {
      cancelado = true
      if (typeof desmontar === 'function') desmontar()
      desmontar = null
    }
  }
}

export const montar = criarCarregador(() => import('./mapa.js'))
