// O bloco de decisão da ficha: opções do servidor, efeito, motivo, operação, nova tentativa e estado que mudou.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { criarDados } from '../dados.js'
import { configurarDesmontagem, desmontarTudo } from '../sessao.js'
import { fecharTodos } from '../dialogo.js'

vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.dataset.icone = n; return e } }))
const atividades = vi.hoisted(() => [])
vi.mock('./conta.js', async (o) => ({ ...(await o()), abrirAtividade: (conta, op) => atividades.push({ conta, ...op }) }))
const { abrirFicha } = await import('./ficha.js')
const { abrirConta } = await import('./ficha-conta.js')

const CONTA = 'abcdef12-0000-0000-0000-000000000000'
const ESTADO = { z: 1, a: [2, 'x'], status: 'pendente' }
const dec = (decisao, rotulo, efeito = 'Efeito de ' + rotulo, extra = {}) => ({ decisao, rotulo, efeito, ...extra })
const publicacao = (extra = {}) => ({
  item: 'problema:id-1:publicacao', tipo: 'validacao', objeto_tipo: 'problema', objeto_id: 'id-1', causa: 'publicacao', causa_rotulo: 'Publicação em análise', explicacao: 'Só contas novas.',
  data_fila: '2026-12-20T05:34:00Z', pendente: true, motivo_fila: 'publicacao', estado_esperado: ESTADO, contas: [], denuncias: null,
  decisoes_permitidas: [dec('aprovar', 'Aprovar'), dec('recusar', 'Recusar')], ...extra,
})
const verificacao = () => publicacao({ item: 'problema:id-1:verificacao', causa: 'verificacao', motivo_fila: 'verificacao', decisoes_permitidas: [dec('continua', 'Continua aberto'), dec('resolvido', 'Resolvido'), dec('falso', 'Falso')] })
const denuncia = () => publicacao({
  item: 'relato:r1', tipo: 'denuncia', objeto_tipo: 'relato', objeto_id: 'r1', causa: 'denuncia', causa_rotulo: 'Denúncia da comunidade', motivo_fila: null, estado_esperado: { denuncias: ['d1'] },
  denuncias: { quantidade: 1, motivos: [{ denuncia_id: 'd1', motivo: 'Tem <b>placa</b>', criado_em: '2026-12-21T12:00:00Z' }] },
  decisoes_permitidas: [dec('ocultar', 'Ocultar relato'), dec('dispensar', 'Dispensar denúncia')],
})
const sinal = (id, extra = {}) => ({ sinal_id: id, do_item: true, regra: 'rajada', rotulo: 'Ações em sequência', explicacao: 'Várias.', criado_em: '2026-12-21T12:00:00Z', evidencia: { acoes: 12, minutos: 5 }, contas_ligadas: [], ocorrencias: [], ...extra })
const umaConta = (extra = {}) => ({
  conta_id: CONTA, apelido: 'ana', criada_em: '2026-12-01T12:00:00Z', em_observacao: true, observacao_desde: '2026-12-21T12:00:00Z', da_equipe: false, estado_esperado: { em_observacao: true }, ultima_revisao: null,
  sinais: [sinal('s1')], decisoes_permitidas: [dec('liberar', 'Liberar conta', 'As ações voltam a contar.', { sinais: ['s1'] }), dec('manter', 'Manter em observação', 'Continua.', { sinais: ['s1'] })], ...extra,
})
const deConta = (contas = [umaConta()], extra = {}) => publicacao({ item: 'conta:' + CONTA, tipo: 'conta', objeto_tipo: 'conta', objeto_id: CONTA, causa: 'rajada', causa_rotulo: 'Ações em sequência', motivo_fila: null, estado_esperado: null, decisoes_permitidas: [], contas, ...extra })
const ficha = (moderacao, extra = {}) => ({
  protocolo: 1, categoria: 'buraco', bairro: 'Centro', situacao: 'validacao', registrado_em: '2026-12-20T05:34:00Z', apoios: 3, ponto: { lat: -23, lng: -46 }, em_analise: false,
  relatos: [{ relato_id: 'r1', autor: { conta_id: CONTA, apelido: 'ana' }, descricao: 'Buraco', foto_path: null, oculto: false, criado_em: '2026-12-20T05:34:00Z' }],
  linha_do_tempo: { eventos: [], ciclos: [], decisoes: [] }, notas: [], acompanhando: false, possiveis_duplicatas: [], moderacao, ...extra,
})
const deslocamento = (extra = {}) => sinal('s2', { regra: 'deslocamento', rotulo: 'Deslocamento atípico', evidencia: { metros: 5405, minutos: 1, de_evento: 'relato:a', ate_evento: 'relato:b' }, ...extra })
const com = (...itens) => ({ elegivel: itens.length > 0, pode_decidir: true, itens })

let chamadas, moderacao, decidir, extraDaFicha, aoDecidir, avisar, detalhe, ativas
const caixa = () => document.querySelector('dialog#sheet').querySelector('div#review-box')
const form = () => document.querySelector('form#decision')
const decisoes = () => chamadas.filter((c) => c.nome.startsWith('admin_decidir'))
const leituras = () => chamadas.filter((c) => c.nome === 'admin_ocorrencia_ficha').length
const b = (t) => comTexto(caixa(), 'button', t)
const area = () => form().querySelector('textarea')
const escrever = (t) => { area().value = t; form().disparar('input') }
const enviar = async () => { form().disparar('submit', { preventDefault() {} }); await assentar() }

