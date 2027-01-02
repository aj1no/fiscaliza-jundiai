import { afterEach, describe, expect, it, vi } from 'vitest'
import { criarDocumentoFalso } from '../teste/dom-falso.js'
import { desenharGrafico, SERIES, alternarSerie, curva, indicesDosRotulos, linhasDaTabela, medidas, mostradas, rotuloDaCaixa, tetoDaEscala } from './graficos.js'

const cx = (de, ate, recebidos, resolvidos, anterior, parcial = false) => ({ de, ate, recebidos, resolvidos, anterior, parcial })

describe('séries', () => {
  it('a última ligada não desliga', () => {
    expect(alternarSerie([true, true, false], 0)).toEqual([false, true, false])
    expect(alternarSerie([false, true, false], 1)).toEqual([false, true, false])
    expect(alternarSerie([true, true, false], 2)).toEqual([true, true, true])
  })
  it('sem período anterior (null do servidor), a série não aparece nem vira zero', () => {
    const caixas = [cx('2026-12-01', '2026-12-01', 3, 1, null)]
    expect(mostradas([true, true, true], caixas)).toEqual([true, true, false])
    // ligada só ela: as outras voltam, para o gráfico não ficar vazio
    expect(mostradas([false, false, true], caixas)).toEqual([true, true, false])
    expect(mostradas([true, false, true], [cx('2026-12-01', '2026-12-01', 3, 1, 0)])).toEqual([true, false, true])
    expect(SERIES.map((s) => s.rotulo)).toEqual(['Recebidos', 'Resolvidos', 'Período anterior'])
  })
})

describe('escala', () => {
  it('teto múltiplo de 4, só das séries à mostra, e nunca zero', () => {
    const c = [cx('a', 'a', 70, 2, 90)]
    expect(tetoDaEscala(c, [true, true, false])).toBe(72)
    expect(tetoDaEscala(c, [true, true, true])).toBe(92)
    expect(tetoDaEscala([cx('a', 'a', 0, 0, 0)], [true, true, false])).toBe(4)
  })
  it('posições: a primeira caixa à esquerda, a última à direita, zero na base', () => {
    const m = medidas({ largura: 648, altura: 220, n: 3, teto: 4 })
    expect([m.x(0), m.x(1), m.x(2)]).toEqual([32, 332, 632])
    expect(m.y(0)).toBe(192)
    expect(m.y(4)).toBe(8)
    expect(m.indice(500)).toBe(2)
    expect(m.indice(-50)).toBe(0)
  })
  it('curva: começa em M e tem um trecho por intervalo', () => {
    const m = medidas({ largura: 648, altura: 220, n: 3, teto: 4 })
    expect(curva([0, 4, 0], m)).toBe('M32 192C182 192 182 8 332 8C482 8 482 192 632 192')
  })
  it('rótulos do eixo cabem na largura e incluem as pontas', () => {
    const i = indicesDosRotulos(30, 573)
    expect(i[0]).toBe(0)
    expect(i.at(-1)).toBe(29)
    expect(i.length).toBeLessThanOrEqual(8)
    expect(indicesDosRotulos(1, 573)).toEqual([0])
  })
})

describe('caixa parcial (o servidor deixa a mais antiga incompleta)', () => {
  const parcial = cx('2026-11-23', '2026-11-24', 5, 2, 1, true)
  it('o rótulo diz quantos dias ela tem', () => {
    expect(rotuloDaCaixa(parcial, 7)).toEqual({ datas: '23 nov – 24 nov', parcial: 'Intervalo parcial: 2 de 7 dias' })
    expect(rotuloDaCaixa(cx('2026-12-22', '2026-12-22', 1, 1, 1), 1)).toEqual({ datas: '22 dez', parcial: '' })
  })
  it('a tabela equivalente traz todas as caixas, com a marca e só as séries à mostra', () => {
    const t = linhasDaTabela([parcial, cx('2026-11-25', '2026-12-01', 1300, 0, 0)], [true, true, false], 7)
    expect(t.cabecalho).toEqual(['Período', 'Recebidos', 'Resolvidos'])
    expect(t.linhas).toEqual([
      ['23/11/2026 a 24/11/2026 (Intervalo parcial: 2 de 7 dias)', '5', '2'],
      ['25/11/2026 a 01/12/2026', '1.300', '0'],
    ])
  })
})

describe('a caixa parcial é dita à vista, sem depender da dica nem da tabela', () => {
  afterEach(() => vi.unstubAllGlobals())
  const desenhar = (caixas, passo = 7) => {
    vi.stubGlobal('document', criarDocumentoFalso())
    const alvo = Object.assign(document.createElement('div'), { clientWidth: 648, clientHeight: 220 })
    const nota = document.createElement('p')
    desenharGrafico(alvo, { caixas, ligadas: [true, true, false], passo, aoEscolher() {}, nota })
    return { alvo, nota }
  }
  const parcial = cx('2026-11-23', '2026-11-24', 5, 2, 1, true)
  const inteira = cx('2026-11-25', '2026-12-01', 9, 1, 1)
  it('caixa única', () => {
    const { alvo, nota } = desenhar([parcial])
    expect(alvo.querySelectorAll('.single')).toHaveLength(1)
    expect(nota).toMatchObject({ hidden: false, textContent: '23 nov – 24 nov · Intervalo parcial: 2 de 7 dias' })
  })
  it('várias caixas, a primeira parcial', () => {
    const { alvo, nota } = desenhar([parcial, inteira])
    expect(alvo.querySelectorAll('svg')).toHaveLength(1)
    expect(nota).toMatchObject({ hidden: false, textContent: '23 nov – 24 nov · Intervalo parcial: 2 de 7 dias' })
  })
  it('nenhuma parcial: sem a linha', () => {
    expect(desenhar([inteira]).nota.hidden).toBe(true)
    expect(desenhar([inteira, inteira]).nota.hidden).toBe(true)
  })
})
