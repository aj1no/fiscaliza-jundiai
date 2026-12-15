import { no } from './dom.js'

export function seloVerificado() {
  const s = no('span', 'selo-verificado', '✔')
  s.title = 'Verificado'
  s.setAttribute('role', 'img')
  s.setAttribute('aria-label', 'Verificado')
  return s
}
