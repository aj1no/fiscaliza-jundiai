// Configurações: rascunho, erros, revisão, salvamento, conflito, histórico, recálculo, permissões e os blocos do D21. O servidor é falso.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar, comDado, comTexto, instalarDom, todos } from '../../teste/dom-painel.js'
import { METAS, configDe } from '../../teste/massa-config.js'
import { criarDados } from '../dados.js'
import { fecharTodos } from '../dialogo.js'
import { configurarDesmontagem, desmontarTudo } from '../sessao.js'

vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.nome = n; return e } }))
const { montarConfiguracoes } = await import('./configuracoes.js')

let raiz, cabecalho, tela, pedidos, respostas, avisos, decidiu
const id = (x) => [raiz, cabecalho, document.body].map((r) => r.querySelector('#' + x)).find(Boolean) ?? null
const campo = (chave) => comDado(raiz, 'val', chave)
const regua = (k) => comDado(raiz, 'test', k)
const escrever = (chave, v) => { const c = campo(chave); c.value = String(v); c.disparar('input') }
const arrastar = (k, v) => { const c = regua(k); c.value = String(v); c.disparar('input') }
const aba = async (i) => { comDado(raiz, 'tab', i).click(); await assentar() }
const de = (nome) => pedidos.filter((p) => p.nome === nome).map((p) => p.args)
const dialogo = () => document.body.querySelectorAll('dialog').at(-1) ?? null
const estadoDoTopo = () => id('cfg-state').textContent
const LUZ = 'luz_na_rua/0/0'
const versao = (n, resto = {}) => ({ versao: n, criado_em: '2026-12-22T18:30:00+00:00', ator_nome: 'Pessoa de teste', motivo: null, atual: false, inicial: false, mudancas: [], valores: configDe().valores, metas: METAS, ...resto })
const SALVO = { versao: 1, recalculo_id: null, publicados: 0, resolvidos: 0, em_analise: 0 }

async function abrir({ nega = [], intervalo = 1 } = {}) {
  raiz?.remove(); cabecalho?.remove()
  raiz = document.createElement('div')
  cabecalho = document.createElement('header')
  document.body.append(cabecalho, raiz)
  const cliente = { rpc: (nome, args) => {
    pedidos.push({ nome, args })
    const r = respostas[nome]
    return Promise.resolve(typeof r === 'function' ? r(args) : r).then((data) => (data?.erro ? { error: data.erro } : { data: structuredClone(data) }))
  } }
  tela = montarConfiguracoes({
    raiz, cabecalho, dados: criarDados({ cliente }), avisar: (t) => avisos.push(t), aoDecidir: () => { decidiu++ },
    can: (a, l) => !nega.includes(a + l), intervalo,
  })
  await assentar()
}
const erro = (message, code) => ({ erro: { message, code } })
const revisar = async () => { id('cfg-save').click(); await assentar() }
const confirmar = async () => { id('cfg-confirm').click(); await assentar() }

