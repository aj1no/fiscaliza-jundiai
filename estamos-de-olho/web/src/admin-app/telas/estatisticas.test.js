// Estatísticas: as quatro abas, a comparação, a verdade dos números sem referência, as permissões e as respostas atrasadas.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar, comDado, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { INDICADORES } from '../comparacao.js'
import { ErroPainel } from '../erros.js'
import { criarRecorte } from '../filtros.js'
import { desmontarTudo, configurarDesmontagem } from '../sessao.js'
import { fecharTodos } from '../dialogo.js'

const HOJE = '2026-12-22'
const pares = vi.hoisted(() => [])
vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.dataset.icone = n; return e } }))
vi.mock('./recorrencias.js', () => ({ montarRecorrencias: (op) => { const r = { ...op, carregar: vi.fn(), dispose: vi.fn(), aoMudarTema: vi.fn(), falhou: () => false, exportacao: () => ({ raio: 50, escopo: 'todos', ordem: 'perto', outroConserto: true }) }; pares.push(r); op.raiz.textContent = 'RECORRENCIAS'; return r } }))
vi.mock('../shell.js', () => ({ modelo: () => modeloDoDialogo() }))
const { montarEstatisticas } = await import('./estatisticas.js')
const { abrirExportacao } = await import('../exportar.js')

// O template de admin.html, montado nó a nó.
function modeloDoDialogo() {
  const f = document.createElement('div')
  const cria = (tag, id, pai, valor) => { const e = document.createElement(tag); if (id) e.id = id; if (valor !== undefined) e.value = valor; pai.append(e); return e }
  const form = cria('form', 'stats-dates', f)
  const atalhos = cria('div', null, form); atalhos.className = 'presets'
  for (const n of [7, 30, 90, 180]) cria('button', null, atalhos).dataset.window = String(n)
  for (const i of ['start-a', 'end-a']) cria('input', i, form)
  cria('select', 'mode-b', form, 'auto')
  const campos = cria('div', 'compare-fields', form)
  for (const i of ['start-b', 'end-b']) cria('input', i, campos)
  cria('p', null, form)
  cria('button', null, form).className = 'primary'
  return f
}

const medidas = (n, extra = {}) => ({ recebidos: n, taxa: n ? 50 : null, mediana_dias: n ? 4 : null, participantes: n, media_dias: n ? 6.3 : null, abertos: 10, validacao: 5, resolvidos: 20, expirados: 0, ...extra })
const VAR = { recebidos: 30.9, taxa: -11.2, mediana_dias: -1, participantes: 0, media_dias: 1.5, abertos: 1, validacao: 1, resolvidos: 1, expirados: null }
const REF = { modo: 'auto', valida: true, de: '2026-10-24', ate: '2026-11-22', motivo: null }
const grupo = (chaves, n, extra = {}) => ({ ...chaves, atual: medidas(n), anterior: medidas(n), variacao: VAR, motivos: {}, ...extra })
const resposta = (a, extra = {}) => ({
  filtros: a.p_filtros, referencia: REF, atual: medidas(1205), anterior: medidas(921), variacao: VAR, motivos: { expirados: 'base_zero' }, comparavel: true, motivo_sem_comparacao: null, passo: a.p_passo, inicio_dados: '2025-12-23',
  serie: [{ de: '2026-12-20', ate: '2026-12-20', parcial: false, anterior_de: '2026-11-20', anterior_ate: '2026-11-20', atual: medidas(3), anterior: medidas(2) }, { de: '2026-12-21', ate: '2026-12-21', parcial: false, anterior_de: '2026-11-21', anterior_ate: '2026-11-21', atual: medidas(0), anterior: medidas(1) }, { de: HOJE, ate: HOJE, parcial: false, anterior_de: '2026-11-22', anterior_ate: '2026-11-22', atual: medidas(50), anterior: medidas(40) }],
  situacoes: [['resolvido', 602, 50], ['aberto', 500, 41.5], ['validacao', 103, 8.5], ['expirado', 0, 0]].map(([situacao, total, pct]) => ({ situacao, total, pct })),
  por_bairro: [grupo({ bairro_id: 1, nome: 'Centro' }, 30), grupo({ bairro_id: 2, nome: 'Eloy' }, 20, { atual: medidas(20, { taxa: 90 }) }), grupo({ bairro_id: null, nome: null }, 5)],
  por_categoria: [grupo({ categoria: 'buraco' }, 40), grupo({ categoria: 'mato' }, 10)], ...extra,
})
const semReferencia = { referencia: { modo: 'auto', valida: false, de: null, ate: null, motivo: 'antes_do_inicio' }, inicio_dados: '2026-12-01', anterior: null, comparavel: false, motivo_sem_comparacao: 'antes_do_inicio', variacao: Object.fromEntries(INDICADORES.map((i) => [i.chave, null])), motivos: {} }
const horarios = (a, extra = {}) => ({ filtros: a.p_filtros, referencia: REF, total: 100, total_anterior: 50, celulas: Array.from({ length: 56 }, (_, i) => ({ dia: Math.floor(i / 8), faixa: i % 8, atual: i === 7 ? 44 : 1, anterior: i === 0 ? 0 : 29, variacao: i === 0 ? null : 51.7 })), ...extra })

