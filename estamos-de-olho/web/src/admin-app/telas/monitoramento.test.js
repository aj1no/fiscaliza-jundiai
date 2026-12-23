import { describe, expect, it } from 'vitest'
import { descreverVariacao, motivoSemComparacao, notaDoRecorte } from './geral.js'
import { modoDaCamada, notaDoMapa, porTaxa, textoDoModo } from './mapa.js'

describe('Visão geral: cartões e nota', () => {
  it('variação com seta; subir é ruim só em aberto e em validação', () => {
    expect(descreverVariacao(30.9)).toEqual({ texto: '↗ 30,9%', piora: false })
    expect(descreverVariacao(42.6, true)).toEqual({ texto: '↗ 42,6%', piora: true })
    expect(descreverVariacao(-5)).toEqual({ texto: '↘ 5%', piora: true })
    expect(descreverVariacao(-5, true).piora).toBe(false)
    expect(descreverVariacao(0)).toEqual({ texto: '0%', piora: false })
    expect(descreverVariacao(null)).toBeNull()
    expect(descreverVariacao(undefined)).toBeNull()
  })
  it('diz por que não compara', () => {
    expect(motivoSemComparacao({ motivo_sem_comparacao: 'antes_do_inicio', inicio_dados: '2026-03-10' })).toContain('10/03/2026')
    expect(motivoSemComparacao({ motivo_sem_comparacao: 'antes_do_inicio', inicio_dados: null })).toBe('Ainda não há registros.')
    expect(motivoSemComparacao({ motivo_sem_comparacao: 'base_zero' })).toContain('não teve')
  })
  it('nota com plurais certos; expiradas só quando há; recusadas sempre', () => {
    const g = (consertos_no_periodo, expirados, comparavel = true) => ({ consertos_no_periodo, comparavel, atual: { expirados, tempo_medio: 5.1 } })
    expect(notaDoRecorte(g(721, 0))).toBe('Por data de registro. Resolvidos são ocorrências do período já concluídas. No mesmo período, 721 consertos foram concluídos. Recusadas não entram. Tempo médio até a resolução: 5,1 dias. A comparação usa a situação de hoje nos dois períodos.')
    expect(notaDoRecorte(g(1, 1, false))).toContain('1 conserto foi concluído. Inclui 1 expirada sem confirmação. Recusadas não entram.')
    expect(notaDoRecorte(g(1, 1, false))).not.toContain('comparação')
  })
})

describe('Mapa: modo, nota e taxa', () => {
  it('modo pelo endereço; valor estranho abre os pontos', () => {
    expect(['calor', 'bairros', undefined, 'x'].map(modoDaCamada)).toEqual(['heat', 'areas', 'points', 'points'])
  })
  it('expiradas entram na nota só quando existem', () => {
    expect(notaDoMapa({ expirado: 2 })).toContain('Inclui 2 expiradas sem confirmação.')
    expect(notaDoMapa({})).not.toContain('expirada')
    expect(notaDoMapa({})).toContain('Recusadas não entram.')
  })
  it('conta os contornos reais e aponta a lista dos que não têm', () => {
    const t = (semContorno, taxa) => textoDoModo({ modo: 'areas', taxa, contagemBairros: { bairros: 447, comContorno: 1, semContorno } })
    expect(t([{}], false)).toContain('1 bairro tem contorno no cadastro, de 447. Os demais com ocorrências estão em “Sem contorno no mapa”.')
    expect(t([], true)).toContain('Os demais não têm ocorrências neste recorte. Taxa =')
  })
  it('ordena pela taxa e, no empate, pelo total', () => {
    const l = [{ id: 1, total: 10, resolvidos: 5 }, { id: 2, total: 20, resolvidos: 10 }, { id: 3, total: 1, resolvidos: 1 }]
    expect(porTaxa(l).map((x) => x.id)).toEqual([3, 2, 1])
    expect(l[0].id).toBe(1)
  })
})
