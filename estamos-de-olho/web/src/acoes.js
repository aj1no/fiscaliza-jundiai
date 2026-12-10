const DICA = 'Ative a localização para relatar ou confirmar'

export function dicaLocalizacao({ logado, distanciaM }) {
  return logado && distanciaM == null ? DICA : null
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
    if (perto && status === 'aberto' && pend >= 1 && pend <= 2 && detalhe.pode_contestar_hoje) acoes.push('contestar')
  }
  acoes.push('compartilhar')
  return acoes
}
