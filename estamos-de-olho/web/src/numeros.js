const num = (n) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 1 })

export const porcentagem = (n, m) => (m === 0 ? null : Math.round((100 * n) / m))

export const textoPorcentagem = (p) => (p == null ? '—' : `${p}%`)

export const textoTempo = (d) => (d == null ? '—' : `${num(d)} dias`)

export function textoConsertados(c) {
  const base = `${c.consertados} de ${c.consertados + c.abertos} consertados`
  return c.tempo_medio_dias == null ? base : `${base} · em média ${textoTempo(c.tempo_medio_dias)}`
}

export function textoMoradores(n) {
  if (!n || n < 1) return null
  return n === 1 ? '1 morador ajudou nos últimos 30 dias' : `${n} moradores ajudaram nos últimos 30 dias`
}