let raiz, barra, tela, recorte, pedidos, responder, avisos, idas, exportado, bairros
const de = (nome) => pedidos.filter((p) => p.nome === nome).map((p) => p.args)
const texto = () => raiz.textContent
const id = (x) => raiz.querySelector('#' + x)
const aba = (n) => comDado(raiz, 'statTab', n)
const clicar = async (b) => { b.click(); await assentar() }
const mudar = (m) => { recorte.mudar(m); tela.aoMudarRecorte() }
const TUDO = { estatisticas: 'RX', geral: 'R', lista: 'R', mapa: 'R' }
async function abrir(letras = TUDO, { consulta = {} } = {}) {
  raiz = document.createElement('div')
  document.body.append(raiz)
  recorte.entrar('estatisticas')
  tela = montarEstatisticas({
    raiz, can: (a, l) => (letras[a] ?? '').includes(l.toUpperCase()), cliente: {}, recorte, rota: { consulta, params: {} }, navegar: (...a) => idas.push(a), mudar, avisar: (t) => avisos.push(t),
    dados: { rpc: async (nome, args, o = {}) => { pedidos.push({ nome, args, ...o }); return responder(nome, args) } },
    definirBairros: (l) => { bairros = l }, personalizarFiltros: (b) => { barra = b; return () => { barra = null } }, exportarDados: (e) => { exportado = e },
  })
  await assentar(); await assentar()
}
beforeEach(() => {
  pedidos = []; avisos = []; idas = []; pares.length = 0; exportado = bairros = null
  recorte = criarRecorte({ hoje: HOJE })
  responder = (nome, a) => (nome === 'admin_estatisticas' ? resposta(a) : nome === 'admin_estatisticas_horarios' ? horarios(a) : [{ bairro_id: 1, nome: 'Centro' }])
  instalarDom()
  configurarDesmontagem({ fecharDialogos: fecharTodos, revogar() {} })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('window', { scrollTo() {} })
})
afterEach(async () => { tela?.dispose(); desmontarTudo(); await assentar(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Visão geral das Estatísticas', () => {
  it('os quatro cartões com a referência, a série, as situações, os rankings e a tabela', async () => {
    await abrir()
    expect(de('admin_estatisticas')).toEqual([{ p_filtros: { de: '2026-11-23', ate: HOJE, bairro: null, categoria: null, situacao: null }, p_referencia: { modo: 'auto' }, p_passo: 1 }])
    expect(raiz.querySelectorAll('.metric').map((m) => m.textContent)).toEqual(['Ocorrências recebidas1.205+30,9% antes 921', 'Taxa de resolução50%-11,2 p.p. antes 50%', 'Tempo mediano4 dias-1 d antes 4 dias', 'Participantes1.2050% antes 921'])
    expect(raiz.querySelector('.stat-legend').children.map((s) => s.textContent)).toEqual(['23 nov – 22 dez', '24 out – 22 nov'])
    expect(raiz.querySelectorAll('.slice').map((s) => s.textContent)).toEqual(['Resolvidos60250%', 'Em aberto50041,5%', 'Em validação1038,5%'])
    expect(raiz.querySelectorAll('.stat-line').map((s) => s.textContent)).toEqual(['01Centro30+30,9%', '02Eloy20+30,9%', '03Sem bairro5+30,9%', 'Buraco na via40+30,9%', 'Mato alto10+30,9%'].map((t, i) => (i === 4 ? expect.stringMatching(/10\+30,9%$/) : t)))
    const linhas = raiz.querySelectorAll('tr').map((t) => t.textContent)
    expect(linhas[0]).toBe('Indicador23/11/2026 – 22/12/202624/10/2026 – 22/11/2026Variação')
    expect(linhas).toHaveLength(9)
    expect(barra.classe).toBe('in-insights')
    expect(barra.depois.map((b) => [b.textContent, b.hidden])).toEqual([['Limpar', true], ['Comparar com 24 out – 22 nov', false], ['Ver mapa', false]])
  })
  it('a nota diz o que conta e o que fica fora, e nada do kit que seria falso', async () => {
    await abrir()
    expect(raiz.querySelector('.stat-note').textContent).toBe('23/11/2026 – 22/12/2026 · Referência de 24/10/2026 – 22/11/2026. Agrupamento pela data de registro. A taxa usa a situação atual das ocorrências recebidas. As mais recentes tiveram menos tempo para resolução. Média e mediana incluem apenas consertos concluídos. Participantes são as contas diferentes que relataram nessas ocorrências. Contas excluídas não entram nesse número. Recusadas não entram.')
    expect(texto()).not.toMatch(/simulad|\brelatos? /i)
  })
  it('expiradas entram na soma quando existem', async () => {
    responder = (n, a) => resposta(a, { atual: medidas(1205, { expirados: 7 }), situacoes: [['resolvido', 602, 50], ['aberto', 500, 41.5], ['validacao', 96, 8], ['expirado', 7, 0.6]].map(([situacao, total, pct]) => ({ situacao, total, pct })) })
    await abrir()
    expect(raiz.querySelectorAll('.slice').at(-1).textContent).toBe('Expiradas70,6%')
    expect(raiz.querySelectorAll('tr').at(-1).textContent).toBe('Expiradas ↗70Sem comparação')
    raiz.querySelectorAll('.slice').at(-1).click()
    expect(idas).toEqual([['lista', { situacao: 'expirado' }]])
  })
  it('trocar o indicador não lê de novo e reordena os grupos', async () => {
    await abrir()
    const antes = pedidos.length
    await clicar(comDado(raiz, 'indicator', 'taxa'))
    expect(pedidos).toHaveLength(antes)
    expect(comTexto(raiz, 'h2', 'Taxa de resolução')).not.toBe(null)
    expect(raiz.querySelectorAll('.stat-line')[0].textContent).toBe('01Eloy90%-11,2 p.p.')
    expect(id('stat-indicator').value).toBe('taxa')
  })
  it('o intervalo do gráfico pede a série de novo e diz a caixa parcial', async () => {
    await abrir()
    responder = (n, a) => resposta(a, { serie: [{ de: '2026-11-23', ate: '2026-11-24', parcial: true, anterior_de: '2026-10-24', anterior_ate: '2026-10-25', atual: medidas(3), anterior: medidas(2) }] })
    id('bin-size').value = '7'; id('bin-size').disparar('change'); await assentar()
    expect(de('admin_estatisticas').at(-1).p_passo).toBe(7)
    expect(id('bin-details').textContent).toContain('Intervalo parcial: 2 de 7 dias')
  })
  it('o primeiro intervalo parcial é dito sob o gráfico, com o cursor no último ponto; sem parcial, nada', async () => {
    const parcial = () => id('trend-partial')
    await abrir()
    expect([parcial().hidden, parcial().textContent]).toEqual([true, ''])
    const [, , fim] = resposta({ p_passo: 1 }).serie
    responder = (n, a) => resposta(a, { serie: [{ de: '2026-11-23', ate: '2026-11-24', parcial: true, anterior_de: '2026-10-24', anterior_ate: '2026-10-25', atual: medidas(3, { taxa: null }), anterior: medidas(2, { taxa: null }) }, { ...fim, de: '2026-12-16', atual: medidas(50, { taxa: null }), anterior: medidas(40, { taxa: null }) }] })
    id('bin-size').value = '7'; id('bin-size').disparar('change'); await assentar()
    expect(id('bin-details').textContent).toContain('16 dez – 22 dez · 50')
    expect(id('bin-details').textContent).not.toContain('parcial')
    expect([parcial().hidden, parcial().textContent]).toEqual([false, '23 nov – 24 nov · Intervalo parcial: 2 de 7 dias'])
    // sem linha nenhuma no gráfico, não há intervalo para explicar
    await clicar(comDado(raiz, 'indicator', 'taxa'))
    expect(id('series-area').textContent).toBe('Sem dados para este indicador.')
    expect(parcial().hidden).toBe(true)
  })
})

describe('a série com teclado', () => {
  const regua = () => id('series-area').querySelector('input')
  it('a régua diz as duas séries; Enter abre as ocorrências do intervalo; sem ocorrência não abre', async () => {
    await abrir()
    expect(regua().getAttribute('aria-valuetext')).toBe('22 dez · 50; 22 nov · 40')
    expect(id('bin-details').textContent).toBe('22 dez · 5022 nov · 40Ver ocorrências ↗')
    regua().disparar('keydown', { key: 'Enter' })
    expect(idas).toEqual([['lista', { de: HOJE, ate: HOJE }]])
    regua().value = '1'; regua().disparar('input')
    expect(id('bin-details').textContent).toBe('21 dez · 021 nov · 1Ver ocorrências ↗')
    regua().disparar('keydown', { key: 'Enter' })
    expect(idas).toHaveLength(1)
  })
  it('sem valor em nenhum intervalo: diz que não há dados', async () => {
    responder = (n, a) => resposta(a, { serie: [{ de: HOJE, ate: HOJE, parcial: false, anterior_de: null, anterior_ate: null, atual: medidas(0), anterior: null }] })
    await abrir()
    await clicar(comDado(raiz, 'indicator', 'taxa'))
    expect(id('series-area').textContent).toBe('Sem dados para este indicador.')
  })
})

describe('sem comparação', () => {
  it('a referência que não vale: nem 0% nem coluna dela, e o motivo à vista', async () => {
    responder = (n, a) => resposta(a, { ...semReferencia, serie: resposta(a).serie.map((c) => ({ ...c, anterior_de: null, anterior_ate: null, anterior: null })), por_bairro: resposta(a).por_bairro.map((g) => ({ ...g, anterior: null, variacao: semReferencia.variacao })) })
    await abrir()
    expect(raiz.querySelectorAll('.metric')[0].textContent).toBe('Ocorrências recebidas1.205Sem comparação')
    expect(raiz.querySelector('.stat-note').textContent).toContain('23/11/2026 – 22/12/2026 · O período anterior começa antes do primeiro registro (01/12/2026). Agrupamento')
    expect(raiz.querySelectorAll('tr')[0].textContent).toBe('Indicador23/11/2026 – 22/12/2026')
    expect(raiz.querySelector('.stat-legend').children).toHaveLength(1)
    expect(texto()).not.toMatch(/\+| antes \d/)
    expect(barra.depois[1].textContent).toBe('Comparar períodos')
  })
  it('desligada: período selecionado', async () => {
    responder = (n, a) => resposta(a, { ...semReferencia, referencia: { modo: 'nenhum', valida: false, motivo: 'desligada' } })
    await abrir()
    expect(raiz.querySelectorAll('.metric')[0].textContent).toBe('Ocorrências recebidas1.205Período selecionado')
    expect(raiz.querySelector('.stat-note').textContent).toContain('Comparação desativada.')
  })
  it('base zero: "Sem comparação" com o motivo do servidor', async () => {
    responder = (n, a) => resposta(a, { anterior: medidas(0), variacao: { ...VAR, recebidos: null }, motivos: { recebidos: 'base_zero' } })
    await abrir()
    const b = raiz.querySelectorAll('.metric')[0].querySelector('b')
    expect([b.textContent, b.title]).toEqual(['Sem comparação', 'Este indicador é zero na referência.'])
  })
  const faltas = () => raiz.querySelectorAll('.sem-comparacao').map((p) => p.textContent)
  it('o motivo é texto à vista sob a tabela, e o cartão aponta para ele; com comparação, nada muda', async () => {
    await abrir()
    expect(faltas()).toEqual([])
    expect(raiz.querySelectorAll('.metric').map((m) => m.getAttribute('aria-describedby'))).toEqual([null, null, null, null])
    responder = (n, a) => resposta(a, { anterior: medidas(0), variacao: { ...VAR, recebidos: null, participantes: null, mediana_dias: null }, motivos: { recebidos: 'base_zero', participantes: 'base_zero', mediana_dias: 'sem_valor' } })
    mudar({ bairro: 2 }); await assentar()
    expect(faltas()).toEqual(['Sem comparação · Ocorrências recebidas, Participantes. Estes indicadores são zero na referência.', 'Sem comparação · Tempo mediano. Este indicador não tem valor em pelo menos um dos períodos.'])
    const dito = (k) => id(comDado(raiz, 'indicator', k).getAttribute('aria-describedby'))?.textContent
    expect(dito('recebidos')).toContain('são zero na referência')
    expect(dito('mediana_dias')).toContain('não tem valor')
    expect(comDado(raiz, 'indicator', 'taxa').getAttribute('aria-describedby')).toBe(null)
  })
  it('nos grupos, o motivo sob a lista e sob a tabela', async () => {
    const zerado = (g, i) => (i ? g : { ...g, variacao: { ...VAR, recebidos: null }, motivos: { recebidos: 'base_zero' } })
    responder = (n, a) => resposta(a, { por_bairro: resposta(a).por_bairro.map(zerado) })
    await abrir()
    const ZERO = '“Sem comparação” aparece onde este indicador é zero na referência.'
    const SEM_VALOR = '“Sem comparação” aparece onde este indicador não tem valor em pelo menos um dos períodos.'
    expect(faltas()).toEqual([ZERO])
    const [primeira, segunda] = raiz.querySelectorAll('.stat-line')
    expect(id(primeira.getAttribute('aria-describedby')).textContent).toBe(ZERO)
    expect(segunda.getAttribute('aria-describedby')).toBe(null)
    await clicar(aba(1))
    expect(faltas()).toEqual([ZERO])
    // Os dois casos na mesma lista: as duas frases, e cada linha aponta para a dela.
    const semValor = (g, i) => (i === 1 ? { ...g, variacao: { ...VAR, recebidos: null }, motivos: { recebidos: 'sem_valor' } } : zerado(g, i))
    responder = (n, a) => resposta(a, { por_bairro: resposta(a).por_bairro.map(semValor) })
    mudar({ bairro: null }); await assentar()
    expect(faltas()).toEqual([ZERO, SEM_VALOR])
    await clicar(aba(0))
    expect(faltas()).toEqual([ZERO, SEM_VALOR])
    expect(raiz.querySelectorAll('.stat-line').slice(0, 3).map((l) => id(l.getAttribute('aria-describedby') ?? 'nada')?.textContent ?? null)).toEqual([ZERO, SEM_VALOR, null])
  })
  it('sem referência, o cartão "Sem comparação" aponta para o motivo no rodapé', async () => {
    responder = (n, a) => resposta(a, semReferencia)
    await abrir()
    expect(id(raiz.querySelector('.metric').getAttribute('aria-describedby'))).toBe(raiz.querySelector('.stat-note'))
  })
  it('taxa nula por causa do filtro de situação: a tela explica', async () => {
    responder = (n, a) => resposta(a, { filtros: { ...a.p_filtros, situacao: 'aberto' }, atual: medidas(9, { taxa: null }), anterior: medidas(9, { taxa: null }), variacao: { ...VAR, taxa: null }, motivos: { taxa: 'sem_valor' } })
    await abrir()
    expect(raiz.querySelector('.stat-note').textContent).toContain('A taxa inclui todas as situações.')
    // Nos grupos a taxa falta em todos, e pelo mesmo motivo: a linha não pode dizer que eles não têm valor.
    const semTaxa = (g) => ({ ...g, variacao: { ...VAR, taxa: null }, motivos: { taxa: 'sem_valor' } })
    responder = (n, a) => resposta(a, { filtros: { ...a.p_filtros, situacao: 'aberto' }, por_bairro: resposta(a).por_bairro.map(semTaxa) })
    mudar({ bairro: 2 }); await assentar()
    await clicar(comDado(raiz, 'indicator', 'taxa'))
    expect(faltas()).toEqual(['Sem comparação · A taxa inclui todas as situações.'])
    expect(id(raiz.querySelector('.stat-line').getAttribute('aria-describedby')).textContent).toBe(faltas()[0])
  })
})

describe('diálogo de comparação', () => {
  const d = () => document.querySelector('dialog')
  const campo = (x) => d().querySelector('#' + x)
  const por = (x, v) => { campo(x).value = v; campo('stats-dates').disparar('input') }
  const aplicar = async () => { campo('stats-dates').disparar('submit', { preventDefault() {} }); await assentar() }
  it('o botão da data abre o mesmo diálogo; manual vira o recuo e anda com o período', async () => {
    await abrir()
    barra.aoEscolherPeriodo()
    expect(d().querySelector('h2').textContent).toBe('Comparar períodos')
    expect([campo('start-a').value, campo('end-a').value, campo('start-b').value, campo('end-b').value]).toEqual(['2026-11-23', HOJE, '2026-10-24', '2026-11-22'])
    por('mode-b', 'manual'); por('start-b', '2026-09-23')
    expect(campo('end-b').value).toBe('2026-10-22')
    await aplicar()
    expect(de('admin_estatisticas').at(-1).p_referencia).toEqual({ modo: 'manual', de: '2026-09-23' })
    mudar({ de: '2026-12-01' }); await assentar()
    expect(de('admin_estatisticas').at(-1).p_referencia).toEqual({ modo: 'manual', de: '2026-10-01' })
  })
  it('o período cresce em outra tela e alcança a referência escolhida: pede assim mesmo, e a nota diz por quê', async () => {
    // A regra de app.referencia_valida, só na parte que importa aqui.
    responder = (n, a) => {
      const { modo, de: inicio } = a.p_referencia
      const dias = (Date.parse(a.p_filtros.ate) - Date.parse(a.p_filtros.de)) / 864e5
      const alcanca = modo === 'manual' && Date.parse(inicio) + dias * 864e5 >= Date.parse(a.p_filtros.de)
      return resposta(a, alcanca ? { ...semReferencia, inicio_dados: '2025-12-23', referencia: { modo, valida: false, de: null, ate: null, motivo: 'sobreposta' }, motivo_sem_comparacao: 'sobreposta' } : {})
    }
    await abrir()
    mudar({ de: '2026-12-16' }); await assentar()
    await clicar(barra.depois[1])
    por('mode-b', 'manual'); por('start-b', '2026-11-16')
    await aplicar()
    expect(de('admin_estatisticas').at(-1).p_referencia).toEqual({ modo: 'manual', de: '2026-11-16' })
    expect(raiz.querySelector('.stat-note').textContent).not.toContain('A referência precisa')
    // No Mapa ou na Lista, 90 dias. Só o diálogo desta tela refaz a referência.
    tela.dispose()
    recorte.entrar('mapa'); recorte.mudar({ de: '2026-09-24' })
    await abrir()
    expect(de('admin_estatisticas').at(-1)).toMatchObject({ p_filtros: { de: '2026-09-24', ate: HOJE }, p_referencia: { modo: 'manual', de: '2026-08-25' } })
    expect(raiz.querySelector('.stat-note').textContent).toContain('24/09/2026 – 22/12/2026 · A referência precisa terminar antes do período principal. Agrupamento')
    expect(raiz.querySelectorAll('.metric')[0].textContent).toBe('Ocorrências recebidas1.205Sem comparação')
  })
  it('atalho de 90 dias: gráfico de 7 em 7; "Limpar" volta tudo', async () => {
    await abrir()
    await clicar(barra.depois[1])
    comDado(d(), 'window', 90).click()
    expect(campo('stats-dates').querySelector('p').textContent).toBe('Dois períodos de 90 dias, alinhados pelo primeiro dia.')
    await aplicar()
    expect(de('admin_estatisticas').at(-1)).toMatchObject({ p_passo: 7, p_filtros: { de: '2026-09-24', ate: HOJE } })
    expect(barra.depois[0].hidden).toBe(false)
    await clicar(barra.depois[0])
    expect(de('admin_estatisticas').at(-1)).toMatchObject({ p_passo: 1, p_filtros: { de: '2026-11-23' }, p_referencia: { modo: 'auto' } })
    expect(barra.depois[0].hidden).toBe(true)
  })
  it('data que não serve: diz por quê e não aplica', async () => {
    await abrir()
    await clicar(barra.depois[1])
    por('mode-b', 'manual'); por('start-b', '2026-11-20')
    expect(d().querySelector('.primary').disabled).toBe(true)
    const antes = pedidos.length
    await aplicar()
    expect([pedidos.length, d() != null]).toEqual([antes, true])
  })
})

describe('Bairros e categorias', () => {
  it('a tabela com as outras medidas; o nome filtra e vai para o outro grupo', async () => {
    await abrir()
    await clicar(aba(1))
    const linhas = () => raiz.querySelectorAll('tr').map((t) => t.textContent)
    expect(linhas()[0]).toBe('BairroAtualReferênciaVariaçãoResolvidosTaxa de resoluçãoTempo medianoTempo médio')
    expect(linhas()[1]).toBe('Centro ↗3030+30,9%2050%4 dias6,3 dias')
    expect(comTexto(raiz, 'button', 'Sem bairro').disabled).toBe(true)
    await clicar(comTexto(raiz, 'button', 'Centro ↗'))
    expect(de('admin_estatisticas').at(-1).p_filtros.bairro).toBe(1)
    expect(comTexto(raiz, 'h2', 'Desempenho por categoria')).not.toBe(null)
    await clicar(comTexto(raiz, 'button', 'Agrupar por bairro'))
    await clicar(comTexto(raiz, 'button', 'Centro ↗'))
    expect(de('admin_estatisticas').at(-1).p_filtros.bairro).toBe(null)
  })
})

describe('Dias e horários', () => {
  it('lê ao abrir, começa na maior célula e compara a escolhida', async () => {
    await abrir()
    expect(de('admin_estatisticas_horarios')).toHaveLength(0)
    await clicar(aba(2))
    expect(id('stat-indicator').hidden).toBe(true)
    expect(id('cell-info').textContent).toBe('Seg · 21h até 24h · 44 ocorrências · 29 na referência · +51,7%')
    const c = comDado(raiz, 'cell', '0,0')
    expect([c.textContent, c.getAttribute('aria-label')]).toEqual(['1', 'Seg às 0h, 1 ocorrência'])
    c.click()
    expect(id('cell-info').textContent).toBe('Seg · 0h até 3h · 1 ocorrência · 0 na referência · Sem comparação')
    expect(comDado(raiz, 'cell', '0,7').getAttribute('aria-pressed')).toBe('false')
    c.disparar('keydown', { key: 'ArrowDown', preventDefault() {} })
    expect(document.activeElement).toBe(comDado(raiz, 'cell', '1,0'))
    await clicar(aba(0)); await clicar(aba(2))
    expect(de('admin_estatisticas_horarios')).toHaveLength(1)
    mudar({ bairro: 2 }); await assentar()
    expect(de('admin_estatisticas_horarios').at(-1).p_filtros.bairro).toBe(2)
  })
  it('a grade é uma parada só do Tab: a casa escolhida, e depois a que as setas alcançam', async () => {
    await abrir()
    await clicar(aba(2))
    const parada = () => raiz.querySelectorAll('button').filter((b) => b.dataset.cell && b.tabIndex === 0).map((b) => b.dataset.cell)
    expect(raiz.querySelectorAll('button').filter((b) => b.dataset.cell && b.tabIndex === -1)).toHaveLength(55)
    expect(parada()).toEqual(['0,7'])
    comDado(raiz, 'cell', '0,7').disparar('keydown', { key: 'ArrowDown', preventDefault() {} })
    expect(parada()).toEqual(['1,7'])
    comDado(raiz, 'cell', '3,3').click()
    expect(parada()).toEqual(['3,3'])
  })
  it('erro da grade fica nela, com nova tentativa', async () => {
    await abrir()
    const antes = responder
    responder = (n, a) => { if (n.endsWith('horarios')) throw new ErroPainel('tempo_esgotado'); return antes(n, a) }
    await clicar(aba(2))
    expect(texto()).toContain('O servidor demorou demais para responder.')
    responder = antes
    comTexto(raiz, 'button', 'Tentar novamente').focus()
    await clicar(comTexto(raiz, 'button', 'Tentar novamente'))
    expect(id('cell-info').textContent).toContain('44 ocorrências')
    expect(document.activeElement).toBe(aba(2)) // o botão sumiu: o foco fica na aba, e não no corpo da página
  })
})

describe('abas, endereço e memória', () => {
  it('?aba=recorrencias abre as recorrências, uma vez só; a aba escolhida fica para a volta', async () => {
    await abrir(TUDO, { consulta: { aba: 'recorrencias' } })
    expect(pares).toHaveLength(1)
    expect(pares[0].carregar).toHaveBeenCalledTimes(1)
    await clicar(aba(1))
    expect(pares[0].dispose).toHaveBeenCalled()
    tela.dispose()
    await abrir(TUDO, { consulta: { aba: 'recorrencias' } })
    expect(aba(1).getAttribute('aria-pressed')).toBe('true')
  })
  it('a troca de conta apaga as escolhas', async () => {
    await abrir()
    await clicar(comDado(raiz, 'indicator', 'taxa')); await clicar(aba(1))
    tela.dispose(); desmontarTudo()
    await abrir()
    expect([aba(0).getAttribute('aria-pressed'), id('stat-indicator').value]).toEqual(['true', 'recebidos'])
  })
  it('"Ver mapa": bairros, na taxa quando ela é o indicador', async () => {
    await abrir()
    barra.depois[2].click()
    await clicar(comDado(raiz, 'indicator', 'taxa'))
    barra.depois[2].click()
    expect(idas).toEqual([['mapa', {}, { camada: 'bairros', params: {} }], ['mapa', {}, { camada: 'bairros', params: { medida: 'taxa' } }]])
  })
})

describe('exportação', () => {
  it('o filtro, a referência, o passo, o indicador e o conteúdo da aba', async () => {
    await abrir()
    await clicar(aba(1))
    tela.exportar()
    expect(exportado).toEqual({ total: 2126, tipo: 'insight-groups', semTipos: ['insight-points'], aviso: undefined, referencia: { de: '2026-10-24', ate: '2026-11-22' }, filtros: { de: '2026-11-23', ate: HOJE, bairro: null, categoria: null, situacao: null, referencia: { modo: 'auto' }, passo: 1, indicador: 'recebidos' } })
  })
  it('nas recorrências, o raio, o escopo e a ordem à vista, e o aviso do par automático', async () => {
    await abrir()
    await clicar(aba(3))
    tela.exportar()
    expect(exportado).toMatchObject({ tipo: 'insight-points', semTipos: [], filtros: { raio: 50, escopo: 'todos', ordem: 'perto' }, aviso: 'O arquivo leva o par automático de cada ocorrência, e não o outro conserto escolhido na tela.' })
  })
  const AVISO = 'O arquivo leva o par automático de cada ocorrência, e não o outro conserto escolhido na tela.'
  const REFERENCIA = ' · Referência de 24/10/2026 – 22/11/2026.'
  async function dialogo(letras, dados = {}) {
    await abrir(letras)
    await clicar(aba(3))
    tela.exportar()
    abrirExportacao({ area: 'estatisticas', dados, can: (a, l) => (letras[a] ?? '').includes(l.toUpperCase()), recorte: recorte.atual(), avisar() {}, ...exportado })
    const d = document.querySelector('dialog')
    const tipo = d.querySelector('#kind')
    return { d, tipo, frase: () => d.querySelectorAll('p')[1].textContent, escolher(v) { tipo.value = v; tipo.disparar('change') } }
  }
  it('o diálogo só fala do par no arquivo de pares, e só fala da referência no arquivo que a leva', async () => {
    const { tipo, frase, escolher } = await dialogo(TUDO)
    expect(tipo.children.map((o) => [o.value, o.textContent])[0]).toEqual(['insight-points', 'Pares e prazos'])
    expect([frase().includes(AVISO), frase().includes(REFERENCIA)]).toEqual([true, true])
    for (const [v, ref] of [['insight', true], ['insight-groups', true], ['insight-days', true], ['insight-hours', true], ['all', false]]) {
      escolher(v)
      expect([v, frase().includes(AVISO), frase().includes('Referência')]).toEqual([v, false, ref])
    }
    expect(frase()).toBe('23/11/2026 – 22/12/2026. Os filtros de bairro e categoria serão mantidos.')
    escolher('insight-points')
    expect(frase()).toContain(AVISO)
  })
  it('sem lista R não há arquivo de pares, e o aviso dele não aparece', async () => {
    const { tipo, frase } = await dialogo({ estatisticas: 'RX', mapa: 'R' })
    expect(tipo.children.map((o) => o.value)).not.toContain('insight-points')
    expect(frase()).not.toContain('par automático')
  })
  it('o JSON das ocorrências detalhadas não diz ter referência', async () => {
    let gerado
    vi.stubGlobal('Blob', class { constructor([t]) { gerado = JSON.parse(t) } })
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL() {} })
    const { d, escolher } = await dialogo(TUDO, { rpc: async (nome) => (nome === 'admin_exportar' ? { colunas: [], linhas: [{}], total: 1, paginas: 1, impressao: 'x' } : {}) })
    escolher('all')
    d.querySelector('#format').value = 'json'
    d.querySelector('#save').click()
    await assentar(); await assentar()
    expect([gerado.de, gerado.referencia]).toEqual(['2026-11-23', null])
  })
  it('sem a resposta do filtro à vista, não exporta o total de outro', async () => {
    await abrir()
    const a = adiada()
    responder = () => a.promessa
    mudar({ bairro: 2 })
    tela.exportar()
    expect([exportado, avisos]).toEqual([null, ['Espere a análise carregar para exportar.']])
    a.falha(new ErroPainel('rede')); await assentar()
    tela.exportar()
    expect(avisos.at(-1)).toBe('A análise não carregou. Tente de novo antes de exportar.')
  })
})

