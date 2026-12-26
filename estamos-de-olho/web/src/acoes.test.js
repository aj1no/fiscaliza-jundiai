import { describe, it, expect } from 'vitest'
import { vi as espiao, afterEach } from 'vitest'
import { botoesDoProblema, TEXTO_VI_OK, TEXTO_LOGIN, esconderReabrirVencido } from './acoes.js'
import { criarDocumentoFalso } from './teste/dom-falso.js'

const base = (o = {}) => ({
  status: 'aberto', ja_confirmei: false, pode_contestar_hoje: true, confirmacoes_pendentes: 0, ...o,
})
const perto = { logado: true, distanciaM: 10 }
const acoes = (d, ctx) => botoesDoProblema(d, ctx).map((b) => b.acao)
const por = (d, ctx, acao) => botoesDoProblema(d, ctx).find((b) => b.acao === acao)

const LOGIN = 'Entre na sua conta para ajudar.'
const JA_CONFIRMEI = 'Você já confirmou este conserto.'
const LONGE = 'Chegue mais perto do local para confirmar.'
const JA_RESPONDI = 'Você já respondeu hoje. Volte amanhã.'

describe('botoesDoProblema: quais botões', () => {
  it('pendente: só vi', () => expect(acoes(base({ status: 'pendente' }), perto)).toEqual(['vi']))
  it('aberto sem confirmações pendentes: vi e resolvido', () => {
    expect(acoes(base(), perto)).toEqual(['vi', 'resolvido'])
    expect(acoes(base({ confirmacoes_pendentes: null }), perto)).toEqual(['vi', 'resolvido'])
  })
  it('aberto com confirmações pendentes: sim_consertado e nao_consertado', () => {
    expect(acoes(base({ confirmacoes_pendentes: 1 }), perto)).toEqual(['sim_consertado', 'nao_consertado'])
  })
  it('resolvido: só voltou', () => expect(acoes(base({ status: 'resolvido' }), perto)).toEqual(['voltou']))
  it('expirado: nenhum', () => expect(botoesDoProblema(base({ status: 'expirado' }), perto)).toEqual([]))
})

