import { categoria } from './categorias.js'

const COR_PADRAO = '#B58CFF'

export function estiloMarcador(p) {
  const cor = categoria(p.categoria)?.cor ?? COR_PADRAO
  if (p.status === 'pendente') {
    if (p.aproximado) return { tipo: 'area', cor, opacidade: 0.25, raio_m: p.raio_m }
    return { tipo: 'pino', cor, opacidade: 0.5 }
  }
  if (p.status === 'resolvido') return { tipo: 'pino', cor, opacidade: 0.6 }
  return { tipo: 'pino', cor, opacidade: 1 }
}
