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
  it('destruir antes do script carregar: nada é desenhado', async () => {
    const render = vi.fn(() => 'w1')
    vi.stubGlobal('window', { turnstile: { render, reset: vi.fn(), remove: vi.fn() } })
    const c = montarCaptcha({}, { VITE_TURNSTILE_SITE_KEY: 'x' })
    c.destruir()
    await expect(c.token()).rejects.toThrow('captcha_indisponivel')
    expect(render).not.toHaveBeenCalled()
  })

  it('destruir rejeita na hora quem espera o token', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { turnstile: { render: vi.fn(() => 'w1'), reset: vi.fn(), remove: vi.fn() } })
    const c = montarCaptcha({}, { VITE_TURNSTILE_SITE_KEY: 'x' })
    const r = expect(c.token()).rejects.toThrow('captcha_indisponivel')
    await vi.advanceTimersByTimeAsync(0)
    c.destruir()
    await vi.advanceTimersByTimeAsync(0)
    await r
  })

  it('erro do widget rejeita na hora, e reset permite tentar de novo', async () => {
    vi.useFakeTimers()
    let opcoes
    const reset = vi.fn()
    vi.stubGlobal('window', {
      turnstile: { render: vi.fn((_, o) => { opcoes = o; return 'w1' }), reset, remove: vi.fn() },
    })
    const c = montarCaptcha({}, { VITE_TURNSTILE_SITE_KEY: 'x' })
    const r = expect(c.token()).rejects.toThrow('captcha_indisponivel')
    await vi.advanceTimersByTimeAsync(0)
    opcoes['error-callback']()
    await vi.advanceTimersByTimeAsync(0)
    await r
    c.reset()
    expect(reset).toHaveBeenCalledWith('w1')
    const p = c.token()
    await vi.advanceTimersByTimeAsync(0)
    opcoes.callback('tok2')
    await expect(p).resolves.toBe('tok2')
  })
})
