import { no } from '../dom.js'

// Provisória: a tela de Números chega na Task 9.
export function montar(el) {
  const raiz = no('section', 'provisoria')
  raiz.append(no('h1', null, 'Números da cidade'), no('p', null, 'Em breve'))
  el.replaceChildren(raiz)
}
