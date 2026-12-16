import { describe, it, expect } from 'vitest'
import { caminhoNovaFoto, urlsAssinadas } from './fotos.js'

const clienteCom = (fn) => ({ storage: { from: (b) => { expect(b).toBe('fotos'); return { createSignedUrls: fn } } } })

describe('caminhoNovaFoto', () => {
  it('não tem pasta', () => {
    expect(caminhoNovaFoto('abc')).toBe('abc.jpg')
    expect(caminhoNovaFoto('abc')).not.toContain('/')
  })
})

describe('urlsAssinadas', () => {
  it('mapeia sucessos, ignora erro e usa 600 s em uma chamada', async () => {
    const chamadas = []
    const c = clienteCom(async (paths, s) => {
      chamadas.push([paths, s])
      return { data: [
        { path: 'a.jpg', signedUrl: 'https://x/a', error: null },
        { path: 'b.jpg', signedUrl: null, error: 'Object not found' },
      ], error: null }
    })
    const m = await urlsAssinadas(c, ['a.jpg', 'b.jpg'])
    expect(chamadas).toEqual([[['a.jpg', 'b.jpg'], 600]])
    expect([...m]).toEqual([['a.jpg', 'https://x/a']])
  })
  it('Map vazio em exceção, em erro geral e sem caminhos', async () => {
    expect((await urlsAssinadas(clienteCom(async () => { throw new Error('x') }), ['a'])).size).toBe(0)
    expect((await urlsAssinadas(clienteCom(async () => ({ data: null, error: { message: 'x' } })), ['a'])).size).toBe(0)
    expect((await urlsAssinadas(clienteCom(async () => { throw new Error('nao') }), [])).size).toBe(0)
  })
})
