// Chamadas ao servidor: toda leitura e escrita do painel passa por RPC (security definer + app.exigir_permissao).
// Escritas levam p_operacao: um id por intenção do usuário, reaproveitado numa nova tentativa da mesma
// intenção, para o servidor não repetir o efeito. Nada é dado como salvo antes da resposta de sucesso.
// A prévia "Ver como" passa toda por aqui: guarda(nome, args, { escrita }) recusa a chamada ou diz o que tirar da resposta (previa.js).
import { ErroPainel, PERDA_DE_ACESSO, codigoDoErro } from './erros.js'
import { sinalGlobal } from './sessao.js'

export function criarDados({ cliente, aoPerderAcesso = () => {}, guarda = () => null }) {
  let escritas = 0
  async function rpc(nome, args = {}, { sinal = sinalGlobal(), escrita = false, operacao } = {}) {
    const comoSeVe = guarda(nome, args, { escrita })
    const corpo = escrita ? { ...args, p_operacao: operacao ?? crypto.randomUUID() } : args
    let consulta = cliente.rpc(nome, corpo)
    if (sinal && typeof consulta.abortSignal === 'function') consulta = consulta.abortSignal(sinal)
    const grava = escrita || nome === 'admin_exportacao_registrar'
    if (grava) escritas++
    let resposta
    try {
      resposta = await consulta
    } catch (e) {
      throw new ErroPainel(codigoDoErro(e))
    } finally {
      if (grava) escritas--
    }
    if (resposta.error) {
      const codigo = codigoDoErro(resposta.error)
      if (PERDA_DE_ACESSO.has(codigo)) aoPerderAcesso(codigo, { escrita })
      throw new ErroPainel(codigo)
    }
    return comoSeVe ? comoSeVe(resposta.data) : resposta.data
  }

  // Intenção: a mesma chave (o que o usuário pediu) reaproveita o mesmo id de operação até dar certo.
  function intencao() {
    let chave = null
    let operacao = null
    return {
      operacao(novaChave) {
        if (novaChave !== chave) { chave = novaChave; operacao = crypto.randomUUID() }
        return operacao
      },
      concluir() { chave = null; operacao = null },
    }
  }

  return { rpc, intencao, escrevendo: () => escritas > 0 }
}
