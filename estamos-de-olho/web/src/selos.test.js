import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { SELOS, ORDEM, selosDe, arteDe, mascoteDe, rotuloNivel } from './selos.js'
import { CATEGORIAS } from './categorias.js'

const publico = (rel) => new URL(`../public/${rel}`, import.meta.url)

describe('selos', () => {
  it('tem os 13 codigos, na ordem do servidor', () => {
    expect(Object.keys(SELOS).sort()).toEqual([...ORDEM].sort())
    expect(ORDEM).toEqual([
      'cacador_buracos', 'olho_no_mato', 'luz_na_rua', 'primeiro_relato', 'rua_limpa', 'passo_seguro', 'fiscal_do_bairro',
      'olho_na_agua', 'guardiao_das_arvores', 'confirmador', 'pioneiro', 'direcao_certa', 'olhar_atento',
    ])
    expect(ORDEM).toHaveLength(13)
  })
  it('cada codigo traz nome, acao, unidade, categoria, unica e bairro', () => {
    for (const c of ORDEM) {
      const s = SELOS[c]
      expect(typeof s.nome, c).toBe('string')
      expect(typeof s.acao, c).toBe('string')
      expect(s.unidade, c).toHaveLength(2)
      expect(typeof s.unica, c).toBe('boolean')
      expect(typeof s.bairro, c).toBe('boolean')
      expect(s.categoria === null || typeof s.categoria === 'string', c).toBe(true)
    }
    expect(SELOS.primeiro_relato.unica).toBe(true)
    expect(SELOS.fiscal_do_bairro.bairro).toBe(true)
    expect(SELOS.cacador_buracos.unidade).toEqual(['buraco', 'buracos'])
    expect(SELOS.confirmador.unidade).toEqual(['confirmação', 'confirmações'])
    expect(SELOS.cacador_buracos.nome).toBe('Caçador de buracos')
    expect(SELOS.direcao_certa.nome).toBe('Na direção certa')
    expect(SELOS.olho_na_agua.nome).toBe('De olho na água')
  })
  it('cada categoria de categorias.js aponta para exatamente um emblema', () => {
    for (const c of CATEGORIAS) {
      const donos = ORDEM.filter((codigo) => SELOS[codigo].categoria === c.id)
      expect(donos, c.id).toEqual([c.mascote])
    }
    expect(ORDEM.filter((c) => SELOS[c].categoria === null).sort()).toEqual(['confirmador', 'fiscal_do_bairro', 'pioneiro', 'primeiro_relato'])
  })
  it('selosDe ignora codigos desconhecidos', () => {
    const r = selosDe(['pioneiro', 'xyz'])
    expect(r).toHaveLength(1)
    expect(r[0].nome).toBe('Pioneiro')
    expect(r[0].codigo).toBe('pioneiro')
  })
  it('selosDe tolera entrada vazia e nula', () => {
    expect(selosDe([])).toEqual([])
    expect(selosDe(null)).toEqual([])
  })
  it('nao confunde codigos herdados de Object', () => {
    expect(selosDe(['constructor', 'toString'])).toEqual([])
  })
  it('arteDe', () => {
    expect(arteDe('primeiro_relato', 1)).toBe('juntos/emblemas/primeiro_relato.svg')
    expect(arteDe('primeiro_relato', 0)).toBe('juntos/emblemas/primeiro_relato.svg')
    expect(arteDe('rua_limpa', 3)).toBe('juntos/emblemas/niveis/rua_limpa-3.svg')
    expect(arteDe('luz_na_rua', 0)).toBe('juntos/emblemas/niveis/luz_na_rua-1.svg')
  })
  it('mascoteDe', () => {
    expect(mascoteDe('luz_na_rua')).toBe('juntos/emblemas/luz_na_rua.svg')
  })
  it('rotuloNivel', () => {
    expect([0, 1, 2, 3].map(rotuloNivel)).toEqual(['A conquistar', 'Nível I · Menta', 'Nível II · Prata', 'Nível III · Ouro'])
  })
  it('os 37 arquivos de arte existem em public/', () => {
    const arquivos = [arteDe('primeiro_relato', 1)]
    for (const c of ORDEM) for (const n of [1, 2, 3]) if (!SELOS[c].unica) arquivos.push(arteDe(c, n))
    expect(new Set(arquivos).size).toBe(37)
    for (const a of arquivos) expect(existsSync(publico(a)), a).toBe(true)
    for (const c of ORDEM) expect(existsSync(publico(mascoteDe(c))), c).toBe(true)
  })
})

describe('textos dos emblemas sem regra inventada (auditoria I-21, I-22)', () => {
  it('Olhar atento: só contam casos publicados em "Outro problema" (não há revisão no app)', () => {
    for (const k of ['descricao', 'acao']) {
      expect(SELOS.olhar_atento[k]).toBe('Relate problemas que não se encaixam nas demais categorias. Só contam os casos publicados em “Outro problema”.')
      expect(SELOS.olhar_atento[k]).not.toContain('revisão')
    }
  })
  it('Confirmador: a confirmação conta ao resolver e deixa de contar se o problema reabrir logo depois', () => {
    expect(SELOS.confirmador.acao).toBe('Confirme que um problema foi resolvido. A confirmação conta quando o problema é marcado como resolvido e deixa de contar se ele for reaberto logo depois.')
    expect(SELOS.confirmador.acao).not.toContain('continuam válidas')
  })
})
