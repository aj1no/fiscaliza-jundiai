// A contagem de pendências no menu (admin_fila_contagem): todas, sem filtro nem período. Pede a cada tela aberta e
// depois de cada decisão; só a última resposta vale, e a de uma conta anterior não pinta.
import { registrarCache, sinalGlobal } from './sessao.js'

export function criarContagem({ dados, pintar }) {
  let atual = null
  registrarCache({ clear: () => atual?.abort() })
  return {
    async carregar(can) {
      atual?.abort()
      if (!can('moderacao', 'r')) return pintar(null)
      const minha = atual = new AbortController()
      const sinal = AbortSignal.any([sinalGlobal(), minha.signal])
      let n = null
      try { n = await dados.rpc('admin_fila_contagem', { p_filtros: {} }, { sinal }) } catch { /* sem número, em vez de um velho */ }
      if (!sinal.aborted) pintar(n)
    },
  }
}
