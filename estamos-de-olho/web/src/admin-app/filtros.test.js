import { describe, expect, it } from 'vitest'
import { agrupamentoPara, criarRecorte, doLink, erroDoPeriodo, paraLink, paraServidor, rotuloPeriodo } from './filtros.js'

const HOJE = '2026-12-22'
const novo = () => criarRecorte({ hoje: HOJE })

describe('recorte padrão e período', () => {
  it('30 dias até hoje, sem filtro, agrupado por dia', () => {
    const r = novo()
    expect(r.atual()).toEqual({ de: '2026-11-23', ate: HOJE, bairro: null, categoria: null, situacao: null, agrupamento: 'D' })
    expect(r.padrao()).toBe(true)
  })
  it('valida como o servidor: de hoje−364 a hoje, início antes ou igual ao fim', () => {
    expect(erroDoPeriodo('2026-12-20', '2026-12-19', HOJE)).toBe('A data inicial deve ser anterior ou igual à final.')
    expect(erroDoPeriodo('2026-12-19', '2026-12-19', HOJE)).toBeNull()
    expect(erroDoPeriodo('2025-12-23', HOJE, HOJE)).toBeNull()
    expect(erroDoPeriodo('2025-12-22', HOJE, HOJE)).toBe('Escolha datas de 23/12/2025 a 22/12/2026.')
    expect(erroDoPeriodo('2026-12-01', '2026-12-23', HOJE)).toBe('Escolha datas de 23/12/2025 a 22/12/2026.')
    expect(erroDoPeriodo('', HOJE, HOJE)).toBe('A data inicial deve ser anterior ou igual à final.')
    expect(erroDoPeriodo('2026-02-31', HOJE, HOJE)).toBe('Escolha datas de 23/12/2025 a 22/12/2026.')
  })
  it('agrupa por semana acima de 65 dias (dash.js:52)', () => {
    expect(agrupamentoPara('2026-10-19', HOJE)).toBe('D')
    expect(agrupamentoPara('2026-10-18', HOJE)).toBe('S')
  })
  it('rótulo: atalhos de 7, 30 e 90 até hoje; o resto pelas datas', () => {
    expect(rotuloPeriodo({ de: '2026-12-16', ate: HOJE }, HOJE)).toBe('Últimos 7 dias')
    expect(rotuloPeriodo({ de: '2026-12-15', ate: '2026-12-21' }, HOJE)).toBe('15 dez – 21 dez')
  })
  it('Limpar volta a tudo, inclusive ao agrupamento', () => {
    const r = novo()
    r.mudarPeriodo('2026-09-24', HOJE)
    r.mudar({ bairro: 3, categoria: 'buraco', situacao: 'aberto' })
    expect(r.atual().agrupamento).toBe('S')
    expect(r.padrao()).toBe(false)
    r.limpar()
    expect(r.padrao()).toBe(true)
    expect(r.atual().agrupamento).toBe('D')
  })
  it('quando o dia vira, o período que terminava hoje anda junto; o escolhido à mão fica', () => {
    const r = novo()
    r.definirHoje('2026-12-23')
    expect(r.atual()).toMatchObject({ de: '2026-11-24', ate: '2026-12-23' })
    r.mudarPeriodo('2026-12-01', '2026-12-10')
    r.definirHoje('2026-12-24')
    expect(r.atual()).toMatchObject({ de: '2026-12-01', ate: '2026-12-10' })
    // o dia mais antigo aceito também anda
    r.mudarPeriodo('2025-12-25', '2026-01-10')
    r.definirHoje('2026-12-26')
    expect(r.atual()).toMatchObject({ de: '2025-12-27', ate: '2026-01-10' })
  })
  it('clear() (troca de conta) não deixa o recorte da pessoa anterior', () => {
    const r = novo()
    r.mudar({ bairro: 3 })
    r.clear()
    expect(r.padrao()).toBe(true)
  })
})

describe('exceções por central (kit: dash.js:423-425, 893)', () => {
  it('só a lista aceita recusado e expirado', () => {
    for (const s of ['recusado', 'expirado']) {
      const r = novo()
      r.mudar({ situacao: s })
      r.entrar('lista')
      expect(r.atual().situacao).toBe(s)
      r.entrar('mapa')
      expect(r.atual().situacao).toBeNull()
    }
  })
  it.each(['estatisticas', 'moderacao'])('%s força todas as situações', (tela) => {
    const r = novo()
    r.mudar({ situacao: 'aberto' })
    r.entrar(tela)
    expect(r.atual().situacao).toBeNull()
  })
  it('da análise para a lista e de volta: o recorte de origem', () => {
    const r = novo()
    r.mudar({ bairro: 7 })
    r.entrar('estatisticas')
    r.guardarOrigem('estatisticas')
    r.mudar({ bairro: 9, situacao: 'aberto', de: HOJE })
    r.entrar('lista')
    r.entrar('estatisticas')
    expect(r.atual()).toMatchObject({ bairro: 7, situacao: null, de: '2026-11-23' })
  })
  it('se da lista for para outra tela, a origem se perde', () => {
    const r = novo()
    r.entrar('estatisticas')
    r.guardarOrigem('estatisticas')
    r.mudar({ bairro: 9 })
    r.entrar('lista')
    r.entrar('geral')
    r.entrar('estatisticas')
    expect(r.atual().bairro).toBe(9)
  })
})

describe('recorte no servidor e no endereço', () => {
  it('para o servidor: só as chaves do contrato', () => {
    const r = novo()
    r.mudar({ bairro: 3, situacao: 'validacao' })
    expect(paraServidor(r.atual())).toEqual({ de: '2026-11-23', ate: HOJE, bairro: 3, categoria: null, situacao: 'validacao' })
  })
  it('o link leva o recorte e volta igual', () => {
    const x = { de: '2026-12-01', ate: '2026-12-07', bairro: 9001, categoria: 'mato_alto', situacao: 'aberto' }
    const link = paraLink('lista', x)
    expect(link).toBe('#lista?de=2026-12-01&ate=2026-12-07&bairro=9001&categoria=mato_alto&situacao=aberto')
    expect(doLink(Object.fromEntries(new URLSearchParams(link.split('?')[1])), HOJE)).toEqual(x)
  })
  it('leva também o protocolo, sem virar filtro', () => {
    expect(paraLink('lista', { de: HOJE, ate: HOJE }, { protocolo: 90 })).toBe(`#lista?de=${HOJE}&ate=${HOJE}&protocolo=90`)
    expect(doLink({ protocolo: '90' }, HOJE)).toBeNull()
  })
  it('endereço adulterado: o valor inválido cai fora, sem ir ao servidor', () => {
    expect(doLink({ de: '2020-01-01', ate: HOJE, bairro: '1; drop', categoria: 'x', situacao: 'y' }, HOJE))
      .toEqual({ de: '2026-11-23', ate: HOJE, bairro: null, categoria: null, situacao: null })
    expect(doLink({ bairro: '0' }, HOJE).bairro).toBeNull()
  })
  it('sem nenhum filtro no endereço, fica o da memória', () => {
    expect(doLink({}, HOJE)).toBeNull()
  })
})
