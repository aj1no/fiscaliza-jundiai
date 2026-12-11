import { describe, it, expect, vi, afterEach } from 'vitest'
import { captchaAtivo, montarCaptcha } from './captcha.js'
import { mensagemDe } from './erros.js'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('captcha', () => {
  it('captchaAtivo depende da chave do site', () => {
    expect(captchaAtivo({})).toBe(false)
    expect(captchaAtivo({ VITE_TURNSTILE_SITE_KEY: 'x' })).toBe(true)
  })

  it('sem chave: token resolve null e nenhum script é inserido', async () => {
    const appendChild = vi.fn()
    vi.stubGlobal('document', { createElement: vi.fn(), head: { appendChild } })
    const c = montarCaptcha({}, {})
    await expect(c.token()).resolves.toBeNull()
    expect(appendChild).not.toHaveBeenCalled()
  })

  it('com chave e widget que nunca responde: rejeita com captcha_indisponivel em 15 s', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { turnstile: { render: vi.fn(() => 'w1'), reset: vi.fn(), remove: vi.fn() } })
    const c = montarCaptcha({}, { VITE_TURNSTILE_SITE_KEY: 'x' })
    const r = expect(c.token()).rejects.toThrow('captcha_indisponivel')
    await vi.advanceTimersByTimeAsync(15000)
    await r
  })

  it('com chave: devolve o token quando o widget responde', async () => {
    let opcoes
    vi.stubGlobal('window', {
      turnstile: { render: vi.fn((_, o) => { opcoes = o; return 'w1' }), reset: vi.fn(), remove: vi.fn() },
    })
    const c = montarCaptcha({}, { VITE_TURNSTILE_SITE_KEY: 'x' })
    const p = c.token()
    await Promise.resolve()
    await Promise.resolve()
    opcoes.callback('tok')
    await expect(p).resolves.toBe('tok')
    expect(opcoes.appearance).toBe('interaction-only')
  })

  it('mensagens de erro de captcha', () => {
    const txt = 'Não foi possível verificar que você não é um robô. Confira sua internet e tente de novo.'
    expect(mensagemDe('captcha_indisponivel')).toBe(txt)
    expect(mensagemDe('captcha_failed')).toBe(txt)
  })
})
