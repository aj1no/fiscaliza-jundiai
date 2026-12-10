const DICA = 'Ative a localização para relatar ou confirmar'
const DICA_APROXIMADO = 'Chegue perto do local para confirmar'

// Problema pendente tem só área aproximada: distanciaM é null mesmo com GPS funcionando.
export function dicaLocalizacao({ logado, distanciaM, posicaoConhecida = false, aproximado = false }) {
  if (!logado || distanciaM != null) return null
  return posicaoConhecida && aproximado ? DICA_APROXIMADO : DICA
}

export function acoesVisiveis(detalhe, { logado, distanciaM, raioPresencaM = 150 }) {
  const acoes = []
  if (logado) {
    const perto = distanciaM != null && distanciaM <= raioPresencaM
    const { status } = detalhe
    if (perto && status !== 'expirado' && (!detalhe.ja_relatei_ciclo || status === 'resolvido')) acoes.push('relatar')
    if (status === 'aberto' || status === 'pendente') acoes.push('vi')
    if (perto && status === 'aberto' && !detalhe.ja_confirmei) acoes.push('resolvido')
    const pend = detalhe.confirmacoes_pendentes
    if (perto && status === 'aberto' && pend >= 1 && (detalhe.limiar_resolucao == null || pend < detalhe.limiar_resolucao) && detalhe.pode_contestar_hoje) acoes.push('contestar')
  }
  acoes.push('compartilhar')
  return acoes
}
