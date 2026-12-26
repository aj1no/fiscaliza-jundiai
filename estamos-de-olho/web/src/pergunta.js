import { categoria } from './categorias.js'
import { distanciaMetros } from './geo.js'

export const TEXTO_OBRIGADO = 'Obrigado! Sua resposta ajuda a manter o mapa certo.'
const DISTANCIA_MIN_M = 100
const INTERVALO_MIN_MS = 60000

export function textoPergunta({ tipo, categoria: cat }) {
  const objeto = categoria(cat).comArtigo
  return tipo === 'continua' ? `Ainda tem ${objeto} aqui?` : `Você vê ${objeto} aqui?`
}

// Sorteia de novo só se nunca sorteou, ou andou mais de 100 m e passou 60 s.
export function deveSortearDeNovo(ultima, atual, agoraMs, ultimaMs) {
  if (!ultima || ultimaMs == null) return true
  return distanciaMetros(ultima, atual) > DISTANCIA_MIN_M && agoraMs - ultimaMs >= INTERVALO_MIN_MS
}

// A ficha do mapa está ocupada (a pergunta não abre agora e fica guardada) com o cartão de um pino,
// outra pergunta, a ficha de um local, a lista (busca, salvos) à vista ou um diálogo aberto.
export function fichaOcupada({ cartao, pergunta, local, listaVisivel, dialogo }) {
  return Boolean(cartao || pergunta || local || listaVisivel || dialogo)
}

// Sorteia só com a tela visível, sem cartão nem ficha aberta e sem outra chamada em curso.
export function podeSortearAgora({ visivel, cartaoAberto, emCurso }) {
  return Boolean(visivel) && !cartaoAberto && !emCurso
}

const RAIO_RETOMAR_M = 100

// A pergunta guardada (chegou com um cartão aberto) abre ao fechar o cartão se ainda não venceu
// e se a pessoa está a até 100 m de onde ela foi sorteada. Retomar não chama o servidor.
export function podeRetomar(guardada, pos, agoraMs) {
  if (!guardada?.pergunta || !guardada.pos || !pos) return false
  const expira = Date.parse(guardada.pergunta.expira_em)
  if (!Number.isFinite(expira) || expira <= agoraMs) return false
  return distanciaMetros(guardada.pos, pos) <= RAIO_RETOMAR_M
}

// O que fazer com a pergunta guardada quando a ficha fica livre: 'retomar' (podeRetomar),
// 'descartar' (venceu ou sem data válida) ou 'manter' (longe ou sem posição: espera, e nada de
// sortear outra enquanto ela vale). Sem guardada, 'nenhuma'.
export function destinoDaGuardada(guardada, pos, agoraMs) {
  if (!guardada?.pergunta) return 'nenhuma'
  if (podeRetomar(guardada, pos, agoraMs)) return 'retomar'
  const expira = Date.parse(guardada.pergunta.expira_em)
  return Number.isFinite(expira) && expira > agoraMs ? 'manter' : 'descartar'
}

// Passo de retomar() a partir do destino da guardada: 'abrir' a guardada, 'esperar' (ela ainda
// vale: não sorteia outra) ou 'sortear' (não há guardada, ou ela foi descartada).
export function acaoAoRetomar(destino) {
  if (destino === 'retomar') return 'abrir'
  if (destino === 'manter') return 'esperar'
  return 'sortear'
}

const PINOS_DISTANCIA_M = 50
const PINOS_INTERVALO_MS = 30000

// Ao andar, recarrega os pinos (sem posição, não) se nunca recarregou, ou se andou mais de 50 m e passaram 30 s.
export function deveRecarregarPinos(ultimaPos, pos, ultimaMs, agoraMs) {
  if (!pos) return false
  if (!ultimaPos || ultimaMs == null) return true
  return distanciaMetros(ultimaPos, pos) > PINOS_DISTANCIA_M && agoraMs - ultimaMs >= PINOS_INTERVALO_MS
}

// Depois destes erros a pergunta não vale mais: o cartão mostra a mensagem e fica só o fechar.
const ERROS_TERMINAIS = new Set(['pergunta_expirada', 'ja_respondida', 'status_invalido', 'nao_encontrado'])

// Erros de posição (fora_do_raio, sem_gps, gps_negado), de rede ou desconhecidos deixam responder de novo.
export function podeTentarDeNovo(codigo) {
  return !ERROS_TERMINAIS.has(codigo)
}
