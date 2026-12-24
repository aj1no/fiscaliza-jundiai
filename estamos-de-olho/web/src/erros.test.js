import { describe, it, expect } from 'vitest'
import { ErroApp, mensagemDe, ehSucessoEquivalente, falhaDaFoto } from './erros.js'

const CODIGOS_T4 = ['nao_autenticado', 'email_nao_confirmado', 'sem_apelido', 'conta_banida', 'conta_excluida',
  'fora_do_raio', 'fora_da_area', 'limite_diario', 'ja_relatou', 'problema_incompativel', 'nao_encontrado', 'status_invalido',
  'ja_confirmou', 'sem_confirmacoes_pendentes', 'ja_contestou_hoje', 'ja_viu_hoje',
  'apelido_invalido', 'apelido_em_uso', 'foto_invalida', 'sem_permissao', 'config_ausente', 'config_invalida']

describe('erros', () => {
  it('ErroApp carrega o código', () => {
    const e = new ErroApp('fora_do_raio')
    expect(e).toBeInstanceOf(Error)
    expect(e.codigo).toBe('fora_do_raio')
  })
  it('sucesso equivalente', () => {
    expect(ehSucessoEquivalente('ja_relatou')).toBe(true)
    expect(ehSucessoEquivalente('ja_viu_hoje')).toBe(true)
    expect(ehSucessoEquivalente('fora_do_raio')).toBe(false)
  })
  it('mensagens', () => {
    expect(mensagemDe('ja_relatou')).toBe('Seu relato já está registrado.')
    expect(mensagemDe('codigo_que_nao_existe')).toBe(mensagemDe('desconhecido'))
  })
  it('limite_diario é neutro (serve para relatar e para "eu também vi")', () => {
    expect(mensagemDe('limite_diario')).toBe('Você atingiu o limite de hoje. Tente amanhã.')
  })
  it('fora_da_area tem a mensagem de Jundiaí', () => {
    expect(mensagemDe('fora_da_area')).toBe('Por enquanto o Juntos de Olho funciona só em Jundiaí.')
  })
  it('gps_impreciso pede outra leitura', () => {
    expect(mensagemDe('gps_impreciso')).toBe('GPS impreciso. Tente localizar novamente.')
  })
  it('ja_confirmou é sucesso equivalente', () => {
    expect(ehSucessoEquivalente('ja_confirmou')).toBe(true)
  })
  it('cada código tem mensagem própria', () => {
    const desc = mensagemDe('desconhecido')
    const vistas = new Set()
    for (const c of [...CODIGOS_T4, 'sem_gps', 'gps_negado']) {
      const m = mensagemDe(c)
      expect(m, c).not.toBe(desc)
      expect(m.length, c).toBeGreaterThan(5)
      vistas.add(m)
    }
    expect(vistas.size).toBe(CODIGOS_T4.length + 2)
  })
  it('ações do admin sobre item já tratado', () => {
    expect(mensagemDe('nao_em_observacao')).toBe('Esta conta já foi tratada.')
    expect(mensagemDe('nao_em_analise')).toBe('Este problema já foi tratado.')
  })
})

describe('foto_nao_enviada', () => {
  it('diz que a foto não subiu e oferece enviar sem ela', () => {
    expect(mensagemDe('foto_nao_enviada')).toBe('Não foi possível enviar a foto. Tente de novo ou remova a foto e envie sem ela.')
    expect(ehSucessoEquivalente('foto_nao_enviada')).toBe(false)
  })
})

describe('mensagens do relatar com escolha', () => {
  it('outro_parecido e parametros_invalidos', () => {
    expect(mensagemDe('outro_parecido')).toBe('Apareceu outro problema parecido aqui perto. Confira antes de enviar.')
    expect(mensagemDe('parametros_invalidos')).toBe('Não foi possível enviar. Tente de novo.')
  })
})

describe('textos conferidos com o servidor (auditoria I-27)', () => {
  it('apelido inválido lista tudo o que o servidor aceita: letras, números, ponto, traço e _', () => {
    expect(mensagemDe('apelido_invalido')).toBe('Apelido inválido. Use de 3 a 20 letras, números, ponto, traço ou _.')
  })
})

describe('conta suspensa e conta banida (D6)', () => {
  const semData = 'Esta conta está suspensa. Por enquanto, você pode ver o mapa, mas não pode relatar, confirmar nem responder perguntas.'
  it('a suspensa diz até quando, na hora que o servidor mandou', () => {
    const e = new ErroApp('conta_suspensa', undefined, '2027-01-15T14:30')
    expect(mensagemDe(e.codigo)).toBe('Esta conta está suspensa até 15/01/2027 às 14h30. Até lá, você pode ver o mapa, mas não pode relatar, confirmar nem responder perguntas.')
  })
  it('vale a data da última resposta; sem data, ou com outra forma, a frase não inventa uma', () => {
    new ErroApp('conta_suspensa', undefined, '2027-01-16T00:05')
    expect(mensagemDe('conta_suspensa')).toContain('até 16/01/2027 às 00h05.')
    for (const detalhe of [undefined, null, '', 'amanhã', '2027-01-15 14:30']) {
      new ErroApp('conta_suspensa', undefined, detalhe)
      expect(mensagemDe('conta_suspensa'), String(detalhe)).toBe(semData)
    }
  })
  it('a banida não diz "suspensa"', () => {
    expect(mensagemDe('conta_banida')).toBe('Esta conta foi banida e não pode mais relatar, confirmar nem responder perguntas.')
  })
})

describe('foto recusada pelo Storage', () => {
  const codigo = async (consultar) => (await falhaDaFoto(consultar)).codigo
  it('conta suspensa ou banida: mostra o motivo de verdade', async () => {
    const e = await falhaDaFoto(async () => { throw new ErroApp('conta_suspensa', undefined, '2027-01-15T14:30') })
    expect(mensagemDe(e.codigo)).toContain('está suspensa até 15/01/2027 às 14h30.')
    expect(await codigo(async () => { throw new ErroApp('conta_banida') })).toBe('conta_banida')
  })
  it('conta em dia, ou outra falha na consulta: a foto é que não subiu', async () => {
    expect(await codigo(async () => [])).toBe('foto_nao_enviada')
    expect(await codigo(async () => { throw new ErroApp('fora_do_raio') })).toBe('foto_nao_enviada')
    expect(await codigo(async () => { throw new TypeError('rede') })).toBe('foto_nao_enviada')
  })
})
