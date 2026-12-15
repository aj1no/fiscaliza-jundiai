// Verificação em duas etapas (TOTP) dos administradores.

// Normaliza o que a pessoa digitou ("123 456" -> "123456"); null se não forem 6 dígitos.
export function normalizarCodigo(texto) {
  const so = String(texto ?? '').replace(/[\s-]/g, '')
  return /^\d{6}$/.test(so) ? so : null
}

// Primeiro fator TOTP já verificado, ou null (precisa cadastrar).
export function fatorVerificado(fatores) {
  return (fatores?.totp ?? []).find((f) => f.status === 'verified') ?? null
}

// Fatores TOTP cadastrados pela metade (QR lido, código nunca confirmado): removidos antes
// de um cadastro novo, senão o Supabase recusa um segundo fator com o mesmo nome.
export function fatoresPendentes(fatores) {
  return (fatores?.all ?? fatores?.totp ?? []).filter((f) => f.factor_type === 'totp' && f.status !== 'verified')
}

export function mensagemMfa(error) {
  switch (error?.code) {
    case 'mfa_verification_failed':
    case 'mfa_challenge_expired': return 'Código incorreto ou vencido. Confira o aplicativo e tente de novo.'
    case 'over_request_rate_limit': return 'Muitas tentativas. Espere um pouco e tente de novo.'
    default: return 'Não foi possível confirmar o código. Tente novamente.'
  }
}
