import { no } from '../dom.js'
import { estadoSessao } from '../sessao.js'
import { mensagemAuth, entrarComGoogle } from './entrar.js'
import * as perfil from './perfil.js'

function telaSemLogin(el, ativo) {
  const raiz = no('section', 'eu-entrada')
  const msg = no('p', 'erro')
  msg.setAttribute('role', 'alert')

  const google = no('button', null, 'Entrar com Google')
  google.type = 'button'
  google.addEventListener('click', async () => {
    const { error } = await entrarComGoogle()
    if (ativo() && error) msg.textContent = mensagemAuth(error)
  })

  const email = no('a', 'btn secundario', '✉️ Entrar com e-mail')
  email.href = '#/entrar'
  const sobre = no('a', 'eu-linha', 'Sobre o Estamos de olho')
  sobre.href = '#/sobre'

  raiz.append(
    no('h1', null, 'Entre para relatar'),
    no('p', null, 'Qualquer pessoa pode ver o mapa. Para relatar ou confirmar um problema, você precisa de uma conta. Assim cada relato vem de uma pessoa de verdade.'),
    google, email, msg, sobre,
  )
  el.replaceChildren(raiz)
}

// Sem usuário: porta de entrada. Com usuário: o perfil atual (a Task 12 o substitui).
export function montar(el, params) {
  let vivo = true
  let limpar
  estadoSessao().then(({ usuario }) => {
    if (!vivo) return
    if (usuario) limpar = perfil.montar(el, {})
    else telaSemLogin(el, () => vivo)
  })
  return () => { vivo = false; if (typeof limpar === 'function') limpar() }
}
