import { contagem, numero, plural } from './plural.js'

const num = (n) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 1 })

export function textoPeriodo(p) {
  if (p === '12m') return 'nos últimos 12 meses'
  if (p === 'tudo') return 'desde o início'
  return 'nos últimos 30 dias'
}

export const textoDeTotal = (x, y) => (!y ? 'Sem dados' : `${numero(x)} de ${numero(y)}`)

// Tipos com publicados no período, pelos resolvidos hoje e depois pelos publicados (sem percentual).
export function linhasConsertadas(cats) {
  return (cats ?? [])
    .filter((c) => c.publicados > 0)
    .sort((a, b) => b.publicados_resolvidos - a.publicados_resolvidos || b.publicados - a.publicados)
}

export const textoTempo = (d) => (d == null ? '—' : `${num(d)} ${plural(d, 'dia', 'dias')}`)

export function textoMoradores(n) {
  if (!n || n < 1) return null
  return `${contagem(n, 'morador', 'moradores')} ${plural(n, 'teve', 'tiveram')} relatos, confirmações ou respostas validados nos últimos 30 dias`
}
