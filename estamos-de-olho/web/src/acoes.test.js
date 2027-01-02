import { describe, it, expect } from 'vitest'
import { acoesVisiveis, dicaLocalizacao } from './acoes.js'

const base = (o = {}) => ({
  status: 'aberto', ja_relatei_ciclo: false, ja_confirmei: false,
  pode_contestar_hoje: true, confirmacoes_pendentes: 0, limiar_resolucao: 3, ...o,
})
const perto = { logado: true, distanciaM: 10 }

describe('acoesVisiveis', () => {
  it('anônimo só vê compartilhar', () => {
    expect(acoesVisiveis(base(), { logado: false, distanciaM: 5 })).toEqual(['compartilhar'])
    expect(acoesVisiveis(base({ status: 'pendente' }), { logado: false, distanciaM: 5 })).toEqual(['compartilhar'])
  })
  it('aberto, logado e perto: relatar, vi, resolvido, compartilhar (ordenado)', () => {
    expect(acoesVisiveis(base(), perto)).toEqual(['relatar', 'vi', 'resolvido', 'compartilhar'])
  })
  it('relatar some se já relatou no ciclo, mas volta se resolvido', () => {
    expect(acoesVisiveis(base({ ja_relatei_ciclo: true }), perto)).not.toContain('relatar')
    expect(acoesVisiveis(base({ status: 'resolvido', ja_relatei_ciclo: true }), perto)).toContain('relatar')
  })
  it('expirado não permite relatar', () => {
    expect(acoesVisiveis(base({ status: 'expirado' }), perto)).toEqual(['compartilhar'])
  })
  it('vi só em aberto ou pendente, mesmo longe', () => {
    const longe = { logado: true, distanciaM: 5000 }
    expect(acoesVisiveis(base(), longe)).toEqual(['vi', 'compartilhar'])
    expect(acoesVisiveis(base({ status: 'pendente' }), longe)).toEqual(['vi', 'compartilhar'])
    expect(acoesVisiveis(base({ status: 'resolvido' }), longe)).toEqual(['compartilhar'])
  })
  it('resolvido exige aberto e não ter confirmado', () => {
    expect(acoesVisiveis(base({ ja_confirmei: true }), perto)).not.toContain('resolvido')
    expect(acoesVisiveis(base({ status: 'pendente' }), perto)).not.toContain('resolvido')
  })
  it('contestar exige de 1 a limiar-1 confirmações pendentes e pode_contestar_hoje (limiar 3)', () => {
    expect(acoesVisiveis(base({ confirmacoes_pendentes: 0 }), perto)).not.toContain('contestar')
    expect(acoesVisiveis(base({ confirmacoes_pendentes: 1 }), perto)).toContain('contestar')
    expect(acoesVisiveis(base({ confirmacoes_pendentes: 2 }), perto)).toContain('contestar')
    expect(acoesVisiveis(base({ confirmacoes_pendentes: 3 }), perto)).not.toContain('contestar')
    expect(acoesVisiveis(base({ confirmacoes_pendentes: 1, pode_contestar_hoje: false }), perto)).not.toContain('contestar')
    expect(acoesVisiveis(base({ confirmacoes_pendentes: 1 }), perto))
      .toEqual(['relatar', 'vi', 'resolvido', 'contestar', 'compartilhar'])
  })
  it('contestar acompanha o limiar: com limiar 5, 3 e 4 pendentes ainda contestam', () => {
    const c = (n, l) => acoesVisiveis(base({ confirmacoes_pendentes: n, limiar_resolucao: l }), perto)
    expect(c(3, 5)).toContain('contestar')
    expect(c(4, 5)).toContain('contestar')
    expect(c(5, 5)).not.toContain('contestar')
    expect(c(0, 5)).not.toContain('contestar')
  })
  it('contestar sem limiar conhecido (null) aceita qualquer pendente >= 1', () => {
    expect(acoesVisiveis(base({ confirmacoes_pendentes: 4, limiar_resolucao: null }), perto)).toContain('contestar')
  })
  it('distância é inclusiva em 150 e 151 remove as ações de presença', () => {
    const d = base({ confirmacoes_pendentes: 1 })
    expect(acoesVisiveis(d, { logado: true, distanciaM: 150 })).toContain('relatar')
    expect(acoesVisiveis(d, { logado: true, distanciaM: 151 })).toEqual(['vi', 'compartilhar'])
  })
  it('respeita raioPresencaM customizado', () => {
    expect(acoesVisiveis(base(), { logado: true, distanciaM: 200, raioPresencaM: 300 })).toContain('relatar')
  })
  it('sem posição, ações de presença somem', () => {
    expect(acoesVisiveis(base({ confirmacoes_pendentes: 1 }), { logado: true, distanciaM: null }))
      .toEqual(['vi', 'compartilhar'])
    expect(acoesVisiveis(base(), { logado: true })).toEqual(['vi', 'compartilhar'])
  })
})

describe('dicaLocalizacao', () => {
  it('aparece só para logado sem posição', () => {
    expect(dicaLocalizacao({ logado: true, distanciaM: null })).toBe('Ative a localização para relatar ou confirmar')
    expect(dicaLocalizacao({ logado: true, distanciaM: 10 })).toBeNull()
    expect(dicaLocalizacao({ logado: false, distanciaM: null })).toBeNull()
  })
  it('problema aproximado com GPS conhecido pede para chegar perto', () => {
    expect(dicaLocalizacao({ logado: true, distanciaM: null, posicaoConhecida: true, aproximado: true }))
      .toBe('Chegue perto do local para confirmar')
    expect(dicaLocalizacao({ logado: true, distanciaM: null, posicaoConhecida: false, aproximado: true }))
      .toBe('Ative a localização para relatar ou confirmar')
  })
})
