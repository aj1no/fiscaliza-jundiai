// Estado de exibição do cartão do pino.
export function estadoCartao({ carregando = false, erro = null, detalhe = null } = {}) {
  if (erro) return 'erro'
  if (carregando || !detalhe) return 'carregando'
  return 'pronto'
}
