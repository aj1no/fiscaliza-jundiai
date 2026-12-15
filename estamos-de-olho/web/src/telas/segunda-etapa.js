import { no } from '../dom.js'
import { supabase } from '../supabase.js'
import { normalizarCodigo, fatorVerificado, fatoresPendentes, mensagemMfa } from '../mfa.js'

// Tela da verificação em duas etapas do admin. Se ainda não há aplicativo cadastrado,
// mostra o QR code; depois pede o código de 6 dígitos. aoConcluir() roda com a sessão em aal2.
export async function montarSegundaEtapa(raiz, { estaAtivo, aoConcluir, cliente = supabase }) {
  const msg = no('p', 'detalhe-msg erro')
  msg.setAttribute('role', 'alert')
  const erro = (t) => { msg.textContent = t }

  const { data: fatores, error } = await cliente.auth.mfa.listFactors()
  if (!estaAtivo()) return
  if (error) {
    raiz.replaceChildren(no('h1', null, 'Administração'), msg)
    return erro(mensagemMfa(error))
  }

  let fator = fatorVerificado(fatores)
  const partes = [no('h1', null, 'Verificação em duas etapas')]

  if (!fator) {
    for (const f of fatoresPendentes(fatores)) await cliente.auth.mfa.unenroll({ factorId: f.id })
    const { data, error: e2 } = await cliente.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Estamos de olho' })
    if (!estaAtivo()) return
    if (e2) {
      raiz.replaceChildren(no('h1', null, 'Administração'), msg)
      return erro(mensagemMfa(e2))
    }
    fator = data
    const qr = no('img', 'mfa-qr')
    qr.src = data.totp.qr_code
    qr.alt = 'QR code para cadastrar o aplicativo autenticador'
    qr.width = 200
    qr.height = 200
    partes.push(
      no('p', null, 'Para proteger a administração, ela pede um código do celular além da senha. '
        + 'Instale um aplicativo autenticador (por exemplo Google Authenticator ou Microsoft Authenticator) '
        + 'e leia este QR code com ele.'),
      qr,
      no('p', 'dica', 'Não consegue ler? Digite esta chave no aplicativo:'),
      no('p', 'mfa-chave', data.totp.secret),
    )
  } else {
    partes.push(no('p', null, 'Abra seu aplicativo autenticador e digite o código de 6 dígitos.'))
  }

  const form = no('form', 'mfa-form')
  form.noValidate = true
  const rotulo = no('label', null, 'Código de 6 dígitos')
  rotulo.htmlFor = 'mfa-codigo'
  const campo = no('input')
  Object.assign(campo, { id: 'mfa-codigo', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7, required: true })
  const enviar = no('button', null, 'Confirmar')
  enviar.type = 'submit'
  form.append(rotulo, campo, msg, enviar)
  partes.push(form)
  raiz.replaceChildren(...partes)
  campo.focus()

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const codigo = normalizarCodigo(campo.value)
    if (!codigo) return erro('Digite os 6 números que aparecem no aplicativo.')
    enviar.disabled = true
    erro('')
    const { error: e3 } = await cliente.auth.mfa.challengeAndVerify({ factorId: fator.id, code: codigo })
    if (!estaAtivo()) return
    enviar.disabled = false
    if (e3) { campo.value = ''; campo.focus(); return erro(mensagemMfa(e3)) }
    aoConcluir()
  })
}
