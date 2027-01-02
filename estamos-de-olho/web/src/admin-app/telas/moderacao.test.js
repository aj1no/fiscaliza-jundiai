// Tela Moderação: cartões, abas, o que vai ao servidor, sequência da ficha, contas em observação e respostas fora de ordem.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar, comDado, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { criarRecorte } from '../filtros.js'
import { ErroPainel } from '../erros.js'
import { desmontarTudo } from '../sessao.js'
import { fecharTodos } from '../dialogo.js'

const fichas = vi.hoisted(() => ({ ocorrencia: [], conta: [], atividade: [] }))
vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.dataset.icone = n; return e } }))
vi.mock('./ficha.js', async (o) => ({ ...(await o()), abrirFicha: (item, op) => fichas.ocorrencia.push({ item, ...op }) }))
vi.mock('./ficha-conta.js', () => ({ abrirConta: (item, op) => fichas.conta.push({ item, ...op }) }))
vi.mock('./conta.js', async (o) => ({ ...(await o()), abrirAtividade: (conta, op) => fichas.atividade.push({ conta, ...op }) }))
const { montarModeracao } = await import('./moderacao.js')
const { abrirExportacao } = await import('../exportar.js')

const HOJE = '2026-12-22'
const prob = (n) => ({ problema_id: 'id-' + n, protocolo: n, categoria: 'buraco', bairro: 'Centro', situacao: 'validacao' })
const item = (n, extra = {}) => ({ item: 'problema:id-' + n + ':publicacao', tipo: 'validacao', objeto_tipo: 'problema', objeto_id: 'id-' + n, causa: 'publicacao', causa_rotulo: 'Publicação em análise', data_fila: '2026-12-21T15:00:00Z', problema: prob(n), conta: null, ...extra })
const conta = (id, extra = {}) => item(0, { item: 'conta:' + id, tipo: 'conta', causa: 'deslocamento', causa_rotulo: 'Deslocamento atípico', problema: null, conta: { conta_id: id, apelido: 'ana' }, ...extra })
const decisao = (extra = {}) => ({ id: 9, item: 'problema:id-1:publicacao', tipo: 'validacao', objeto_tipo: 'problema', objeto_id: 'id-1', acao: 'recusa', rotulo: 'Publicação recusada', motivo: 'Repetida', causa: 'publicacao', causa_rotulo: 'Publicação em análise', ator_nome: 'Bia', criado_em: '2026-12-21T15:00:00Z', antes: {}, depois: {}, problema: prob(1), conta: null, ...extra })
const contagens = { validacao: 11, conta: 2, denuncia: 1, fraude: 0 }

let pedidos, responder, recorte, raiz, barra, tela, lista, observadas, mudancas, exportado, avisos
const filas = () => pedidos.filter((p) => p.nome === 'admin_fila_listar').map((p) => p.args)
const ultima = () => filas().at(-1)
const cartao = (t) => comTexto(raiz, 'button', t)
const texto = () => raiz.textContent

