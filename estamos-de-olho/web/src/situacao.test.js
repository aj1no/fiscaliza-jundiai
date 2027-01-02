import { describe, it, expect } from 'vitest'
import { regraDePublicacao, contagemAberto, textoLugar, blocoSituacao, textoDias, textoSituacaoRelato, AVISO_VERIFICACAO } from './situacao.js'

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
  it('textoLugar usa o bairro ou Jundiaí', () => {
    expect(textoLugar({ bairro: 'Vila Arens' })).toBe('Vila Arens')
    expect(textoLugar({ bairro: null })).toBe('Jundiaí')
  })

  it('pendente', () => {
    expect(blocoSituacao(caso({ status: 'pendente', relatores_ciclo: 2, limiar_publicacao: 3 }), agora)).toEqual({
      cor: 'aguardando',
      titulo: 'Esperando mais pessoas relatarem',
      detalhe: '2 de 3 relatos',
    })
    expect(blocoSituacao(caso({ status: 'pendente', relatores_ciclo: null, limiar_publicacao: null }), agora).detalhe).toBe('Esperando confirmação')
  })

  it('pendente com sorteio mostra sim sorteados', () => {
    expect(blocoSituacao(caso({ status: 'pendente', sorteadas_sim: 1, limiar_sorteado: 2 }), agora)).toEqual({
      cor: 'aguardando',
      titulo: 'Esperando confirmação de quem passa pelo local',
      detalhe: '1 de 2 confirmações',
    })
  })

  it('pendente com sorteio e 0 sim mostra 0 de limiar', () => {
    expect(blocoSituacao(caso({ status: 'pendente', sorteadas_sim: 0, limiar_sorteado: 2 }), agora).detalhe).toBe('0 de 2 confirmações')
    expect(blocoSituacao(caso({ status: 'pendente', sorteadas_sim: null, limiar_sorteado: 2 }), agora)).toEqual({
      cor: 'aguardando',
      titulo: 'Esperando confirmação de quem passa pelo local',
      detalhe: '0 de 2 confirmações',
    })
  })

  it('pendente sem sorteio (limiar_sorteado null) usa a regra antiga', () => {
    expect(blocoSituacao(caso({ status: 'pendente', sorteadas_sim: 1, limiar_sorteado: null, relatores_ciclo: 2 }), agora).titulo)
      .toBe('Esperando confirmação')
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
    expect(blocoSituacao(caso({ status: 'aberto', confirmacoes_pendentes: null, limiar_resolucao: null, dias_aberto: 0 }), agora).titulo).toBe('Menos de 1 dia sem conserto')
  })

  it('aberto, com singular e plural', () => {
    expect(blocoSituacao(caso({ status: 'aberto', dias_aberto: 0, relatores_ciclo: 0, vistos_total: 0 }), agora)).toEqual({
      cor: 'aberto',
      titulo: 'Menos de 1 dia sem conserto',
      detalhe: '0 relatos',
    })
    expect(blocoSituacao(caso({ status: 'aberto', dias_aberto: 1, relatores_ciclo: 1, vistos_total: 0 }), agora)).toEqual({
      cor: 'aberto',
      titulo: '1 dia sem conserto',
      detalhe: '1 relato',
    })
    expect(blocoSituacao(caso({ status: 'aberto', dias_aberto: 12, relatores_ciclo: 2, vistos_total: 5 }), agora)).toEqual({
      cor: 'aberto',
      titulo: '12 dias sem conserto',
      detalhe: '2 relatos',
    })
    expect(blocoSituacao(caso({ status: 'aberto', dias_aberto: null, relatores_ciclo: null, vistos_total: null }), agora).titulo).toBe('Menos de 1 dia sem conserto')
  })

  it('resolvido com datas, servidor antigo: arredonda para baixo', () => {
    const publicado = new Date(agora.getTime() - 10 * DIA)
    const resolvido = new Date(publicado.getTime() + 3.9 * DIA)
    const data = resolvido.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
    expect(blocoSituacao(caso({ status: 'resolvido', dias_aberto: null, publicado_em: publicado.toISOString(), resolvido_em: resolvido.toISOString() }), agora)).toEqual({
      cor: 'resolvido',
      titulo: '✓ Resolvido',
      detalhe: `Ficou 3 dias sem conserto, desde o primeiro relato · consertado em ${data}`,
    })
  })

  it('resolvido com 1 ciclo e menos de 24 h: menos de 1 dia', () => {
    const publicado = new Date(agora.getTime() - 10 * DIA)
    const resolvido = new Date(publicado.getTime() + 0.5 * DIA)
    const data = resolvido.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
    const d = caso({ status: 'resolvido', ciclo_atual: 1, dias_aberto: 0, publicado_em: publicado.toISOString(), resolvido_em: resolvido.toISOString() })
    expect(blocoSituacao(d).detalhe).toBe(`Ficou menos de 1 dia sem conserto, desde o primeiro relato · consertado em ${data}`)
  })

  it('resolvido com 1 dia usa o singular', () => {
    const publicado = new Date(agora.getTime() - 10 * DIA)
    const resolvido = new Date(publicado.getTime() + 1.5 * DIA)
    const data = resolvido.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
    const d = caso({ status: 'resolvido', ciclo_atual: 1, dias_aberto: 1, publicado_em: publicado.toISOString(), resolvido_em: resolvido.toISOString() })
    expect(blocoSituacao(d).detalhe).toBe(`Ficou 1 dia sem conserto, desde o primeiro relato · consertado em ${data}`)
  })

  it('resolvido com vários ciclos separa o último ciclo do total', () => {
    const publicado = new Date(agora.getTime() - 30 * DIA)
    const resolvido = new Date(agora.getTime() - 1 * DIA)
    const inicio = new Date(resolvido.getTime() - 3 * DIA)
    const data = resolvido.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
    const d = caso({
      status: 'resolvido', ciclo_atual: 2, dias_aberto: 10, ciclo_inicio: inicio.toISOString(),
      publicado_em: publicado.toISOString(), resolvido_em: resolvido.toISOString(),
    })
    expect(blocoSituacao(d).detalhe).toBe(`Último ciclo: 3 dias · 10 dias sem conserto ao todo · consertado em ${data}`)
  })

  it('textoDias arredonda para baixo', () => {
    expect(textoDias(0)).toBe('menos de 1 dia')
    expect(textoDias(1)).toBe('1 dia')
    expect(textoDias(3.9)).toBe('3 dias')
  })

  it('resolvido no mesmo instante da publicação: menos de 1 dia', () => {
    const publicado = new Date(agora.getTime() - 10 * DIA)
    const data = publicado.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
    const iso = publicado.toISOString()
    expect(blocoSituacao(caso({ status: 'resolvido', publicado_em: iso, resolvido_em: iso })).detalhe).toBe(`Ficou menos de 1 dia sem conserto, desde o primeiro relato · consertado em ${data}`)
    const antes = new Date(publicado.getTime() - 60000).toISOString()
    expect(blocoSituacao(caso({ status: 'resolvido', publicado_em: iso, resolvido_em: antes })).detalhe).toMatch(/^Ficou menos de 1 dia sem conserto, desde o primeiro relato/)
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
      detalhe: '',
    })
  })
})

