// A paginação do relatório: as alturas e quebras do kit, e o que ele não tinha (tabela de bairros longa, escopo e observação longos).
import { describe, expect, it } from 'vitest'
import { FIM, TOPO, ajustarTitulo, alturaDosBairros, paginar, quebrarLinhas } from './paginas.js'

const TODAS = ['map', 'trend', 'categories', 'districts', 'compare', 'hours']
const base = { blocos: [], indicadores: true, bairros: 12, categorias: 9 }
const resumo = (r) => r.paginas.map((p) => p.map((b) => [b.tipo, b.y]))
const medir = (t) => t.length * 10 // dez por letra

describe('paginar', () => {
  it('o Panorama com 12 bairros tem as duas páginas do kit, bloco por bloco', () => {
    const r = paginar({ ...base, blocos: TODAS.slice(0, 5) })
    expect(resumo(r)).toEqual([[['map', 382], ['trend', 782]], [['categories', 120], ['districts', 428], ['compare', 809]]])
    expect(r.paginas[1][1]).toMatchObject({ de: 0, ate: 12 })
  })
  it('sem indicadores começa mais acima; com observação desce 110', () => {
    expect(resumo(paginar({ ...base, indicadores: false, blocos: ['map'] }))).toEqual([[['map', 255]]])
    expect(resumo(paginar({ ...base, linhasDaNota: 1, blocos: ['map'] }))).toEqual([[['map', 492]]])
    expect(resumo(paginar({ ...base, linhasDaNota: 4, blocos: ['map'] }))).toEqual([[['map', 492]]])
    expect(paginar({ ...base, linhasDaNota: 1 })).toMatchObject({ yNota: 382, alturaDaNota: 97 })
  })
  it('observação de mais de quatro linhas e filtros de mais de duas empurram o resto, sem cobrir nada', () => {
    const r = paginar({ ...base, linhasDaNota: 6, linhasDoEscopo: 5, blocos: ['map'] })
    expect(r).toMatchObject({ desce: 60, yNota: 442, alturaDaNota: 137 })
    expect(resumo(r)).toEqual([[['map', 592]]])
  })
  it('só com indicadores, uma página sem blocos', () => expect(resumo(paginar(base))).toEqual([[]]))
  it('o que não cabe vai inteiro para a página seguinte, também quando a primeira só tem o topo', () => {
    expect(resumo(paginar({ ...base, blocos: TODAS }))).toHaveLength(3)
    expect(resumo(paginar({ ...base, linhasDaNota: 4, linhasDoEscopo: 14, blocos: ['map'] }))).toEqual([[], [['map', TOPO]]])
  })
  it('a linha a mais dos indicadores e da comparação ocupa lugar', () => {
    expect(resumo(paginar({ ...base, notaDosIndicadores: true, blocos: ['map'] }))).toEqual([[['map', 406]]])
    expect(resumo(paginar({ ...base, notaDaComparacao: true, blocos: ['compare', 'trend'] }))).toEqual([[['compare', 382], ['trend', 649]]])
  })
  it('60 bairros continuam nas páginas seguintes: todas as linhas uma vez, na ordem, e nada passa do fim', () => {
    for (const n of [1, 12, 27, 28, 35, 36, 60, 75, 200]) {
      for (const blocos of [['districts'], ['map', 'districts', 'compare'], TODAS]) {
        const r = paginar({ ...base, bairros: n, blocos })
        const partes = r.paginas.flat().filter((b) => b.tipo === 'districts')
        expect(partes.flatMap((p) => Array.from({ length: p.ate - p.de }, (_, i) => p.de + i)), `${n}`).toEqual(Array.from({ length: n }, (_, i) => i))
        for (const p of partes) expect(p.y + alturaDosBairros(p.ate - p.de), `${n}`).toBeLessThanOrEqual(FIM)
        expect(partes.map((p) => p.continua)).toEqual(partes.map((_, i) => i > 0))
        // o que vem depois não fica por cima
        for (const pagina of r.paginas) for (let i = 1; i < pagina.length; i++) expect(pagina[i].y).toBeGreaterThan(pagina[i - 1].y)
      }
    }
  })
  it('a tabela longa não começa com um resto de menos de seis linhas', () => {
    const r = paginar({ ...base, bairros: 60, blocos: ['map', 'trend', 'districts'] }) // sobram 18 px
    expect(r.paginas[0].map((b) => b.tipo)).toEqual(['map', 'trend'])
  })
})

describe('quebrarLinhas', () => {
  it('quebra entre palavras, e no meio só da que não cabe sozinha', () => {
    expect(quebrarLinhas('Jardim Botânico e Vila', 100, medir)).toEqual(['Jardim', 'Botânico e', 'Vila'])
    expect(quebrarLinhas('abcdefghijklm no', 50, medir)).toEqual(['abcde', 'fghij', 'klm', 'no'])
  })
  it('respeita as linhas de quem escreveu e não devolve linha vazia no fim', () => {
    expect(quebrarLinhas('um\ndois\n', 100, medir)).toEqual(['um', 'dois'])
    expect(quebrarLinhas('', 100, medir)).toEqual([])
  })
  it('nada se perde: as letras são as mesmas', () => {
    const t = 'W'.repeat(97) + ' São João do Açaí, ' + 'i'.repeat(60) + ' fim'
    expect(quebrarLinhas(t, 130, medir).join('').replaceAll(' ', '')).toBe(t.replaceAll(' ', ''))
  })
})

describe('ajustarTitulo', () => {
  const porTamanho = (t, tamanho) => t.length * tamanho * 0.55
  it('o título curto fica no tamanho do kit, numa linha', () => {
    expect(ajustarTitulo('Panorama de Jundiaí', { tamanho: 51, minimo: 34, emDuas: 28, largura: 712, medir: porTamanho })).toEqual({ tamanho: 51, linhas: ['Panorama de Jundiaí'] })
  })
  it('o de 80 letras cabe em duas linhas, inteiro', () => {
    const t = 'Acompanhamento de consertos de iluminação pública na região do Jardim São Camilo'
    expect(t).toHaveLength(80)
    const r = ajustarTitulo(t, { tamanho: 51, minimo: 34, emDuas: 28, largura: 712, medir: porTamanho })
    expect(r.linhas).toHaveLength(2)
    expect(r.linhas.join(' ')).toBe(t)
    for (const l of r.linhas) expect(porTamanho(l, r.tamanho)).toBeLessThanOrEqual(712)
  })
  it('80 letras largas sem espaço também cabem', () => {
    const r = ajustarTitulo('W'.repeat(80), { tamanho: 51, minimo: 34, emDuas: 28, largura: 712, medir: (t, n) => t.length * n * 0.9 })
    expect([r.linhas.join(''), r.linhas.length]).toEqual(['W'.repeat(80), 2])
  })
})
