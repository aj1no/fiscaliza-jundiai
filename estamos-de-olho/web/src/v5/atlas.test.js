import { describe, it, expect } from 'vitest'
import { posInicial, lerLinkDeLocal, textoDistancia, chaveLugar, ponto } from './atlas.js'

const dentro = ([x, y]) => x >= -47.03 && x <= -46.785 && y >= -23.33 && y <= -23.075
const CENTRO = [-46.8858, -23.189]
const teatro = { cat: 'cultura', nome: 'Teatro Polytheama', pt: [-46.8809, -23.1924] }
const indice = [{ cat: 'praca', nome: 'Praça', pt: [-46.88, -23.19] }, teatro]

describe('chaveLugar', () => {
  it('segue o key() da v5', () => {
    expect(chaveLugar(teatro)).toBe('cultura|Teatro Polytheama|-46.8809,-23.1924')
  })
})

describe('lerLinkDeLocal', () => {
  it('acha o lugar de ?local=', () => {
    const search = '?' + new URLSearchParams({ local: chaveLugar(teatro) })
    expect(lerLinkDeLocal(search, indice, dentro)).toBe(teatro)
  })
  it('?p= dentro do recorte vira ponto marcado', () => {
    expect(lerLinkDeLocal('?p=-46.8809123,-23.1924', indice, dentro)).toEqual({
      cat: 'pin', nome: 'Ponto marcado', pt: [-46.880912, -23.1924],
    })
  })
  it('?p= fora do recorte vira null', () => {
    expect(lerLinkDeLocal('?p=-46.63,-23.55', indice, dentro)).toBeNull()
  })
  it('?p= malformado ou local desconhecido vira null', () => {
    expect(lerLinkDeLocal('?p=abc', indice, dentro)).toBeNull()
    expect(lerLinkDeLocal('?p=-46.88', indice, dentro)).toBeNull()
    expect(lerLinkDeLocal('?p=-46.88,-23.19,1', indice, dentro)).toBeNull()
    expect(lerLinkDeLocal('?local=nada', indice, dentro)).toBeNull()
    expect(lerLinkDeLocal('', indice, dentro)).toBeNull()
  })
})

describe('textoDistancia', () => {
  it('metros abaixo de 1 km e quilômetros com uma casa', () => {
    expect(textoDistancia(113.4)).toBe('113 m')
    expect(textoDistancia(1200)).toBe('1,2 km')
    expect(textoDistancia(3000)).toBe('3 km')
  })
})

describe('posInicial', () => {
  it('no celular: zoom 12,9 e deslocamento para baixo', () => {
    const p = posInicial({ largura: 390, altura: 844, mobile: true, centro: CENTRO })
    expect(p).toMatchObject({ center: CENTRO, zoom: 12.9, offset: [0, 62] })
    expect(p.pontoCentral).toEqual([195, 360])
  })
  it('no computador: zoom pela largura, até 14,22', () => {
    const estreito = posInicial({ largura: 1000, altura: 800, mobile: false, centro: CENTRO })
    expect(estreito.zoom).toBeCloseTo(Math.log2((575 * 360) / 16.6))
    expect(estreito.offset).toEqual([155, 0])
    expect(estreito.pontoCentral).toEqual([345, 400])
    expect(posInicial({ largura: 4000, altura: 800, mobile: false, centro: CENTRO }).zoom).toBe(14.22)
  })
})

describe('ponto', () => {
  it('arredonda a 6 casas', () => {
    expect(ponto([1.23456789, 2])).toEqual({ cat: 'pin', nome: 'Ponto marcado', pt: [1.234568, 2] })
  })
})
