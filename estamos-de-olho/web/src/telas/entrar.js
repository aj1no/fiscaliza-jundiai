import { supabase } from '../supabase.js'
import { mensagemDe } from '../erros.js'
import { mensagemSenha } from '../senha.js'
import { montarCaptcha } from '../captcha.js'
import { emRecuperacaoDeSenha, encerrarRecuperacao, marcarOAuth } from '../sessao.js'

export function mensagemAuth(error) {
  switch (error?.code) {
    case 'invalid_credentials': return 'E-mail ou senha incorretos.'
    case 'email_not_confirmed': return mensagemDe('email_nao_confirmado')
    case 'weak_password': return mensagemSenha('')
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit': return 'Muitas tentativas. Espere um pouco e tente de novo.'
    case 'signup_disabled': return 'Novos cadastros estão desativados no momento.'
    case 'captcha_failed':
    case 'captcha_indisponivel': return mensagemDe('captcha_indisponivel')
    case 'same_password': return 'A nova senha precisa ser diferente da atual.'
    case 'reauthentication_needed':
    case 'reauthentication_not_valid': return 'Por segurança, peça um novo link em "Esqueci a senha" e troque a senha por ele.'
    default: return mensagemDe('desconhecido')
  }
}

// Login com Google: o navegador sai para o Google e volta para a origem do app.
export function entrarComGoogle() {
  marcarOAuth()
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin },
  })
}

const campoEmail = `
  <label for="email">E-mail</label>
  <input id="email" name="email" type="email" autocomplete="email" required>`
const campoSenha = (auto) => `
  <label for="senha">Senha</label>
  <input id="senha" name="senha" type="password" minlength="8" autocomplete="${auto}" required>`