describe('botoesDoProblema: motivos', () => {
  it('tudo ativo quando logado, perto e sem bloqueios', () => {
    expect(botoesDoProblema(base(), perto)).toEqual([
      { acao: 'vi', ativo: true, motivo: null },
      { acao: 'resolvido', ativo: true, motivo: null },
    ])
  })
  it('deslogado: todos inativos com o motivo de login', () => {
    const ctx = { logado: false, distanciaM: 5 }
    for (const d of [base({ status: 'pendente' }), base(), base({ confirmacoes_pendentes: 2 }), base({ status: 'resolvido' })]) {
      for (const b of botoesDoProblema(d, ctx)) expect(b).toEqual({ acao: b.acao, ativo: false, motivo: LOGIN })
    }
  })
  it('resolvido com ja_confirmei', () => {
    expect(por(base({ ja_confirmei: true }), perto, 'resolvido')).toEqual({ acao: 'resolvido', ativo: false, motivo: JA_CONFIRMEI })
  })
  it('sim_consertado com ja_confirmei', () => {
    expect(por(base({ confirmacoes_pendentes: 1, ja_confirmei: true }), perto, 'sim_consertado').motivo).toBe(JA_CONFIRMEI)
  })
  it('ja_confirmei não bloqueia nao_consertado, vi nem voltou', () => {
    expect(por(base({ confirmacoes_pendentes: 1, ja_confirmei: true }), perto, 'nao_consertado').ativo).toBe(true)
    expect(por(base({ ja_confirmei: true }), perto, 'vi').ativo).toBe(true)
    expect(por(base({ status: 'resolvido', ja_confirmei: true }), perto, 'voltou').ativo).toBe(true)
  })
  it('longe ou sem posição bloqueia resolvido, sim, não e voltou', () => {
    for (const distanciaM of [5000, null, undefined]) {
      const ctx = { logado: true, distanciaM }
      expect(por(base(), ctx, 'resolvido').motivo).toBe(LONGE)
      expect(por(base({ confirmacoes_pendentes: 1 }), ctx, 'sim_consertado').motivo).toBe(LONGE)
      expect(por(base({ confirmacoes_pendentes: 1 }), ctx, 'nao_consertado').motivo).toBe(LONGE)
      expect(por(base({ status: 'resolvido' }), ctx, 'voltou').motivo).toBe(LONGE)
    }
  })
  it('localização negada ou indisponível pede para ativar a localização', () => {
    const ctx = { logado: true, distanciaM: null, semLocalizacao: true }
    const SEM_GPS = 'Ative a localização para relatar ou confirmar'
    expect(por(base(), ctx, 'resolvido').motivo).toBe(SEM_GPS)
    expect(por(base({ confirmacoes_pendentes: 1 }), ctx, 'sim_consertado').motivo).toBe(SEM_GPS)
    expect(por(base({ confirmacoes_pendentes: 1 }), ctx, 'nao_consertado').motivo).toBe(SEM_GPS)
    expect(por(base({ status: 'resolvido' }), ctx, 'voltou').motivo).toBe(SEM_GPS)
    expect(por(base(), ctx, 'vi').ativo).toBe(true)
  })
  it('posição conhecida mas longe mantém "Chegue mais perto", mesmo com a flag', () => {
    expect(por(base(), { logado: true, distanciaM: 900, semLocalizacao: true }, 'resolvido').motivo).toBe(LONGE)
  })
  it('login vence a localização', () => {
    expect(por(base(), { logado: false, distanciaM: null, semLocalizacao: true }, 'resolvido').motivo).toBe(LOGIN)
  })
  it('vi não depende de distância', () => {
    expect(por(base(), { logado: true, distanciaM: null }, 'vi')).toEqual({ acao: 'vi', ativo: true, motivo: null })
    expect(por(base({ status: 'pendente' }), { logado: true, distanciaM: 9999 }, 'vi').ativo).toBe(true)
  })
  it('distância é inclusiva no raio e respeita raio customizado', () => {
    expect(por(base(), { logado: true, distanciaM: 150 }, 'resolvido').ativo).toBe(true)
    expect(por(base(), { logado: true, distanciaM: 151 }, 'resolvido').motivo).toBe(LONGE)
    expect(por(base(), { logado: true, distanciaM: 200, raioPresencaM: 300 }, 'resolvido').ativo).toBe(true)
  })
  it('nao_consertado sem pode_contestar_hoje', () => {
    expect(por(base({ confirmacoes_pendentes: 1, pode_contestar_hoje: false }), perto, 'nao_consertado'))
      .toEqual({ acao: 'nao_consertado', ativo: false, motivo: JA_RESPONDI })
  })
  it('longe tem prioridade sobre já respondeu hoje em nao_consertado', () => {
    const d = base({ confirmacoes_pendentes: 1, pode_contestar_hoje: false })
    expect(por(d, { logado: true, distanciaM: 900 }, 'nao_consertado').motivo).toBe(LONGE)
  })
})

describe('textos compartilhados pelo cartão e pelo detalhe', () => {
  it('sucesso do Eu também vi', () => expect(TEXTO_VI_OK).toBe('Obrigado! Registramos que você viu.'))
  it('convite para entrar termina com ponto', () => expect(TEXTO_LOGIN).toBe(LOGIN))
})

