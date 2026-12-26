import { distancia } from './lugares.js'

// Parâmetros da prévia local. Na integração, usar a configuração da API.
export const raio = 150
export const precisaoMaxima = 100
export const validade = 30000

export function conferirPresenca(pos, ponto, agora = Date.now()) {
  if (
    !pos ||
    !Number.isFinite(pos.instante) ||
    agora - pos.instante > validade ||
    pos.instante > agora + 1000
  )
    return 'Atualize sua localização para relatar.'
  if (!Number.isFinite(pos.m) || pos.m <= 0)
    return 'GPS impreciso. Tente localizar novamente.'
  if (pos.m > precisaoMaxima)
    return (
      'GPS impreciso. Margem de erro de ' +
      Math.ceil(pos.m).toLocaleString('pt-BR') +
      ' m. Aguarde até cair para ' +
      precisaoMaxima +
      ' m ou menos.'
    )
  if (
    !Array.isArray(ponto) ||
    ponto.length !== 2 ||
    !ponto.every(Number.isFinite) ||
    !Array.isArray(pos.pt) ||
    pos.pt.length !== 2 ||
    !pos.pt.every(Number.isFinite)
  )
    return 'Atualize sua localização para relatar.'
  const metros = distancia(pos.pt, ponto)
  if (!Number.isFinite(metros)) return 'Atualize sua localização para relatar.'
  if (metros > raio)
    return (
      'O ponto está a ' +
      Math.ceil(metros).toLocaleString('pt-BR') +
      ' m de você. O limite é de ' +
      raio +
      ' m.'
    )
  return ''
}
