import { no } from './dom.js'
import { icone } from './icone-linha.js'

// A marca não verifica identidade: o servidor a dá a contas com muitos relatos publicados e mais de 30 dias
// (perfil_publico.verificado), então o nome dela diz só isso.
export const ROTULO_VERIFICADO = 'Conta com muitos relatos publicados'

// Marca de conta com muitos relatos publicados: o desenho da referência (conta/perfil.js), em currentColor.
export function seloVerificado(tam = 22) {
  const s = no('span', 'selo-verificado')
  s.title = ROTULO_VERIFICADO
  s.setAttribute('role', 'img')
  s.setAttribute('aria-label', ROTULO_VERIFICADO)
  s.append(icone('verified', tam))
  return s
}
