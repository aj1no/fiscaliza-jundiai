import { no } from './dom.js'
import { icone } from './icone-linha.js'

// Selo de conta verificada: o desenho da referência (conta/perfil.js), em currentColor.
export function seloVerificado(tam = 22) {
  const s = no('span', 'selo-verificado')
  s.title = 'Verificado'
  s.setAttribute('role', 'img')
  s.setAttribute('aria-label', 'Verificado')
  s.append(icone('verified', tam))
  return s
}
