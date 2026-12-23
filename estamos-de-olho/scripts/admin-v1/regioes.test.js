import { describe, expect, it } from 'vitest'
import { codificar, decodificar } from './png.mjs'
import { caixaDoQueFalta, comparar, desenharDiff, ladoALado } from './regioes.mjs'

const L = 100
const A = 100
function imagem(pontos = {}) {
  const px = Buffer.alloc(L * A * 3, 200)
  for (const [k, v] of Object.entries(pontos)) { const [x, y] = k.split(',').map(Number); px.fill(v, (y * L + x) * 3, (y * L + x) * 3 + 3) }
  return { largura: L, altura: A, px }
}
const livre = (x, y, w = 5, h = 5) => ({ id: 'nome', motivo: 'nome real', x, y, w, h })

describe('png', () => {
  it('codifica e decodifica sem perda', () => {
    const px = Buffer.from(Array.from({ length: 7 * 5 * 3 }, (_, i) => (i * 37) % 256))
    const volta = decodificar(codificar({ largura: 7, altura: 5, px }))
    expect([volta.largura, volta.altura]).toEqual([7, 5])
    expect(volta.px.equals(px)).toBe(true)
  })
})

describe('comparar', () => {
  it('iguais: passa com zero', () => {
    expect(comparar(imagem(), imagem())).toMatchObject({ ok: true, total: 0, fora: 0 })
  })
  it('um pixel fora das regiões, por uma unidade de cor, reprova', () => {
    const r = comparar(imagem({ '50,60': 201 }), imagem(), [])
    expect(r).toMatchObject({ ok: false, fora: 1 })
    expect(caixaDoQueFalta(r, L)).toEqual([50, 60, 51, 61])
  })
  it('a diferença dentro da região explicada passa; a vizinha não', () => {
    expect(comparar(imagem({ '11,11': 0 }), imagem(), [livre(10, 10)])).toMatchObject({ ok: true, total: 1, fora: 0 })
    expect(comparar(imagem({ '11,11': 0, '15,11': 0 }), imagem(), [livre(10, 10)])).toMatchObject({ ok: false, fora: 1 })
  })
  it('região que cobriria um painel, ou que não explica nada, reprova', () => {
    expect(comparar(imagem({ '11,11': 0 }), imagem(), [livre(0, 0, 40, 40)]).erros.join()).toContain('grande demais')
    expect(comparar(imagem(), imagem(), [livre(10, 10)]).erros.join()).toContain('sem diferença nenhuma')
  })
  it('região deslocada: tem de ser o mesmo desenho do kit em outro lugar', () => {
    const movida = { id: 'botao', motivo: 'desceu', x: 10, y: 20, w: 50, h: 5, do_kit: [10, 30] }
    // No lugar de onde saiu ficou o fundo: essa parte também precisa de explicação.
    const origem = { id: 'origem', motivo: 'saiu daqui', x: 10, y: 30, w: 5, h: 5 }
    expect(comparar(imagem({ '12,22': 0 }), imagem({ '12,32': 0 }), [movida, origem]).ok).toBe(true)
    const r = comparar(imagem({ '12,22': 0, '40,22': 0 }), imagem({ '12,32': 0 }), [movida, origem])
    expect(r).toMatchObject({ ok: false, fora: 1 })
  })
  it('curva: só na região marcada, 1/255 por canal e até 12 pixels', () => {
    const movida = { id: 'cartao', motivo: 'desceu', x: 10, y: 20, w: 50, h: 5, do_kit: [10, 30], curva: true }
    const origem = { id: 'origem', motivo: 'saiu daqui', x: 10, y: 30, w: 5, h: 5 }
    const kit = imagem({ '12,32': 0 })
    const com = (n, v) => imagem({ '12,22': 0, ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`${20 + i},22`, v])) })
    expect(comparar(com(12, 201), kit, [movida, origem])).toMatchObject({ ok: true, fora: 0, curva: 12 })
    expect(comparar(com(13, 201), kit, [movida, origem])).toMatchObject({ ok: false, fora: 1 })
    expect(comparar(com(1, 202), kit, [movida, origem])).toMatchObject({ ok: false, fora: 1 })
    expect(comparar(com(1, 201), kit, [{ ...movida, curva: undefined }, origem])).toMatchObject({ ok: false, fora: 1 })
  })
  it('oscilação do navegador: só vale a cor exata vista nos dois lados', () => {
    const p = imagem({ '50,60': 201 })
    expect(comparar([p, imagem()], [imagem()])).toMatchObject({ ok: true, total: 1, fora: 0, oscilam: 1 })
    expect(comparar([p, imagem({ '50,60': 202 })], [imagem(), imagem({ '50,60': 199 })])).toMatchObject({ ok: false, fora: 1, oscilam: 0 })
  })
  it('tamanhos diferentes reprovam sem recortar', () => {
    const menor = { largura: L, altura: A - 1, px: Buffer.alloc(L * (A - 1) * 3, 200) }
    expect(comparar(menor, imagem())).toMatchObject({ ok: false, fora: null })
  })
  it('lado a lado e diff saem no tamanho certo', () => {
    const p = imagem({ '11,11': 0 })
    const r = comparar(p, imagem(), [livre(10, 10)])
    expect(ladoALado(imagem(), p)).toMatchObject({ largura: 2 * L, altura: A })
    const d = desenharDiff(p, r, [livre(10, 10)])
    expect([...d.px.subarray((11 * L + 11) * 3, (11 * L + 11) * 3 + 3)]).toEqual([30, 90, 230])
  })
})
