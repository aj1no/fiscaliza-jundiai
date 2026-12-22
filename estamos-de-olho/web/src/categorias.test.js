import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { CATEGORIAS, categoria, textoParecido, passoOnde, srcMascote } from './categorias.js'
import { desenhosPublicos } from '../vite.config.js'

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
      lixo_entulho: ['Lixo ou entulho', 'lixo ou entulho'],
      calcada: ['Calçada', 'uma calçada danificada'],
      sinalizacao: ['Sinalização', 'um problema de sinalização'],
      arvore: ['Árvore', 'uma árvore com risco'],
      vazamento_esgoto: ['Vazamento ou esgoto', 'um vazamento ou esgoto'],
      outros: ['Outro', 'um problema'],
    }
    for (const c of CATEGORIAS) expect([c.curto, c.comArtigo]).toEqual(esperado[c.id])
  })
  it('nome curto sem barra (a escolha do problema usa "ou")', () => {
    for (const c of CATEGORIAS) expect(c.curto).not.toContain('/')
  })
})

describe('mascotes das categorias', () => {
  const esperado = {
    buraco: 'cacador_buracos', mato_alto: 'olho_no_mato', iluminacao: 'luz_na_rua', lixo_entulho: 'rua_limpa',
    calcada: 'passo_seguro', sinalizacao: 'direcao_certa', arvore: 'guardiao_das_arvores',
    vazamento_esgoto: 'olho_na_agua', outros: 'olhar_atento',
  }
  it('um emblema por categoria, o da coleção do dono', () => {
    for (const c of CATEGORIAS) expect(c.mascote).toBe(esperado[c.id])
  })
  it('endereço relativo à base e arquivo presente em public/juntos/emblemas', () => {
    expect(srcMascote(categoria('buraco'), '/')).toBe('/juntos/emblemas/cacador_buracos.svg')
    expect(srcMascote(categoria('buraco'), '/app/')).toBe('/app/juntos/emblemas/cacador_buracos.svg')
    for (const c of CATEGORIAS) expect(existsSync(new URL(`../public/juntos/emblemas/${c.mascote}.svg`, import.meta.url))).toBe(true)
  })
  it('os mascotes entram na lista que o service worker guarda na instalação', () => {
    const lista = desenhosPublicos()
    for (const c of CATEGORIAS) expect(lista).toContain(`juntos/emblemas/${c.mascote}.svg`)
    expect(lista.some((f) => f.startsWith('juntos/pinos/'))).toBe(true)
  })
})

describe('textoParecido', () => {
  it('arredonda a distância', () => {
    expect(textoParecido('buraco', 19.6)).toBe('Já tem um buraco relatado a 20 m. É o mesmo?')
    expect(textoParecido('buraco', 1234.4)).toBe('Já tem um buraco relatado a 1.234 m. É o mesmo?')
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
