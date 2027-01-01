// Tela B · Ocorrências: o que vai ao servidor, abas, busca, paginação, respostas fora de ordem e permissões.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar, comDado, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { criarRecorte } from '../filtros.js'
import { ErroPainel } from '../erros.js'
import { desmontarTudo } from '../sessao.js'
import { fecharTodos } from '../dialogo.js'

const ficha = vi.hoisted(() => ({ abertas: [], acompanhar: null }))
vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.dataset.icone = n; return e } }))
vi.mock('./ficha.js', async (original) => ({
  ...(await original()),
  abrirFicha: (item, o) => { ficha.abertas.push({ item, ...o }) },
}))
const { duracao } = await import('../formato.js')
const { abrirExportacao } = await import('../exportar.js')
const { ehProtocolo, filtrosDaLista, montarLista } = await import('./lista.js')

const HOJE = '2026-12-22'
const linha = (n, extra = {}) => ({
  problema_id: 'id-' + n, protocolo: n, categoria: 'buraco', bairro: 'Centro', registrado_em: '2026-12-22T17:49:00Z',
  situacao: 'validacao', duracao_min: 41, apoios: 10, tem_foto: true, sinalizada: false, motivo_sinal: null, acompanhando: false, ...extra,
})
const abas = { todas: 1336, aberto: 579, validacao: 156, resolvido: 601, recusado: 0, expirado: 0 }
const resposta = (itens = [linha(43817)], total = 1336) => ({ itens, total, abas })

let pedidos
let responder
let barra
let recorte
let mudancas
let raiz
let tela
let avisos
let esquecido
let bairros
let exportacoes
const listagens = () => pedidos.filter((p) => p.nome === 'admin_ocorrencias_listar')
const ultima = () => listagens().at(-1).args

function abrir({ letras = { lista: 'RWX', geral: 'R' }, params = {}, inicial = {}, origem } = {}) {
  recorte = criarRecorte({ hoje: HOJE })
  recorte.mudar(inicial)
  if (origem) recorte.guardarOrigem(origem)
  raiz = document.createElement('div')
  document.body.append(raiz)
  const ops = () => { let k, o, n = 0; return { operacao: (c) => { if (c !== k) { k = c; o = `op-${++n}-${c}` } return o }, concluir: () => { k = null } } }
  tela = montarLista({
    raiz, recorte, rota: { params }, can: (a, l) => (letras[a] ?? '').includes(l.toUpperCase()),
    dados: { intencao: ops, rpc: async (nome, args, o = {}) => { pedidos.push({ nome, args, ...o }); return responder(nome, args, o) } },
    navegar() {}, avisar: (t) => avisos.push(t), definirBairros: (l) => { bairros = l }, exportarDados: (o) => exportacoes.push(o),
    mudar: (m) => { mudancas.push(m); recorte.mudar(m); tela.aoMudarRecorte() },
    personalizarFiltros: (b) => { barra = b; return () => { barra = null } },
    esquecerParametros: () => { esquecido++ },
  })
  return tela
}

