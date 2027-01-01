// A folha: o que é escrito e onde, com um canvas que só anota.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LARGURA, comporPaginas, desenharFolha } from './desenho.js'
import { SECOES, configInicial, montarModelo } from './modelo.js'
import { medidas, respostaDe } from '../../teste/massa-relatorio.js'

const TODAS = SECOES.map(([k]) => k)
let escritos
beforeEach(() => {
  escritos = []
  vi.stubGlobal('document', { createElement: () => {
    const c = new Proxy({ measureText: (t) => ({ width: t.length * 7 }), fillText: (v, x, y, max) => escritos.push({ v, x, y, max, lado: c.textAlign }) }, { get: (o, k) => o[k] ?? (() => {}) })
    return { getContext: () => c }
  } })
})
afterEach(() => vi.unstubAllGlobals())

function folhas({ cfg = {}, resposta = {}, mapa = { imagem: {}, maior: 20, fora: '', credito: 'Bairros: X' } } = {}) {
  const m = montarModelo({ cfg: { ...configInicial({}, '2026-12-22'), secoes: TODAS, ...cfg }, resposta: respostaDe({ secoes: TODAS, ...resposta }), nomes: new Map(), podeMapa: true })
  const k = comporPaginas(m)
  k.paginas.forEach((_, i) => desenharFolha(m, k, i, { mapa }))
  return { k, textos: escritos.map((e) => e.v) }
}

describe('desenharFolha', () => {
  it('toda folha diz o período, quando foi gerada, que recusadas não entram e o número dela', () => {
    const { k, textos } = folhas()
    const n = k.paginas.length
    expect(n).toBeGreaterThan(1)
    expect(textos.filter((t) => t.includes('23/11/2026 a 22/12/2026'))).toHaveLength(n)
    expect(textos.filter((t) => t.includes('Gerado em 22/12/2026 às 15:30   ·   Recusadas não entram'))).toHaveLength(n)
    expect(textos.filter((t) => /^\d  \/  \d$/.test(t))).toEqual(Array.from({ length: n }, (_, i) => `${i + 1}  /  ${n}`))
  })
  it('nada do protótipo sobra, e nada sai da folha', () => {
    const { textos } = folhas()
    expect(textos.join(' ')).not.toMatch(/simulad|relatos|undefined|NaN|null/i)
    for (const e of escritos) { expect(e.x).toBeGreaterThanOrEqual(42); expect(e.x).toBeLessThanOrEqual(LARGURA - 44); expect(e.y).toBeLessThanOrEqual(1103) }
  })
  it('o recorte tem os três espaços do kit de cada lado do ponto', () => {
    const { textos } = folhas()
    expect(textos.map((t) => t.replaceAll('\u00a0', ' '))).toContain('Todos os bairros   ·   Todas as categorias   ·   Todas as situações')
  })
  it('sem comparação diz isso e nenhum 0%', () => {
    const { textos } = folhas({ cfg: { secoes: ['compare'] }, resposta: { anterior: medidas(0), comparavel: false, motivo_sem_comparacao: 'base_zero' } })
    expect(textos).toContain('Sem comparação. Nenhuma ocorrência no período anterior.')
    expect(textos.join(' ')).not.toContain('0%')
  })
  it('sem taxa nem tempo, travessão; taxa zero é 0%', () => {
    expect(folhas({ cfg: { secoes: ['overview'] }, resposta: { atual: medidas(2, { resolvidos: 0, taxa: 0, media_dias: null }) } }).textos).toEqual(expect.arrayContaining(['0%', '—']))
  })
  it('com expiradas a tabela ganha a coluna; sem elas, fica como a do kit', () => {
    expect(folhas({ cfg: { secoes: ['districts'] } }).textos).not.toContain('Expiradas')
    expect(folhas({ cfg: { secoes: ['districts'] }, resposta: { atual: medidas(30, { expirados: 2 }) } }).textos).toContain('Expiradas')
  })
  it('toda folha diz as expiradas, com qualquer combinação de seções; sem elas, nada', () => {
    for (const secoes of [...TODAS.map((k) => [k]), TODAS]) {
      escritos = []
      const { k, textos } = folhas({ cfg: { secoes }, resposta: { atual: medidas(30, { expirados: 2 }) } })
      const ditas = escritos.filter((e) => e.v === 'Recebidas inclui 2 expiradas sem confirmação.')
      expect(ditas, secoes.join()).toHaveLength(k.paginas.length)
      expect(ditas.filter((e) => e.y < 1103), 'com os indicadores, embaixo deles').toHaveLength(secoes.includes('overview') ? 1 : 0)
      escritos = []
      expect(folhas({ cfg: { secoes } }).textos.join(' '), secoes.join()).not.toContain('expirada')
      expect(textos.length).toBeGreaterThan(0)
    }
  })
  it('o que ficou fora do mapa não passa por cima do crédito', () => {
    const fora = '502 ocorrências sem bairro ou de bairro sem contorno ficaram fora do mapa.'
    const credito = 'Bairros: GeoJundiaí e © OpenStreetMap (ODbL)'
    folhas({ cfg: { secoes: ['map'] }, mapa: { imagem: {}, maior: 9, fora, credito } })
    const [a, b] = [fora, credito].map((v) => escritos.find((e) => e.v === v))
    expect(a.x + Math.min(a.max, fora.length * 7)).toBeLessThan(b.x - credito.length * 7)
  })
  it('a observação de muitas linhas curtas vira texto corrido, inteira, e cabe na folha', () => {
    const palavras = Array.from({ length: 40 }, (_, i) => `l${i}`)
    const { k, textos } = folhas({ cfg: { nota: palavras.join('\n'), secoes: ['overview'] } })
    expect(k.yNota + k.alturaDaNota).toBeLessThan(1060)
    expect(k.nota.join(' ').split(' ')).toEqual(palavras)
    expect(textos).toEqual(expect.arrayContaining(k.nota))
    const poucas = folhas({ cfg: { nota: 'um\ndois\ntrês', secoes: ['overview'] } })
    expect(poucas.k.nota).toEqual(['um', 'dois', 'três'])
  })
  it('o mapa diz o que ficou fora dele; sem bairro desenhado, não há escala', () => {
    const t = folhas({ cfg: { secoes: ['map'] }, mapa: { imagem: {}, maior: 0, fora: '3 ocorrências sem bairro ficaram fora do mapa.', credito: '' } }).textos
    expect(t).toContain('3 ocorrências sem bairro ficaram fora do mapa.')
    expect(t).not.toContain('Menos')
    expect(folhas({ cfg: { secoes: ['map'] }, mapa: null }).textos).toContain('Preparando mapa…')
    escritos = []
    expect(folhas({ cfg: { secoes: ['map'] }, mapa: { falhou: true } }).textos).toContain('Mapa indisponível.')
    expect(escritos.map((e) => e.v)).not.toContain('Preparando mapa…')
  })
  it('60 bairros: cada um aparece uma vez', () => {
    const por_bairro = Array.from({ length: 60 }, (_, i) => ({ bairro_id: i + 1, nome: `Bairro ${i + 1}`, atual: medidas(1) }))
    const { textos } = folhas({ cfg: { secoes: TODAS }, resposta: { por_bairro } })
    for (const b of por_bairro) expect(textos.filter((t) => t === b.nome)).toHaveLength(1)
    expect(textos).toContain('Análise por bairro (continuação)')
  })
})
