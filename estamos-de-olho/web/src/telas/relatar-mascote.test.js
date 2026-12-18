// Mascote da escolha do problema num DOM mínimo de mentira (o ambiente dos testes é node).
import { describe, it, expect, vi } from 'vitest'

vi.mock('../supabase.js', () => ({ supabase: {} }))
vi.mock('leaflet', () => ({ default: {} }))
vi.mock('../dom.js', () => ({
  no: (tag, classe) => {
    const ouvintes = {}
    return {
      localName: tag,
      className: classe ?? '',
      trocadoPor: null,
      addEventListener(tipo, fn, opcoes) { ouvintes[tipo] = { fn, once: !!opcoes?.once } },
      disparar(tipo) { const o = ouvintes[tipo]; if (!o) return; if (o.once) delete ouvintes[tipo]; o.fn() },
      replaceWith(n) { this.trocadoPor = n },
    }
  },
}))

const { mascoteCategoria } = await import('./relatar.js')
const { categoria } = await import('../categorias.js')

describe('mascoteCategoria', () => {
  it('imagem 72×72, alt vazio, desenho do emblema da categoria', () => {
    const img = mascoteCategoria(categoria('lixo_entulho'), () => null)
    expect(img.className).toBe('mascote-categoria')
    expect([img.width, img.height, img.alt]).toEqual([72, 72, ''])
    expect(img.src.endsWith('juntos/emblemas/rua_limpa.svg')).toBe(true)
  })

  it('se o desenho falha, troca pelo ícone uma vez só', () => {
    const icone = { localName: 'svg' }
    const reserva = vi.fn(() => icone)
    const img = mascoteCategoria(categoria('buraco'), reserva)
    expect(img.trocadoPor).toBeNull()
    img.disparar('error')
    expect(img.trocadoPor).toBe(icone)
    img.disparar('error')
    expect(reserva).toHaveBeenCalledTimes(1)
  })
})