beforeEach(() => {
  instalarDom()
  vi.stubGlobal('window', { innerWidth: 1440, scrollTo: () => {} })
  raiz = cabecalho = null
  pedidos = []; avisos = []; decidiu = 0
  respostas = {
    admin_config_ler: configDe(), admin_metas_ler: { versao: 0, metas: METAS }, admin_recalculo_situacao: null,
    admin_config_historico: { versao: 0, itens: [versao(0, { inicial: true, atual: true, ator_nome: null })] },
    admin_config_impacto: [], admin_config_previa_conserto: { resolvidos: 0, em_analise: 0 }, admin_config_salvar: SALVO,
    admin_metricas_perguntas: { geradas: 1240, exibidas: 31, respondidas: 22, dispensadas: 5, vencidas: 9, desde: '2026-11-22T18:30:00+00:00' },
    admin_distribuicao_emblemas: { niveis: [[0, 290], [1, 12], [2, 3], [3, 0]].map(([nivel, pessoas]) => ({ codigo: 'cacador_buracos', nivel, pessoas })).concat([{ codigo: 'primeiro_relato', nivel: 0, pessoas: 200 }, { codigo: 'primeiro_relato', nivel: 1, pessoas: 105 }]), bairros: [] },
  }
  configurarDesmontagem({ esvaziar: () => {}, esvaziarShell: () => {}, fecharDialogos: fecharTodos, revogar: () => {} })
})
afterEach(async () => { tela?.dispose(); desmontarTudo(); await assentar(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('o rascunho', () => {
  it('abre com os valores e as faixas do servidor, nada a salvar', async () => {
    await abrir()
    expect([campo('raio_presenca_m').value, campo('raio_presenca_m').getAttribute('max'), campo('confirmacoes_para_resolver').getAttribute('min')]).toEqual(['150', '500', '2'])
    expect([id('cfg-save').disabled, estadoDoTopo(), id('cfg-error').textContent]).toEqual([true, 'Salvo no servidor', ''])
  })
  it('conta as alterações, e descartar volta ao que está em vigor', async () => {
    await abrir()
    escrever('raio_presenca_m', 180)
    expect([id('cfg-save').disabled, estadoDoTopo()]).toEqual([false, 'Descartar 1 alteração'])
    escrever('idade_max_s', 20)
    expect(estadoDoTopo()).toBe('Descartar 2 alterações')
    id('cfg-discard').click()
    expect([campo('raio_presenca_m').value, id('cfg-save').disabled, estadoDoTopo()]).toEqual(['150', true, 'Salvo no servidor'])
  })
  it('a unidade concorda com o número', async () => {
    await abrir()
    const unidade = () => campo('nao_para_descartar').parent.querySelector('span').textContent
    expect(unidade()).toBe('votos')
    escrever('nao_para_descartar', 1)
    expect(unidade()).toBe('voto')
  })
  it('erro: diz qual, não deixa salvar e leva ao campo, em outra aba', async () => {
    await abrir()
    await aba(1)
    comDado(raiz, 'badge', 'luz_na_rua').click()
    escrever(LUZ, 0)
    expect([id('cfg-save').disabled, id('cfg-error').textContent]).toEqual([true, 'Luz na rua · N1 · quantidade · A quantidade deve ser positiva e crescer a cada nível.'])
    expect(campo(LUZ).getAttribute('aria-invalid')).toBe('true')
    await aba(0)
    id('cfg-find').click()
    expect(document.activeElement).toBe(campo(LUZ))
  })
  it('campo vazio é erro, e não zero', async () => {
    await abrir()
    escrever('sorteio_chance_pct', '')
    expect(id('cfg-error').textContent).toBe('Chance de sorteio · Use um inteiro de 0 a 100.')
  })
  it('sobrevive a sair e voltar, e some na troca de conta', async () => {
    await abrir()
    escrever('raio_presenca_m', 180)
    tela.dispose()
    await abrir()
    expect([campo('raio_presenca_m').value, estadoDoTopo()]).toEqual(['180', 'Descartar 1 alteração'])
    tela.dispose(); desmontarTudo()
    await abrir()
    expect(campo('raio_presenca_m').value).toBe('150')
  })
  it('alguém salvou enquanto a pessoa estava fora: avisa, e Recarregar mantém o que ela mudou sobre os valores novos', async () => {
    await abrir()
    escrever('raio_presenca_m', 180)
    tela.dispose()
    respostas.admin_config_ler = configDe({ idade_max_s: 45 }, { versao: 1 })
    respostas.admin_metas_ler = { versao: 1, metas: METAS }
    await abrir()
    expect([id('cfg-error').textContent.includes('As configurações mudaram enquanto você editava. Recarregue antes de salvar.'), id('cfg-save').disabled]).toEqual([true, true])
    id('cfg-reload').click(); await assentar()
    expect([campo('raio_presenca_m').value, campo('idade_max_s').value, estadoDoTopo(), id('cfg-save').disabled]).toEqual(['180', '45', 'Descartar 1 alteração', false])
  })
  it('falha ao abrir: erro com nova tentativa', async () => {
    respostas.admin_metas_ler = erro('Failed to fetch')
    await abrir()
    expect(raiz.textContent).toContain('Sem conexão')
    respostas.admin_metas_ler = { versao: 0, metas: METAS }
    comTexto(raiz, 'button', 'Tentar novamente').click(); await assentar()
    expect(campo('raio_presenca_m').value).toBe('150')
  })
})

describe('simulador', () => {
  it('usa as regras em edição, com os limites do servidor, e não chama o servidor', async () => {
    await abrir()
    const antes = pedidos.length
    expect(id('cfg-answer').textContent).toBe('Localização aceita')
    arrastar('distance', 151)
    expect(id('cfg-answer').textContent).toBe('Recusada · fora do raio')
    escrever('raio_presenca_m', 151)
    expect(id('cfg-answer').textContent).toBe('Localização aceita')
    escrever('raio_presenca_m', '')
    expect([id('cfg-answer').textContent, id('cfg-votes').textContent]).toEqual(['Revise os valores', 'Revise os valores.'])
    expect(pedidos.length).toBe(antes)
  })
  it('chance: 100% no dia do limite; antes dele, a ampliada é das contas antigas com relato pontuado', async () => {
    await abrir()
    expect(id('cfg-votes').textContent).toBe('Criar um novo caso. Em validação. Chance de sorteio de 50%, ou de 75% para contas com mais de 30 dias e relato que já deu pontos.')
    arrastar('days', 7); arrastar('near', 40)
    expect(id('cfg-votes').textContent).toBe('Agrupar no caso próximo. Em validação. Chance de sorteio de 100%.')
  })
  it('as decisões, nos dois lados', async () => {
    await abrir()
    expect(id('cfg-decisions').textContent).toBe('Pode receber outra pergunta. Resposta dentro do prazo. Sem votos positivos, o caso continuaria pendente. Caso publicado seguiria no mapa. Faltam confirmações de conserto.')
    for (const [k, v] of [['received', 5], ['elapsed', 10], ['negative', 3], ['repairs', 3], ['votes', 2]]) arrastar(k, v)
    expect(id('cfg-decisions').textContent).toBe('Limite diário atingido. Pergunta expirada. Sem votos positivos, a pendência seria descartada. Caso publicado iria para análise. Conserto confirmado. Se só contas novas confirmaram, pode ir antes para análise.')
    expect(id('cfg-votes').textContent).toBe('Criar um novo caso. Sem respostas negativas, o caso seria publicado. Se só contas novas relataram, pode ir antes para análise.')
    expect(id('out-votes').textContent).toBe('2 votos')
  })
  it('sorteio desligado: diz isso, e não fala em chance', async () => {
    respostas.admin_config_ler = configDe({}, { sorteio_ativo: false })
    await abrir()
    expect(raiz.textContent).toContain('O sorteio está desligado. Estas regras só valem quando ele for ligado, e isso não é feito pelo painel.')
    expect(id('cfg-votes').textContent).toBe('Criar um novo caso. O sorteio está desligado: o caso é publicado com 3 relatos. Se só contas novas relataram, pode ir antes para análise.')
    expect(id('cfg-decisions').textContent).toBe('O sorteio está desligado: não há perguntas nem votos. Faltam confirmações de conserto.')
  })
  it('emblema: o nível com as metas em edição', async () => {
    await abrir()
    await aba(1)
    expect(id('cfg-prize').textContent).toBe('Nível 2 conquistado')
    escrever('cacador_buracos/1/0', 13)
    expect(id('cfg-prize').textContent).toBe('Nível 1 conquistado')
    escrever('cacador_buracos/1/0', 1)
    expect(id('cfg-prize').textContent).toBe('Confira as metas acima.')
  })
})

describe('revisão e salvamento', () => {
  it('mostra antes e depois; salva só o que mudou, com o motivo e a versão lida', async () => {
    await abrir()
    escrever('raio_presenca_m', 180)
    await revisar()
    expect(dialogo().textContent).toContain('Raio de presença150 → 180')
    expect([de('admin_config_impacto'), de('admin_config_previa_conserto')]).toEqual([[], []])
    id('cfg-reason').value = '  Prédios altos '
    await confirmar()
    expect(de('admin_config_salvar')).toEqual([{ p_valores: { raio_presenca_m: 180 }, p_metas: null, p_motivo: 'Prédios altos', p_versao_esperada: 0, p_operacao: expect.any(String) }])
    expect([avisos, estadoDoTopo(), campo('raio_presenca_m').value, dialogo(), decidiu]).toEqual([['Configurações salvas'], 'Salvo no servidor', '180', null, 1])
    escrever('raio_presenca_m', 150)
    await revisar(); await confirmar()
    expect(de('admin_config_salvar')[1].p_versao_esperada).toBe(1)
  })
  it('duplo clique salva uma vez', async () => {
    await abrir()
    const espera = adiada()
    respostas.admin_config_salvar = () => espera.promessa
    escrever('raio_presenca_m', 180)
    await revisar()
    const b = id('cfg-confirm')
    b.click(); b.disparar('click'); await assentar()
    expect(de('admin_config_salvar')).toHaveLength(1)
    espera.ok(SALVO); await assentar()
  })
  it('resposta perdida: o diálogo fica, diz o erro, e a nova tentativa leva o mesmo uuid', async () => {
    await abrir({ intervalo: 60000 })
    respostas.admin_config_salvar = erro('Failed to fetch')
    escrever('raio_presenca_m', 180)
    await revisar(); await confirmar()
    expect([dialogo().textContent.includes('Não foi possível confirmar se as alterações foram salvas. Sem conexão. Confira sua internet e tente de novo.'), id('cfg-confirm').disabled, estadoDoTopo()]).toEqual([true, false, 'Descartar 1 alteração'])
    respostas.admin_config_salvar = SALVO
    await confirmar()
    const [a, b] = de('admin_config_salvar')
    expect(b).toEqual(a)
  })
  it('fechada no meio do salvamento: não deixa salvar de novo, e a falha é dita na tela', async () => {
    await abrir()
    const resposta = adiada()
    respostas.admin_config_salvar = () => resposta.promessa
    escrever('raio_presenca_m', 180)
    await revisar()
    id('cfg-confirm').click()
    document.teclarEscape(); await assentar()
    escrever('idade_max_s', 20)
    expect(id('cfg-save').disabled).toBe(true)
    resposta.ok(erro('Failed to fetch')); await assentar()
    expect([avisos, id('cfg-save').disabled]).toEqual([['Não foi possível confirmar se as alterações foram salvas. Sem conexão. Confira sua internet e tente de novo.'], false])
  })
  it('fechada no meio do salvamento, que dá certo: o que foi mexido depois continua no rascunho', async () => {
    await abrir()
    const resposta = adiada()
    respostas.admin_config_salvar = () => resposta.promessa
    escrever('raio_presenca_m', 180)
    await revisar()
    id('cfg-confirm').click()
    document.teclarEscape(); await assentar()
    escrever('idade_max_s', 20)
    resposta.ok(SALVO); await assentar()
    expect([campo('raio_presenca_m').value, campo('idade_max_s').value, estadoDoTopo(), id('cfg-save').disabled]).toEqual(['180', '20', 'Descartar 1 alteração', false])
  })
  it('conflito: fecha, diz o texto próprio e não deixa salvar até recarregar', async () => {
    await abrir()
    respostas.admin_config_salvar = erro('versao_conflito')
    escrever('raio_presenca_m', 180)
    await revisar(); await confirmar()
    expect([dialogo(), id('cfg-save').disabled, id('cfg-error').textContent]).toEqual([null, true, 'As configurações mudaram enquanto você editava. Recarregue antes de salvar. Recarregar'])
    respostas.admin_config_ler = configDe({ raio_presenca_m: 200 }, { versao: 1 })
    respostas.admin_metas_ler = { versao: 1, metas: METAS }
    id('cfg-reload').click(); await assentar()
    expect([id('cfg-error').textContent, id('cfg-save').disabled, campo('raio_presenca_m').value]).toEqual(['', false, '180'])
  })
  it('metas: o impacto por nível, e o recálculo até acabar', async () => {
    await abrir()
    await aba(1)
    comDado(raiz, 'badge', 'luz_na_rua').click()
    escrever(LUZ, 2)
    respostas.admin_config_impacto = [{ codigo: 'luz_na_rua', nivel: 1, ganham: 12, perdem: 0 }, { codigo: 'luz_na_rua', nivel: 2, ganham: 0, perdem: 0 }, { codigo: 'luz_na_rua', nivel: 3, ganham: 0, perdem: 1 }]
    await revisar()
    expect(de('admin_config_impacto')).toEqual([{ p_metas: [{ codigo: 'luz_na_rua', niveis: [{ q: 2, v: 0 }, { q: 10, v: 3 }, { q: 30, v: 8 }] }] }])
    expect(id('cfg-impact').textContent).toBe('Luz na rua · Nível 112 pessoas ganhamLuz na rua · Nível 31 pessoa perde')
    const etapas = [{ estado: 'pendente', total: null, feitos: 0 }, { estado: 'rodando', total: 320, feitos: 110 }, { estado: 'concluido', total: 320, feitos: 320 }].map((e) => ({ id: 7, ...e }))
    const vistos = []
    respostas.admin_recalculo_situacao = () => { vistos.push(id('cfg-recalculo').textContent); return etapas.shift() }
    respostas.admin_config_salvar = { ...SALVO, recalculo_id: 7 }
    await confirmar()
    await vi.waitFor(() => expect(id('cfg-recalculo').textContent).toBe('Níveis dos emblemas recalculados: 320 contas conferidas.'))
    expect(vistos).toEqual(['', 'Os níveis dos emblemas começam a ser recalculados em até 1 minuto.', 'Recalculando os níveis dos emblemas: 110 de 320 contas conferidas.'])
    expect(de('admin_recalculo_situacao').slice(1)).toEqual([{ p_recalculo: 7 }, { p_recalculo: 7 }, { p_recalculo: 7 }])
    expect(de('admin_distribuicao_emblemas')).toHaveLength(2)
  })
  it('ninguém muda de nível: diz isso', async () => {
    await abrir(); await aba(1)
    escrever('cacador_buracos/0/0', 2)
    await revisar()
    expect(id('cfg-impact').textContent).toBe('Ninguém ganha nem perde nível agora.')
  })
  it('conserto: a prévia, e a resposta do salvamento é a que vale', async () => {
    await abrir()
    respostas.admin_config_previa_conserto = { resolvidos: 1, em_analise: 2 }
    escrever('confirmacoes_para_resolver', 2)
    await revisar()
    expect(de('admin_config_previa_conserto')).toEqual([{ p_valor: 2 }])
    expect(id('cfg-repair').textContent).toBe('Ao salvar, 1 ocorrência é resolvida e 2 vão para análise.')
    respostas.admin_config_salvar = { ...SALVO, resolvidos: 2, em_analise: 1 }
    await confirmar()
    expect(avisos).toEqual(['Configurações salvas. 2 ocorrências resolvidas e 1 enviada para análise.'])
  })
  it.each([['admin_config_impacto', 'cfg-impact', 'Impacto indisponível: a conta demorou demais. Você pode salvar mesmo assim.'], ['admin_config_previa_conserto', 'cfg-repair', 'Prévia do conserto indisponível: a conta demorou demais. Você pode salvar mesmo assim.']])('%s: 57014 diz que não ficou pronta e deixa salvar', async (rpc, onde, texto) => {
    await abrir(); await aba(1)
    respostas[rpc] = erro('canceling statement', '57014')
    escrever('cacador_buracos/0/0', 2)
    await aba(0)
    escrever('confirmacoes_para_resolver', 2)
    await revisar()
    expect([id(onde).textContent, id('cfg-confirm').disabled]).toEqual([texto, false])
    await confirmar()
    expect(avisos[0]).toMatch(/^Configurações salvas/)
  })
  it('a conta ainda em curso não segura o salvamento, e a resposta atrasada não aparece na revisão seguinte', async () => {
    await abrir(); await aba(1)
    const [primeira, segunda] = [adiada(), adiada()]
    const fila = [primeira, segunda]
    respostas.admin_config_impacto = () => fila.shift().promessa
    escrever('cacador_buracos/0/0', 2)
    await revisar()
    expect([id('cfg-impact').textContent, id('cfg-confirm').disabled]).toEqual(['Calculando o impacto…', false])
    document.teclarEscape(); await assentar()
    escrever('cacador_buracos/0/0', 1)
    await revisar()
    primeira.ok([{ codigo: 'cacador_buracos', nivel: 1, ganham: 99, perdem: 0 }]); await assentar()
    expect(id('cfg-impact').textContent).toBe('Calculando o impacto…')
    segunda.ok([{ codigo: 'cacador_buracos', nivel: 1, ganham: 5, perdem: 0 }]); await assentar()
    expect(id('cfg-impact').textContent).toBe('Caçador de buracos · Nível 15 pessoas ganham')
  })
  it('regra de voto: diz quando vale para os casos de hoje', async () => {
    await abrir()
    escrever('nao_para_descartar', 3)
    await revisar()
    expect(dialogo().textContent).toContain('A regra de votos não reavalia os casos de hoje ao salvar: entra na próxima avaliação de cada um.')
  })
})

const FRASE = { regras: 'As regras passam a valer ao salvar.', metas: 'As metas passam a valer ao salvar.', aberto: 'Quem já está com o app aberto pode seguir com a regra antiga por um tempo.', niveis: 'Os níveis dos emblemas são recalculados aos poucos.' }
describe('a frase da revisão diz só o que vai acontecer', () => {
  it.each([
    ['só uma regra do aparelho', ['idade_max_s'], ['regras', 'aberto']], ['só o raio', ['raio_presenca_m'], ['regras', 'aberto']], ['só a precisão', ['precisao_max_m'], ['regras', 'aberto']],
    ['só outra regra', ['sorteio_max_dia'], ['regras']], ['só metas', ['cacador_buracos/0/0'], ['metas', 'niveis']], ['as duas', ['sorteio_max_dia', 'cacador_buracos/0/0'], ['regras', 'niveis']],
  ])('%s', async (_, chaves, frases) => {
    await abrir()
    for (const k of chaves) { await aba(k.includes('/') ? 1 : 0); escrever(k, 2) }
    await revisar()
    expect(dialogo().querySelector('.cfg-review').querySelector('p').textContent).toBe(frases.map((f) => FRASE[f]).join(' '))
  })
})

describe('resposta perdida: o que está em vigor é o que o servidor diz', () => {
  const salvou = (valores = { raio_presenca_m: 180 }, n = 1) => { respostas.admin_config_ler = configDe(valores, { versao: n }); respostas.admin_metas_ler = { versao: n, metas: METAS } }
  const perder = async (o) => {
    await abrir(o)
    respostas.admin_config_salvar = () => { salvou(); return erro('Failed to fetch') }
    escrever('raio_presenca_m', 180)
    await revisar(); await confirmar()
  }
  it('a releitura mostra que salvou: fecha a revisão e diz', async () => {
    await perder()
    expect([dialogo(), avisos, campo('raio_presenca_m').value, estadoDoTopo(), decidiu]).toEqual([null, ['Configurações salvas'], '180', 'Salvo no servidor', 1])
    escrever('raio_presenca_m', 170)
    await revisar(); await confirmar()
    expect(de('admin_config_salvar')[1].p_versao_esperada).toBe(1)
  })
  it('fechar a revisão e descartar não mostra o valor velho como salvo; a releitura que falha é dita, e a seguinte acerta', async () => {
    await abrir({ intervalo: 60000 })
    respostas.admin_config_salvar = () => { respostas.admin_config_ler = erro('Bad Gateway'); return erro('Bad Gateway') }
    escrever('raio_presenca_m', 180)
    await revisar(); await confirmar()
    document.teclarEscape(); await assentar()
    id('cfg-discard').click()
    expect(estadoDoTopo()).toBe('Conferindo o que está em vigor…')
    expect(id('cfg-error').textContent).toBe('Não foi possível confirmar se as alterações foram salvas. Conferir agora')
    salvou()
    id('cfg-check').click(); await assentar()
    expect([campo('raio_presenca_m').value, estadoDoTopo(), id('cfg-error').textContent]).toEqual(['180', 'Salvo no servidor', ''])
  })
  it('a releitura que falha tenta de novo sozinha', async () => {
    await abrir()
    respostas.admin_config_salvar = () => { respostas.admin_config_ler = erro('Failed to fetch'); return erro('Failed to fetch') }
    escrever('raio_presenca_m', 180)
    await revisar(); await confirmar()
    salvou()
    await vi.waitFor(() => expect([estadoDoTopo(), campo('raio_presenca_m').value, dialogo()]).toEqual(['Salvo no servidor', '180', null]))
  })
  it('o servidor continua como estava: o rascunho fica, e a revisão diz que não salvou', async () => {
    await abrir()
    respostas.admin_config_salvar = erro('Failed to fetch')
    escrever('raio_presenca_m', 180)
    await revisar(); await confirmar()
    await vi.waitFor(() => expect(dialogo().textContent).toContain('As alterações não foram salvas. Tente de novo.'))
    expect([id('cfg-confirm').disabled, estadoDoTopo()]).toEqual([false, 'Descartar 1 alteração'])
    const n = de('admin_config_ler').length
    await new Promise((ok) => setTimeout(ok, 15))
    expect(de('admin_config_ler')).toHaveLength(n)
  })
  it('outra pessoa salvou outra coisa: é conflito', async () => {
    await abrir()
    respostas.admin_config_salvar = () => { salvou({ idade_max_s: 45 }); return erro('Failed to fetch') }
    escrever('raio_presenca_m', 180)
    await revisar(); await confirmar()
    expect([dialogo(), id('cfg-error').textContent]).toEqual([null, 'As configurações mudaram enquanto você editava. Recarregue antes de salvar. Recarregar'])
  })
  it('sair da tela com o salvamento no ar e voltar: o que salvou não é conflito', async () => {
    await abrir()
    const resposta = adiada()
    respostas.admin_config_salvar = () => resposta.promessa
    escrever('raio_presenca_m', 180)
    await revisar()
    id('cfg-confirm').click(); await assentar()
    tela.dispose(); fecharTodos()
    salvou()
    await abrir()
    expect([id('cfg-error').textContent, campo('raio_presenca_m').value, estadoDoTopo()]).toEqual(['', '180', 'Salvo no servidor'])
    resposta.ok(SALVO)
  })
  it('voltar antes de o servidor terminar: a tela continua conferindo, e não chama o valor velho de salvo', async () => {
    await abrir()
    const resposta = adiada()
    respostas.admin_config_salvar = () => resposta.promessa
    escrever('raio_presenca_m', 180)
    await revisar()
    id('cfg-confirm').click(); await assentar()
    tela.dispose(); fecharTodos()
    await abrir({ intervalo: 20 })
    id('cfg-discard').click()
    expect([estadoDoTopo(), campo('raio_presenca_m').value]).toEqual(['Conferindo o que está em vigor…', '150'])
    salvou()
    await vi.waitFor(() => expect([estadoDoTopo(), campo('raio_presenca_m').value]).toEqual(['Salvo no servidor', '180']))
    resposta.ok(SALVO)
  })
  // O servidor responde à releitura só depois de a pessoa fechar a revisão e seguir mexendo.
  const perderSemReler = async (resto = {}) => {
    await abrir({ intervalo: 20, ...resto })
    respostas.admin_config_salvar = () => { respostas.admin_config_ler = erro('Failed to fetch'); return erro('Failed to fetch') }
    escrever('raio_presenca_m', 180)
    await revisar(); await confirmar()
    document.teclarEscape(); await assentar()
  }
  const outraRevisao = async () => {
    escrever('idade_max_s', 20)
    await revisar()
    id('cfg-reason').value = 'a validade'
  }
  it('restaurar padrões e perder a resposta: confirmado, o pedido não volta num conflito seguinte', async () => {
    respostas.admin_config_ler = configDe({ idade_max_s: 45 })
    await abrir()
    id('cfg-reset').click(); id('cfg-recover').click(); await assentar()
    respostas.admin_config_salvar = () => { salvou({}); return erro('Failed to fetch') }
    await revisar(); await confirmar()
    expect(estadoDoTopo()).toBe('Salvo no servidor')
    escrever('precisao_max_m', 90)
    respostas.admin_config_salvar = erro('versao_conflito')
    await revisar(); await confirmar()
    salvou({ raio_presenca_m: 200 }, 2)
    id('cfg-reload').click(); await assentar()
    expect([campo('raio_presenca_m').value, campo('precisao_max_m').value, estadoDoTopo()]).toEqual(['200', '90', 'Descartar 1 alteração'])
  })
  it('o mesmo, saindo da tela com o salvamento no ar e mexendo ao voltar', async () => {
    respostas.admin_config_ler = configDe({ idade_max_s: 45 })
    await abrir()
    id('cfg-reset').click(); id('cfg-recover').click(); await assentar()
    const resposta = adiada()
    respostas.admin_config_salvar = () => resposta.promessa
    await revisar()
    id('cfg-confirm').click(); await assentar()
    document.teclarEscape(); await assentar()
    escrever('precisao_max_m', 90)
    tela.dispose(); fecharTodos()
    salvou({})
    await abrir()
    respostas.admin_config_salvar = erro('versao_conflito')
    await revisar(); await confirmar()
    salvou({ raio_presenca_m: 200 }, 2)
    id('cfg-reload').click(); await assentar()
    expect([campo('raio_presenca_m').value, campo('precisao_max_m').value]).toEqual(['200', '90'])
    resposta.ok(SALVO)
  })
  it('salvou, com outra revisão aberta: ela fica, com o motivo, mostra só o que falta e diz o que aconteceu', async () => {
    await perderSemReler()
    await outraRevisao()
    salvou()
    await vi.waitFor(() => expect(campo('raio_presenca_m').value + id('cfg-check')).toBe('180null'))
    const d = dialogo()
    expect([id('cfg-reason').value, avisos.filter((t) => t.startsWith('Configurações')), d.querySelector('p.recado').textContent]).toEqual(['a validade', [], 'As alterações anteriores foram salvas.'])
    expect(d.textContent).toContain('Validade da localização30 → 20')
    expect(d.textContent).not.toContain('Raio de presença')
    respostas.admin_config_salvar = { ...SALVO, versao: 2 }
    await confirmar()
    expect(de('admin_config_salvar')[1]).toMatchObject({ p_valores: { idade_max_s: 20 }, p_versao_esperada: 1, p_motivo: 'a validade' })
    expect(de('admin_config_salvar')[1].p_valores).not.toHaveProperty('raio_presenca_m')
    expect(avisos.at(-1)).toBe('Configurações salvas')
  })
  it('salvou, com a revisão fechada e outra alteração pendente: não diz que tudo foi salvo', async () => {
    await perderSemReler()
    escrever('idade_max_s', 20)
    salvou()
    await vi.waitFor(() => expect(avisos.at(-1)).toBe('As alterações anteriores foram salvas.'))
    expect([estadoDoTopo(), avisos.includes('Configurações salvas')]).toEqual(['Descartar 1 alteração', false])
  })
  it('a resposta chegou, com a revisão fechada e outra alteração pendente: também não diz que tudo foi salvo', async () => {
    await abrir()
    escrever('raio_presenca_m', 180)
    await revisar()
    let responder
    respostas.admin_config_salvar = () => new Promise((ok) => { responder = ok })
    id('cfg-confirm').click(); await assentar()
    dialogo().querySelector('.close').click(); await assentar()
    escrever('idade_max_s', 20)
    responder({ ...SALVO, resolvidos: 2 }); await assentar()
    expect([avisos.at(-1), estadoDoTopo()]).toEqual(['As alterações anteriores foram salvas. 2 ocorrências resolvidas.', 'Descartar 1 alteração'])
  })
  it('não salvou, com a revisão fechada e tudo descartado: não manda tentar de novo', async () => {
    await perderSemReler()
    id('cfg-discard').click(); await assentar()
    respostas.admin_config_ler = configDe()
    await vi.waitFor(() => expect(avisos.at(-1)).toBe('As alterações não foram salvas.'))
    expect(estadoDoTopo()).toBe('Salvo no servidor')
  })
  it('não salvou, com tudo descartado e outro campo mexido: não manda tentar de novo o que foi descartado', async () => {
    await perderSemReler()
    id('cfg-discard').click(); await assentar()
    escrever('idade_max_s', 20)
    respostas.admin_config_ler = configDe()
    await vi.waitFor(() => expect(avisos.at(-1)).toBe('As alterações anteriores não foram salvas.'))
    expect([campo('raio_presenca_m').value, campo('idade_max_s').value, estadoDoTopo()]).toEqual(['150', '20', 'Descartar 1 alteração'])
  })
  it('não salvou, com o enviado ainda no rascunho e mais um campo mexido: manda tentar de novo', async () => {
    await perderSemReler()
    escrever('idade_max_s', 20)
    respostas.admin_config_ler = configDe()
    await vi.waitFor(() => expect(avisos.at(-1)).toBe('As alterações não foram salvas. Tente de novo.'))
  })
  it('não salvou, com outra revisão aberta: ela não diz que as alterações dela não foram salvas', async () => {
    await perderSemReler()
    await outraRevisao()
    respostas.admin_config_ler = configDe()
    await vi.waitFor(() => expect(dialogo().querySelector('p.recado').textContent).toBe('As alterações anteriores não foram salvas.'))
    expect([dialogo().querySelector('.exp-erro').textContent, id('cfg-reason').value]).toEqual(['', 'a validade'])
  })
  it('não salvou, com a revisão fechada: também é dito', async () => {
    await perderSemReler()
    respostas.admin_config_ler = configDe()
    await vi.waitFor(() => expect(avisos.at(-1)).toBe('As alterações não foram salvas. Tente de novo.'))
    expect(estadoDoTopo()).toBe('Descartar 1 alteração')
  })
  it('recálculo: o salvamento confirmado pela releitura também é acompanhado até o fim', async () => {
    await abrir(); await aba(1)
    const metas = METAS.map((m) => (m.codigo === 'cacador_buracos' ? { ...m, niveis: [{ q: 2, v: 0 }, ...m.niveis.slice(1)] } : m))
    respostas.admin_config_salvar = () => {
      respostas.admin_config_ler = configDe({}, { versao: 1 }); respostas.admin_metas_ler = { versao: 1, metas }
      respostas.admin_recalculo_situacao = { id: 7, estado: 'concluido', total: 320, feitos: 320 }
      return erro('Failed to fetch')
    }
    escrever('cacador_buracos/0/0', 2)
    await revisar(); await confirmar()
    await vi.waitFor(() => expect(id('cfg-recalculo').textContent).toBe('Níveis dos emblemas recalculados: 320 contas conferidas.'))
  })
})

describe('conflito: o que foi pedido continua completo', () => {
  const outra = (valores) => { respostas.admin_config_ler = configDe(valores, { versao: 1 }); respostas.admin_metas_ler = { versao: 1, metas: METAS } }
  const cair = async () => { respostas.admin_config_salvar = erro('versao_conflito'); await revisar(); await confirmar() }
  it('Restaurar padrões: o que já era padrão também volta, sobre o que a outra pessoa salvou', async () => {
    respostas.admin_config_ler = configDe({ idade_max_s: 45 })
    await abrir()
    id('cfg-reset').click(); id('cfg-recover').click(); await assentar()
    await cair()
    outra({ idade_max_s: 45, raio_presenca_m: 200 })
    id('cfg-reload').click(); await assentar()
    expect([campo('raio_presenca_m').value, campo('idade_max_s').value, estadoDoTopo()]).toEqual(['150', '30', 'Descartar 2 alterações'])
    await revisar()
    expect(dialogo().textContent).toContain('Raio de presença200 → 150')
  })
  it('depois de descartar, só vale o que for mexido', async () => {
    respostas.admin_config_ler = configDe({ idade_max_s: 45 })
    await abrir()
    id('cfg-reset').click(); id('cfg-recover').click(); await assentar()
    id('cfg-discard').click()
    escrever('precisao_max_m', 90)
    await cair()
    outra({ raio_presenca_m: 200 })
    id('cfg-reload').click(); await assentar()
    expect([campo('raio_presenca_m').value, estadoDoTopo()]).toEqual(['200', 'Descartar 1 alteração'])
  })
  it('Restaurar metas: as do emblema também continuam completas', async () => {
    await abrir(); await aba(1)
    escrever('cacador_buracos/0/0', 2)
    id('cfg-original').click()
    escrever('cacador_buracos/2/0', 40)
    await cair()
    outra({})
    respostas.admin_metas_ler.metas = METAS.map((m) => (m.codigo === 'cacador_buracos' ? { ...m, niveis: [m.niveis[0], { q: 12, v: 3 }, m.niveis[2]] } : m))
    id('cfg-reload').click(); await assentar()
    expect(campo('cacador_buracos/1/0').value).toBe('10')
  })
  it('descartar durante o conflito traz o que está em vigor, e nunca chama o valor velho de salvo', async () => {
    await abrir()
    escrever('raio_presenca_m', 180)
    await cair()
    respostas.admin_config_ler = erro('Failed to fetch')
    id('cfg-discard').click(); await assentar()
    expect([estadoDoTopo(), id('cfg-reload').disabled]).toEqual(['Valores desatualizados', false])
    outra({ raio_presenca_m: 200 })
    id('cfg-reload').click(); await assentar()
    expect([campo('raio_presenca_m').value, estadoDoTopo(), id('cfg-error').textContent]).toEqual(['200', 'Salvo no servidor', ''])
  })
  it('descartar durante o conflito, com o servidor respondendo: recarrega sozinho', async () => {
    await abrir()
    escrever('raio_presenca_m', 180)
    await cair()
    outra({ raio_presenca_m: 200 })
    id('cfg-discard').click(); await assentar()
    expect([campo('raio_presenca_m').value, estadoDoTopo(), id('cfg-error').textContent]).toEqual(['200', 'Salvo no servidor', ''])
  })
})

describe('padrões e histórico', () => {
  it('a versão em que outra regra era diferente diz que essa não volta', async () => {
    const mudou = (n, antes, depois, resto) => versao(n, { mudancas: [{ tipo: 'regra', chave: 'relatos_para_publicar', rotulo: 'Relatos para publicar sem sorteio', unidade: 'relatos', antes, depois }], ...resto })
    respostas.admin_config_historico = { versao: 2, itens: [mudou(2, 4, 3, { atual: true }), mudou(1, 3, 4), versao(0, { inicial: true, ator_nome: null })] }
    await abrir(); await aba(2)
    const nota = 'A recuperação não inclui "Relatos para publicar sem sorteio": o painel não muda essa regra.'
    expect(raiz.querySelectorAll('details').map((d) => [d.textContent.includes(nota), Boolean(comDado(d, 'revert'))])).toEqual([[false, false], [true, true], [false, true]])
  })
  it('Restaurar padrões carrega no rascunho, sem salvar', async () => {
    respostas.admin_config_ler = configDe({ raio_presenca_m: 300 })
    await abrir(); await aba(1)
    id('cfg-reset').click()
    expect(dialogo().textContent).toContain('Substituir as regras em edição?')
    id('cfg-recover').click(); await assentar()
    expect([campo('raio_presenca_m').value, estadoDoTopo(), de('admin_config_salvar')]).toEqual(['150', 'Descartar 1 alteração', []])
  })
  it('Restaurar metas: só as do emblema aberto', async () => {
    await abrir()
    escrever('raio_presenca_m', 180)
    await aba(1)
    escrever('cacador_buracos/0/0', 2)
    id('cfg-original').click()
    expect([campo('cacador_buracos/0/0').value, estadoDoTopo()]).toEqual(['3', 'Descartar 1 alteração'])
  })
  it('sem nenhum salvamento, o texto do kit', async () => {
    await abrir(); await aba(2)
    expect([de('admin_config_historico'), raiz.textContent.includes('Nenhuma alteração salva')]).toEqual([[{ p_limite: 30 }], true])
  })
  it('recuperar carrega os valores com que a versão ficou, e não os de antes dela', async () => {
    respostas.admin_config_ler = configDe({ raio_presenca_m: 300 }, { versao: 2 })
    respostas.admin_metas_ler = { versao: 2, metas: METAS }
    respostas.admin_config_historico = { versao: 2, itens: [
      versao(2, { atual: true, motivo: 'Mais longe', mudancas: [{ tipo: 'regra', chave: 'raio_presenca_m', rotulo: 'Raio de presença', unidade: 'm', antes: 180, depois: 300 }] }),
      versao(1, { valores: { ...configDe().valores, raio_presenca_m: 180, relatos_para_publicar: 4 } }), versao(0, { inicial: true, ator_nome: null })] }
    await abrir(); await aba(2)
    const itens = raiz.querySelectorAll('details')
    expect(itens.map((d) => d.querySelector('summary').textContent)).toEqual(['22/12/2026, 15:30 · Pessoa de teste · Atual', '22/12/2026, 15:30 · Pessoa de teste', '22/12/2026, 15:30 · Valores iniciais'])
    expect([itens[0].textContent.includes('Mais longe'), itens[0].textContent.includes('Raio de presença180 → 300'), todos(raiz, (e) => 'revert' in e.dataset).map((e) => e.dataset.revert)]).toEqual([true, true, ['1', '0']])
    comDado(raiz, 'revert', 1).click()
    id('cfg-recover').click(); await assentar()
    expect([campo('raio_presenca_m').value, estadoDoTopo(), de('admin_config_salvar')]).toEqual(['180', 'Descartar 1 alteração', []])
  })
})

describe('permissões', () => {
  it('sem alterar: vê e simula, sem salvar, e a tela diz por quê', async () => {
    await abrir({ nega: ['configuracoesw'] })
    expect([id('cfg-save'), id('cfg-reset'), campo('raio_presenca_m').disabled, estadoDoTopo()]).toEqual([null, null, true, 'Seu acesso não inclui alterar as Configurações.'])
    arrastar('distance', 400)
    expect(id('cfg-answer').textContent).toBe('Recusada · fora do raio')
    await aba(1)
    expect([id('cfg-original'), campo('cacador_buracos/0/0').disabled]).toEqual([null, true])
    respostas.admin_config_historico.itens.unshift(versao(1))
    await aba(2)
    expect(comDado(raiz, 'revert')).toBe(null)
  })
  it('sem a Comunidade, nem a linha nem a chamada', async () => {
    await abrir({ nega: ['comunidader'] }); await aba(1)
    expect([de('admin_distribuicao_emblemas'), raiz.textContent.includes('Pessoas em cada nível')]).toEqual([[], false])
  })
})

describe('o que veio da tela anterior (D21)', () => {
  it('as perguntas só são lidas ao abrir o bloco', async () => {
    await abrir()
    expect(de('admin_metricas_perguntas')).toEqual([])
    const bloco = id('cfg-questions')
    bloco.open = true; bloco.disparar('toggle'); await assentar()
    expect(de('admin_metricas_perguntas')).toEqual([{ p_dias: 30 }])
    for (const t of ['Sorteio ligado', 'Geradas1.240', 'Exibidas31', 'Respondidas22', 'Dispensadas5', 'Vencidas9']) expect(bloco.textContent).toContain(t)
    bloco.disparar('toggle'); await assentar()
    expect(de('admin_metricas_perguntas')).toHaveLength(1)
    expect(bloco.querySelectorAll('a')).toEqual([])
  })
  it('o bloco não diz desde quando as exibidas são contadas: o servidor não informa', async () => {
    await abrir()
    const bloco = id('cfg-questions')
    bloco.open = true; bloco.disparar('toggle'); await assentar()
    expect(bloco.textContent).not.toContain('versão do app')
  })
  it('pessoas em cada nível: depois de um erro, abrir outro emblema tenta de novo', async () => {
    const certa = respostas.admin_distribuicao_emblemas
    respostas.admin_distribuicao_emblemas = erro('Failed to fetch')
    await abrir(); await aba(1)
    expect(id('cfg-people').textContent).toBe('Pessoas em cada nível: indisponível agora.')
    respostas.admin_distribuicao_emblemas = certa
    comDado(raiz, 'badge', 'primeiro_relato').click(); await assentar()
    expect(id('cfg-people').textContent).toBe('Pessoas em cada nível: 200 sem a conquista e 105 com ela.')
    comDado(raiz, 'badge', 'cacador_buracos').click(); await assentar()
    expect(de('admin_distribuicao_emblemas')).toHaveLength(2)
  })
  it('pessoas em cada nível do emblema aberto', async () => {
    await abrir(); await aba(1)
    expect(id('cfg-people').textContent).toBe('Pessoas em cada nível: 290 sem nível, 12 no nível 1, 3 no nível 2 e 0 no nível 3.')
    comDado(raiz, 'badge', 'primeiro_relato').click()
    expect(id('cfg-people').textContent).toBe('Pessoas em cada nível: 200 sem a conquista e 105 com ela.')
  })
})

it('sair desfaz o cabeçalho e para de perguntar pelo recálculo', async () => {
  respostas.admin_recalculo_situacao = { id: 7, estado: 'rodando', total: 320, feitos: 110 }
  await abrir()
  expect(id('cfg-recalculo').textContent).toContain('110 de 320')
  tela.dispose()
  await assentar()
  const n = pedidos.length
  await new Promise((ok) => setTimeout(ok, 15))
  expect([pedidos.length, cabecalho.children.length, document.body.classList.contains('settings-mode')]).toEqual([n, 0, false])
})
it('um recálculo que já tinha acabado ao abrir não aparece', async () => {
  respostas.admin_recalculo_situacao = { id: 7, estado: 'concluido', total: 320, feitos: 320 }
  await abrir()
  expect(id('cfg-recalculo').textContent).toBe('')
})
it('recálculo que falha segue sendo tentado; o que foi trocado por outro é consultado sem o id', async () => {
  const etapas = [{ id: 7, estado: 'falhou', total: 320, feitos: 110 }, { id: 7, estado: 'substituido', total: 320, feitos: 110 }, { id: 8, estado: 'concluido', total: 320, feitos: 320 }]
  const vistos = []
  respostas.admin_recalculo_situacao = () => { vistos.push(id('cfg-recalculo')?.textContent); return etapas.shift() }
  await abrir()
  await vi.waitFor(() => expect(id('cfg-recalculo').textContent).toBe('Níveis dos emblemas recalculados: 320 contas conferidas.'))
  expect(vistos[1]).toBe('O recálculo dos níveis parou em 110 de 320 contas. O servidor tenta de novo a cada minuto.')
  expect(de('admin_recalculo_situacao')).toEqual([{ p_recalculo: null }, { p_recalculo: 7 }, { p_recalculo: null }])
})
it('recálculo: um erro passageiro qualquer tenta de novo; se continua, a linha diz que o andamento está indisponível, e volta', async () => {
  respostas.admin_recalculo_situacao = { id: 7, estado: 'rodando', total: 320, feitos: 110 }
  await abrir()
  respostas.admin_recalculo_situacao = erro('Bad Gateway')
  await vi.waitFor(() => expect(id('cfg-recalculo').textContent).toBe('Andamento do recálculo indisponível agora. O painel continua tentando.'))
  respostas.admin_recalculo_situacao = { id: 7, estado: 'concluido', total: 320, feitos: 320 }
  await vi.waitFor(() => expect(id('cfg-recalculo').textContent).toBe('Níveis dos emblemas recalculados: 320 contas conferidas.'))
})
it('recálculo: a perda de acesso não fica tentando', async () => {
  respostas.admin_recalculo_situacao = { id: 7, estado: 'rodando', total: 320, feitos: 110 }
  await abrir()
  respostas.admin_recalculo_situacao = erro('sem_permissao')
  await new Promise((ok) => setTimeout(ok, 15))
  const n = de('admin_recalculo_situacao').length
  await new Promise((ok) => setTimeout(ok, 15))
  expect(de('admin_recalculo_situacao')).toHaveLength(n)
})
it('recálculo: as primeiras consultas depois de salvar falham, e a conclusão ainda é dita', async () => {
  await abrir(); await aba(1)
  escrever('cacador_buracos/0/0', 2)
  let n = 0
  respostas.admin_recalculo_situacao = () => (++n < 3 ? erro('Bad Gateway') : { id: 7, estado: 'concluido', total: 320, feitos: 320 })
  respostas.admin_config_salvar = { ...SALVO, recalculo_id: 7 }
  await revisar(); await confirmar()
  await vi.waitFor(() => expect(id('cfg-recalculo').textContent).toBe('Níveis dos emblemas recalculados: 320 contas conferidas.'))
  expect(de('admin_distribuicao_emblemas')).toHaveLength(2)
})
it('recálculo: é acompanhado depois de a primeira leitura falhar, e depois de Recarregar', async () => {
  const rodando = { id: 7, estado: 'rodando', total: 320, feitos: 110 }
  respostas.admin_recalculo_situacao = rodando
  respostas.admin_metas_ler = erro('Failed to fetch')
  await abrir()
  respostas.admin_metas_ler = { versao: 0, metas: METAS }
  comTexto(raiz, 'button', 'Tentar novamente').click(); await assentar()
  expect(id('cfg-recalculo').textContent).toContain('110 de 320')
  tela.dispose(); desmontarTudo()
  respostas.admin_recalculo_situacao = null
  await abrir()
  escrever('raio_presenca_m', 180)
  respostas.admin_config_salvar = erro('versao_conflito')
  await revisar(); await confirmar()
  respostas.admin_recalculo_situacao = rodando
  id('cfg-reload').click(); await assentar()
  expect(id('cfg-recalculo').textContent).toContain('110 de 320')
})