function abrir({ letras = { lista: 'RW', moderacao: 'RW' }, rota = {} } = {}) {
  recorte = criarRecorte({ hoje: HOJE })
  raiz = document.createElement('div')
  document.body.append(raiz)
  tela = montarModeracao({
    raiz, recorte, rota: { params: {}, consulta: {}, ...rota }, can: (a, l) => (letras[a] ?? '').includes(l.toUpperCase()), cliente: {},
    dados: { rpc: async (nome, args, o = {}) => { pedidos.push({ nome, args, ...o }); return responder(nome, args) } },
    avisar: (t) => avisos.push(t), exportarDados: (e) => { exportado = e }, definirBairros() {}, aoDecidir() {}, mudar: (m) => { mudancas.push(m); recorte.mudar(m); tela.aoMudarRecorte() },
    personalizarFiltros: (b) => { barra = b; return () => { barra = null } },
  })
  return assentar()
}
beforeEach(() => {
  pedidos = []; exportado = null; avisos = []; fichas.ocorrencia = []; fichas.conta = []; fichas.atividade = []; mudancas = []
  lista = () => ({ itens: [item(1)], total: 14, contagens })
  observadas = () => ({ itens: [], total: 0 })
  responder = (n, a) => (n === 'admin_fila_listar' ? lista(a) : n === 'admin_contas_em_observacao' ? observadas(a) : [])
  instalarDom()
})
afterEach(() => { tela?.dispose(); fecharTodos(); desmontarTudo(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('cartões, abas e pedidos', () => {
  it('abre na fila, sem tipo, pelos mais recentes; os cartões contam cada tipo', async () => {
    await abrir()
    expect(ultima()).toMatchObject({ p_aba: 'pendentes', p_tipo: null, p_ordem: 'recentes', p_pagina: 1 })
    expect(cartao('Validações').textContent).toContain('11')
    expect(cartao('Validações').getAttribute('aria-pressed')).toBe('false')
    expect(texto()).toContain('Pendências · 14')
    expect(texto()).toContain('1–10 de 14')
  })
  it('o cartão liga e desliga o tipo; trocar de aba volta a todas', async () => {
    await abrir()
    cartao('Denúncias').click(); await assentar()
    expect(ultima().p_tipo).toBe('denuncia')
    expect(cartao('Denúncias').getAttribute('aria-pressed')).toBe('true')
    cartao('Denúncias').click(); await assentar()
    expect(ultima().p_tipo).toBe(null)
    cartao('Fraudes').click(); await assentar()
    lista = () => ({ itens: [decisao()], total: 1, contagens })
    comTexto(raiz, 'button', 'Histórico de decisões').click(); await assentar()
    expect(ultima()).toMatchObject({ p_aba: 'historico', p_tipo: null })
    for (const x of ['Decisões · 1', 'Publicação recusada', 'Bia', 'Decidido em', 'Ver histórico']) expect(texto()).toContain(x)
  })
  it('diz que o período vale só para o histórico, sem texto de simulação', async () => {
    await abrir()
    expect(raiz.querySelector('.info').textContent).toMatch(/todas as pendências, de qualquer data.*período.*só para o histórico/i)
    expect(texto()).not.toMatch(/simulad|navegador/i)
  })
  it('ordem, busca e limpar', async () => {
    await abrir()
    comTexto(raiz, 'button', 'Mais recentes').click(); await assentar()
    expect(ultima().p_ordem).toBe('antigas')
    const campo = barra.antes[0].querySelector('input')
    campo.value = ' JO-1 '; campo.disparar('input'); campo.disparar('keydown', { key: 'Enter', preventDefault() {} }); await assentar()
    expect(ultima().p_filtros.busca).toBe('JO-1')
    barra.depois[0].click(); await assentar()
    expect(ultima()).toMatchObject({ p_tipo: null, p_filtros: { busca: null, bairro: null } })
    expect(campo.value).toBe('')
  })
  it('vazio, com texto de cada aba', async () => {
    lista = () => ({ itens: [], total: 0, contagens })
    await abrir()
    expect(texto()).toContain('Nenhuma pendência neste recorte.')
    comTexto(raiz, 'button', 'Histórico').click(); await assentar()
    expect(texto()).toContain('Nenhuma decisão encontrada neste período.')
  })
  it('?fila=contas abre nas contas, uma vez', async () => {
    await abrir({ rota: { consulta: { fila: 'contas' } } })
    expect(ultima().p_tipo).toBe('conta')
  })
  it('a fila continua como estava ao voltar para a tela, e não passa para outra conta', async () => {
    await abrir()
    cartao('Denúncias').click(); await assentar()
    tela.dispose(); await abrir()
    expect(ultima().p_tipo).toBe('denuncia')
    tela.dispose(); desmontarTudo(); await abrir()
    expect(ultima().p_tipo).toBe(null)
  })
  it('resposta de um filtro anterior não pinta por cima; erro não deixa a fila velha', async () => {
    await abrir()
    const lenta = adiada()
    const outra = lista
    lista = () => lenta.promessa
    cartao('Denúncias').click(); await assentar()
    lista = () => ({ itens: [item(77)], total: 1, contagens })
    cartao('Validações').click(); await assentar()
    lenta.ok({ itens: [item(55)], total: 1, contagens }); await assentar()
    expect(texto()).toContain('JO-00077')
    expect(texto()).not.toContain('JO-00055')
    lista = () => { throw new ErroPainel('rede') }
    tela.aoMudarRecorte(); await assentar()
    expect(texto()).not.toContain('JO-00077')
    expect(cartao('Validações').textContent).toContain('—')
    lista = outra
  })
  it('"Conta #…", como a tela escreve, busca pelo número', async () => {
    await abrir()
    const campo = barra.antes[0].querySelector('input')
    for (const [digitado, enviado] of [['Conta #abcdef12', '#abcdef12'], ['  conta  #abcdef12 ', '#abcdef12'], ['Conta suspeita', 'Conta suspeita']]) {
      campo.value = digitado; campo.disparar('input'); campo.disparar('keydown', { key: 'Enter', preventDefault() {} }); await assentar()
      expect(ultima().p_filtros.busca).toBe(enviado)
    }
  })
  it('cliques rápidos nas setas nunca saem de 1 a última', async () => {
    await abrir()
    const cliques = async (chave, n) => { const b = comDado(raiz, 'foco', chave); for (let i = 0; i < n; i++) b.click(); await assentar() }
    await cliques('proxima', 3)
    await cliques('anterior', 3)
    expect(filas().map((f) => f.p_pagina)).toEqual([1, 2, 2, 2, 1, 1, 1])
    expect(texto()).toContain('JO-00001')
  })
  it('uma página que deixou de existir volta para a última', async () => {
    await abrir()
    comDado(raiz, 'foco', 'proxima').click(); await assentar()
    expect(ultima().p_pagina).toBe(2)
    lista = (a) => ({ itens: a.p_pagina === 1 ? [item(1)] : [], total: 10, contagens })
    tela.aoDecidir(); await assentar()
    expect(ultima().p_pagina).toBe(1)
    expect(texto()).toContain('JO-00001')
  })
})

describe('Analisar', () => {
  it('com ocorrência, a ficha; sem ela, a da conta', async () => {
    lista = () => ({ itens: [item(1), conta('abcdef12-1')], total: 2, contagens })
    await abrir()
    const bs = raiz.querySelectorAll('button').filter((b) => b.textContent === 'Analisar')
    bs[0].click(); bs[1].click()
    expect(fichas.ocorrencia[0].item).toMatchObject({ id: 'id-1', protocolo: 1 })
    expect(fichas.ocorrencia[0].abaInicial).toBe('Resumo')
    expect(fichas.conta[0].item).toMatchObject({ item: 'conta:abcdef12-1', conta_id: 'abcdef12-1' })
    expect(texto()).toContain('Conta #abcdef12')
  })
  it('Anterior e Próxima seguem a fila, pulam conta sem ocorrência e atravessam a página', async () => {
    const todos = [...Array(9)].map((_, i) => item(i + 1)).concat(conta('abcdef12-1'), item(11), item(12))
    lista = (a) => ({ itens: todos.slice((a.p_pagina - 1) * 10, a.p_pagina * 10), total: 12, contagens })
    await abrir()
    comDado(raiz, 'foco', 'abrir-problema:id-9:publicacao').click()
    const { sequencia, item: aberto } = fichas.ocorrencia[0]
    const l = await sequencia.lugar(aberto)
    expect([l.rotulo, l.anterior.id, l.proxima.id]).toEqual(['9 de 12', 'id-8', 'id-11'])
    expect((await sequencia.lugar(l.proxima)).rotulo).toBe('11 de 12')
    todos.splice(10, 1)
    const fora = await sequencia.lugar(l.proxima)
    expect([fora.fora, fora.rotulo, fora.proxima.id, fora.anterior.id]).toEqual([true, 'Fora da fila', 'id-12', 'id-9'])
  })
  it('no histórico: a ocorrência abre na aba Histórico; a conta mostra a decisão, e a excluída nunca é identificada', async () => {
    await abrir()
    lista = () => ({ total: 2, contagens, itens: [decisao(), decisao({ id: 10, tipo: 'conta', objeto_tipo: 'conta', objeto_id: null, item: null, rotulo: 'Conta liberada', motivo: 'Engano', problema: null, conta: { excluida: true }, antes: { em_observacao: true }, depois: { em_observacao: false } })] })
    comTexto(raiz, 'button', 'Histórico').click(); await assentar()
    const bs = raiz.querySelectorAll('button').filter((b) => b.textContent === 'Ver histórico')
    bs[0].click()
    expect(fichas.ocorrencia[0].abaInicial).toBe('Histórico')
    bs[1].click()
    const d = document.querySelector('dialog')
    for (const x of ['Conta excluída', 'Conta liberada', 'Engano', 'Bia', 'Em observação', 'Sem observação']) expect(d.textContent).toContain(x)
    expect(d.textContent + texto()).not.toMatch(/undefined|null|#/)
  })
})

describe('motivo, conta e trecho na linha', () => {
  const deslocada = (extra = {}) => conta('abcdef12-1', { problema: prob(5), deslocamento: { metros: 5405, minutos: 1, dia: '2026-12-18', de_evento: 'relato:a', ate_evento: 'relato:b', tambem: ['Ações em sequência', 'Confirmações em massa'] }, ...extra })
  const pares = () => raiz.querySelectorAll('small').map((x) => x.textContent)
  it('a causa específica, quando o servidor a sabe', async () => {
    lista = () => ({ itens: [item(1, { causa_rotulo: 'Só contas novas', causa_detalhe: 'contas_novas' }), item(2)], total: 2, contagens })
    await abrir()
    expect(raiz.querySelectorAll('.qtag').map((x) => x.textContent)).toEqual(['Só contas novas', 'Publicação em análise'])
  })
  it('deslocamento: distância e tempo, os outros sinais e "Ver trecho"', async () => {
    lista = () => ({ itens: [deslocada(), deslocada({ item: 'conta:x', deslocamento: { metros: 4000, minutos: 0, dia: null, tambem: [] } }), item(3)], total: 3, contagens })
    await abrir()
    for (const x of ['5,4 km em 1 min', 'Também · Ações em sequência, Confirmações em massa', '4 km no mesmo minuto']) expect(pares()).toContain(x)
    expect(pares().filter((x) => x.startsWith('Também'))).toHaveLength(1)
    expect(raiz.querySelectorAll('.travel-link')).toHaveLength(2)
  })
  it('"Ver trecho" abre a atividade no mapa, no trecho da linha; o número da conta, na lista; nenhum abre a ficha', async () => {
    lista = () => ({ itens: [deslocada()], total: 1, contagens })
    await abrir()
    raiz.querySelector('.travel-link').disparar('click', { stopPropagation() {} })
    raiz.querySelector('.account-link').disparar('click', { stopPropagation() {} })
    expect(fichas.atividade.map((a) => [a.conta.conta_id, a.direto, a.trecho.ate_evento])).toEqual([['abcdef12-1', true, 'relato:b'], ['abcdef12-1', false, 'relato:b']])
    expect(fichas.atividade[0].alerta).toEqual({ rotulo: 'Deslocamento atípico', dia: '2026-12-18', evidencia: '5,4 km em 1 min' })
    expect([fichas.ocorrencia.length, fichas.conta.length]).toEqual([0, 0])
    expect(fichas.atividade[0].foco().dataset.foco).toBe('trecho-conta:abcdef12-1')
    expect(fichas.atividade[0].principal.rotulo).toBe('Analisar conta')
    fichas.atividade[0].principal.agir()
    expect(fichas.ocorrencia[0].item.id).toBe('id-5')
  })
  it('conta sem deslocamento: a data do alerta e nenhuma evidência inventada', async () => {
    lista = () => ({ itens: [conta('abcdef12-1', { causa: 'rajada', causa_rotulo: 'Ações em sequência' })], total: 1, contagens })
    await abrir()
    raiz.querySelector('.account-link').click()
    expect(fichas.atividade[0].alerta).toEqual({ rotulo: 'Ações em sequência', dia: '2026-12-21', evidencia: null })
    expect(raiz.querySelector('.travel-link')).toBe(null)
    expect(raiz.querySelector('.opencase').textContent).toContain('Conta #abcdef12')
  })
  it('histórico: o motivo visto ao decidir e "Ver decisão"; conta excluída não vira botão', async () => {
    await abrir()
    lista = () => ({ total: 3, contagens, itens: [decisao({ causa_detalhe: 'contas_novas', causa_detalhe_rotulo: 'Só contas novas' }), decisao({ id: 10, tipo: 'conta', objeto_tipo: 'conta', causa: 'deslocamento', causa_rotulo: 'Deslocamento atípico', rotulo: 'Observação mantida', problema: null, conta: { conta_id: 'abcdef12-1', apelido: 'ana' } }),
      decisao({ id: 11, tipo: 'conta', objeto_tipo: 'conta', problema: null, conta: { excluida: true } })] })
    comTexto(raiz, 'button', 'Histórico').click(); await assentar()
    expect(raiz.querySelectorAll('.qtag')[0].textContent).toBe('Só contas novas')
    expect(raiz.querySelectorAll('.account-link')).toHaveLength(1)
    raiz.querySelector('.account-link').click()
    expect(fichas.atividade[0].principal.rotulo).toBe('Ver decisão')
    fichas.atividade[0].principal.agir()
    expect(document.querySelector('dialog').textContent).toContain('Observação mantida')
  })
})

describe('contas em observação sem pendência', () => {
  beforeEach(() => { observadas = () => ({ total: 1, itens: [{ item: 'conta:abcdef12-1', conta_id: 'abcdef12-1', apelido: 'ana', observacao_desde: '2026-12-10T15:00:00Z', causa: 'rajada', causa_rotulo: 'Ações em sequência', ultima_revisao: { decisao: 'mantida', rotulo: null, motivo: 'x', criado_em: '2026-12-11T15:00:00Z' } }] }) })
  it('só em Contas suspeitas: abre a lista à parte, com Analisar, e volta', async () => {
    await abrir()
    expect(comTexto(raiz, 'button', 'Em observação')).toBe(null)
    cartao('Contas suspeitas').click(); await assentar()
    comTexto(raiz, 'button', 'Em observação sem pendência · 1').click(); await assentar()
    for (const x of ['Conta #abcdef12', 'Observação mantida', '10/12/2026', 'os filtros e o período não valem nesta lista']) expect(texto()).toContain(x)
    expect(raiz.querySelectorAll('th').map((x) => x.textContent)).toEqual(['Conta', 'Motivo da revisão', 'Última revisão', 'Em observação desde', ''])
    comTexto(raiz, 'button', 'Analisar').click()
    expect(fichas.conta[0].item.item).toBe('conta:abcdef12-1')
    comTexto(raiz, 'button', 'Voltar às pendências').click(); await assentar()
    expect(texto()).toContain('Contas suspeitas · 14')
  })
  it('sem nenhuma, o botão não aparece', async () => {
    observadas = () => ({ itens: [], total: 0 })
    await abrir()
    cartao('Contas suspeitas').click(); await assentar()
    expect(comTexto(raiz, 'button', 'Em observação')).toBe(null)
  })
  it('falhar só essa leitura não derruba a fila', async () => {
    observadas = () => { throw new ErroPainel('desconhecido') }
    await abrir()
    cartao('Contas suspeitas').click(); await assentar()
    expect(texto()).toContain('JO-00001')
    expect(comTexto(raiz, 'button', 'Em observação')).not.toBe(null)
  })
})

describe('atalho para Penalidades', () => {
  it('ao lado das abas, só com Penalidades R, sem parecer uma aba', async () => {
    await abrir()
    expect(raiz.querySelector('.to-penalties')).toBe(null)
    tela.dispose(); raiz.remove()
    await abrir({ letras: { lista: 'R', moderacao: 'R', penalidades: 'R' } })
    const a = raiz.querySelector('.to-penalties')
    expect([a.textContent, a.href, a.getAttribute('aria-pressed')]).toEqual(['Penalidades', '#penalidades', null])
  })
})

describe('exportar', () => {
  const frase = () => document.querySelector('dialog').textContent
  const aoDialogo = (e) => abrirExportacao({ area: 'moderacao', dados: {}, can: () => true, nomeBairro: null, avisar() {}, ...e })
  it('leva a fila como está escolhida, de qualquer data', async () => {
    await abrir()
    cartao('Denúncias').click()
    await assentar()
    comTexto(raiz, 'button', 'Mais recentes').click()
    await assentar()
    recorte.mudar({ bairro: 7, categoria: 'buraco' })
    await tela.aoMudarRecorte()
    barra.antes[0].querySelector('input').value = ' Conta #abcdef12 '
    barra.antes[0].querySelector('input').disparar('input')
    await tela.aoMudarRecorte()
    tela.exportar()
    expect(exportado).toEqual({ tipo: 'fila', total: 14, recorte: null, filtros: { aba: 'pendentes', tipo: 'denuncia', ordem: 'antigas', bairro: 7, categoria: 'buraco', busca: '#abcdef12' } })
    aoDialogo(exportado)
    expect(frase()).toContain('14 pendências de qualquer data. Todos os filtros ativos serão aplicados, incluindo os registros das outras páginas.')
    expect(frase()).toContain('Inclui apelido e número da conta, sem e-mail nem telefone. CSV em UTF-8')
    expect(frase()).not.toMatch(/\d\/2026|ocorrência|Conteúdo|Recusadas|Sem dados de conta/)
  })
  it('no histórico, leva e diz o período', async () => {
    await abrir()
    lista = () => ({ itens: [decisao()], total: 1, contagens })
    comTexto(raiz, 'button', 'Histórico de decisões').click()
    await assentar()
    tela.exportar()
    expect(exportado).toMatchObject({ tipo: 'fila', total: 1, recorte: { de: '2026-11-23', ate: '2026-12-22' }, filtros: { aba: 'historico', de: '2026-11-23', ate: '2026-12-22', tipo: null, ordem: 'recentes' } })
    aoDialogo(exportado)
    expect(frase()).toContain('1 decisão de 23/11/2026 a 22/12/2026. Todos os filtros ativos')
  })
  it('com a busca ainda não lida, ou a leitura em falha, não diz um total que pode ser falso', async () => {
    await abrir()
    barra.antes[0].querySelector('input').value = 'rua'
    barra.antes[0].querySelector('input').disparar('input')
    tela.exportar()
    expect(exportado).toMatchObject({ total: null, filtros: { busca: 'rua' } })
    aoDialogo(exportado)
    expect(frase()).toContain('Pendências de qualquer data.')
    lista = () => { throw new Error('rede') }
    await tela.aoMudarRecorte()
    tela.exportar()
    expect(exportado.total).toBe(null)
  })
  it('a lista das contas em observação sem pendência não tem arquivo: diz, em vez de exportar outra coisa', async () => {
    await abrir()
    observadas = () => ({ itens: [], total: 3 })
    cartao('Contas suspeitas').click()
    await assentar()
    comTexto(raiz, 'button', 'Em observação sem pendência').click()
    await assentar()
    tela.exportar()
    expect(exportado).toBe(null)
    expect(avisos).toEqual(['Esta lista não tem exportação. Volte às pendências para exportar.'])
  })
})
