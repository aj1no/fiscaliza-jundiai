const M_LOGIN = 'Entre na sua conta para ajudar.'
const M_JA_CONFIRMEI = 'Você já confirmou este conserto.'
const M_SEM_GPS = 'Ative a localização para relatar ou confirmar'
const M_LONGE = 'Chegue mais perto do local para confirmar.'
const M_JA_RESPONDI = 'Você já respondeu hoje. Volte amanhã.'

const ACOES_DE_PRESENCA = new Set(['resolvido', 'sim_consertado', 'nao_consertado', 'voltou'])

function acoesDaSituacao(d) {
  if (d.status === 'pendente') return ['vi']
  if (d.status === 'resolvido') return ['voltou']
  if (d.status === 'aberto') {
    return (d.confirmacoes_pendentes ?? 0) >= 1 ? ['sim_consertado', 'nao_consertado'] : ['vi', 'resolvido']
  }
  return []
}

function motivoDe(acao, d, { logado, distanciaM, raioPresencaM, semLocalizacao }) {
  if (!logado) return M_LOGIN
  if ((acao === 'resolvido' || acao === 'sim_consertado') && d.ja_confirmei) return M_JA_CONFIRMEI
  if (ACOES_DE_PRESENCA.has(acao) && distanciaM == null && semLocalizacao) return M_SEM_GPS
  if (ACOES_DE_PRESENCA.has(acao) && !(distanciaM != null && distanciaM <= raioPresencaM)) return M_LONGE
  if (acao === 'nao_consertado' && !d.pode_contestar_hoje) return M_JA_RESPONDI
  return null
}

// Botões que fazem sentido para a situação do problema; cada um já diz se está ativo e, se não, por quê.
export function botoesDoProblema(detalhe, { logado, distanciaM, raioPresencaM = 150, semLocalizacao = false }) {
  return acoesDaSituacao(detalhe).map((acao) => {
    const motivo = motivoDe(acao, detalhe, { logado, distanciaM, raioPresencaM, semLocalizacao })
    return { acao, ativo: motivo === null, motivo }
  })
}
