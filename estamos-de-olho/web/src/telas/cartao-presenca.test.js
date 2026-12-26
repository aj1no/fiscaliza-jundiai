import { describe, it, expect, vi } from 'vitest'

vi.mock('../supabase.js', () => ({ supabase: {} }))

const { confirmarPresente } = await import('./cartao.js')
const { textoDoErro } = await import('../presenca.js')

const LIMITES = { raioM: 150, precisaoMaxM: 100, idadeMaxMs: 30000 }
const AGORA = 1_000_000
const leitura = (precisao) => ({ lat: -23.1857, lng: -46.8978, precisao, instante: AGORA })

// Cartão e detalhe confirmam por confirmarPresente; executar() mostra textoDoErro(err).
describe('confirmar a resolução com a presença conferida', () => {
  it('precisão 150: confirmarResolucao nunca é chamada e a mensagem aparece', async () => {
    const confirmar = vi.fn()
    let erro = null
    try {
      await confirmarPresente('p1', async () => leitura(150), LIMITES, confirmar, () => AGORA)
    } catch (e) {
      erro = e
    }
    expect(confirmar).not.toHaveBeenCalled()
    expect(textoDoErro(erro)).toBe('GPS impreciso. Margem de erro de 150 m. Aguarde até cair para 100 m ou menos.')
  })

  it('leitura vencida também não chega ao servidor', async () => {
    const confirmar = vi.fn()
    await expect(confirmarPresente('p1', async () => ({ ...leitura(12), instante: AGORA - 30001 }), LIMITES, confirmar, () => AGORA))
      .rejects.toBeTruthy()
    expect(confirmar).not.toHaveBeenCalled()
  })

  it('precisão 12: confirma com a precisão da leitura', async () => {
    const confirmar = vi.fn(async () => 'aberto')
    await confirmarPresente('p1', async () => leitura(12), LIMITES, confirmar, () => AGORA)
    expect(confirmar).toHaveBeenCalledWith('p1', -23.1857, -46.8978, 12)
  })
})
