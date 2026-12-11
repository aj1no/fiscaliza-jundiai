const URL_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
const PRAZO_MS = 15000

export function captchaAtivo(env = import.meta.env) {
  return !!env?.VITE_TURNSTILE_SITE_KEY
}

let scriptPronto = null
function carregarScript() {
  if (window.turnstile) return Promise.resolve()
  if (!scriptPronto) {
    scriptPronto = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = URL_SCRIPT
      s.async = true
      s.onload = () => (window.turnstile ? resolve() : reject(new Error('captcha_indisponivel')))
      s.onerror = () => reject(new Error('captcha_indisponivel'))
      document.head.appendChild(s)
    })
    scriptPronto.catch(() => { scriptPronto = null })
  }
  return scriptPronto
}

export function montarCaptcha(container, env = import.meta.env) {
  if (!captchaAtivo(env)) {
    return { token: async () => null, reset() {}, destruir() {} }
  }
  let tokenAtual = null
  let idWidget = null
  let falhou = false
  let destruido = false
  let esperando = []

  const avisar = () => {
    const lista = esperando
    esperando = []
    lista.forEach((f) => f())
  }

  const pronto = carregarScript().then(() => {
    // destruir() antes do script carregar: nada é desenhado
    if (destruido) return
    idWidget = window.turnstile.render(container, {
      sitekey: env.VITE_TURNSTILE_SITE_KEY,
      appearance: 'interaction-only',
      callback: (t) => { tokenAtual = t; avisar() },
      'expired-callback': () => { tokenAtual = null },
      // erro do widget: falha já, sem esperar o prazo; reset() tenta de novo
      'error-callback': () => { tokenAtual = null; falhou = true; avisar() },
    })
  }).catch(() => { falhou = true; avisar() })

  return {
    token() {
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('captcha_indisponivel')), PRAZO_MS)
        const checar = () => {
          if (falhou || destruido) { clearTimeout(t); return reject(new Error('captcha_indisponivel')) }
          if (tokenAtual) { clearTimeout(t); return resolve(tokenAtual) }
          esperando.push(checar)
        }
        pronto.then(checar)
      })
    },
    reset() {
      tokenAtual = null
      if (idWidget !== null) {
        falhou = false
        window.turnstile?.reset(idWidget)
      }
    },
    destruir() {
      destruido = true
      tokenAtual = null
      if (idWidget !== null) window.turnstile?.remove?.(idWidget)
      idWidget = null
      avisar()
    },
  }
}
