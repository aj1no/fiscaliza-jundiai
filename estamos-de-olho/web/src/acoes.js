export const TEXTO_LOGIN = 'Entre na sua conta para ajudar.'
export const TEXTO_VI_OK = 'Obrigado! Registramos que você viu.'
const M_LOGIN = TEXTO_LOGIN

// Rótulo de cada ação, igual no cartão do pino e no detalhe.
export const ROTULOS_ACAO = {
  vi: '👁 Eu também vi',
  resolvido: '🔧 Foi consertado',
  sim_consertado: '✓ Sim, está consertado',
  nao_consertado: '✗ Não, continua com problema',
  voltou: 'Voltou a acontecer aqui',
}
const M_JA_CONFIRMEI = 'Você já confirmou este conserto.'
const M_SEM_GPS = 'Ative a localização para relatar ou confirmar'
const M_LONGE = 'Chegue mais perto do local para confirmar.'
const M_JA_RESPONDI = 'Você já respondeu hoje. Volte amanhã.'

const ACOES_DE_PRESENCA = new Set(['resolvido', 'sim_consertado', 'nao_consertado', 'voltou'])

const DIA_MS = 86400000

// O servidor (app.agrupavel) só aceita relato num problema resolvido há até dias_reabrir dias; depois disso
// "Voltou a acontecer aqui" volta com problema_incompativel. Sem o prazo ou sem a data, não dá para saber:
// o botão fica (o servidor continua decidindo).
function reabrivel(d, diasReabrir, agora) {
  const prazo = Number(diasReabrir)
  const em = Date.parse(d.resolvido_em)
  if (!(prazo > 0) || Number.isNaN(em)) return true
  return em >= agora - prazo * DIA_MS
}

function acoesDaSituacao(d, { diasReabrir = null, agora = Date.now() } = {}) {
  if (d.status === 'pendente') return ['vi']
  if (d.status === 'resolvido') return reabrivel(d, diasReabrir, agora) ? ['voltou'] : []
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
export function botoesDoProblema(detalhe, { logado, distanciaM, raioPresencaM = 150, semLocalizacao = false, diasReabrir = null, agora = Date.now() }) {
  return acoesDaSituacao(detalhe, { diasReabrir, agora }).map((acao) => {
    const motivo = motivoDe(acao, detalhe, { logado, distanciaM, raioPresencaM, semLocalizacao })
    return { acao, ativo: motivo === null, motivo }
  })
}