// "Voltou a acontecer aqui": o servidor (app.agrupavel) só aceita relato num problema resolvido há até
// dias_reabrir dias (resolvido_em >= agora - dias_reabrir); depois disso ele recusa com problema_incompativel.
describe('botoesDoProblema: reabrir só dentro do prazo (auditoria I-10)', () => {
  const DIA = 86400000
  const agora = Date.parse('2026-12-22T12:00:00Z')
  const resolvidoHa = (dias, extra = 0) => new Date(agora - dias * DIA - extra).toISOString()
  const ctx = { ...perto, diasReabrir: 90, agora }
  const resolvido = (resolvido_em) => base({ status: 'resolvido', resolvido_em })

  it('dentro do prazo: mostra o botão', () => {
    expect(acoes(resolvido(resolvidoHa(0)), ctx)).toEqual(['voltou'])
    expect(acoes(resolvido(resolvidoHa(89)), ctx)).toEqual(['voltou'])
  })
  it('no limite exato (resolvido há exatamente 90 dias) o servidor ainda aceita: mostra', () => {
    expect(acoes(resolvido(resolvidoHa(90)), ctx)).toEqual(['voltou'])
  })
  it('um instante depois do prazo o servidor recusa: esconde o botão', () => {
    expect(acoes(resolvido(resolvidoHa(90, 1)), ctx)).toEqual([])
    expect(acoes(resolvido(resolvidoHa(400)), ctx)).toEqual([])
  })
  it('usa o prazo da configuração, não um número fixo', () => {
    const d = resolvido(resolvidoHa(40))
    expect(acoes(d, { ...ctx, diasReabrir: 30 })).toEqual([])
    expect(acoes(d, { ...ctx, diasReabrir: 60 })).toEqual(['voltou'])
  })
  it('sem o prazo (configuração indisponível) ou sem a data, não inventa: mantém o botão', () => {
    expect(acoes(resolvido(resolvidoHa(400)), { ...perto, agora })).toEqual(['voltou'])
    expect(acoes(resolvido(resolvidoHa(400)), { ...ctx, diasReabrir: null })).toEqual(['voltou'])
    expect(acoes(resolvido(null), ctx)).toEqual(['voltou'])
    expect(acoes(resolvido('não é data'), ctx)).toEqual(['voltou'])
  })
  it('prazo 0 é válido: depois de resolvido nada reabre', () => {
    expect(acoes(resolvido(resolvidoHa(0, 1)), { ...ctx, diasReabrir: 0 })).toEqual([])
    expect(acoes(resolvido(resolvidoHa(1)), { ...ctx, diasReabrir: 0 })).toEqual([])
  })
  it('prazo fracionado arredonda como o servidor (::int): 90,5 vale 91, 45,4 vale 45', () => {
    expect(acoes(resolvido(resolvidoHa(90.7)), { ...ctx, diasReabrir: 90.5 })).toEqual(['voltou']) // 91 dias
    expect(acoes(resolvido(resolvidoHa(91, 1)), { ...ctx, diasReabrir: 90.5 })).toEqual([])
    expect(acoes(resolvido(resolvidoHa(45.2)), { ...ctx, diasReabrir: 45.4 })).toEqual([]) // 45 dias
  })
  it('o prazo só vale para "voltou": aberto e pendente seguem iguais', () => {
    expect(acoes(base(), ctx)).toEqual(['vi', 'resolvido'])
    expect(acoes(base({ status: 'pendente' }), ctx)).toEqual(['vi'])
  })
})

describe('esconderReabrirVencido: o prazo chega depois do desenho (auditoria I-10)', () => {
  afterEach(() => { espiao.unstubAllGlobals() })
  const DIA = 86400000
  const agora = Date.parse('2026-12-22T12:00:00Z')
  const cena = () => {
    const doc = criarDocumentoFalso()
    espiao.stubGlobal('document', doc)
    const raiz = doc.createElement('div')
    const msg = doc.createElement('p'); msg.className = 'detalhe-msg'
    const grupo = doc.createElement('div'); grupo.className = 'detalhe-acoes'
    const link = doc.createElement('a'); grupo.append(link)
    const historico = doc.createElement('details'); historico.className = 'detalhe-hist'; historico.open = true
    raiz.append(msg, grupo, historico)
    doc.body.append(raiz)
    return { doc, raiz, msg, grupo, link, historico }
  }
  const vencido = { status: 'resolvido', resolvido_em: new Date(agora - 100 * DIA).toISOString() }

  it('tira só o grupo de ações e deixa o resto da tela (histórico aberto) intacto', () => {
    const c = cena()
    expect(esconderReabrirVencido(c.raiz, vencido, { diasReabrir: 90, agora })).toBe(true)
    expect(c.raiz.querySelector('.detalhe-acoes')).toBeNull()
    expect(c.raiz.querySelector('.detalhe-hist')).toBe(c.historico)
    expect(c.historico.open).toBe(true)
  })
  it('se o foco estava no botão, leva o foco ao aviso em vez de deixá-lo cair no <body>', () => {
    const c = cena()
    c.link.focus()
    esconderReabrirVencido(c.raiz, vencido, { diasReabrir: 90, agora })
    expect(c.doc.activeElement).toBe(c.msg)
  })
  it('foco em outro lugar não é mexido', () => {
    const c = cena()
    c.historico.focus()
    esconderReabrirVencido(c.raiz, vencido, { diasReabrir: 90, agora })
    expect(c.doc.activeElement).toBe(c.historico)
  })
  it('dentro do prazo, ou problema não resolvido, não tira nada', () => {
    const c = cena()
    expect(esconderReabrirVencido(c.raiz, { ...vencido, resolvido_em: new Date(agora - DIA).toISOString() }, { diasReabrir: 90, agora })).toBe(false)
    expect(esconderReabrirVencido(c.raiz, { status: 'aberto' }, { diasReabrir: 90, agora })).toBe(false)
    expect(c.raiz.querySelector('.detalhe-acoes')).toBe(c.grupo)
  })
})
