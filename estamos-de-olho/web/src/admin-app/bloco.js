// Pedidos de uma caixa da tela em que só o último vale: trocar de filtro aborta o anterior, e uma resposta
// (ou um erro) que chegue atrasada não escreve por cima da nova. Depois de desmontada a tela (troca de conta,
// perda de acesso), nada mais é pintado.
export function criarConsulta(sinalDaTela) {
  let atual = null
  async function consulta(pedir) {
    atual?.abort()
    const minha = new AbortController()
    atual = minha
    const sinal = AbortSignal.any([sinalDaTela, minha.signal])
    try {
      const dados = await pedir(sinal)
      return sinal.aborted ? { velha: true } : { dados }
    } catch (e) {
      if (sinal.aborted) return { velha: true }
      throw e
    }
  }
  consulta.cancelar = () => atual?.abort()
  return consulta
}

// `alvos` ficam aria-busy até a resposta que vale; `aoFalhar(erro, tentarDeNovo)` recebe só o erro dela.
export function criarBloco({ alvos, sinal, pedir, pintar, aoFalhar }) {
  const consulta = criarConsulta(sinal)
  async function carregar() {
    for (const a of alvos) a.setAttribute('aria-busy', 'true')
    let r
    let erro
    try { r = await consulta(pedir) } catch (e) { erro = e }
    if (r?.velha) return
    for (const a of alvos) a.removeAttribute('aria-busy')
    if (erro) aoFalhar(erro, carregar)
    else pintar(r.dados)
  }
  return { carregar, cancelar: consulta.cancelar }
}