describe('textoSituacaoRelato', () => {
  it('mapeia cada status do banco para a situação por extenso', () => {
    expect(textoSituacaoRelato('aberto')).toBe('Aberto')
    expect(textoSituacaoRelato('pendente')).toBe('Esperando confirmação')
    expect(textoSituacaoRelato('resolvido')).toBe('✓ Resolvido')
    expect(textoSituacaoRelato('expirado')).toBe('Expirado')
  })

  it('status desconhecido não mostra undefined', () => {
    expect(textoSituacaoRelato('xyz')).toBe('Aberto')
  })
})

describe('regraDePublicacao', () => {
  it('sorteio: X de Y confirmações', () => {
    expect(regraDePublicacao({ limiar_sorteado: 2, sorteadas_sim: 0 })).toEqual({
      modo: 'sorteio', feitos: 0, meta: 2, texto: '0 de 2 confirmações', titulo: 'Esperando confirmação de quem passa pelo local',
    })
    expect(regraDePublicacao({ limiar_sorteado: 2, sorteadas_sim: 1 }).texto).toBe('1 de 2 confirmações')
    expect(regraDePublicacao({ limiar_sorteado: 3, sorteadas_sim: 2 }).texto).toBe('2 de 3 confirmações')
  })
  it('clássico: X de Y relatos', () => {
    expect(regraDePublicacao({ limiar_publicacao: 3, relatores_ciclo: 2 })).toEqual({
      modo: 'classico', feitos: 2, meta: 3, texto: '2 de 3 relatos', titulo: 'Esperando mais pessoas relatarem',
    })
  })
  it('meta atingida ou empate: esperando confirmação, mesmo modo', () => {
    for (const [d, modo] of [
      [{ limiar_sorteado: 2, sorteadas_sim: 2 }, 'sorteio'],
      [{ limiar_sorteado: 2, sorteadas_sim: 3 }, 'sorteio'],
      [{ limiar_publicacao: 3, relatores_ciclo: 3 }, 'classico'],
    ]) {
      const r = regraDePublicacao(d)
      expect(r.modo).toBe(modo)
      expect(r.titulo).toBe('Esperando confirmação')
      expect(r.texto).toBe('As confirmações estão sendo conferidas.')
    }
  })
  it('neutro para {} e null', () => {
    for (const d of [{}, null]) {
      expect(regraDePublicacao(d)).toEqual({ modo: null, feitos: null, meta: null, texto: 'Esperando confirmação', titulo: 'Esperando confirmação' })
    }
  })
})