describe('permissões', () => {
  it('sem lista R nada leva às ocorrências; sem mapa R não há "Ver mapa"', async () => {
    await abrir({ estatisticas: 'R' })
    expect(texto()).not.toContain('Ver ocorrências')
    expect(raiz.querySelectorAll('.slice').every((b) => b.disabled)).toBe(true)
    id('series-area').querySelector('input').disparar('keydown', { key: 'Enter' })
    expect(idas).toEqual([])
    expect(barra.depois.map((b) => b.textContent)).toEqual(['Limpar', 'Comparar com 24 out – 22 nov'])
  })
  it('o seletor de bairros: pela área que a pessoa tem; sem nenhuma, os da própria análise', async () => {
    await abrir()
    expect(de('admin_mapa_bairros')).toEqual([{ p_filtros: {}, p_area: 'lista' }])
    expect(bairros).toEqual([{ bairro_id: 1, nome: 'Centro' }])
    tela.dispose(); pedidos = []
    await abrir({ estatisticas: 'R' })
    expect(de('admin_mapa_bairros')).toEqual([])
    expect(bairros.map((b) => b.bairro_id)).toEqual([1, 2, null])
  })
})

describe('erros e respostas fora de ordem', () => {
  it('carregando, erro com nova tentativa, e nada do filtro anterior à vista', async () => {
    await abrir()
    const antes = responder
    responder = () => { throw new ErroPainel('rede') }
    mudar({ bairro: 2 }); await assentar()
    expect(texto()).toContain('Sem conexão')
    expect(texto()).not.toContain('1.205')
    expect(raiz.querySelector('.stat-note').textContent).toBe('')
    expect(barra.depois[1].textContent).toBe('Comparar períodos')
    responder = antes
    await clicar(comTexto(raiz, 'button', 'Tentar novamente'))
    expect(texto()).toContain('1.205')
  })
  it('a troca do intervalo do gráfico que falha leva o foco para a aba, e não para o corpo da página', async () => {
    await abrir()
    responder = () => { throw new ErroPainel('rede') }
    const passo = id('bin-size')
    passo.focus(); passo.value = '7'; passo.disparar('change'); await assentar()
    expect(texto()).toContain('Sem conexão')
    expect(document.activeElement).toBe(aba(0))
  })
  it('a falha de um filtro não tira o foco de quem está fora da análise', async () => {
    await abrir()
    responder = () => { throw new ErroPainel('rede') }
    barra.depois[1].focus()
    mudar({ bairro: 2 }); await assentar()
    expect(document.activeElement).toBe(barra.depois[1])
  })
  it('a resposta do filtro antigo não pinta por cima da nova', async () => {
    await abrir()
    const espera = { 2: adiada(), 3: adiada() }
    responder = (n, a) => espera[a.p_filtros.bairro].promessa
    mudar({ bairro: 2 }); mudar({ bairro: 3 }); await assentar()
    espera[3].ok(resposta(de('admin_estatisticas').at(-1), { atual: medidas(33) })); await assentar()
    espera[2].ok(resposta(de('admin_estatisticas').at(-2), { atual: medidas(22) })); await assentar()
    expect(raiz.querySelector('.metric').querySelector('strong').textContent).toBe('33')
  })
  it('clique durante a leitura não abre a lista de outro filtro', async () => {
    await abrir()
    responder = () => adiada().promessa
    mudar({ bairro: 2 })
    comDado(raiz, 'slice', 'aberto').click(); comDado(raiz, 'dim', 'categoria').click()
    id('series-area').querySelector('input').disparar('keydown', { key: 'Enter' })
    expect(idas).toEqual([])
    expect(recorte.atual().categoria).toBe(null)
  })
  it('a grade que chega depois de trocar de aba não aparece na outra', async () => {
    await abrir()
    const a = adiada(); const antes = responder
    responder = (n, x) => (n.endsWith('horarios') ? a.promessa : antes(n, x))
    aba(2).click(); await assentar()
    await clicar(aba(0))
    a.ok(horarios({})); await assentar()
    expect(raiz.querySelectorAll('.corpo').map((c) => c.hidden)).toEqual([false, true, true])
    expect(raiz.querySelectorAll('.metric')).toHaveLength(4)
  })
})
