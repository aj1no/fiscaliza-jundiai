import { describe, it, expect } from 'vitest'
import { textoMotivo, textoSinal } from './admin.js'

describe('admin', () => {
  it('textoMotivo', () => {
    expect(textoMotivo('rajada')).toBe('Muitas ações em poucos minutos')
    expect(textoMotivo('confirmacao_em_massa')).toBe('Muitas confirmações de conserto no mesmo dia')
    expect(textoMotivo('grupinho')).toBe('Sempre age junto com a mesma conta')
    expect(textoMotivo('contas_em_sequencia')).toBe('Criada junto com outras contas que agiram no mesmo lugar')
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
})
