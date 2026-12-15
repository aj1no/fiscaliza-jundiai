import { describe, it, expect } from 'vitest'
import { pessoasViram, textoLugar, blocoSituacao, textoSituacaoRelato, AVISO_VERIFICACAO } from './situacao.js'

const agora = new Date('2026-12-10T15:00:00Z')
const DIA = 86400000
const base = {
  status: 'pendente',
  dias_aberto: 0,
  relatores_ciclo: 0,
  vistos_total: 0,
  limiar_publicacao: 3,
  confirmacoes_pendentes: 0,
  limiar_resolucao: 3,
  publicado_em: null,
  resolvido_em: null,
  bairro: 'Vila Arens',
}
const caso = (over) => ({ ...base, ...over })

describe('situacao', () => {
  it('pessoasViram soma relatores e vistos, com nulos valendo 0', () => {
    expect(pessoasViram(caso({ relatores_ciclo: 2, vistos_total: 3 }))).toBe(5)
    expect(pessoasViram(caso({ relatores_ciclo: null, vistos_total: 4 }))).toBe(4)
    expect(pessoasViram(caso({ relatores_ciclo: 2, vistos_total: null }))).toBe(2)
    expect(pessoasViram(caso({ relatores_ciclo: null, vistos_total: null }))).toBe(0)
  })

  it('textoLugar usa o bairro ou Jundiaí', () => {
    expect(textoLugar({ bairro: 'Vila Arens' })).toBe('Vila Arens')
    expect(textoLugar({ bairro: null })).toBe('Jundiaí')
  })

  it('pendente', () => {
    expect(blocoSituacao(caso({ status: 'pendente', relatores_ciclo: 2, limiar_publicacao: 3 }), agora)).toEqual({
      cor: 'aguardando',
      titulo: 'Esperando mais pessoas confirmarem',
      detalhe: '2 de 3',
    })
    expect(blocoSituacao(caso({ status: 'pendente', relatores_ciclo: null, limiar_publicacao: null }), agora).detalhe).toBe('0 de 0')
  })

  it('pendente com sorteio mostra sim sorteados', () => {
    expect(blocoSituacao(caso({ status: 'pendente', sorteadas_sim: 1, limiar_sorteado: 2 }), agora)).toEqual({
      cor: 'aguardando',
      titulo: 'Esperando confirmação de quem passa pelo local',
      detalhe: '1 de 2',
    })
  })

  it('pendente com sorteio e 0 sim mostra 0 de limiar', () => {
    expect(blocoSituacao(caso({ status: 'pendente', sorteadas_sim: 0, limiar_sorteado: 2 }), agora).detalhe).toBe('0 de 2')
    expect(blocoSituacao(caso({ status: 'pendente', sorteadas_sim: null, limiar_sorteado: 2 }), agora)).toEqual({
      cor: 'aguardando',
      titulo: 'Esperando confirmação de quem passa pelo local',
      detalhe: '0 de 2',
    })
  })

  it('pendente sem sorteio (limiar_sorteado null) usa a regra antiga', () => {
    expect(blocoSituacao(caso({ status: 'pendente', sorteadas_sim: 1, limiar_sorteado: null, relatores_ciclo: 2 }), agora).titulo)
      .toBe('Esperando mais pessoas confirmarem')
  })

  it('aviso de verificação também com confirmação de resolução pendente', () => {
    const b = blocoSituacao(caso({ status: 'aberto', em_verificacao: true, confirmacoes_pendentes: 1, limiar_resolucao: 3 }), agora)
    expect(b.titulo).toBe('Alguém disse que foi consertado')
    expect(b.aviso).toBe(AVISO_VERIFICACAO)
    expect(blocoSituacao(caso({ status: 'aberto', confirmacoes_pendentes: 1, limiar_resolucao: 3 }), agora).aviso).toBeUndefined()
  })

  it('aberto em verificação traz o aviso', () => {
    expect(AVISO_VERIFICACAO).toBe('Moradores disseram que talvez não esteja mais aqui')
    expect(blocoSituacao(caso({ status: 'aberto', em_verificacao: true }), agora).aviso).toBe(AVISO_VERIFICACAO)
    expect(blocoSituacao(caso({ status: 'aberto', em_verificacao: false }), agora).aviso).toBeUndefined()
  })

  it('aberto com confirmação pendente de resolução', () => {
    expect(blocoSituacao(caso({ status: 'aberto', confirmacoes_pendentes: 2, limiar_resolucao: 3 }), agora)).toEqual({
      cor: 'aguardando',
      titulo: 'Alguém disse que foi consertado',
      detalhe: '2 de 3 confirmações',
    })
    expect(blocoSituacao(caso({ status: 'aberto', confirmacoes_pendentes: null, limiar_resolucao: null, dias_aberto: 0 }), agora).titulo).toBe('Aberto desde hoje')
  })

  it('aberto, com singular e plural', () => {
    expect(blocoSituacao(caso({ status: 'aberto', dias_aberto: 0, relatores_ciclo: 0, vistos_total: 0 }), agora)).toEqual({
      cor: 'aberto',
      titulo: 'Aberto desde hoje',
      detalhe: '0 pessoas já viram este problema',
    })
    expect(blocoSituacao(caso({ status: 'aberto', dias_aberto: 1, relatores_ciclo: 1, vistos_total: 0 }), agora)).toEqual({
      cor: 'aberto',
      titulo: 'Aberto há 1 dia',
      detalhe: '1 pessoa já viu este problema',
    })
    expect(blocoSituacao(caso({ status: 'aberto', dias_aberto: 12, relatores_ciclo: 2, vistos_total: 5 }), agora)).toEqual({
      cor: 'aberto',
      titulo: 'Aberto há 12 dias',
      detalhe: '7 pessoas já viram este problema',
    })
    expect(blocoSituacao(caso({ status: 'aberto', dias_aberto: null, relatores_ciclo: null, vistos_total: null }), agora).titulo).toBe('Aberto desde hoje')
  })

  it('resolvido com datas', () => {
    const publicado = new Date(agora.getTime() - 10 * DIA)
    // 2.5 dias depois da publicação -> ceil = 3
    const resolvido = new Date(publicado.getTime() + 2.5 * DIA)
    const data = resolvido.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
    expect(blocoSituacao(caso({ status: 'resolvido', publicado_em: publicado.toISOString(), resolvido_em: resolvido.toISOString() }), agora)).toEqual({
      cor: 'resolvido',
      titulo: '✓ Resolvido',
      detalhe: `Ficou 3 dias aberto · consertado em ${data}`,
    })
  })

  it('resolvido com 1 dia usa o singular', () => {
    const publicado = new Date(agora.getTime() - 10 * DIA)
    const resolvido = new Date(publicado.getTime() + 0.5 * DIA)
    const data = resolvido.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
    expect(blocoSituacao(caso({ status: 'resolvido', publicado_em: publicado.toISOString(), resolvido_em: resolvido.toISOString() })).detalhe).toBe(`Ficou 1 dia aberto · consertado em ${data}`)
  })

  it('resolvido no mesmo instante da publicação: pelo menos 1 dia', () => {
    const publicado = new Date(agora.getTime() - 10 * DIA)
    const data = publicado.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
    const iso = publicado.toISOString()
    expect(blocoSituacao(caso({ status: 'resolvido', publicado_em: iso, resolvido_em: iso })).detalhe).toBe(`Ficou 1 dia aberto · consertado em ${data}`)
    const antes = new Date(publicado.getTime() - 60000).toISOString()
    expect(blocoSituacao(caso({ status: 'resolvido', publicado_em: iso, resolvido_em: antes })).detalhe).toMatch(/^Ficou 1 dia aberto/)
  })

  it('resolvido sem datas mostra Consertado em vez de NaN', () => {
    const b = blocoSituacao(caso({ status: 'resolvido', publicado_em: null, resolvido_em: null }), agora)
    expect(b).toEqual({ cor: 'resolvido', titulo: '✓ Resolvido', detalhe: 'Consertado' })
    const so = blocoSituacao(caso({ status: 'resolvido', publicado_em: '2026-12-01T12:00:00Z', resolvido_em: null }), agora)
    expect(so.detalhe).toBe('Consertado')
  })

  it('expirado', () => {
    expect(blocoSituacao(caso({ status: 'expirado' }), agora)).toEqual({
      cor: 'aguardando',
      titulo: 'Expirado',
      detalhe: 'Não teve confirmações suficientes',
    })
  })
})

describe('textoSituacaoRelato', () => {
  it('mapeia cada status do banco para a situação por extenso', () => {
    expect(textoSituacaoRelato('aberto')).toBe('Aberto')
    expect(textoSituacaoRelato('pendente')).toBe('Esperando mais pessoas confirmarem')
    expect(textoSituacaoRelato('resolvido')).toBe('✓ Resolvido')
    expect(textoSituacaoRelato('expirado')).toBe('Expirado')
  })

  it('status desconhecido não mostra undefined', () => {
    expect(textoSituacaoRelato('xyz')).toBe('Aberto')
  })
})
