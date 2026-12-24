import { describe, expect, it } from 'vitest'
import { ajustarArquivo, errosDosAjustes, quantoDifere, referenciaPara, semTransicaoNosNomes } from './referencia.mjs'

const a = (de, para, extra = {}) => ({ id: 'x', motivo: 'm', arquivo: 'dash.js', de, para, ...extra })

describe('ajustes do kit: só texto declarado, no lugar exato', () => {
  it('troca o texto e aceita só o número de vezes declarado', () => {
    expect(ajustarArquivo("t='Buraco'", [a('Buraco', 'Buraco na via')])).toBe("t='Buraco na via'")
    expect(ajustarArquivo('a a', [a('a', 'b', { vezes: 2 })])).toBe('b b')
    expect(() => ajustarArquivo('a a', [a('a', 'b')])).toThrow(/x: "a" aparece 2 vezes, esperado 1/)
    expect(() => ajustarArquivo('nada', [a('a b', 'c')])).toThrow(/aparece 0 vezes/)
  })
  it('$ no texto novo é texto', () => {
    expect(ajustarArquivo('R', [a('R', "$& $1 '$'")])).toBe("$& $1 '$'")
  })
  it('recusa mudança de desenho, sem motivo ou que não muda nada', () => {
    expect(errosDosAjustes([a('<b>1</b>', '<b style="color:red">1</b>')])[0]).toMatch(/só texto/)
    expect(errosDosAjustes([a('<b class="x">1</b>', '<b class="y">1</b>')])[0]).toMatch(/só texto/)
    expect(errosDosAjustes([a('<b class="x">1</b>', '<b class="x">2</b>')])).toEqual([])
    expect(errosDosAjustes([a('1', '2', { arquivo: 'dash.css' })])[0]).toMatch(/arquivo/)
    expect(errosDosAjustes([a('1', '2', { motivo: '' })])[0]).toMatch(/motivo/)
    expect(errosDosAjustes([a('1', '1')])[0]).toMatch(/não muda/)
  })
})

describe('referência de cada tela', () => {
  const o = { ajustada: false, inverso: false, produto: '1', oficial: '1', kit: '1', kitAjustado: '1' }
  it('a imagem oficial só quando o navegador é o que a fez', () => {
    expect(referenciaPara(o)).toEqual({ alvo: 'oficial' })
    expect(referenciaPara({ ...o, produto: '2', kit: '2' })).toEqual({ alvo: 'kit' })
    expect(referenciaPara({ ...o, inverso: true })).toEqual({ alvo: 'kit' })
    expect(referenciaPara({ ...o, ajustada: true })).toEqual({ alvo: 'kit-ajustado' })
  })
  it('produto e kit de navegadores diferentes não se comparam', () => {
    expect(referenciaPara({ ...o, produto: '2' }).erro).toMatch(/navegador/)
    expect(referenciaPara({ ...o, ajustada: true, kitAjustado: null }).erro).toMatch(/kit-ajustado/)
  })
})

it('nomes do mapa sem a transição: exatamente um lugar no MapLibre', () => {
  expect(semTransicaoNosNomes('a,fadeDuration:300,b,fadeDuration:0')).toBe('a,fadeDuration:0,b,fadeDuration:0')
  expect(semTransicaoNosNomes('outro arquivo')).toBe(null)
  expect(() => semTransicaoNosNomes('fadeDuration:300 fadeDuration:300')).toThrow()
})

it('diferença entre imagens de alturas diferentes conta a sobra', () => {
  const img = (altura, v) => ({ largura: 2, altura, px: Buffer.alloc(2 * altura * 3, v) })
  expect(quantoDifere(img(2, 0), img(2, 0))).toBe(0)
  expect(quantoDifere(img(2, 0), img(3, 0))).toBe(2)
  expect(quantoDifere(img(2, 0), img(2, 1))).toBe(4)
})