export function montar(el) {
  let ativo = true
  let aba = 'entrar'
  let captcha = null
  const raiz = document.createElement('section')
  raiz.className = 'cartao-form'
  el.replaceChildren(raiz)

  const msg = (texto, tipo = 'erro') => {
    const p = raiz.querySelector('#msg')
    if (!p) return
    p.textContent = texto
    p.className = tipo
    p.setAttribute('role', tipo === 'erro' ? 'alert' : 'status')
  }

  function telaNovaSenha() {
    raiz.innerHTML = `
      <h1>Nova senha</h1>
      <form novalidate>
        <label for="senha">Nova senha</label>
        <input id="senha" type="password" minlength="8" autocomplete="new-password" required>
        <p id="msg"></p>
        <button type="submit">Salvar nova senha</button>
        <button type="button" id="cancelar" class="secundario">Cancelar</button>
      </form>`
    raiz.querySelector('#cancelar').addEventListener('click', () => {
      encerrarRecuperacao()
      window.dispatchEvent(new CustomEvent('perfil-atualizado'))
    })
    raiz.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault()
      const senha = raiz.querySelector('#senha').value
      const fraca = mensagemSenha(senha)
      if (fraca) return msg(fraca)
      const { error } = await supabase.auth.updateUser({ password: senha })
      if (!ativo) return
      if (error) return msg(mensagemAuth(error))
      encerrarRecuperacao()
      window.dispatchEvent(new CustomEvent('perfil-atualizado'))
    })
  }

  function telaPrincipal() {
    captcha?.destruir()
    const criar = aba === 'criar'
    raiz.innerHTML = `
      <h1>${criar ? 'Criar conta' : 'Entrar'}</h1>
      <button type="button" id="google" class="secundario">Entrar com Google</button>
      <p class="separador">ou use seu e-mail</p>
      <div class="abas-form" role="tablist" aria-label="Acesso à conta">
        <button type="button" role="tab" id="aba-entrar" aria-controls="campos" tabindex="${criar ? -1 : 0}" aria-selected="${!criar}" class="${criar ? 'secundario' : ''}">Entrar</button>
        <button type="button" role="tab" id="aba-criar" aria-controls="campos" tabindex="${criar ? 0 : -1}" aria-selected="${criar}" class="${criar ? '' : 'secundario'}">Criar conta</button>
      </div>
      <form id="campos" role="tabpanel" aria-labelledby="aba-${aba}" novalidate>
        ${campoEmail}
        ${campoSenha(criar ? 'new-password' : 'current-password')}
        <div id="captcha"></div>
        <p id="msg"></p>
        <button type="submit" id="enviar">${criar ? 'Criar conta' : 'Entrar'}</button>
      </form>
      ${criar ? '' : '<button type="button" id="esqueci" class="link">Esqueci a senha</button>'}`

    const cap = montarCaptcha(raiz.querySelector('#captcha'))
    captcha = cap
    // A tela foi trocada (aba, saída) depois de pedir o token: o resultado é ignorado.
    const trocada = () => !ativo || captcha !== cap

    // Token do captcha (null se desligado); em falha mostra a mensagem e devolve undefined.
    const obterToken = async () => {
      try {
        return await cap.token()
      } catch {
        if (!trocada()) msg(mensagemAuth({ code: 'captcha_indisponivel' }))
        return undefined
      }
    }

    const mudarAba = (proxima) => {
      if (aba === proxima) return
      const email = raiz.querySelector('input[type=email]')?.value
      aba = proxima
      telaPrincipal()
      if (email) raiz.querySelector('input[type=email]').value = email
      raiz.querySelector('#aba-' + aba).focus()
    }
    for (const nome of ['entrar', 'criar']) {
      raiz.querySelector('#aba-' + nome).onclick = () => mudarAba(nome)
    }
    raiz.querySelector('.abas-form').onkeydown = e => {
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return
      e.preventDefault()
      mudarAba(e.key === 'Home' ? 'entrar' : e.key === 'End' ? 'criar' : criar ? 'entrar' : 'criar')
    }

    raiz.querySelector('#google').addEventListener('click', async () => {
      const { error } = await entrarComGoogle()
      if (ativo && error) msg(mensagemAuth(error))
    })

    raiz.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault()
      const email = raiz.querySelector('#email').value.trim()
      const senha = raiz.querySelector('#senha').value
      if (!email || !senha) return msg('Informe o e-mail e a senha.')
      if (criar && mensagemSenha(senha)) return msg(mensagemSenha(senha))
      const botao = raiz.querySelector('#enviar')
      botao.disabled = true
      msg('')
      const captchaToken = await obterToken()
      if (trocada()) return
      if (captchaToken === undefined) { botao.disabled = false; cap.reset(); return }
      const comCaptcha = captchaToken ? { captchaToken } : {}
      if (criar) {
        const { error } = await supabase.auth.signUp({
          email, password: senha, options: { emailRedirectTo: location.origin, ...comCaptcha },
        })
        cap.reset()
        if (!ativo) return
        if (error) { botao.disabled = false; return msg(mensagemAuth(error)) }
        raiz.innerHTML = '<h1>Quase lá</h1><p class="ok" role="status">Enviamos um link de confirmação para seu e-mail.</p>'
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email, password: senha, ...(captchaToken ? { options: { captchaToken } } : {}),
        })
        cap.reset()
        if (!ativo) return
        if (error) { botao.disabled = false; return msg(mensagemAuth(error)) }
        window.dispatchEvent(new CustomEvent('perfil-atualizado'))
      }
    })

    const esqueci = raiz.querySelector('#esqueci')
    esqueci?.addEventListener('click', async () => {
      const email = raiz.querySelector('#email').value.trim()
      if (!email) return msg('Digite seu e-mail acima e toque em "Esqueci a senha" de novo.')
      esqueci.disabled = true
      const captchaToken = await obterToken()
      if (trocada()) return
      if (captchaToken === undefined) { esqueci.disabled = false; cap.reset(); return }
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: location.origin, ...(captchaToken ? { captchaToken } : {}),
      })
      cap.reset()
      if (!ativo) return
      esqueci.disabled = false
      if (error) return msg(mensagemAuth(error))
      msg('Se este e-mail tiver conta, enviamos um link para criar uma nova senha.', 'ok')
    })
  }

  if (emRecuperacaoDeSenha()) telaNovaSenha()
  else telaPrincipal()
  return () => { ativo = false; captcha?.destruir() }
}
