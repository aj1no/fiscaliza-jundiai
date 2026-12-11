import { no } from '../dom.js'

// Provisória: a tela "E agora?" chega mais adiante no plano.
export function montar(el) {
  const raiz = no('section', 'provisoria')
  raiz.append(no('h1', null, 'Relatou. E agora?'), no('p', null, 'Em breve'))
  el.replaceChildren(raiz)
}
