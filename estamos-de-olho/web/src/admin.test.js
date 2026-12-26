import { describe, it, expect } from 'vitest'
import { textoMotivoAnalise, textoMotivo, textoSinal, textoConta, agruparSinais, textoDenuncia } from './admin.js'

describe('admin', () => {
  it('textoMotivoAnalise', () => {
    expect(textoMotivoAnalise('publicacao')).toBe('Para publicar')
    expect(textoMotivoAnalise('verificacao')).toBe('Para verificar')
    expect(textoMotivoAnalise('resolucao')).toBe('Para resolver')
  })
  it('textoMotivo', () => {
    expect(textoMotivo('rajada')).toBe('Muitas ações em poucos minutos')
    expect(textoMotivo('confirmacao_em_massa')).toBe('Muitas confirmações de conserto no mesmo dia')
    expect(textoMotivo('grupinho')).toBe('Agiu junto com a mesma conta em vários problemas')
    expect(textoMotivo('decisao_equipe')).toBe('Colocada em observação pela equipe')
    expect(textoMotivo('deslocamento')).toBe('Deslocamento atípico')
    expect(textoMotivo('contas_em_sequencia')).toBe('Criada junto com outras contas que agiram no mesmo lugar')
    expect(textoMotivo('problema_falso')).toBe('Relatou ou confirmou um problema que era falso')
    expect(textoMotivo('qualquer')).toBe('Outro motivo')
    expect(textoMotivo('toString')).toBe('Outro motivo')
  })
  it('textoSinal inclui motivo e data', () => {
    const agora = new Date('2026-12-10T15:00:00Z')
    const s = { regra: 'rajada', criado_em: '2026-12-08T15:00:00Z', detalhe: {} }
    const t = textoSinal(s, agora)
    expect(t).toContain('Muitas ações em poucos minutos')
    expect(t).toContain('há 2 dias')
  })
  it('textoConta', () => {
    const agora = new Date('2026-12-10T15:00:00Z')
    expect(textoConta('2026-12-10T09:00:00Z', agora)).toBe('conta criada hoje')
    expect(textoConta('2026-12-09T15:00:00Z', agora)).toBe('conta criada há 1 dia')
    expect(textoConta('2026-12-07T15:00:00Z', agora)).toBe('conta criada há 3 dias')
  })
  it('agruparSinais junta a mesma regra, conta as vezes e guarda a data mais recente', () => {
    const g = agruparSinais([
      { regra: 'contas_em_sequencia', criado_em: '2026-12-08T10:00:00Z' },
      { regra: 'rajada', criado_em: '2026-12-09T10:00:00Z' },
      { regra: 'contas_em_sequencia', criado_em: '2026-12-09T12:00:00Z' },
    ])
    expect(g).toEqual([
      { regra: 'contas_em_sequencia', criado_em: '2026-12-09T12:00:00Z', vezes: 2 },
      { regra: 'rajada', criado_em: '2026-12-09T10:00:00Z', vezes: 1 },
    ])
    expect(agruparSinais([])).toEqual([])
    expect(agruparSinais(null)).toEqual([])
  })
  it('textoSinal mostra quantas vezes quando passa de uma', () => {
    const agora = new Date('2026-12-10T15:00:00Z')
    expect(textoSinal({ regra: 'rajada', criado_em: '2026-12-08T15:00:00Z', vezes: 2 }, agora))
      .toBe('Muitas ações em poucos minutos · 2 vezes · há 2 dias')
    expect(textoSinal({ regra: 'rajada', criado_em: '2026-12-08T15:00:00Z', vezes: 1 }, agora))
      .toBe('Muitas ações em poucos minutos · há 2 dias')
  })
  it('textoDenuncia', () => {
    expect(textoDenuncia({ quantidade: 3, ultima: '2026-12-12T15:00:00Z' })).toBe('3 denúncias · última em 12/12/2026')
    expect(textoDenuncia({ quantidade: 1, ultima: '2026-12-12T15:00:00Z' })).toBe('1 denúncia · última em 12/12/2026')
    expect(textoDenuncia({ quantidade: 2, ultima: '2026-12-13T01:00:00Z' })).toBe('2 denúncias · última em 12/12/2026')
  })
})
