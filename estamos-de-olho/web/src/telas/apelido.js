import { definirApelido } from '../api.js'
import { ErroApp, mensagemDe } from '../erros.js'

export function montar(el) {
  el.innerHTML = `
    <section class="cartao-form">
      <h1>Escolha seu apelido</h1>
      <p class="aviso">Seu apelido é público: aparece no seu perfil e nos relatos que você enviar. Não use seu nome completo nem dados pessoais.</p>
      <form novalidate>
        <label for="apelido">Apelido</label>
        <input id="apelido" name="apelido" type="text" minlength="3" maxlength="20"
               autocomplete="nickname" autocapitalize="none" spellcheck="false" required
               aria-describedby="apelido-regra apelido-erro">
        <p id="apelido-regra" class="dica">3 a 20 letras, números, _ . -</p>
        <p id="apelido-erro" class="erro" role="alert"></p>
        <button type="submit">Salvar apelido</button>
      </form>
    </section>`
  const form = el.querySelector('form')
  const campo = el.querySelector('#apelido')
  const erro = el.querySelector('#apelido-erro')
  const botao = el.querySelector('button')
  let ativo = true

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    erro.textContent = ''
    botao.disabled = true
    try {
      await definirApelido(campo.value.trim())
      if (!ativo) return
      // O roteador reavalia a rota quando a sessao muda; aqui forca a reavaliacao.
      window.dispatchEvent(new CustomEvent('perfil-atualizado'))
    } catch (err) {
      if (!ativo) return
      erro.textContent = mensagemDe(err instanceof ErroApp ? err.codigo : 'desconhecido')
      botao.disabled = false
      campo.focus()
    }
  })
  campo.focus()
  return () => { ativo = false }
}
