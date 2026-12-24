import { describe, expect, it } from 'vitest'
import { mesmoMapa, regioesDe } from './capturar.mjs'

const imagem = (cor) => {
  const px = Buffer.alloc(20 * 20 * 3)
  for (let i = 0; i < px.length; i++) px[i] = cor(Math.floor(i / 3) % 20, Math.floor(i / 60))
  return { largura: 20, altura: 20, px }
}
const mapa = (desvio = 0) => imagem((x, y) => ((x + y) % 4 < 2 ? 100 : 200) + desvio)

describe('capturar', () => {
  it('no lugar inteiro, o mapa da captura tem de ser o da janela', () => {
    const caixa = { x: 2, y: 2, width: 10, height: 10 }
    expect(mesmoMapa(mapa(), mapa(1), caixa)).toBe(true)
    expect(mesmoMapa(mapa(), mapa(2), caixa)).toBe(false)
    expect(mesmoMapa(mapa(), imagem(() => 150), caixa)).toBe(false)
  })
  it('na posição fracionária, aceita a reamostragem e reprova o mapa em branco', () => {
    const caixa = { x: 2.2, y: 2.2, width: 10, height: 10 }
    expect(mesmoMapa(mapa(), mapa(10), caixa)).toBe(true)
    expect(mesmoMapa(mapa(), imagem(() => 150), caixa)).toBe(false)
    expect(mesmoMapa(mapa(), imagem(() => 255), caixa)).toBe(false)
  })
  it('tela com ajustes não leva as regiões comuns', () => {
    const e = { todas: [{ id: 'a' }], ajustes: { telas: { t1: ['g'] }, grupos: { g: [] } }, telas: { t1: [{ id: 'b' }], t2: [{ id: 'c' }] } }
    expect(regioesDe(e, 't1').map((r) => r.id)).toEqual(['b'])
    expect(regioesDe(e, 't2').map((r) => r.id)).toEqual(['a', 'c'])
  })
})
