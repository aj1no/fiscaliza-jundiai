// Progresso pessoal (aba Eu): textos puros, sem pontos.
export function problemasMostrados(relatos) {
  return new Set(relatos.map((r) => r.problema_id)).size
}

export function fraseAjuda(n) {
  if (n === 0) return 'Você ainda não relatou nenhum problema.'
  return `Você ajudou a mostrar ${n} ${n === 1 ? 'problema' : 'problemas'} da cidade`
}

export function problemasConsertados(relatos) {
  return new Set(relatos.filter((r) => r.status === 'resolvido').map((r) => r.problema_id)).size
}

export function fraseConsertados(m, n) {
  if (!m) return null
  if (n === 1) return 'Ele já foi consertado'
  return m === 1 ? '1 deles já foi consertado' : `${m} deles já foram consertados`
}
