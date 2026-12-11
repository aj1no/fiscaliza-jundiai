import { categoria } from './categorias.js'

export const ROTULO_SITUACAO = { aguardando: 'Aguardando', aberto: 'Aberto', resolvido: 'Resolvido' }

function idValido(cat) {
  return categoria(cat) ? cat : 'outros'
}

export function urlPino(cat) {
  return `/icones/96/pino-${idValido(cat)}.png`
}

export function urlIcone(cat) {
  return `/icones/96/icone-${idValido(cat)}.png`
}

export function estiloPino(p) {
  const cat = idValido(p.categoria)
  if (p.status === 'pendente') {
    if (p.aproximado) return { tipo: 'area', situacao: 'aguardando', categoria: cat, raio_m: p.raio_m }
    return { tipo: 'pino', situacao: 'aguardando', categoria: cat }
  }
  if (p.status === 'resolvido') return { tipo: 'pino', situacao: 'resolvido', categoria: cat }
  return { tipo: 'pino', situacao: 'aberto', categoria: cat }
}