// Quem só lê consulta, e não decide: nada de formulário, campo ou botão fora dos nomeados.
const soConsulta = (nomes) => {
  expect(caixa().querySelector('.decide')).toBe(null)
  expect(form()).toBe(null)
  for (const campo of ['input', 'select', 'textarea']) expect(caixa().querySelectorAll(campo)).toHaveLength(0)
  expect(caixa().querySelectorAll('button').map((x) => x.getAttribute('aria-label') ?? x.textContent)).toEqual(nomes)
}
const base = (letras) => {
  const cliente = { rpc: (nome, args) => {
    chamadas.push({ nome, args })
    const r = Promise.resolve().then(() => (nome === 'admin_ocorrencia_ficha' ? Promise.resolve(moderacao).then((m) => ficha(m, extraDaFicha)) : nome === 'admin_sinal_detalhe' ? detalhe() : nome === 'admin_penalidades_listar' ? ativas(args) : nome === 'admin_devolucao_ocorrencia' ? { pode_devolver: true, casos: [] } : decidir(nome, args)))
    return r.then((data) => ({ data }), (e) => ({ error: { message: e.message } }))
  } }
  return { dados: criarDados({ cliente }), cliente, can: (a, l) => (letras[a] ?? '').includes(l.toUpperCase()), avisar, aoDecidir }
}
async function abrir({ letras = { lista: 'RW', moderacao: 'RW' }, item = { id: 'id-1', protocolo: 1 } } = {}) {
  abrirFicha(item, { ...base(letras), importar: async () => ({ criarMapaDaFicha: () => ({ remove() {}, resize() {} }) }), sequencia: { lugar: async () => ({ anterior: null, proxima: { id: 'id-2', protocolo: 2 }, fora: false, rotulo: '1 de 2' }) } })
  await assentar()
}
beforeEach(() => {
  chamadas = []; atividades.length = 0; extraDaFicha = {}; aoDecidir = vi.fn(); avisar = vi.fn(); moderacao = com(publicacao()); ativas = () => ({ itens: [], total: 0, agora: '2026-12-22T18:30:00Z' })
  decidir = () => ({ situacao_painel_antes: 'validacao', situacao_painel_depois: 'aberto', publicado: true, resolvido: false })
  instalarDom()
  configurarDesmontagem({ fecharDialogos: fecharTodos, revogar() {} })
})
afterEach(async () => { desmontarTudo(); await assentar(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('o que aparece', () => {
  it('motivo da fila, explicação e só as decisões do servidor', async () => {
    moderacao = com(publicacao({ decisoes_permitidas: [dec('recusar', 'Recusar')] }))
    await abrir()
    expect(caixa().textContent).toContain('Publicação em análise')
    expect(caixa().textContent).toContain('Só contas novas.')
    expect(caixa().querySelectorAll('button').map((x) => x.textContent)).toEqual(['Recusar'])
  })
  it('sem pendência, sem botões; em validação, a comunidade', async () => {
    moderacao = com(); extraDaFicha = { situacao: 'aberto' }
    await abrir()
    expect(caixa().textContent).toBe('Sem pendências de moderação')
    fecharTodos(); await assentar()
    extraDaFicha = {}
    await abrir()
    expect(caixa().textContent).toBe('Aguardando validação da comunidade')
  })
  it('só leitura: vê o motivo e nenhum controle, pelo servidor ou pela sessão', async () => {
    moderacao = { ...com(publicacao()), pode_decidir: false }
    await abrir()
    expect(caixa().textContent).toContain('Publicação em análise')
    expect(caixa().querySelectorAll('button')).toHaveLength(0)
    fecharTodos(); await assentar()
    moderacao = com(publicacao())
    await abrir({ letras: { lista: 'RW', moderacao: 'R' } })
    expect(caixa().querySelectorAll('button')).toHaveLength(0)
  })
  it('sem moderação R, nem o motivo, ainda que a resposta o trouxesse', async () => {
    await abrir({ letras: { lista: 'RW' } })
    expect(caixa().textContent).not.toContain('Publicação em análise')
  })
  it('todos os itens da ocorrência, com evidência, contas e motivos da denúncia como texto', async () => {
    moderacao = com(denuncia(), deConta([umaConta({ sinais: [sinal('s1', { regra: 'grupinho', evidencia: { ocorrencias: 3 }, contas_ligadas: [{ conta_id: '99999999-0', apelido: 'beto' }], ocorrencias: [{ problema_id: 'p', protocolo: 7 }] })] })], { tipo: 'fraude' }))
    await abrir()
    const t = caixa().textContent
    for (const x of ['Tem <b>placa</b>', '1 denúncia', 'Conta #abcdef12', '3 ocorrências', 'Conta #99999999', 'JO-00007', 'Em observação desde 21/12/2026']) expect(t).toContain(x)
  })
  describe('o que a observação faz', () => {
    const NAO_CONTAM = 'As contribuições desta conta não contam para publicar ou resolver ocorrências.'
    const vezes = () => caixa().textContent.split(NAO_CONTAM).length - 1
    const OUTRA = '99999999-0000-0000-0000-000000000000'
    const livre = (extra = {}) => umaConta({ em_observacao: false, observacao_desde: null, ...extra })
    it('conta em observação: logo abaixo de "Em observação desde"', async () => {
      moderacao = com(deConta())
      await abrir()
      const ps = caixa().querySelector('.signal').querySelectorAll('p').map((p) => p.textContent)
      expect(ps[ps.indexOf('Em observação desde 21/12/2026') + 1]).toBe(NAO_CONTAM)
      expect(vezes()).toBe(1)
    })
    it('conta fora de observação: não aparece', async () => {
      moderacao = com(deConta([livre()]))
      await abrir()
      expect(caixa().textContent).toContain('Não está em observação')
      expect(vezes()).toBe(0)
    })
    it('em grupo: na caixa de cada conta em observação, e só nelas', async () => {
      moderacao = com(deConta([umaConta(), umaConta({ conta_id: OUTRA, apelido: 'beto' }), livre({ conta_id: '88888888-0000-0000-0000-000000000000', apelido: 'caio' })], { tipo: 'fraude' }))
      await abrir()
      const caixas = caixa().querySelectorAll('.signal').filter((s) => s.textContent.includes('observação'))
      expect(caixas.map((s) => s.textContent.includes(NAO_CONTAM))).toEqual([true, true, false])
    })
    it('a mesma conta em dois itens: uma vez só', async () => {
      moderacao = com(deConta(), deConta([umaConta()], { item: 'fraude:x', tipo: 'fraude' }))
      await abrir()
      expect(vezes()).toBe(1)
    })
    it('liberada na mesma tela: some', async () => {
      moderacao = com(deConta())
      await abrir()
      b('Liberar conta').click()
      escrever('Relatos conferidos.')
      decidir = () => { moderacao = com(deConta([livre()])); return { rotulo: 'Conta liberada', efeito: 'As ações voltam a contar.' } }
      await enviar()
      expect(caixa().textContent).toContain('Não está em observação')
      expect(vezes()).toBe(0)
    })
  })
  it('a última revisão da conta não se diz decisão: suspensão e banimento não entram nela', async () => {
    moderacao = com(deConta([umaConta({ ultima_revisao: { decisao: 'manter', rotulo: 'Observação mantida', motivo: 'Conferido.', criado_em: '2026-12-21T12:00:00Z' } })]))
    await abrir()
    expect(caixa().textContent).toContain('Última revisão da conta: Observação mantida, em ')
    expect(caixa().textContent).toContain('Motivo: Conferido.')
    expect(caixa().textContent).not.toContain('Última decisão')
  })
  it('a última decisão, do servidor', async () => {
    moderacao = com(); extraDaFicha = { linha_do_tempo: { eventos: [], ciclos: [], decisoes: [{ acao: 'recusa', rotulo: 'Relato recusado', motivo: 'Repetido', ator_nome: 'Bia', criado_em: '2026-12-21T12:00:00Z' }] } }
    await abrir()
    const nota = caixa().querySelector('.last-review')
    for (const x of ['Relato recusado', 'Repetido', 'Bia · 21/12/2026']) expect(nota.textContent).toContain(x)
  })
})

describe('a conta e o trecho na ficha', () => {
  it('o número abre a atividade com o motivo; "Ver trecho", no mapa, no trecho do sinal', async () => {
    moderacao = com(deConta([umaConta({ sinais: [sinal('s1'), deslocamento({ criado_em: '2026-12-20T12:00:00Z' })] })], { causa: 'deslocamento', causa_rotulo: 'Deslocamento atípico' }))
    await abrir()
    expect(caixa().textContent).toContain('5,4 km em 1 min')
    caixa().querySelector('.account-link').click()
    caixa().querySelector('.travel-link').click()
    expect(atividades.map((a) => [a.conta.conta_id, a.direto, a.trecho])).toEqual([[CONTA, false, { de_evento: 'relato:a', ate_evento: 'relato:b' }], [CONTA, true, { de_evento: 'relato:a', ate_evento: 'relato:b' }]])
    expect(atividades[0].alerta).toEqual({ rotulo: 'Deslocamento atípico', dia: '2026-12-20', evidencia: '5,4 km em 1 min' })
    expect(atividades[0].principal).toBe(undefined)
    expect(atividades[0].reserva().id).toBe('case-title')
  })
  it('com vários trechos, o número abre o mesmo da linha da fila; cada "Ver trecho", o dele', async () => {
    const outro = deslocamento({ sinal_id: 's9', evidencia: { metros: 5405, minutos: 1, de_evento: 'relato:c', ate_evento: 'relato:d' } })
    moderacao = com(deConta([umaConta({ sinais: [deslocamento(), outro] })], { causa: 'deslocamento', causa_rotulo: 'Deslocamento atípico', deslocamento: { de_evento: 'relato:c', ate_evento: 'relato:d' } }))
    await abrir()
    caixa().querySelector('.account-link').click()
    for (const b of caixa().querySelectorAll('.travel-link')) b.click()
    expect(atividades.map((a) => a.trecho.ate_evento)).toEqual(['relato:d', 'relato:b', 'relato:d'])
  })
  it('as contas ligadas também abrem, sem emprestar o motivo da outra; a excluída é só texto', async () => {
    moderacao = com(deConta([umaConta({ sinais: [sinal('s1', { contas_ligadas: [{ conta_id: '99999999-0', apelido: 'beto' }, { excluida: true }] })] })]))
    await abrir()
    const links = caixa().querySelectorAll('.account-link')
    expect(links.map((x) => x.textContent)).toEqual(['Conta #abcdef12', 'Conta #99999999'])
    expect(caixa().textContent).toContain('Com Conta #99999999 · beto, Conta excluída')
    links[1].click()
    expect(atividades[0]).toMatchObject({ conta: { conta_id: '99999999-0' }, alerta: null })
  })
  it('sem Moderação R, nenhum dos dois, ainda que a resposta os trouxesse', async () => {
    moderacao = com(deConta([umaConta({ sinais: [deslocamento()] })]))
    await abrir({ letras: { lista: 'RW' } })
    const s = document.querySelector('dialog#sheet')
    expect([s.querySelectorAll('.account-link').length, s.querySelectorAll('.travel-link').length]).toEqual([0, 0])
  })
})

describe('formulário', () => {
  it('mostra o efeito, conta os caracteres e só libera com motivo', async () => {
    await abrir()
    b('Aprovar').click()
    expect(form().textContent).toContain('Efeito de Aprovar')
    expect(form().querySelector('h3').textContent).toBe('Aprovar relato')
    const enviarB = () => form().querySelectorAll('button').at(-1)
    expect([enviarB().textContent, enviarB().disabled, area().maxLength]).toEqual(['Confirmar aprovação', true, 500])
    expect(document.activeElement).toBe(area())
    escrever('   ')
    expect(enviarB().disabled).toBe(true)
    escrever('Conferido')
    expect(enviarB().disabled).toBe(false)
    expect(form().textContent).toContain('9/500')
    expect(form().textContent).not.toContain('navegador')
  })
  it('Cancelar fecha, devolve o foco e limpa o motivo', async () => {
    await abrir()
    b('Recusar').click()
    escrever('x')
    comTexto(form(), 'button', 'Cancelar').click()
    expect(form()).toBe(null)
    expect(document.activeElement).toBe(b('Recusar'))
    b('Recusar').click()
    expect(area().value).toBe('')
  })
  it('abrir a decisão de outro item fecha esta, um formulário por vez, e o texto volta', async () => {
    moderacao = com(publicacao(), denuncia())
    await abrir()
    b('Aprovar').click(); escrever('Meia frase')
    b('Ocultar relato').click()
    expect(document.querySelectorAll('form#decision')).toHaveLength(1)
    expect(area().value).toBe('')
    b('Aprovar').click()
    expect(area().value).toBe('Meia frase')
  })
  it('na publicação o título é o do kit, e o botão continua curto; no conserto, na denúncia e na conta, o do servidor', async () => {
    const conserto = publicacao({ item: 'problema:id-1:resolucao', causa: 'resolucao', motivo_fila: 'resolucao' })
    const titulos = []
    for (const [item, rotulo] of [[publicacao(), 'Recusar'], [conserto, 'Recusar'], [denuncia(), 'Ocultar relato'], [deConta(), 'Liberar conta']]) {
      moderacao = com(item)
      await abrir()
      b(rotulo).click()
      titulos.push(form().querySelector('h3').textContent)
      fecharTodos(); desmontarTudo(); await assentar()
    }
    expect(titulos).toEqual(['Recusar relato', 'Recusar', 'Ocultar relato', 'Liberar conta'])
  })
  it('fraude com duas contas: cada uma com a sua caixa, a sua decisão e os seus sinais', async () => {
    const outra = '99999999-0000-0000-0000-000000000000'
    decidir = () => ({ caso: 'mantida', rotulo: 'Observação mantida', efeito: 'Nenhum problema mudou.' })
    moderacao = com(deConta([
      umaConta({ conta_id: CONTA, estado_esperado: { conta: 1 } }),
      umaConta({ conta_id: outra, apelido: 'beto', estado_esperado: { conta: 2 }, sinais: [sinal('s2')], decisoes_permitidas: [dec('liberar', 'Liberar conta', 'Voltam.', { sinais: ['s2'] }), dec('manter', 'Manter em observação', 'Continua.', { sinais: ['s2'] })] }),
    ], { item: 'fraude:id-1', tipo: 'fraude', causa: 'grupinho', causa_rotulo: 'Atuação em grupo' }))
    await abrir()
    expect(caixa().querySelectorAll('.signal')).toHaveLength(3)
    const liberar = caixa().querySelectorAll('button').filter((x) => x.textContent === 'Liberar conta')
    expect(liberar).toHaveLength(2)
    liberar[0].click(); escrever('Da primeira')
    liberar[1].click()
    expect(document.querySelectorAll('form#decision')).toHaveLength(1)
    expect(form().textContent).toContain('A decisão se aplica à conta #99999999.')
    escrever('Da segunda'); await enviar()
    expect(decisoes()).toHaveLength(1)
    expect(decisoes()[0].args).toMatchObject({ p_usuario: outra, p_sinais: ['s2'], p_estado_esperado: { conta: 2 }, p_motivo: 'Da segunda' })
    caixa().querySelectorAll('button').filter((x) => x.textContent === 'Liberar conta')[0].click()
    expect(area().value).toBe('Da primeira')
  })
  it('verificação: Continua aberto e, em Alterar status, Resolvido ou Falso', async () => {
    moderacao = com(verificacao())
    await abrir()
    expect(caixa().querySelectorAll('button').map((x) => x.textContent)).toEqual(['Continua aberto', 'Alterar status'])
    b('Alterar status').click()
    const s = form().querySelector('select')
    expect(s.children.map((o) => o.value)).toEqual(['', 'resolvido', 'falso'])
    escrever('Fui lá')
    expect(form().querySelectorAll('button').at(-1).disabled).toBe(true)
    s.value = 'falso'; form().disparar('change')
    expect(form().textContent).toContain('Efeito de Falso')
    expect(form().querySelectorAll('button').at(-1).className).toContain('danger')
    await enviar()
    expect(decisoes()[0].args).toMatchObject({ p_motivo_fila: 'verificacao', p_decisao: 'falso' })
  })
  it('conta fora de observação: "Colocar em observação", nunca "Manter", e nada de "a situação não muda"', async () => {
    moderacao = com(deConta([umaConta({ em_observacao: false, observacao_desde: null, decisoes_permitidas: [dec('liberar', 'Sinal revisado, sem restrição', 'Nada muda.', { sinais: ['s1'] }), dec('manter', 'Colocar em observação', 'As ações deixam de contar até a equipe liberar.', { sinais: ['s1'] })] })]))
    await abrir()
    expect(caixa().textContent).not.toMatch(/Manter/)
    b('Colocar em observação').click()
    expect(form().textContent).toContain('A decisão se aplica à conta #abcdef12.')
    expect(form().textContent).toContain('deixam de contar até a equipe liberar')
    expect(form().textContent).not.toContain('A situação do relato não muda')
  })
})

describe('envio', () => {
  it('ocorrência: argumentos exatos, com o estado como veio, e um envio só', async () => {
    const lenta = adiada(); decidir = () => lenta.promessa
    await abrir()
    b('Aprovar').click(); escrever('  Conferido  ')
    await enviar(); await enviar()
    expect(decisoes()).toHaveLength(1)
    const { p_operacao, ...args } = decisoes()[0].args
    expect(p_operacao).toMatch(/^[0-9a-f-]{36}$/)
    expect(args).toEqual({ p_problema: 'id-1', p_motivo_fila: 'publicacao', p_decisao: 'aprovar', p_motivo: 'Conferido', p_estado_esperado: ESTADO })
    expect(args.p_estado_esperado).toBe(ESTADO)
    moderacao = com()
    lenta.ok({ situacao_painel_antes: 'validacao', situacao_painel_depois: 'validacao' })
    await assentar()
    expect(leituras()).toBe(2)
    expect(aoDecidir).toHaveBeenCalledTimes(1)
    expect(form()).toBe(null)
    expect(caixa().textContent).toContain('A situação continua Em validação.')
  })
  it('relato e conta: cada um na sua RPC', async () => {
    moderacao = com(denuncia(), deConta())
    decidir = (n) => (n === 'admin_decidir_relato' ? { decisao: 'ocultado', denuncias_encerradas: 2, oculto: true } : { caso: 'liberada', rotulo: 'Conta liberada', efeito: 'Pela regra automática, 1 problema mudou de situação.' })
    await abrir()
    b('Ocultar relato').click(); escrever('Ofensa'); await enviar()
    expect(decisoes()[0]).toMatchObject({ nome: 'admin_decidir_relato', args: { p_relato: 'r1', p_decisao: 'ocultar', p_estado_esperado: { denuncias: ['d1'] } } })
    expect(caixa().textContent).toContain('2 denúncias encerradas')
    b('Liberar conta').click(); escrever('Engano'); await enviar()
    expect(decisoes()[1]).toMatchObject({ nome: 'admin_decidir_conta', args: { p_usuario: CONTA, p_decisao: 'liberar', p_sinais: ['s1'], p_estado_esperado: { em_observacao: true } } })
    expect(caixa().textContent).toContain('1 problema mudou de situação')
  })
  it('falha de rede: a mesma operação na nova tentativa; outro motivo ou decisão, outra operação', async () => {
    decidir = () => { throw new Error('Failed to fetch') }
    await abrir()
    b('Aprovar').click(); escrever('Um'); await enviar()
    expect(form().textContent).toContain('Sem conexão')
    expect(area().value).toBe('Um')
    await enviar()
    escrever('Dois'); await enviar()
    comTexto(form(), 'button', 'Cancelar').click()
    b('Recusar').click(); escrever('Dois'); await enviar()
    const ops = decisoes().map((c) => c.args.p_operacao)
    expect(ops[1]).toBe(ops[0])
    expect(new Set(ops).size).toBe(3)
  })
  it('a nova tentativa vale também depois de fechar e reabrir a ficha', async () => {
    decidir = () => { throw new Error('Failed to fetch') }
    await abrir()
    b('Aprovar').click(); escrever('Um'); await enviar()
    fecharTodos(); await assentar()
    await abrir()
    expect(area().value).toBe('Um')
    await enviar()
    expect(decisoes()[1].args.p_operacao).toBe(decisoes()[0].args.p_operacao)
  })
  it('estado_mudou: diz, relê a ficha, guarda o motivo e leva o estado novo com outra operação', async () => {
    decidir = () => { throw new Error('estado_mudou') }
    await abrir()
    b('Aprovar').click(); escrever('Conferido')
    const novo = { status: 'outro' }
    moderacao = com(publicacao({ estado_esperado: novo }))
    await enviar()
    expect(leituras()).toBe(2)
    expect(aoDecidir).toHaveBeenCalledTimes(1)
    expect(form().textContent).toContain('Este caso mudou enquanto você decidia. Confira a ficha atualizada antes de decidir.')
    expect(area().value).toBe('Conferido')
    await enviar()
    expect(decisoes()[1].args.p_estado_esperado).toBe(novo)
    expect(decisoes()[1].args.p_operacao).not.toBe(decisoes()[0].args.p_operacao)
  })
  it('estado_mudou e o item saiu da fila: o motivo continua à vista, até descartar', async () => {
    decidir = () => { throw new Error('estado_mudou') }
    await abrir()
    b('Aprovar').click(); escrever('Conferido'); moderacao = com()
    await enviar()
    expect(form()).toBe(null)
    expect(caixa().textContent).toContain('Conferido')
    expect(caixa().textContent).toContain('Este caso mudou enquanto você decidia')
    b('Descartar').focus()
    b('Descartar').click()
    expect(caixa().textContent).not.toContain('Conferido')
    expect(caixa().textContent).toContain('Aguardando validação da comunidade')
    expect(document.activeElement.id).toBe('case-title')
  })
  it('descartar com outra decisão à vista: o foco vai para ela', async () => {
    decidir = () => { throw new Error('estado_mudou') }
    await abrir()
    b('Aprovar').click(); escrever('Conferido'); moderacao = com()
    extraDaFicha = { linha_do_tempo: { eventos: [], ciclos: [], decisoes: [{ acao: 'recusa', rotulo: 'Publicação recusada', motivo: 'Repetido', ator_nome: 'Bia', criado_em: '2026-12-21T12:00:00Z' }] } }
    await enviar()
    b('Descartar').click()
    expect(document.activeElement.className).toBe('last-review')
    expect(document.activeElement.textContent).toContain('Publicação recusada')
  })
  it('os outros erros do servidor têm texto próprio', async () => {
    const textos = []
    for (const e of ['motivo_obrigatorio', 'decisao_invalida', 'nao_elegivel', 'alvo_da_equipe']) {
      decidir = () => { throw new Error(e) }
      await abrir()
      if (!form()) b('Aprovar').click()
      escrever('x'); await enviar()
      textos.push(form().querySelector('.exp-erro').textContent)
      fecharTodos(); await assentar()
    }
    expect(new Set(textos).size).toBe(4)
    expect(textos.join()).not.toContain('Algo deu errado')
  })
})

describe('fora de ordem', () => {
  it('resposta com outra ficha aberta: não mexe nela, atualiza a fila e diz qual foi', async () => {
    const lenta = adiada(); decidir = () => lenta.promessa
    await abrir()
    b('Aprovar').click(); escrever('Conferido'); await enviar()
    document.querySelector('dialog#sheet').querySelector('#nextrec').click(); await assentar()
    const antes = leituras()
    lenta.ok({ situacao_painel_antes: 'validacao', situacao_painel_depois: 'aberto' }); await assentar()
    expect(leituras()).toBe(antes)
    expect(aoDecidir).toHaveBeenCalledTimes(1)
    expect(document.querySelector('dialog#sheet').textContent).toContain('JO-00001')
  })
  it('falha com a ficha fechada: aviso com o protocolo', async () => {
    const lenta = adiada(); decidir = () => lenta.promessa
    await abrir()
    b('Aprovar').click(); escrever('Conferido'); await enviar()
    fecharTodos(); await assentar()
    lenta.falha(new Error('Failed to fetch')); await assentar()
    const dito = avisar.mock.calls.flat().join()
    expect(dito).toContain('Não foi possível confirmar se a decisão sobre JO-00001 foi registrada.')
    expect(dito).not.toContain('não foi registrada')
    expect(aoDecidir).toHaveBeenCalledTimes(1)
  })
  it.each([['Failed to fetch'], ['erro que o painel não conhece']])('sem resposta certa (%s), no formulário: a dúvida é dita, a fila é relida e a tentativa leva a mesma operação', async (erro) => {
    decidir = () => { throw new Error(erro) }
    await abrir()
    b('Aprovar').click(); escrever('Conferido'); await enviar()
    expect(form().querySelector('.exp-erro').textContent).toContain('Não foi possível confirmar se a decisão foi registrada.')
    expect(aoDecidir).toHaveBeenCalledTimes(1)
    expect(leituras()).toBe(1)
    await enviar()
    expect(decisoes()[1].args.p_operacao).toBe(decisoes()[0].args.p_operacao)
  })
  it('recusa do servidor com a ficha fechada: aí sim, "não foi registrada"', async () => {
    const lenta = adiada(); decidir = () => lenta.promessa
    await abrir()
    b('Aprovar').click(); escrever('Conferido'); await enviar()
    fecharTodos(); await assentar()
    lenta.falha(new Error('nao_elegivel')); await assentar()
    expect(avisar.mock.calls.flat().join()).toContain('A decisão sobre JO-00001 não foi registrada.')
  })
  it('troca de conta: o motivo some, e a resposta atrasada não diz nem recarrega nada', async () => {
    const lenta = adiada(); decidir = () => lenta.promessa
    await abrir()
    b('Aprovar').click(); escrever('segredo'); await enviar()
    desmontarTudo(); await assentar()
    lenta.ok({}); await assentar()
    expect(aoDecidir).not.toHaveBeenCalled()
    expect(avisar).not.toHaveBeenCalled()
    await abrir()
    expect(form()).toBe(null)
    expect(document.body.textContent).not.toContain('segredo')
  })
})

describe('resposta com a ficha em outra aba', () => {
  const sheet = () => document.querySelector('dialog#sheet')
  const aba = (t) => comTexto(sheet(), 'button', t).click()
  const aviso = () => sheet().querySelector('.ficha-aviso')
  const enviarEIrPara = async (t) => {
    const lenta = adiada(); decidir = () => lenta.promessa
    await abrir()
    b('Aprovar').click(); escrever('Conferido'); await enviar()
    aba(t)
    return lenta
  }
  it('Notas: diz o resultado e não mexe em quem está escrevendo; em Resumo, a ficha nova', async () => {
    const lenta = await enviarEIrPara('Notas')
    const nota = sheet().querySelector('textarea')
    nota.focus(); nota.value = 'Meia no'; nota.disparar('input')
    moderacao = com()
    lenta.ok({ situacao_painel_antes: 'validacao', situacao_painel_depois: 'aberto' }); await assentar()
    expect([aviso().hidden, aviso().textContent]).toEqual([false, 'Decisão registrada: JO-00001. A situação passou de Em validação para Em aberto.'])
    expect(aviso().className).toContain('certo')
    expect(sheet().querySelector('textarea')).toBe(nota)
    expect(nota.value).toBe('Meia no')
    expect(document.activeElement).toBe(nota)
    expect(leituras()).toBe(2)
    aba('Resumo')
    expect(b('Aprovar')).toBe(null)
    expect(caixa().textContent).toContain('A situação passou de Em validação para Em aberto.')
  })
  it('Notas: a nota salva depois da releitura aparece na lista', async () => {
    const lenta = await enviarEIrPara('Notas')
    lenta.ok({ situacao_painel_antes: 'validacao', situacao_painel_depois: 'aberto' }); await assentar()
    const nota = sheet().querySelector('textarea')
    decidir = () => ({ autor_nome: 'Bia', criado_em: '2026-12-22T12:00:00Z', texto: 'Fui ao local' })
    nota.value = 'Fui ao local'; nota.disparar('input')
    sheet().querySelector('form#draft').disparar('submit', { preventDefault() {} }); await assentar()
    expect(sheet().querySelector('div#log').textContent).toContain('Fui ao local')
  })
  it.each(['Notas', 'Histórico'])('%s: a recusa do servidor é dita, e o motivo espera em Resumo', async (t) => {
    const lenta = await enviarEIrPara(t)
    lenta.falha(new Error('estado_mudou')); await assentar()
    expect(aviso().hidden).toBe(false)
    expect(aviso().textContent).toContain('A decisão sobre JO-00001 não foi registrada. Este caso mudou')
    expect(aviso().className).not.toContain('certo')
    aba('Resumo')
    expect(area().value).toBe('Conferido')
  })
  it('Histórico: a resposta perdida é dita como dúvida', async () => {
    const lenta = await enviarEIrPara('Histórico')
    lenta.falha(new Error('Failed to fetch')); await assentar()
    expect(aviso().textContent).toContain('Não foi possível confirmar se a decisão foi registrada.')
    expect(aoDecidir).toHaveBeenCalledTimes(1)
  })
  it('Resumo aberto no meio da releitura: nunca o caso antigo', async () => {
    const lenta = await enviarEIrPara('Notas')
    const leitura = adiada(); moderacao = leitura.promessa
    lenta.ok({ situacao_painel_antes: 'validacao', situacao_painel_depois: 'aberto' }); await assentar()
    aba('Resumo')
    expect(sheet().textContent).not.toContain('Publicação em análise')
    expect(aviso().textContent).toContain('Decisão registrada')
    leitura.ok(com()); await assentar()
    expect(caixa().textContent).toContain('A situação passou de')
  })
  it('a releitura falhou: o resultado continua dito, e Resumo oferece nova tentativa', async () => {
    const lenta = await enviarEIrPara('Notas')
    moderacao = Promise.reject(new Error('Failed to fetch')); moderacao.catch(() => {})
    lenta.ok({ situacao_painel_antes: 'validacao', situacao_painel_depois: 'aberto' }); await assentar()
    expect(aviso().textContent).toContain('Decisão registrada')
    expect(sheet().querySelector('form#draft')).not.toBe(null)
    aba('Resumo')
    moderacao = com()
    comTexto(sheet(), 'button', 'Tentar').click(); await assentar()
    expect(caixa().textContent).toContain('A situação passou de')
  })
  it('a releitura falhou com o Histórico à vista: nem ele nem o cabeçalho mostram o caso antigo, e dá para tentar de novo', async () => {
    const lenta = await enviarEIrPara('Histórico')
    expect(sheet().textContent).toContain('Em validação')
    moderacao = Promise.reject(new Error('Failed to fetch')); moderacao.catch(() => {})
    lenta.ok({ situacao_painel_antes: 'validacao', situacao_painel_depois: 'aberto' }); await assentar()
    expect(sheet().querySelector('.timeline')).toBe(null)
    expect(sheet().querySelector('.iconsline').hidden).toBe(true)
    expect(aviso().textContent).toContain('Decisão registrada')
    moderacao = com(); extraDaFicha = { situacao: 'aberto' }
    comTexto(sheet(), 'button', 'Tentar').click(); await assentar()
    expect(sheet().querySelector('.timeline')).not.toBe(null)
    expect([sheet().querySelector('.iconsline').hidden, sheet().querySelector('.iconsline').textContent.includes('Em aberto')]).toEqual([false, true])
  })
  it.each([['Próxima', 'nextrec'], ['Fechar', 'dismiss']])('%s antes de a releitura terminar: a decisão é dita, com o protocolo', async (_n, botaoId) => {
    await abrir()
    b('Aprovar').click(); escrever('Conferido')
    const leitura = adiada(); moderacao = leitura.promessa
    await enviar()
    moderacao = com()
    sheet().querySelector('button#' + botaoId).click(); await assentar()
    leitura.ok(com()); await assentar()
    const dito = botaoId === 'nextrec' ? aviso().textContent : avisar.mock.calls.flat().join()
    expect(dito).toBe('Decisão registrada: JO-00001. A situação passou de Em validação para Em aberto.')
    if (botaoId === 'nextrec') expect(aviso().className).toContain('certo')
  })
  it('a decisão já dita não volta na ficha seguinte', async () => {
    await abrir()
    b('Aprovar').click(); escrever('Conferido'); moderacao = com()
    await enviar()
    sheet().querySelector('button#nextrec').click(); await assentar()
    expect(aviso().hidden).toBe(true)
  })
  it('em Resumo, a releitura falhou: o resultado também é dito', async () => {
    await abrir()
    b('Aprovar').click(); escrever('Conferido')
    moderacao = Promise.reject(new Error('Failed to fetch')); moderacao.catch(() => {})
    await enviar()
    expect(aviso().textContent).toContain('Decisão registrada: JO-00001.')
  })
})

describe('ficha da conta sem ocorrência', () => {
  const abrirDaConta = async (letras = { lista: 'RW', moderacao: 'RW' }) => { abrirConta({ item: 'conta:' + CONTA, conta_id: CONTA, apelido: 'ana' }, base(letras)); await assentar() }
  it('mostra o detalhe, decide e, quando a conta sai da fila, diz o efeito no lugar de um erro', async () => {
    detalhe = () => deConta([umaConta({ sinais: [], decisoes_permitidas: [dec('liberar', 'Liberar conta', 'Voltam.', { sinais: [] })] })], { pendente: false, problema: null })
    decidir = () => ({ caso: 'liberada', rotulo: 'Conta liberada', efeito: 'Nenhum problema mudou de situação.' })
    await abrirDaConta()
    b('Liberar conta').click(); escrever('Tudo certo')
    detalhe = () => { throw new Error('nao_encontrado') }
    await enviar()
    expect(decisoes()[0].args.p_sinais).toEqual([])
    expect(caixa().textContent).toContain('Nenhum problema mudou de situação.')
    expect(document.querySelector('dialog#sheet').textContent).not.toContain('Não encontramos')
    expect(aoDecidir).toHaveBeenCalledTimes(1)
  })
  it('decidiu, mas a releitura falhou: o resultado é dito', async () => {
    detalhe = () => deConta(undefined, { problema: null })
    decidir = () => ({ caso: 'liberada', rotulo: 'Conta liberada', efeito: 'Nenhum problema mudou de situação.' })
    await abrirDaConta()
    b('Liberar conta').click(); escrever('Tudo certo')
    detalhe = () => { throw new Error('Failed to fetch') }
    await enviar()
    expect(document.querySelector('dialog#sheet').querySelector('.ficha-aviso').textContent).toContain('Decisão registrada: Conta #abcdef12.')
  })
  it('só leitura: sem controles', async () => {
    detalhe = () => deConta(undefined, { problema: null })
    await abrirDaConta({ lista: 'R', moderacao: 'R' })
    expect(caixa().textContent).toContain('12 ações em 5 minutos')
    soConsulta(['Ver histórico da conta #abcdef12'])
  })
  it('só leitura, com deslocamento: os dois botões de consulta e nenhum controle', async () => {
    detalhe = () => deConta([umaConta({ sinais: [deslocamento()] })], { problema: null, causa: 'deslocamento', causa_rotulo: 'Deslocamento atípico' })
    await abrirDaConta({ lista: 'R', moderacao: 'R' })
    soConsulta(['Ver histórico da conta #abcdef12', 'Ver trecho no mapa da conta #abcdef12'])
  })
  it('sem motivo conhecido, o título é o nome da fila, como na lista, e nunca "null"', async () => {
    detalhe = () => deConta([umaConta({ sinais: [] })], { problema: null, pendente: false, causa: null, causa_rotulo: null, explicacao: null })
    await abrirDaConta()
    const sinal = document.querySelector('.signal')
    expect(sinal.querySelector('b').textContent).toBe('Contas suspeitas')
    expect(sinal.textContent).not.toContain('null')
  })
})

describe('suspender e banir', () => {
  const PEN = { lista: 'RW', moderacao: 'RW', penalidades: 'RW' }
  const suspensa = (extra = {}) => ({ penalidade_id: 5, conta: { conta_id: CONTA, apelido: 'ana' }, tipo: 'suspensao', dias: 7, inicio: '2026-12-20T18:30:00Z', termina_em: '2026-12-27T18:30:00Z', motivo: 'Antes', situacao: 'ativa', versao: 1, ...extra })
  const aplicadas = () => chamadas.filter((c) => c.nome === 'admin_penalidade_aplicar').map((c) => c.args)
  const ligar = (d) => form().querySelectorAll('button').find((x) => x.dataset.days === String(d))
  const outros = () => form().querySelector('input')
  const digitar = (v) => { outros().value = v; form().disparar('input') }
  const submeter = () => form().querySelectorAll('button').at(-1)
  const ate = () => form().querySelector('p#until').textContent
  const passar = (ms) => { const t = performance.now() + ms; vi.spyOn(performance, 'now').mockImplementation(() => t) }
  // Um clique no botão de enviar, como o navegador faz: se ninguém o impede, o formulário é enviado.
  const clicar = async (bt = submeter(), ev = {}) => {
    let impedido = false
    if (!bt.disabled) bt.disparar('click', { detail: 1, timeStamp: performance.now(), preventDefault() { impedido = true }, ...ev })
    if (!impedido && !bt.disabled && bt.type === 'submit') form().disparar('submit', { preventDefault() {} })
    await assentar()
  }
  beforeEach(() => {
    moderacao = com(deConta())
    decidir = (_n, a) => ({ penalidade_id: 9, conta_id: a.p_usuario, tipo: a.p_tipo, dias: a.p_dias, inicio: '2026-12-22T18:31:00Z', termina_em: a.p_dias ? '2026-12-29T18:31:00Z' : null, agora: '2026-12-22T18:31:00Z', versao: 1, problemas_mudaram: a.p_dias ? 0 : 2 })
  })

  it('só com Penalidades W; sem R, nem se pergunta pela penalidade', async () => {
    await abrir()
    expect([b('Suspender conta'), b('Banir conta'), chamadas.some((c) => c.nome === 'admin_penalidades_listar')]).toEqual([null, null, false])
    fecharTodos(); await assentar()
    ativas = () => ({ itens: [suspensa()], total: 1, agora: '2026-12-22T18:30:00Z' })
    await abrir({ letras: { ...PEN, penalidades: 'R' } })
    expect([b('Suspender conta'), b('Banir conta')]).toEqual([null, null])
    expect(caixa().textContent).toContain('Conta suspensa até 27/12/2026, 15:30.')
  })
  it('Penalidades W sem Moderação W: as sanções aparecem, as decisões não', async () => {
    await abrir({ letras: { lista: 'R', moderacao: 'R', penalidades: 'RW' } })
    expect([b('Liberar conta'), Boolean(b('Suspender conta')), Boolean(b('Banir conta'))]).toEqual([null, true, true])
  })
  it('pergunta pela conta certa e não oferece nada enquanto não sabe', async () => {
    const lenta = adiada(); ativas = () => lenta.promessa
    await abrir({ letras: PEN })
    expect(chamadas.find((c) => c.nome === 'admin_penalidades_listar').args).toEqual({ p_filtros: { aba: 'ativas', busca: '#' + CONTA }, p_pagina: 1 })
    expect([b('Suspender conta'), Boolean(b('Liberar conta'))]).toEqual([null, true])
    lenta.ok({ itens: [], agora: '2026-12-22T18:30:00Z' }); await assentar()
    expect(b('Suspender conta')).toBeTruthy()
  })
  it('não conseguiu saber: diz, não oferece e deixa tentar de novo', async () => {
    ativas = () => { throw new Error('Failed to fetch') }
    await abrir({ letras: PEN })
    expect(caixa().textContent).toContain('Não foi possível conferir se a conta já tem penalidade.')
    expect(b('Banir conta')).toBe(null)
    ativas = () => ({ itens: [], agora: '2026-12-22T18:30:00Z' })
    b('Tentar novamente').click(); await assentar()
    expect(b('Banir conta')).toBeTruthy()
  })
  it('já suspensa: diz até quando e só oferece banir, dizendo que a suspensão não volta', async () => {
    ativas = () => ({ itens: [suspensa()], agora: '2026-12-22T18:30:00Z' })
    await abrir({ letras: PEN })
    expect(b('Suspender conta')).toBe(null)
    b('Banir conta').click()
    expect(form().textContent).toMatch(/suspensão atual termina.*não volta/)
  })
  it('já banida: só diz', async () => {
    ativas = () => ({ itens: [suspensa({ tipo: 'banimento', dias: null, termina_em: null })], agora: '2026-12-22T18:30:00Z' })
    await abrir({ letras: PEN })
    expect(caixa().textContent).toContain('Conta banida.')
    expect([b('Suspender conta'), b('Banir conta')]).toEqual([null, null])
  })
  it('pessoa da equipe: explica no lugar dos botões; conta excluída: nada', async () => {
    moderacao = com(deConta([umaConta({ da_equipe: true })]))
    await abrir({ letras: PEN })
    expect(b('Banir conta')).toBe(null)
    expect(caixa().textContent).toMatch(/desative.*antes de suspender ou banir/i)
    fecharTodos(); await assentar()
    chamadas = []
    moderacao = com(deConta([umaConta({ excluida: true, conta_id: undefined, decisoes_permitidas: [] })]))
    await abrir({ letras: PEN })
    expect([b('Banir conta'), chamadas.some((c) => c.nome === 'admin_penalidades_listar')]).toEqual([null, false])
  })
  it('a mesma conta em dois itens: um bloco de sanção só', async () => {
    moderacao = com(deConta(), deConta(undefined, { item: 'fraude:id-1', tipo: 'fraude' }))
    await abrir({ letras: PEN })
    expect(caixa().querySelectorAll('button').filter((x) => x.textContent === 'Banir conta')).toHaveLength(1)
  })
  it('suspender: 7 dias de início, atalhos, e "Outro" só com inteiros de 1 a 365', async () => {
    await abrir({ letras: PEN })
    b('Suspender conta').click()
    expect(form().querySelector('h3').textContent).toBe('Suspender conta')
    expect(document.activeElement).toBe(ligar(7))
    expect(ligar(7).getAttribute('aria-pressed')).toBe('true')
    expect(ate()).toBe('Reativação prevista em 29/12/2026, 15:30')
    ligar(1).click()
    expect([ate(), ligar(7).getAttribute('aria-pressed')]).toEqual(['Reativação prevista em 23/12/2026, 15:30', 'false'])
    escrever('Conferi')
    ligar(0).click()
    expect([document.activeElement, submeter().disabled, ate()]).toEqual([outros(), true, 'Escolha de 1 a 365 dias inteiros.'])
    for (const v of ['0', '366', '1.5', '-3', '1e2x', '']) { digitar(v); expect(submeter().disabled, v).toBe(true) }
    for (const v of ['1', '365']) { digitar(v); expect(submeter().disabled, v).toBe(false) }
  })
  it('ao abrir, o formulário para 8 px abaixo do alto da ficha, pela conta do kit; a ajuda é a do kit', async () => {
    await abrir({ letras: PEN })
    const corpo = caixa().closest('.casebody')
    corpo.offsetTop = 243
    const criar = document.createElement
    document.createElement = (n) => Object.assign(criar(n), n === 'form' ? { offsetTop: 460 } : {})
    try { b('Suspender conta').click() } finally { document.createElement = criar }
    expect(corpo.scrollTop).toBe(460 - 243 - 8)
    expect(form().querySelector('#decision-help').textContent).toBe('O motivo ficará no histórico administrativo.0/500')
  })
  it('duas etapas: revisar não envia; Editar volta com tudo; confirmar envia e mostra o término do servidor', async () => {
    await abrir({ letras: PEN })
    b('Suspender conta').click()
    expect(submeter().disabled).toBe(true)
    escrever('  Conferi  '); await enviar()
    expect(aplicadas()).toEqual([])
    const confirma = form().querySelector('.confirm-penalty')
    expect(confirma.hidden).toBe(false)
    expect(confirma.textContent).toMatch(/7 dias.*previsto.*29\/12\/2026, 15:30/)
    expect([submeter().textContent, submeter().className, document.activeElement.textContent]).toEqual(['Confirmar suspensão', 'primary danger', 'Editar'])
    passar(1000)
    document.activeElement.click()
    expect([area().value, document.activeElement, submeter().textContent]).toEqual(['  Conferi  ', area(), 'Revisar decisão'])
    await enviar(); await enviar()
    const { p_operacao, ...args } = aplicadas()[0]
    expect(p_operacao).toMatch(/^[0-9a-f-]{36}$/)
    expect(args).toEqual({ p_usuario: CONTA, p_tipo: 'suspensao', p_dias: 7, p_motivo: 'Conferi' })
    expect([aplicadas().length, aoDecidir.mock.calls.length, leituras()]).toEqual([1, 1, 2])
    expect(caixa().querySelector('.last-review').textContent).toContain('Conta #abcdef12 · Suspensa por 7 dias · Término em 29/12/2026, 15:31')
  })
  it('fraude com duas contas: a confirmação de suspender e a de banir dizem de quem é, com o apelido, no mesmo lugar', async () => {
    const duas = [[CONTA, 'Conta #abcdef12 · ana'], ['99999999-0000-0000-0000-000000000000', 'Conta #99999999 · beto']]
    moderacao = com(deConta(duas.map(([id], i) => umaConta({ conta_id: id, apelido: ['ana', 'beto'][i], sinais: [sinal('s' + i)] })), { item: 'fraude:id-1', tipo: 'fraude', causa: 'grupinho', causa_rotulo: 'Atuação em grupo' }))
    await abrir({ letras: PEN })
    for (const [i, [id, quem]] of duas.entries()) for (const escolha of ['Suspender conta', 'Banir conta']) {
      caixa().querySelectorAll('button').filter((x) => x.textContent === escolha)[i].click()
      escrever('Motivo ' + id); await enviar()
      const [topo, linha] = form().children
      expect([linha.tagName, linha.textContent, linha.hidden, form().querySelector('.confirm-penalty').hidden]).toEqual(['P', quem, false, false])
      expect(topo.textContent).toBe(escolha === 'Banir conta' ? 'Banir definitivamente' : 'Suspender conta')
      passar(1000); comTexto(form(), 'button', 'Editar').click(); passar(2000); comTexto(form(), 'button', 'Cancelar').click()
    }
  })
  it('banir: texto aprovado, sem dias no pedido, quantas ocorrências mudaram e o atalho para Penalidades', async () => {
    vi.stubGlobal('location', { hash: '#moderacao' })
    await abrir({ letras: PEN })
    b('Banir conta').click()
    expect([form().querySelector('h3').textContent, form().querySelector('fieldset')]).toEqual(['Banir definitivamente', null])
    escrever('Reincidência'); await enviar()
    expect(form().querySelector('.confirm-penalty').textContent).toContain('Os relatos da conta continuam no mapa, mas deixam de contar para publicar e resolver problemas.')
    expect(form().textContent).not.toMatch(/inalterados|perde o acesso/)
    await enviar()
    expect(aplicadas()[0]).toMatchObject({ p_tipo: 'banimento', p_dias: null })
    const nota = caixa().querySelector('.last-review')
    expect(nota.textContent).toContain('Conta #abcdef12 · Banida definitivamente')
    expect(nota.textContent).toContain('2 ocorrências mudaram de situação.')
    comTexto(nota, 'button', 'Ver penalidades da conta').click()
    expect(location.hash).toBe('#penalidades')
  })
  it('resposta perdida: não afirma, fica na confirmação e repete a mesma operação', async () => {
    const certo = decidir
    decidir = () => { throw new Error('Failed to fetch') }
    await abrir({ letras: PEN })
    b('Banir conta').click(); escrever('Um'); await enviar(); await enviar()
    expect(form().textContent).toContain('Não foi possível confirmar se a decisão foi registrada.')
    expect(submeter().textContent).toBe('Confirmar banimento')
    decidir = certo
    await enviar()
    expect(aplicadas()).toHaveLength(2)
    expect(aplicadas()[1].p_operacao).toBe(aplicadas()[0].p_operacao)
  })
  it('outra pessoa suspendeu antes: relê, diz e não oferece de novo; o motivo fica para banir', async () => {
    await abrir({ letras: PEN })
    b('Suspender conta').click(); escrever('Meu motivo'); await enviar()
    decidir = () => { throw new Error('ja_penalizada') }
    ativas = () => ({ itens: [suspensa()], agora: '2026-12-22T18:30:00Z' })
    await enviar(); await assentar()
    expect(form()).toBe(null)
    expect(caixa().textContent).toMatch(/já tem uma penalidade/)
    expect(b('Suspender conta')).toBe(null)
    b('Banir conta').click()
    expect(area().value).toBe('Meu motivo')
  })
  it('dias recusados pelo servidor: volta para a escolha, com o texto próprio', async () => {
    await abrir({ letras: PEN })
    b('Suspender conta').click(); escrever('x'); await enviar()
    decidir = () => { throw new Error('dias_invalidos') }
    await enviar()
    expect(form().querySelector('.confirm-penalty').hidden).toBe(true)
    expect(form().textContent).toMatch(/1 a 365 dias/)
  })
  it('Cancelar devolve o foco ao botão; reabrir a ficha traz a sanção por enviar', async () => {
    await abrir({ letras: PEN })
    b('Suspender conta').click()
    comTexto(form(), 'button', 'Cancelar').click()
    expect(document.activeElement).toBe(b('Suspender conta'))
    b('Suspender conta').click(); ligar(30).click(); escrever('Pela metade')
    fecharTodos(); await assentar()
    await abrir({ letras: PEN })
    expect([area().value, ligar(30).getAttribute('aria-pressed')]).toEqual(['Pela metade', 'true'])
  })
  it('o mesmo gesto não revisa e confirma, nem volta e cancela', async () => {
    for (const escolha of ['Banir conta', 'Suspender conta']) {
      await abrir({ letras: PEN })
      b(escolha).click(); escrever('Motivo'); await clicar(); await clicar(submeter(), { detail: 2 }); await clicar(submeter(), { detail: 3 })
      expect([aplicadas().length, submeter().className, submeter().disabled, submeter().getAttribute('aria-disabled')]).toEqual([0, 'primary danger', false, 'true'])
      const voltar = comTexto(form(), 'button', 'Editar')
      expect(voltar.getAttribute('aria-disabled')).toBe(null) // Editar não grava nem apaga: vale já
      await clicar(voltar); await clicar(voltar)
      expect([area().value, submeter().textContent, voltar.getAttribute('aria-disabled')]).toEqual(['Motivo', 'Revisar decisão', 'true'])
      passar(1000); await clicar(); passar(1000)
      fecharTodos(); await assentar()
    }
    await abrir({ letras: PEN })
    expect(submeter().getAttribute('aria-disabled')).toBe('true')
    passar(1000)
    await clicar(submeter(), { detail: 4 }) // quem insistiu: o navegador ainda soma os cliques
    expect(aplicadas()).toHaveLength(1)
  })
  it('decisão com motivo guardado: o clique que a abre não a confirma', async () => {
    await abrir({ letras: PEN })
    b('Liberar conta').click(); escrever('Guardado')
    fecharTodos(); await assentar(); await abrir({ letras: PEN })
    expect([submeter().disabled, submeter().getAttribute('aria-disabled')]).toEqual([false, 'true'])
    await clicar(); expect(decisoes()).toHaveLength(0)
    passar(1000); await clicar(submeter(), { detail: 2 })
    expect(decisoes()).toHaveLength(1)
  })
  it('depois de suspender, um atalho só para as penalidades', async () => {
    await abrir({ letras: PEN })
    b('Suspender conta').click(); escrever('x'); await enviar()
    ativas = () => ({ itens: [suspensa()], agora: '2026-12-22T18:30:00Z' })
    await enviar(); await assentar()
    expect(caixa().textContent).toContain('Conta suspensa até 27/12/2026, 15:30.')
    expect(caixa().querySelectorAll('button').filter((x) => x.textContent === 'Ver penalidades da conta')).toHaveLength(1)
  })
  it('suspensão com resposta perdida que valeu: confere de novo, e banir avisa que ela termina', async () => {
    await abrir({ letras: PEN })
    b('Suspender conta').click(); escrever('Um'); await enviar()
    decidir = () => { throw new Error('Failed to fetch') }
    ativas = () => ({ itens: [suspensa()], agora: '2026-12-22T18:30:00Z' })
    await enviar(); await assentar()
    expect(caixa().textContent).toContain('Conta suspensa até 27/12/2026, 15:30.')
    expect(caixa().textContent).toContain('Não foi possível confirmar se a decisão foi registrada.')
    expect([form(), b('Suspender conta')]).toEqual([null, null])
    b('Banir conta').click()
    expect(form().textContent).toMatch(/suspensão atual termina.*não volta/)
  })
  it('resposta perdida e conferência também: não oferece outra sanção sem saber; a mesma pode ser repetida', async () => {
    await abrir({ letras: PEN })
    b('Suspender conta').click(); escrever('Um'); await enviar()
    decidir = ativas = () => { throw new Error('Failed to fetch') }
    await enviar(); await assentar()
    expect([submeter().textContent, submeter().disabled]).toEqual(['Confirmar suspensão', false])
    expect(caixa().textContent).toContain('Não foi possível conferir se a conta já tem penalidade.')
    passar(1000); comTexto(form(), 'button', 'Editar').click(); passar(1000); comTexto(form(), 'button', 'Cancelar').click()
    expect([form(), b('Banir conta')]).toEqual([null, null])
  })
  it('conferência atrasada de uma ficha já redesenhada não toma o formulário que está à vista', async () => {
    const lenta = adiada()
    await abrir({ letras: PEN })
    b('Banir conta').click(); escrever('x')
    fecharTodos(); await assentar()
    const agora = ativas; ativas = () => lenta.promessa
    await abrir({ letras: PEN })
    fecharTodos(); await assentar()
    ativas = agora
    await abrir({ letras: PEN }); await enviar()
    lenta.ok(agora()); await assentar()
    decidir = () => { throw new Error('Failed to fetch') }
    await enviar()
    expect(form().textContent).toContain('Não foi possível confirmar se a decisão foi registrada.')
  })
  it('virou pessoa da equipe no meio: diz que a decisão não foi registrada', async () => {
    await abrir({ letras: PEN })
    b('Banir conta').click(); escrever('x'); await enviar()
    decidir = () => { throw new Error('alvo_da_equipe') }
    moderacao = com(deConta([umaConta({ da_equipe: true })]))
    await enviar(); await assentar()
    expect(form()).toBe(null)
    expect(caixa().textContent).toMatch(/A decisão não foi registrada\. Esta conta é de uma pessoa da equipe/)
  })
  it('trocou de conta no meio: a resposta não aparece para quem entrou', async () => {
    const lenta = adiada(); decidir = () => lenta.promessa
    await abrir({ letras: PEN })
    b('Banir conta').click(); escrever('x'); await enviar(); await enviar()
    desmontarTudo()
    lenta.ok({ tipo: 'banimento', problemas_mudaram: 0 }); await assentar()
    expect([avisar.mock.calls.length, aoDecidir.mock.calls.length]).toEqual([0, 0])
  })
  it('na ficha da conta: banida sai da fila, e o resultado fica', async () => {
    detalhe = () => deConta()
    abrirConta({ item: 'conta:' + CONTA, conta_id: CONTA, apelido: 'ana' }, base(PEN))
    await assentar()
    b('Banir conta').click(); escrever('x'); await enviar()
    detalhe = () => { throw new Error('nao_encontrado') }
    await enviar(); await assentar()
    expect(caixa().querySelector('.last-review').querySelector('b').textContent).toBe('Conta #abcdef12 · Banida definitivamente')
  })
})