describe('contagemAberto', () => {
  it('relatos e vistos separados, sem soma', () => {
    expect(contagemAberto({ relatores_ciclo: 1 })).toBe('1 relato')
    expect(contagemAberto({ relatores_ciclo: 3, vistos_ciclo: 0 })).toBe('3 relatos')
    expect(contagemAberto({ relatores_ciclo: 1, vistos_ciclo: 1, vistos_total: 9 })).toBe('1 relato · marcado como visto por 1 pessoa')
    expect(contagemAberto({ relatores_ciclo: 2, vistos_ciclo: 3 })).toBe('2 relatos · marcado como visto por 3 pessoas')
  })
  it('servidor antigo sem vistos_ciclo não soma vistos_total', () => {
    expect(contagemAberto({ relatores_ciclo: 2, vistos_total: 5 })).toBe('2 relatos')
  })
})

describe('blocoSituacao com a regra única', () => {
  it('pendente com sorteio', () => {
    const b = blocoSituacao(caso({ limiar_sorteado: 2, sorteadas_sim: 1 }))
    expect(b.titulo).toBe('Esperando confirmação de quem passa pelo local')
    expect(b.detalhe).toBe('1 de 2 confirmações')
  })
  it('pendente clássico', () => {
    const b = blocoSituacao(caso({ relatores_ciclo: 1 }))
    expect(b.titulo).toBe('Esperando mais pessoas relatarem')
    expect(b.detalhe).toBe('1 de 3 relatos')
  })
  it('aberto: autor com relato e visto nunca vira 2', () => {
    const b = blocoSituacao(caso({ status: 'aberto', relatores_ciclo: 1, vistos_ciclo: 1, vistos_total: 1, dias_aberto: 2 }))
    expect(b.detalhe).toBe('1 relato · marcado como visto por 1 pessoa')
  })
})

describe('concordância das metas (singular)', () => {
  it('meta de 1: "0 de 1 confirmação" e "0 de 1 relato"', () => {
    expect(regraDePublicacao({ limiar_sorteado: 1, sorteadas_sim: 0 }).texto).toBe('0 de 1 confirmação')
    expect(regraDePublicacao({ limiar_publicacao: 1, relatores_ciclo: 0 }).texto).toBe('0 de 1 relato')
  })
  it('resolução com meta de 1: "1 de 1 confirmação"', () => {
    const b = blocoSituacao({ status: 'aberto', confirmacoes_pendentes: 1, limiar_resolucao: 1, dias_aberto: 3 })
    expect(b.detalhe).toBe('1 de 1 confirmação')
  })
})

describe('textos sem frase falsa (auditoria I-06, I-24, I-33)', () => {
  it('a contagem de dias não diz "aberto": ela começa no primeiro relato', () => {
    for (const dias_aberto of [0, 1, 40]) {
      expect(blocoSituacao(caso({ status: 'aberto', dias_aberto }), agora).titulo).not.toMatch(/Aberto/)
    }
    expect(blocoSituacao(caso({ status: 'aberto', dias_aberto: 40 }), agora).titulo).toBe('40 dias sem conserto')
  })
  it('"Eu também vi" aparece como "marcado como visto", não "visto de novo"', () => {
    expect(contagemAberto({ relatores_ciclo: 2, vistos_ciclo: 1 })).toBe('2 relatos · marcado como visto por 1 pessoa')
    expect(contagemAberto({ relatores_ciclo: 2, vistos_ciclo: 1 })).not.toContain('visto de novo')
  })
  it('expirado não afirma o motivo', () => {
    const b = blocoSituacao(caso({ status: 'expirado' }), agora)
    expect(b.titulo).toBe('Expirado')
    expect(b.detalhe).toBe('')
  })
})
