// O histórico do navegador guarda endereços com filtros, fichas e pessoas (#lista?bairro=…&protocolo=…,
// #historico?admin=…), e o botão Voltar os alcança depois de uma troca de conta na mesma aba. Por isso cada
// entrada leva o id interno do membro que a abriu; a de outro membro perde os parâmetros antes de a rota ser lida.
import { semParametros } from './rotas.js'

// Estados em que ainda não havia conta nenhuma nesta página: o endereço é o que a pessoa abriu.
const SEM_CONTA = ['carregando', 'visitante']

// membro(): id do membro da sessão pronta, ou null.
export function criarHistoria({ historia = history, local = location, membro }) {
  const donoDaEntrada = () => historia.state?.membro ?? null
  const carimbo = () => ({ membro: membro() ?? donoDaEntrada() })
  const endereco = () => local.pathname + local.search + local.hash
  let visto = endereco() // o da tela à vista: quem troca ou abre um endereço daqui já cuida do desenho
  const trocar = (url) => { historia.replaceState(carimbo(), '', url); visto = endereco() }
  const limpar = () => trocar(local.pathname + local.search + semParametros(local.hash))
  return {
    trocar,
    abrir(url) { historia.pushState(carimbo(), '', url); visto = endereco() },
    // Voltar, Avançar e links: pinta a tela do endereço, uma vez. O navegador só avisa hashchange quando nada muda antes do #, e o
    // Mapa muda (?camada=): popstate avisa sempre. Quando chegam os dois, o segundo encontra o endereço já visto. O desenho espera
    // terminar quem mudou o endereço (location.hash = … num clique).
    ouvir(alvo, pintar) {
      const aoMudar = () => {
        if (endereco() === visto) return
        visto = endereco()
        queueMicrotask(pintar)
      }
      for (const aviso of ['popstate', 'hashchange']) alvo.addEventListener(aviso, aoMudar)
    },
    // Antes de ler a rota. Sem carimbo (link, endereço digitado): vale como está e passa a ser deste membro.
    conferir() {
      const dono = donoDaEntrada()
      if (dono === membro()) return
      if (dono != null) limpar()
      else trocar(local.pathname + local.search + local.hash)
    },
    // Havia uma conta aqui: os filtros dela saem do endereço, senão a próxima os receberia.
    sairDaConta({ comTela, estado }) {
      if (comTela || !SEM_CONTA.includes(estado)) limpar()
    },
  }
}
