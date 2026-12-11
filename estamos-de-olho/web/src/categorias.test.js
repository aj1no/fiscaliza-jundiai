import { describe, it, expect } from 'vitest'
import { CATEGORIAS, categoria, textoParecido, passoOnde } from './categorias.js'

describe('categorias', () => {
  it('9 ids do enum', () => {
    expect(CATEGORIAS.map((c) => c.id)).toEqual(['buraco', 'mato_alto', 'iluminacao', 'lixo_entulho', 'calcada',
      'sinalizacao', 'arvore', 'vazamento_esgoto', 'outros'])
  })
  it('rótulos e gênero', () => {
    for (const c of CATEGORIAS) { expect(c.rotulo).toBeTruthy(); expect(['m', 'f']).toContain(c.genero) }
    expect(CATEGORIAS.filter((c) => c.genero === 'f').map((c) => c.id)).toEqual(['iluminacao', 'calcada', 'arvore'])
  })
  it('categoria(id)', () => {
    expect(categoria('buraco').rotulo).toBe('Buraco na via')
    expect(categoria('nada')).toBeUndefined()
  })
  it('nome curto e com artigo exatos', () => {
    const esperado = {
      buraco: ['Buraco', 'um buraco'],
      iluminacao: ['Luz apagada', 'uma luz apagada'],
      mato_alto: ['Mato alto', 'mato alto'],
      lixo_entulho: ['Lixo / entulho', 'lixo ou entulho'],
      calcada: ['Calçada', 'uma calçada danificada'],
      sinalizacao: ['Sinalização', 'um problema de sinalização'],
      arvore: ['Árvore', 'uma árvore com risco'],
      vazamento_esgoto: ['Vazamento / esgoto', 'um vazamento ou esgoto'],
      outros: ['Outro', 'um problema'],
    }
    for (const c of CATEGORIAS) expect([c.curto, c.comArtigo]).toEqual(esperado[c.id])
  })
})

describe('textoParecido', () => {
  it('arredonda a distância', () => {
    expect(textoParecido('buraco', 19.6)).toBe('Já tem um buraco relatado a 20 m. É o mesmo?')
  })
  it('concorda com o gênero da categoria', () => {
    expect(textoParecido('iluminacao', 20)).toBe('Já tem uma luz apagada relatada a 20 m. É o mesmo?')
    expect(textoParecido('calcada', 8)).toBe('Já tem uma calçada danificada relatada a 8 m. É o mesmo?')
    expect(textoParecido('arvore', 8)).toBe('Já tem uma árvore com risco relatada a 8 m. É o mesmo?')
    expect(textoParecido('sinalizacao', 8)).toBe('Já tem um problema de sinalização relatado a 8 m. É o mesmo?')
    expect(textoParecido('lixo_entulho', 8)).toBe('Já tem lixo ou entulho relatado a 8 m. É o mesmo?')
  })
})

describe('passoOnde', () => {
  it('sem posição não segue e avisa', () => {
    expect(passoOnde({ pos: null, erroPos: new Error() }))
      .toEqual({ podeSeguir: false, aviso: 'Ative a localização para relatar ou confirmar' })
  })
  it('com posição segue', () => {
    expect(passoOnde({ pos: { lat: -23.18, lng: -46.89 }, erroPos: null })).toEqual({ podeSeguir: true, aviso: null })
  })
})