beforeEach(() => {
  pedidos = []; mudancas = []; avisos = []; ficha.abertas = []; esquecido = 0; barra = null; bairros = null; exportacoes = []
  responder = (nome) => (nome === 'admin_ocorrencias_listar' ? resposta() : nome === 'admin_mapa_bairros' ? [] : { acompanhando: true })
  instalarDom()
})
afterEach(() => { tela?.dispose(); fecharTodos(); desmontarTudo(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const campo = () => barra.antes[0].querySelector('input')
const digitar = (t) => { campo().value = t; campo().disparar('input') }

describe('o pedido', () => {
  it('a situação do recorte vira a aba, e nunca vai como situacao', () => {
    const r = { de: 'a', ate: 'b', bairro: 3, categoria: 'buraco', situacao: 'aberto', agrupamento: 'D' }
    expect(filtrosDaLista(r, { busca: ' x ', dias: 15, exibir: 'com_foto' })).toEqual({
      de: 'a', ate: 'b', bairro: 3, categoria: 'buraco', situacao: null, aba: 'aberto', busca: 'x', dias_sem_resolucao: 15, exibir: 'com_foto',
    })
    expect(filtrosDaLista({ ...r, situacao: null }, { busca: '', dias: 0, exibir: '' })).toMatchObject({ aba: 'todas', busca: null, dias_sem_resolucao: 0, exibir: null })
  })
  it('abre por registro decrescente, página 1, 10 linhas', async () => {
    abrir()
    await assentar()
    expect(ultima()).toMatchObject({ p_ordem: 'registro', p_dir: -1, p_pagina: 1, p_tamanho: 10, p_filtros: { aba: 'todas', de: '2026-11-23', ate: HOJE } })
  })
  it('cabeçalho: outra coluna começa crescente, a mesma inverte, com aria-sort', async () => {
    abrir()
    await assentar()
    const th = () => raiz.querySelectorAll('th').map((t) => t.getAttribute('aria-sort'))
    expect(th().slice(0, 6)).toEqual([null, null, 'descending', null, null, null])
    comDado(raiz, 'foco', 'ordem-local').click()
    await assentar()
    expect(ultima()).toMatchObject({ p_ordem: 'local', p_dir: 1 })
    expect(th()[1]).toBe('ascending')
    comDado(raiz, 'foco', 'ordem-local').focus()
    comDado(raiz, 'foco', 'ordem-local').click()
    await assentar()
    expect(ultima()).toMatchObject({ p_ordem: 'local', p_dir: -1 })
    expect(document.activeElement.dataset.foco).toBe('ordem-local')
  })
  it('os seis cabeçalhos usam os nomes do contrato', async () => {
    abrir()
    await assentar()
    for (const o of ['categoria', 'local', 'registro', 'duracao', 'apoios', 'situacao']) expect(comDado(raiz, 'foco', 'ordem-' + o), o).toBeTruthy()
  })
})

describe('na prévia "Ver como"', () => {
  it('sem saber o que a pessoa acompanha, a tabela é a de quem não tem o marcador', async () => {
    const tabela = () => { const t = raiz.querySelector('table'); return { marcas: t.querySelectorAll('.mark').length, acoes: t.querySelectorAll('th').at(-1).colSpan, celulas: t.querySelector('tbody').children[0].children.length } }
    abrir()
    await assentar()
    expect(tabela()).toMatchObject({ acoes: 2, celulas: 8 })
    tela.dispose()
    responder = (nome) => { if (nome !== 'admin_ocorrencias_listar') return []; const r = resposta(); return { ...r, itens: r.itens.map((x) => ({ ...x, acompanhando: null })) } }
    abrir()
    await assentar()
    expect(tabela()).toEqual({ marcas: 0, acoes: 1, celulas: 7 })
  })
})

describe('abas, busca e filtros', () => {
  it('seis abas com as contagens; a escolhida muda o recorte e volta à página 1', async () => {
    abrir()
    await assentar()
    const textos = raiz.querySelector('.case-tabs').children.map((b) => b.textContent)
    expect(textos).toEqual(['Todas 1.336', 'Em aberto 579', 'Em validação 156', 'Resolvidas 601', 'Recusadas 0', 'Expiradas 0'])
    comDado(raiz, 'foco', 'pagina-proxima').click()
    await assentar()
    expect(ultima().p_pagina).toBe(2)
    comDado(raiz, 'foco', 'aba-resolvido').click()
    await assentar()
    expect(mudancas).toEqual([{ situacao: 'resolvido' }])
    expect(ultima()).toMatchObject({ p_pagina: 1, p_filtros: { aba: 'resolvido', situacao: null } })
  })
  it('a busca espera a pessoa parar de digitar e pede uma vez só', async () => {
    abrir()
    await assentar()
    vi.useFakeTimers()
    for (const t of ['b', 'bu', 'bur']) digitar(t)
    expect(listagens()).toHaveLength(1)
    vi.advanceTimersByTime(400)
    expect(listagens()).toHaveLength(2)
    expect(ultima()).toMatchObject({ p_pagina: 1, p_filtros: { busca: 'bur' } })
  })
  const buscarJa = async (t) => { digitar(t); campo().disparar('keydown', { key: 'Enter', preventDefault() {} }); await assentar() }
  it('protocolo sem resultado: diz que olhou todas as datas, sem falar em período', async () => {
    responder = () => resposta([], 0)
    abrir()
    await assentar()
    expect(raiz.textContent).toContain('Nenhuma ocorrência encontrada.')
    expect(raiz.textContent).not.toContain('todas as datas')
    await buscarJa('jo-00123')
    expect(raiz.querySelector('.protocolo').querySelectorAll('p').map((p) => p.textContent)).toEqual(['Nenhuma ocorrência com o protocolo JO-00123.', 'A busca por protocolo olha todas as datas.'])
  })
  it.each([[{ inicial: { bairro: 3 } }], [{ inicial: { categoria: 'buraco' } }], [{ inicial: { situacao: 'aberto' } }]])('protocolo sem resultado com outro filtro (%j): a tela diz que ele continua valendo', async (o) => {
    responder = () => resposta([], 0)
    abrir(o)
    await buscarJa('123')
    expect(raiz.querySelector('.protocolo').querySelectorAll('p').map((p) => p.textContent)).toEqual([
      'Nenhuma ocorrência com o protocolo JO-00123 e os outros filtros escolhidos.', 'A busca por protocolo olha todas as datas, mas os outros filtros continuam valendo.'])
  })
  // 03:30 em UTC do dia 23/11 ainda é 23/11 em Jundiaí; 02:30 é 22/11, um dia antes do período.
  it.each([['2025-03-05T15:00:00Z', ' · registrada em 05/03/2025, fora do período escolhido'], ['2026-11-23T02:30:00Z', ' · registrada em 22/11/2026, fora do período escolhido'], ['2026-11-23T03:30:00Z', '']])('protocolo achado, registrado em %s: o rodapé diz%s', async (registrado_em, fim) => {
    abrir()
    await assentar()
    responder = () => resposta([linha(123, { registrado_em })], 1)
    await buscarJa('123')
    expect(raiz.querySelector('.footcase').children[0].textContent).toBe('1–1 de 1 ocorrência' + fim)
  })
  it('sem protocolo na busca, o rodapé nunca fala em fora do período', async () => {
    abrir()
    await assentar()
    responder = () => resposta([linha(123, { registrado_em: '2025-03-05T15:00:00Z' })], 1)
    await buscarJa('Rua 12')
    expect(raiz.querySelector('.footcase').children[0].textContent).toBe('1–1 de 1 ocorrência')
  })
  it.each([['JO-123', true], ['jo 123', true], ['00123', true], ['Rua 12', false], ['', false]])('ehProtocolo(%j) = %s', (t, v) => expect(ehProtocolo(t)).toBe(v))
  it('Limpar volta tudo ao padrão', async () => {
    abrir({ inicial: { bairro: 3, situacao: 'aberto' } })
    digitar('x')
    barra.depois.find((b) => b.textContent === 'Limpar').click()
    await assentar()
    expect(campo().value).toBe('')
    expect(ultima().p_filtros).toMatchObject({ bairro: null, aba: 'todas', busca: null, dias_sem_resolucao: 0, exibir: null })
  })
  it('dias sem resolução tira a aba de resolvidas; o resumo do filtro aparece', async () => {
    abrir({ inicial: { situacao: 'resolvido' } })
    await assentar()
    barra.depois.find((b) => b.textContent.startsWith('Mais filtros')).click()
    const d = document.querySelector('dialog')
    d.querySelector('select#delay').value = '15'
    d.querySelector('select#special').value = 'com_foto'
    d.querySelector('form').disparar('submit', { preventDefault() {} })
    await assentar()
    expect(ultima().p_filtros).toMatchObject({ aba: 'todas', dias_sem_resolucao: 15, exibir: 'com_foto' })
    expect(barra.depois.map((x) => x.textContent).join('|')).toContain('Sem resolução há 15 dias ou mais · Com foto')
  })
  it('"Sinalizadas" só para quem vê a Moderação, e vai como exibir', async () => {
    const abrirMais = () => { barra.depois.find((b) => b.textContent.startsWith('Mais filtros')).click(); return document.querySelector('dialog') }
    abrir()
    expect(abrirMais().textContent).not.toContain('Sinalizadas')
    fecharTodos(); await assentar(); tela.dispose()
    abrir({ letras: { lista: 'RW', moderacao: 'R' } })
    const d = abrirMais()
    expect(d.textContent).toContain('Sinalizadas para revisão')
    d.querySelector('select#delay').value = '0'
    d.querySelector('select#special').value = 'sinalizadas'
    d.querySelector('form').disparar('submit', { preventDefault() {} })
    await assentar()
    expect(ultima().p_filtros.exibir).toBe('sinalizadas')
    expect(barra.depois.map((x) => x.textContent).join('|')).toContain('Sinalizadas para revisão')
  })
  it('uma decisão na ficha relê a lista, na mesma página', async () => {
    abrir()
    await assentar()
    const n = listagens().length
    tela.aoDecidir()
    await assentar()
    expect(listagens()).toHaveLength(n + 1)
  })
  it('"Voltar à análise" só para quem veio das Estatísticas', () => {
    abrir()
    expect(barra.depois.some((x) => x.textContent === 'Voltar à análise')).toBe(false)
    tela.dispose()
    abrir({ origem: 'estatisticas' })
    expect(barra.depois.find((x) => x.textContent === 'Voltar à análise').href).toBe('#estatisticas')
  })
  it('bairros: pede pela própria lista, também para quem só tem Ocorrências', async () => {
    responder = (nome) => (nome === 'admin_mapa_bairros' ? [{ bairro_id: 1, nome: 'Centro' }] : resposta())
    abrir({ letras: { lista: 'R' } })
    await assentar()
    expect(pedidos.find((p) => p.nome === 'admin_mapa_bairros').args.p_area).toBe('lista')
    expect(bairros).toEqual([{ bairro_id: 1, nome: 'Centro' }])
    expect(barra.semBairro).toBeUndefined()
  })
})

describe('respostas e páginas', () => {
  it('resposta atrasada do filtro anterior não aparece', async () => {
    const lenta = adiada()
    const rapida = adiada()
    const fila = [lenta, rapida]
    responder = (nome) => (nome === 'admin_ocorrencias_listar' ? fila.shift().promessa : [])
    abrir()
    tela.aoMudarRecorte()
    rapida.ok(resposta([linha(2)], 1))
    await assentar()
    lenta.ok(resposta([linha(1)], 1))
    await assentar()
    expect(raiz.textContent).toContain('JO-00002')
    expect(raiz.textContent).not.toContain('JO-00001')
  })
  it('cliques rápidos nas setas nunca saem de 1 a última', async () => {
    responder = (nome) => (nome === 'admin_ocorrencias_listar' ? resposta([linha(1)], 12) : [])
    abrir()
    await assentar()
    for (const [chave, certa] of [['pagina-proxima', 2], ['pagina-anterior', 1]]) {
      const b = comDado(raiz, 'foco', chave)
      b.click(); b.click(); b.click()
      expect(ultima().p_pagina).toBe(certa)
      await assentar()
    }
  })
  it('página além do fim volta à última', async () => {
    abrir()
    await assentar()
    responder = (_n, a) => (a.p_pagina > 2 ? resposta([], 12) : resposta([linha(5)], 12))
    comDado(raiz, 'foco', 'pagina-proxima').click()
    await assentar()
    comDado(raiz, 'foco', 'pagina-proxima').click()
    await assentar()
    expect(ultima().p_pagina).toBe(2)
    expect(raiz.textContent).toContain('11–12 de 12 ocorrências')
  })
  it('erro no lugar da tabela, com nova tentativa', async () => {
    responder = () => { throw new ErroPainel('rede') }
    abrir()
    await assentar()
    expect(raiz.textContent).toContain('Sem conexão')
    responder = () => resposta()
    comTexto(raiz, 'button', 'Tentar novamente').click()
    await assentar()
    expect(raiz.textContent).toContain('JO-43817')
  })
  it('sem rua e sem frase de dados ilustrativos', async () => {
    abrir()
    await assentar()
    expect(raiz.querySelector('.street')).toBe(null)
    expect(raiz.textContent).not.toMatch(/ilustrativ/i)
  })
})

describe('permissões e acompanhar', () => {
  it('sem Alterar não há marcador', async () => {
    abrir({ letras: { lista: 'R', geral: 'R' } })
    await assentar()
    expect(raiz.querySelector('.mark')).toBe(null)
  })
  it('acompanhar grava com operação, só pinta depois do sucesso e a nova tentativa repete a operação', async () => {
    abrir()
    await assentar()
    const pedidosDe = () => pedidos.filter((p) => p.nome === 'admin_acompanhar')
    responder = () => { throw new ErroPainel('rede') }
    raiz.querySelector('.mark').click()
    await assentar()
    expect(raiz.querySelector('.mark').getAttribute('aria-pressed')).toBe('false')
    expect(avisos).toEqual(['Sem conexão. Confira sua internet e tente de novo.'])
    responder = () => ({ acompanhando: true })
    raiz.querySelector('.mark').click()
    await assentar()
    expect(raiz.querySelector('.mark').getAttribute('aria-pressed')).toBe('true')
    expect(pedidosDe().map((p) => p.escrita)).toEqual([true, true])
    expect(pedidosDe()[0].operacao).toBe(pedidosDe()[1].operacao)
    expect(listagens()).toHaveLength(1)
  })
})

describe('exportar', () => {
  it('leva a aba, a busca e os filtros extras, com o total da tela; sem resposta para eles, sem total', async () => {
    abrir({ inicial: { situacao: 'aberto' } })
    await assentar()
    tela.exportar()
    expect(exportacoes[0]).toMatchObject({ total: 1336, filtros: { aba: 'aberto', situacao: null, busca: null, dias_sem_resolucao: 0, exibir: null } })
    digitar('praça')
    tela.exportar()
    expect(exportacoes[1]).toMatchObject({ total: null, filtros: { busca: 'praça' } })
  })
})

describe('exportar a busca por protocolo', () => {
  const velha = () => resposta([linha(123, { registrado_em: '2025-03-05T15:00:00Z' })], 1)
  it('fora do período: leva o dia dela, e os filtros vão ao servidor com o período escolhido', async () => {
    abrir()
    await assentar()
    responder = velha
    digitar('123')
    await tela.exportar() // a leitura da busca ainda nem saiu
    expect(exportacoes).toEqual([expect.objectContaining({ total: 1, dia: '2025-03-05' })])
    expect(exportacoes[0].filtros).toMatchObject({ de: '2026-11-23', ate: HOJE, busca: '123' })
  })
  it('dentro do período, sem dia', async () => {
    abrir()
    await assentar()
    digitar('43817')
    await tela.exportar()
    expect(exportacoes[0].dia).toBe(null)
  })
  it.each([['2025-03-05', '1 ocorrência registrada em 05/03/2025, fora do período escolhido.', '2025-03-05'], [null, '1 ocorrência de 23/11/2026 a 22/12/2026.', '2026-11-23']])('o diálogo e o JSON dizem a data verdadeira (dia %s)', async (dia, frase, de) => {
    let gerado
    vi.stubGlobal('Blob', class { constructor([t]) { gerado = JSON.parse(t) } })
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL() {} })
    const rpc = async (nome) => (nome === 'admin_exportar' ? { colunas: [], linhas: [{}], total: 1, paginas: 1, impressao: 'x' } : {})
    abrirExportacao({ area: 'lista', dados: { rpc }, can: () => true, recorte: criarRecorte({ hoje: HOJE }).atual(), filtros: { busca: '123' }, total: 1, dia, avisar: (t) => avisos.push(t) })
    const dialogo = document.body.children.at(-1)
    expect(dialogo.textContent).toContain(frase + ' Todos os filtros ativos')
    dialogo.querySelector('#format').value = 'json'
    dialogo.querySelector('#save').click()
    await assentar(); await assentar()
    expect(gerado.de).toBe(de)
  })
  it('protocolo de outra aba: o diálogo não diz que há ocorrência a exportar', () => {
    abrirExportacao({ area: 'lista', dados: {}, can: () => true, recorte: criarRecorte({ hoje: HOJE }).atual(), filtros: { busca: '123' }, total: 0, dia: '2025-03-05', avisar() {} })
    expect(document.body.children.at(-1).textContent).toContain('Nenhuma ocorrência nesta aba. A do protocolo foi registrada em 05/03/2025, fora do período escolhido. Todos os filtros ativos')
  })
  it('sem a resposta, não abre com datas que podem ser falsas: avisa', async () => {
    abrir()
    await assentar()
    responder = () => { throw new ErroPainel('rede') }
    digitar('123')
    await tela.exportar()
    expect(exportacoes).toEqual([])
    expect(avisos).toEqual(['A lista não carregou. Tente de novo antes de exportar.'])
  })
  it('um segundo clique enquanto a busca carrega não atrapalha o primeiro', async () => {
    abrir()
    await assentar()
    const lenta = adiada()
    responder = () => lenta.promessa
    digitar('123')
    const antes = listagens().length
    const cliques = [tela.exportar(), tela.exportar()]
    lenta.ok(velha())
    await Promise.all(cliques)
    expect(listagens()).toHaveLength(antes + 1)
    expect(exportacoes).toEqual([expect.objectContaining({ total: 1, dia: '2025-03-05' })])
    expect(avisos).toEqual([])
  })
  it('a busca mudou enquanto carregava: avisa para esperar', async () => {
    abrir()
    await assentar()
    const lenta = adiada()
    responder = () => lenta.promessa
    digitar('123')
    const clique = tela.exportar()
    digitar('1234')
    lenta.ok(velha())
    await clique
    expect([exportacoes, avisos]).toEqual([[], ['Espere a lista carregar para exportar.']])
  })
  it('em outra aba, sem a ocorrência na lista: o dia dela vai do mesmo jeito', async () => {
    abrir({ inicial: { situacao: 'resolvido' } })
    await assentar()
    responder = (_n, a) => (a.p_filtros.aba === 'todas' ? velha() : { ...resposta([], 0), abas: { ...abas, todas: 1 } })
    digitar('123')
    await tela.exportar()
    expect(exportacoes).toEqual([expect.objectContaining({ total: 0, dia: '2025-03-05' })])
    expect(exportacoes[0].filtros).toMatchObject({ aba: 'resolvido', busca: '123' })
    expect(ultima()).toMatchObject({ p_pagina: 1, p_tamanho: 10, p_filtros: { aba: 'todas' } }) // o servidor só aceita 10, 25 ou 50
  })
  it('se o dia não puder ser lido, não abre com o período errado', async () => {
    abrir({ inicial: { situacao: 'resolvido' } })
    await assentar()
    responder = (_n, a) => { if (a.p_filtros.aba === 'todas') throw new ErroPainel('rede'); return { ...resposta([], 0), abas: { ...abas, todas: 1 } } }
    digitar('123')
    await tela.exportar()
    expect([exportacoes, avisos]).toEqual([[], ['A lista não carregou. Tente de novo antes de exportar.']])
  })
})

describe('acompanhar durante uma troca de página', () => {
  it('não repinta as linhas velhas com o número da página nova', async () => {
    abrir()
    await assentar()
    const lenta = adiada()
    responder = (nome) => (nome === 'admin_ocorrencias_listar' ? lenta.promessa : { acompanhando: true })
    comDado(raiz, 'foco', 'pagina-proxima').click()
    raiz.querySelector('.mark').click()
    await assentar()
    expect(raiz.textContent).not.toContain('2 / 134')
    lenta.ok(resposta([linha(7)]))
    await assentar()
    expect(raiz.textContent).toContain('2 / 134')
    expect(raiz.textContent).toContain('JO-00007')
  })
})

describe('abrir a ficha', () => {
  it('fora do filtro, como no kit: Próxima volta para o lugar de onde a pessoa saiu, Anterior para a de antes', async () => {
    abrir()
    await assentar()
    raiz.querySelector('tbody').children[0].click()
    const { sequencia } = ficha.abertas[0]
    // 12 na lista; a pessoa está na 11ª e abre uma possível duplicata que não está nela
    const todas = Array.from({ length: 12 }, (_, i) => linha(i + 1))
    let fora = false
    responder = (nome, a) => (nome === 'admin_ocorrencia_vizinhas'
      ? (fora ? { anterior: null, proxima: null, posicao: null, total: 12, fora_do_filtro: true } : { anterior: 'id-10', proxima: 'id-12', posicao: 11, total: 12, fora_do_filtro: false })
      : resposta(todas.slice((a.p_pagina - 1) * a.p_tamanho, a.p_pagina * a.p_tamanho), todas.length))
    await sequencia.lugar({ id: 'id-11' })
    fora = true
    expect(await sequencia.lugar({ id: 'id-99' })).toMatchObject({ anterior: { id: 'id-10' }, proxima: { id: 'id-11' }, fora: true, rotulo: 'Fora do filtro' })
    todas.length = 5
    expect(await sequencia.lugar({ id: 'id-99' })).toMatchObject({ anterior: { id: 'id-5' }, proxima: null })
    todas.length = 0
    responder = (nome) => (nome === 'admin_ocorrencia_vizinhas' ? { fora_do_filtro: true } : resposta([], 0))
    expect(await sequencia.lugar({ id: 'id-99' })).toMatchObject({ anterior: null, proxima: null })
  })
  it('sem a linha de onde a ficha saiu, o foco vai para a aba escolhida; sem tabela, para a busca', async () => {
    abrir({ inicial: { situacao: 'aberto' } })
    await assentar()
    raiz.querySelector('tbody').children[0].click()
    const { reserva } = ficha.abertas[0]
    expect(reserva().dataset.foco).toBe('aba-aberto')
    responder = () => { throw new ErroPainel('rede') }
    tela.aoMudarRecorte()
    await assentar()
    expect(reserva()).toBe(campo())
  })
  it('a linha e o botão abrem a mesma ficha; as vizinhas usam os filtros, a ordem e a aba da lista', async () => {
    abrir({ inicial: { situacao: 'validacao' } })
    await assentar()
    raiz.querySelector('tbody').children[0].click()
    comDado(raiz, 'foco', 'abrir-id-43817').click()
    expect(ficha.abertas.map((f) => f.item.id)).toEqual(['id-43817', 'id-43817'])
    responder = () => ({ anterior: 'a', proxima: 'p', posicao: 21, total: 1336, fora_do_filtro: false })
    const { sequencia } = ficha.abertas[0]
    const l = await sequencia.lugar({ id: 'id-43817' })
    expect(l).toMatchObject({ anterior: { id: 'a' }, proxima: { id: 'p' }, fora: false, rotulo: '21 de 1.336' })
    expect(pedidos.at(-1)).toMatchObject({ nome: 'admin_ocorrencia_vizinhas', args: { p_ordem: 'registro', p_dir: -1, p_problema: 'id-43817', p_filtros: { aba: 'validacao', situacao: null } } })
    responder = () => resposta()
    sequencia.aoMostrar({ id: 'x' }, l)
    expect(ultima().p_pagina).toBe(3)
  })
  it('#lista?protocolo=N abre a ficha dela', async () => {
    abrir({ params: { protocolo: '43817' } })
    await assentar()
    expect(listagens().some((p) => p.args.p_filtros.busca === 'JO-43817' && p.args.p_filtros.aba === 'todas')).toBe(true)
    expect(ficha.abertas.map((f) => f.item.id)).toEqual(['id-43817'])
  })
  it('#lista?protocolo=N de fora do período também abre a ficha', async () => {
    responder = (_n, a) => (a.p_filtros?.busca ? resposta([linha(123, { registrado_em: '2025-03-05T15:00:00Z' })], 1) : resposta())
    abrir({ params: { protocolo: '123' } })
    await assentar()
    expect(ficha.abertas.map((f) => f.item.id)).toEqual(['id-123'])
    expect(avisos).toEqual([])
  })
  it('protocolo do endereço que não existe: a busca fica preenchida e a tela explica', async () => {
    responder = (_n, a) => (a.p_filtros?.busca ? resposta([], 0) : resposta())
    abrir({ params: { protocolo: '123' } })
    await assentar(); await assentar()
    expect(ficha.abertas).toEqual([])
    expect(campo().value).toBe('JO-00123')
    expect(raiz.textContent).toContain('Nenhuma ocorrência com o protocolo JO-00123')
    expect(esquecido).toBe(1)
  })
})

describe('duração', () => {
  it.each([[41, 'aberto', '41 min'], [60, 'aberto', '1 h'], [1439, 'aberto', '23 h'], [1440, 'aberto', '1 dia'], [30000, 'resolvido', '20 dias'], [90, 'recusado', '< 1 dia']])('%i min, %s = %s', (m, s, t) => expect(duracao(m, s)).toBe(t))
})
