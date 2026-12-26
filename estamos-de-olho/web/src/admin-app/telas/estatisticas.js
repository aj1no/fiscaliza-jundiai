// Tela G · Inteligência e Estatísticas (kit: inteligencia.js; capturas 20 a 23): o período comparado com outro, em quatro abas.
// Uma leitura de admin_estatisticas serve as duas primeiras (trocar o indicador não lê de novo), a nota, o total da exportação e
// o "Comparar com…"; Dias e horários e Recorrências leem as suas quando abrem. Todo número é do servidor. Sem referência, ou com
// ela em zero, o texto é "Sem comparação", com o motivo dele.
import { no } from '../../dom.js'
import { criarBloco } from '../bloco.js'
import { INDICADORES, SEM_COMPARACAO, TAXA_COM_SITUACAO, conferirPeriodos, frasePeriodos, indicador, motivoDaReferencia, motivoDaVariacao, motivoOndeFalta, ordenarGrupos, paraReferencia, textoDaVariacao, textoDoValor } from '../comparacao.js'
import { arte } from '../detalhe.js'
import { abrirDialogo } from '../dialogo.js'
import { LIMITE_DIAS, diasDoPeriodo, paraServidor } from '../filtros.js'
import { SEM_BAIRRO, contagem, numero, plural, rotuloCategoria, somarDias } from '../formato.js'
import { icone } from '../icones.js'
import { botao, caixa, carregando, estadoDoErro, trilho, vazio } from '../pecas.js'
import { curtas, desenharSerie } from '../serie-comparada.js'
import { registrarCache } from '../sessao.js'
import { modelo } from '../shell.js'
import { montarRecorrencias } from './recorrencias.js'

const ABAS = ['Visão geral', 'Bairros e categorias', 'Dias e horários', 'Recorrências']
const [GERAL, GRUPOS, HORARIOS, RECORRENCIAS] = [0, 1, 2, 3]
const CONTEUDO = ['insight', 'insight-groups', 'insight-hours', 'insight-points'] // o tipo de exportação de cada aba
const PASSOS = [[1, 'Diário'], [7, '7 dias'], [30, '30 dias']]
const SITUACOES = { resolvido: ['Resolvidos', 'var(--ring)'], aberto: ['Em aberto', '#ffaf78'], validacao: ['Em validação', '#efcd65'], expirado: ['Expiradas', 'var(--mute)'] }
const DIAS_DA_SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
const SETAS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }

// O que a pessoa escolheu nesta tela fica para a volta (como no kit) e some na troca de conta. recuo: ver paraReferencia.
const inicial = () => ({ aba: GERAL, indicador: 'recebidos', passo: 1, recuo: null, dimensao: 'bairro', leuEndereco: false, recorrencias: { raio: 25, escopo: 'dentro', ordem: 'recentes' } })
const estado = registrarCache({ ...inicial(), clear() { Object.assign(this, inicial()) } })

const nomeDoGrupo = (g, dimensao) => (dimensao === 'bairro' ? g.nome ?? SEM_BAIRRO : rotuloCategoria(g.categoria))
const idDoGrupo = (g, dimensao) => (dimensao === 'bairro' ? g.bairro_id : g.categoria)

function seletor(id, rotulo, itens, valor) {
  const s = no('select', 'compact')
  s.id = id
  s.setAttribute('aria-label', rotulo)
  for (const [v, t] of itens) { const o = no('option', null, t); o.value = String(v); s.append(o) }
  s.value = String(valor)
  return s
}
function tabela(cabecalho, linhas) {
  const t = no('table')
  const topo = no('tr')
  for (const c of cabecalho) { const th = no('th', null, c); th.scope = 'col'; topo.append(th) }
  const thead = no('thead')
  thead.append(topo)
  const tbody = no('tbody')
  for (const l of linhas) {
    const tr = no('tr')
    for (const c of l) { const td = no('td'); td.append(c); tr.append(td) }
    tbody.append(tr)
  }
  t.append(thead, tbody)
  const rolagem = no('div', 'scroll')
  rolagem.append(t)
  return rolagem
}

// O rodapé: os dois períodos e o que cada número conta, conferido contra as migrações 0300 e 0700.
export function notaDaAnalise(r) {
  const { de, ate, situacao } = r.filtros
  const ref = r.referencia
  return [
    `${frasePeriodos(de, ate)} · ${ref.valida ? `Referência de ${frasePeriodos(ref.de, ref.ate)}.` : motivoDaReferencia(ref, r.inicio_dados)}`,
    'Agrupamento pela data de registro. A taxa usa a situação atual das ocorrências recebidas.',
    situacao == null ? '' : TAXA_COM_SITUACAO,
    'As mais recentes tiveram menos tempo para resolução. Média e mediana incluem apenas consertos concluídos.',
    'Participantes são as contas diferentes que relataram nessas ocorrências. Contas excluídas não entram nesse número. Recusadas não entram.',
  ].filter(Boolean).join(' ')
}

export function montarEstatisticas({ raiz, dados, cliente, can, recorte, rota, navegar, mudar, avisar, definirBairros, personalizarFiltros, exportarDados }) {
  const controle = new AbortController()
  const sinal = controle.signal
  const veLista = can('lista', 'r')
  let analise = null // a resposta do filtro à vista; nula enquanto ela não chega
  let falhou = false
  let inicioDados // undefined: ainda não se sabe
  let horariosDe = null // o pedido que a grade à vista respondeu
  let pares = null
  if (rota.consulta.aba === 'recorrencias' && !estado.leuEndereco) estado.aba = RECORRENCIAS
  estado.leuEndereco = true

  const pedido = () => { const r = recorte.atual(); return { p_filtros: paraServidor(r), p_referencia: paraReferencia(estado.recuo, r.de) } }
  const abrirLista = (mudancas) => navegar('lista', mudancas)

  // ===== barra de filtros =====
  const limpar = botao('clear-report', icone('x'), 'Limpar')
  limpar.addEventListener('click', () => {
    Object.assign(estado, { recuo: null, passo: 1 })
    recorte.limpar()
    mudar({})
    comparar.focus()
  })
  const comparar = botao('btn vs')
  comparar.id = 'compare-dates'
  comparar.addEventListener('click', () => escolherPeriodos())
  const verMapa = botao('btn', icone('map'), 'Ver mapa')
  verMapa.id = 'stats-map'
  verMapa.addEventListener('click', () => navegar('mapa', {}, { camada: 'bairros', params: estado.indicador === 'taxa' ? { medida: 'taxa' } : {} }))
  const pintarLimpar = () => { limpar.hidden = recorte.padrao() && estado.recuo == null && estado.passo === 1 }
  function pintarBarra() {
    pintarLimpar()
    const ref = analise?.referencia
    comparar.replaceChildren(icone('calendar-range'), ref?.valida ? `Comparar com ${curtas(ref.de, ref.ate)}` : 'Comparar períodos')
  }
  pintarBarra()
  const desfazer = personalizarFiltros({ classe: 'in-insights', antes: [], depois: [limpar, comparar, ...(can('mapa', 'r') ? [verMapa] : [])], aoEscolherPeriodo: () => escolherPeriodos() })

  // ===== moldura =====
  const moldura = no('div')
  moldura.id = 'insights'
  const abas = no('div', 'case-tabs stats-nav')
  ABAS.forEach((t, i) => {
    const b = botao('', t)
    b.dataset.statTab = String(i)
    b.addEventListener('click', () => trocarAba(i))
    abas.append(b)
  })
  const qual = seletor('stat-indicator', 'Indicador do gráfico', [], '')
  qual.addEventListener('change', () => escolherIndicador(qual.value, estado.aba))
  abas.append(qual)
  const areas = [GERAL, HORARIOS, RECORRENCIAS].map(() => no('div', 'corpo'))
  const [areaGeral, areaHorarios, areaPares] = areas
  const nota = no('p', 'stat-note')
  nota.id = 'stat-note'
  areaGeral.append(carregando())
  moldura.append(abas, ...areas, nota)
  raiz.replaceChildren(moldura)

  // O que está à vista durante uma leitura é do filtro anterior: não abre nem filtra nada.
  const ocupada = () => areaGeral.getAttribute('aria-busy') === 'true'
  const livre = (fn) => (...a) => { if (!ocupada()) fn(...a) }
  const link = (texto, fn) => { const b = botao('', texto); b.addEventListener('click', livre(fn)); return b }

  // As expiradas só têm lugar quando existem num dos períodos (ou já são o indicador escolhido).
  const indicadores = () => INDICADORES.filter((i) => i.chave !== 'expirados' || estado.indicador === 'expirados' || analise?.atual.expirados || analise?.anterior?.expirados)
  function pintarAbas() {
    for (const b of abas.querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.statTab) === estado.aba))
    qual.hidden = estado.aba > GRUPOS
    qual.replaceChildren(...indicadores().map((i) => { const o = no('option', null, i.nome); o.value = i.chave; return o }))
    qual.value = estado.indicador
    areaGeral.hidden = estado.aba > GRUPOS
    areaHorarios.hidden = estado.aba !== HORARIOS
    areaPares.hidden = estado.aba !== RECORRENCIAS
  }
  function trocarAba(i) {
    const mesma = i === estado.aba
    estado.aba = i
    if (i !== RECORRENCIAS) fecharPares()
    pintarAbas()
    if (i <= GRUPOS) pintarGeral()
    else if (i === HORARIOS) { if (horariosDe !== JSON.stringify(pedido())) { areaHorarios.replaceChildren(carregando()); blocoHorarios.carregar() } }
    else if (!mesma || !pares) abrirPares()
  }
  function escolherIndicador(chave, aba, rolar = false) {
    estado.indicador = chave
    trocarAba(aba)
    if (rolar) moldura.scrollIntoView({ block: 'start' })
  }
  function abrirPares() {
    fecharPares()
    pares = montarRecorrencias({ raiz: areaPares, dados, cliente, can, avisar, pedido, preferencias: estado.recorrencias })
    pares.carregar()
  }
  function fecharPares() {
    pares?.dispose()
    pares = null
    areaPares.replaceChildren()
  }

  // ===== abas 0 e 1 =====
  const variacao = (tag, chave, g) => {
    const e = no(tag, null, textoDaVariacao(chave, g.variacao[chave]))
    if (g.variacao[chave] == null) e.title = motivoDaVariacao(chave, g.motivos, analise)
    return e
  }
  // O motivo por extenso, sob a tabela ou a lista, só quando falta alguma variação: a dica do title não chega ao toque nem ao teclado.
  const linhaDoMotivo = (id, texto) => { const p = no('p', 'sem-comparacao', texto); p.id = id; return p }
  // Dos indicadores da tabela: uma linha por motivo, com os nomes. → [{ id, chaves, texto }]
  function motivosDosIndicadores() {
    if (!analise.referencia.valida) return []
    const porMotivo = new Map()
    for (const { chave } of indicadores()) {
      if (analise.variacao[chave] != null) continue
      const m = motivoDaVariacao(chave, analise.motivos, analise)
      porMotivo.set(m, [...(porMotivo.get(m) ?? []), chave])
    }
    return [...porMotivo.values()].map((chaves, i) => ({ id: `motivo-${i}`, chaves, texto: `${chaves.map((k) => indicador(k).nome).join(', ')}. ${motivoDaVariacao(chaves[0], analise.motivos, analise, chaves.length > 1)}` }))
  }
  // Dos grupos, num indicador só: uma linha por motivo que aparece entre eles. → { linhas, idDe(grupo) }
  function motivosDosGrupos(id, grupos, chave) {
    const falta = grupos.filter((g) => analise.referencia.valida && g.variacao[chave] == null)
    // Com filtro de situação a taxa falta em todos, e não por causa do grupo: vale o motivo da análise.
    const taxaInteira = chave === 'taxa' && analise.filtros.situacao != null
    const motivoDe = (g) => (g.motivos[chave] === 'base_zero' ? 'base_zero' : 'sem_valor')
    const idDe = (g) => (falta.includes(g) ? (taxaInteira ? id : `${id}-${motivoDe(g)}`) : null)
    if (taxaInteira) return { idDe, linhas: falta.length ? [linhaDoMotivo(id, `${SEM_COMPARACAO} · ${TAXA_COM_SITUACAO}`)] : [] }
    return { idDe, linhas: ['base_zero', 'sem_valor'].filter((m) => falta.some((g) => motivoDe(g) === m)).map((m) => linhaDoMotivo(`${id}-${m}`, motivoOndeFalta(m))) }
  }
  function cartoes() {
    const motivos = motivosDosIndicadores()
    const m = no('div', 'metrics stat-kpi')
    m.append(...INDICADORES.slice(0, 4).map((i) => {
      const topo = no('span')
      topo.append(icone(i.icone), i.nome)
      const pe = no('small')
      if (analise.referencia.valida) pe.append(variacao('b', i.chave, analise), ` antes ${textoDoValor(i.chave, analise.anterior[i.chave])}`)
      else pe.textContent = analise.referencia.modo === 'nenhum' ? 'Período selecionado' : SEM_COMPARACAO
      const b = botao('metric', topo, no('strong', null, textoDoValor(i.chave, analise.atual[i.chave])), pe)
      b.dataset.indicator = i.chave
      b.dataset.foco = 'kpi-' + i.chave
      const motivo = analise.referencia.valida ? motivos.find((x) => x.chaves.includes(i.chave))?.id : analise.referencia.modo !== 'nenhum' && nota.id
      if (motivo) b.setAttribute('aria-describedby', motivo)
      b.setAttribute('aria-pressed', String(i.chave === estado.indicador))
      b.addEventListener('click', livre(() => escolherIndicador(i.chave, GERAL)))
      return b
    }))
    return m
  }

  let redesenhar = null
  const observador = new ResizeObserver(() => { if (!areaGeral.hidden) redesenhar?.() })
  function grafico() {
    const passo = seletor('bin-size', 'Intervalo do gráfico', PASSOS, analise.passo)
    passo.dataset.foco = 'passo'
    passo.addEventListener('change', () => { estado.passo = Number(passo.value); pintarLimpar(); blocoGeral.carregar() })
    const c = caixa(indicador(estado.indicador).titulo, passo, 'trend')
    const legenda = no('div', 'stat-legend')
    const { filtros: f, referencia: ref } = analise
    legenda.append(no('span', null, curtas(f.de, f.ate)), ...(ref.valida ? [no('span', null, curtas(ref.de, ref.ate))] : []))
    const area = no('div')
    area.id = 'series-area'
    const detalhes = no('div', 'point-info')
    detalhes.id = 'bin-details'
    const parcial = no('p', 'info')
    parcial.id = 'trend-partial'
    parcial.hidden = true
    c.append(legenda, area, detalhes, parcial)
    const { serie: caixas, passo: p } = analise
    const chave = estado.indicador
    redesenhar = () => desenharSerie(area, detalhes, { caixas, chave, passo: p, nota: parcial, aoAbrir: veLista ? livre((x) => abrirLista({ de: x.de, ate: x.ate })) : null })
    return c
  }

  function anel() {
    const total = analise.atual.recebidos
    const c = caixa('Situação atual', veLista && link('Ver ocorrências ↗', () => abrirLista({})), 'distribution')
    const fatias = analise.situacoes.filter((s) => s.situacao !== 'expirado' || s.total)
    const roda = no('div', 'ring')
    let ate = 0
    const cores = fatias.map((s) => { const de = ate; ate += (100 * s.total) / (total || 1); return `${SITUACOES[s.situacao][1]} ${de}% ${ate}%` })
    roda.style.background = total ? `conic-gradient(${cores.join(',')})` : 'var(--edge)'
    const meio = no('div')
    meio.append(no('strong', null, numero(total)), no('small', null, plural(total, 'ocorrência', 'ocorrências')))
    roda.append(meio)
    c.append(roda, ...fatias.map((s) => {
      const [nome, cor] = SITUACOES[s.situacao]
      const ponto = no('i')
      ponto.style.background = cor
      const b = botao('slice', ponto, nome, no('b', null, numero(s.total)), no('small', null, textoDoValor('taxa', s.pct)))
      b.dataset.slice = s.situacao
      b.disabled = !s.total || !veLista
      b.addEventListener('click', livre(() => abrirLista({ situacao: s.situacao })))
      return b
    }))
    return c
  }

  const dosGrupos = (dimensao) => ordenarGrupos(dimensao === 'bairro' ? analise.por_bairro : analise.por_categoria, estado.indicador)
  // Um bairro ou uma categoria: filtra (ou tira o filtro) e a tabela passa a mostrar o outro grupo.
  function botaoDoGrupo(b, g, dimensao, lugar) {
    const id = idDoGrupo(g, dimensao)
    b.dataset.dim = dimensao
    b.dataset.foco = `${lugar}-${dimensao}-${id}`
    b.disabled = id == null
    if (id == null) b.title = 'Ocorrências fora dos bairros cadastrados'
    b.addEventListener('click', livre(() => {
      estado.dimensao = dimensao === 'bairro' ? 'categoria' : 'bairro'
      mudar({ [dimensao]: recorte.atual()[dimensao] === id ? null : id })
      window.scrollTo(0, 0)
    }))
    return b
  }
  function detalhar(dimensao) {
    estado.dimensao = dimensao
    trocarAba(GRUPOS)
    moldura.scrollIntoView({ block: 'start' })
  }
  function ranking(dimensao) {
    const chave = estado.indicador
    const c = caixa(dimensao === 'bairro' ? 'Por bairro' : 'Por categoria', link('Detalhar ↗', () => detalhar(dimensao)), 'stat-ranking')
    c.append(no('small', null, indicador(chave).nome))
    const itens = dosGrupos(dimensao).slice(0, 5)
    if (!itens.length) { c.append(vazio('Sem dados para este indicador.')); return c }
    const maior = chave === 'taxa' ? 100 : Math.max(...itens.map((g) => g.atual[chave]), 1)
    const motivos = motivosDosGrupos(`motivo-${dimensao}`, itens, chave)
    c.append(...itens.map((g, i) => {
      const linha = no('div', 'row')
      linha.append(no('span', null, nomeDoGrupo(g, dimensao)), no('b', null, textoDoValor(chave, g.atual[chave])))
      const corpo = no('div')
      corpo.append(linha, trilho((100 * g.atual[chave]) / maior))
      const b = botao('stat-line', dimensao === 'bairro' ? no('b', null, String(i + 1).padStart(2, '0')) : arte(g.categoria), corpo)
      if (analise.referencia.valida) b.append(variacao('small', chave, g))
      if (motivos.idDe(g)) b.setAttribute('aria-describedby', motivos.idDe(g))
      return botaoDoGrupo(b, g, dimensao, 'rank')
    }), ...motivos.linhas)
    return c
  }

  // As colunas de um indicador em duas datas: só com referência existem a dela e a variação.
  const comparadas = (chave, g) => (analise.referencia.valida ? [textoDoValor(chave, g.anterior[chave]), variacao('span', chave, g)] : [])
  function tabelaDeIndicadores() {
    const alterar = botao('', 'Alterar períodos ↗')
    alterar.dataset.foco = 'alterar'
    alterar.addEventListener('click', () => escolherPeriodos())
    const c = caixa('Comparação de períodos', alterar, 'stat-table')
    const { filtros: f, referencia: ref } = analise
    c.append(tabela(['Indicador', frasePeriodos(f.de, f.ate), ...(ref.valida ? [frasePeriodos(ref.de, ref.ate), 'Variação'] : [])], indicadores().map((i) => {
      const b = link(i.nome + ' ↗', () => escolherIndicador(i.chave, GERAL, true))
      b.dataset.foco = 'ind-' + i.chave
      return [b, textoDoValor(i.chave, analise.atual[i.chave]), ...comparadas(i.chave, analise)]
    })), ...motivosDosIndicadores().map((m) => linhaDoMotivo(m.id, `${SEM_COMPARACAO} · ${m.texto}`)))
    return c
  }
  function tabelaDosGrupos() {
    const { dimensao, indicador: chave } = estado
    const outra = dimensao === 'bairro' ? 'categoria' : 'bairro'
    const trocar = botao('', `Agrupar por ${outra} `, icone('arrow-left-right'))
    trocar.dataset.foco = 'agrupar'
    trocar.addEventListener('click', livre(() => detalhar(outra)))
    const c = caixa(`Desempenho por ${dimensao}`, trocar, 'stat-table')
    const outras = ['recebidos', 'resolvidos', 'taxa', 'mediana_dias', 'media_dias'].filter((k) => k !== chave)
    const grupos = dosGrupos(dimensao)
    c.append(no('p', null, `${indicador(chave).nome} · Clique no nome para filtrar a análise.`), grupos.length ? tabela(
      [dimensao === 'bairro' ? 'Bairro' : 'Categoria', 'Atual', ...(analise.referencia.valida ? ['Referência', 'Variação'] : []), ...outras.map((k) => indicador(k).nome)],
      grupos.map((g) => [
        botaoDoGrupo(botao('', nomeDoGrupo(g, dimensao) + ' ↗'), g, dimensao, 'grupo'),
        no('b', null, textoDoValor(chave, g.atual[chave])), ...comparadas(chave, g), ...outras.map((k) => textoDoValor(k, g.atual[k])),
      ]),
    ) : vazio(), ...motivosDosGrupos('motivo-grupos', grupos, chave).linhas)
    return c
  }

  function pintarGeral() {
    if (!analise) return
    const focado = areaGeral.contains(document.activeElement) ? document.activeElement : null
    redesenhar = null
    observador.disconnect()
    if (estado.aba === GRUPOS) areaGeral.replaceChildren(tabelaDosGrupos(), tabelaDeIndicadores())
    else {
      const duas = (classe, ...c) => { const g = no('div', classe); g.append(...c); return g }
      areaGeral.replaceChildren(cartoes(), duas('stats-grid', grafico(), anel()), duas('stats-grid even', ranking('bairro'), ranking('categoria')), tabelaDeIndicadores())
      redesenhar?.()
      observador.observe(areaGeral.querySelector('div#series-area'))
    }
    if (!focado) return
    // Quem usa o teclado continua no mesmo controle; se ele não existe mais, na aba aberta.
    const mesmo = ['button', 'select', 'input'].flatMap((t) => [...areaGeral.querySelectorAll(t)]).find((e) => e.dataset.foco && e.dataset.foco === focado.dataset.foco && !e.disabled)
    if (mesmo) mesmo.focus({ preventScroll: true })
    else focarNaAba()
  }

  // "Tentar novamente" some com a resposta: o foco passa antes para a aba.
  const focarNaAba = () => abas.querySelectorAll('button')[estado.aba].focus({ preventScroll: true })
  const erroDaAba = (e, tentar) => estadoDoErro(e, () => { focarNaAba(); tentar() })
  const blocoGeral = criarBloco({
    alvos: [areaGeral, nota, comparar],
    sinal,
    pedir(s) {
      analise = null // o total antigo não vale para o filtro novo (exportação)
      falhou = false
      return dados.rpc('admin_estatisticas', { ...pedido(), p_passo: estado.passo }, { sinal: s })
    },
    pintar(r) {
      analise = r
      inicioDados = r.inicio_dados
      if (semArea && (r.filtros.bairro == null || !temBairros)) { temBairros = true; definirBairros(r.por_bairro) }
      nota.textContent = notaDaAnalise(r)
      pintarBarra()
      pintarAbas()
      if (estado.aba <= GRUPOS) pintarGeral()
    },
    aoFalhar(e, tentar) {
      falhou = true
      nota.textContent = ''
      pintarBarra()
      redesenhar = null
      observador.disconnect()
      if (areaGeral.contains(document.activeElement)) focarNaAba() // o intervalo do gráfico some com o que a caixa de erro substitui
      areaGeral.replaceChildren(erroDaAba(e, tentar))
    },
  })

  // ===== dias e horários =====
  function pintarHorarios(r) {
    const c = no('section', 'box')
    const grade = no('div', 'stat-calendar')
    grade.append(no('span'), ...Array.from({ length: 8 }, (_, i) => no('span', null, `${3 * i}h – ${3 * (i + 1)}h`)))
    const maior = Math.max(...r.celulas.map((x) => x.atual), 1)
    const dizer = no('div')
    dizer.id = 'cell-info'
    dizer.setAttribute('aria-live', 'polite')
    const botoes = r.celulas.map((x) => {
      const parte = x.atual / maior
      const b = botao('', numero(x.atual))
      b.dataset.cell = `${x.dia},${x.faixa}`
      b.setAttribute('aria-label', `${DIAS_DA_SEMANA[x.dia]} às ${3 * x.faixa}h, ${contagem(x.atual, 'ocorrência', 'ocorrências')}`)
      b.style.setProperty('--intensity', Math.round(100 * parte) + '%')
      b.style.color = parte > 0.56 ? 'white' : '#053f36'
      b.addEventListener('click', () => { if (areaHorarios.getAttribute('aria-busy') !== 'true') escolher(x) })
      b.addEventListener('keydown', (e) => {
        const passo = SETAS[e.key]
        if (!passo) return
        e.preventDefault()
        const i = Math.max(0, Math.min(6, x.dia + passo[0])) * 8 + Math.max(0, Math.min(7, x.faixa + passo[1]))
        pararEm(i)
        botoes[i].focus()
      })
      return b
    })
    botoes.forEach((b, i) => { if (i % 8 === 0) grade.append(no('b', null, DIAS_DA_SEMANA[i / 8])); grade.append(b) })
    // Uma parada só do Tab: a casa escolhida, ou a que as setas alcançaram.
    const pararEm = (i) => botoes.forEach((b, j) => { b.tabIndex = i === j ? 0 : -1 })
    function escolher(x) {
      pararEm(r.celulas.indexOf(x))
      r.celulas.forEach((y, i) => botoes[i].setAttribute('aria-pressed', String(y === x)))
      dizer.textContent = [
        DIAS_DA_SEMANA[x.dia], `${3 * x.faixa}h até ${3 * (x.faixa + 1)}h`, contagem(x.atual, 'ocorrência', 'ocorrências'),
        ...(r.referencia.valida ? [`${numero(x.anterior)} na referência`, textoDaVariacao('recebidos', x.variacao)] : []),
      ].join(' · ')
    }
    const rolagem = no('div', 'scroll')
    rolagem.append(grade)
    c.append(no('h2', null, 'Quando chegam as ocorrências?'), no('p', null, 'Registros por dia da semana e faixas de três horas. Selecione uma célula para ver a comparação.'), rolagem, dizer)
    areaHorarios.replaceChildren(c)
    escolher(r.celulas.reduce((a, b) => (b.atual > a.atual ? b : a)))
  }
  const blocoHorarios = criarBloco({
    alvos: [areaHorarios],
    sinal,
    async pedir(s) {
      horariosDe = null
      const p = pedido()
      return { p, r: await dados.rpc('admin_estatisticas_horarios', p, { sinal: s }) }
    },
    pintar({ p, r }) { horariosDe = JSON.stringify(p); pintarHorarios(r) },
    aoFalhar: (e, tentar) => areaHorarios.replaceChildren(erroDaAba(e, tentar)),
  })

  // ===== comparar períodos =====
  function escolherPeriodos() {
    const hoje = recorte.hoje()
    const { de, ate } = recorte.atual()
    const corpo = modelo('tpl-comparacao')
    const [form, inicio, fim, modo, campos, inicioRef, fimRef] = ['form#stats-dates', 'input#start-a', 'input#end-a', 'select#mode-b', 'div#compare-fields', 'input#start-b', 'input#end-b'].map((s) => corpo.querySelector(s))
    const aplicar = form.querySelector('.primary')
    const aviso = form.querySelectorAll('p')[0]
    for (const i of [inicio, fim, inicioRef, fimRef]) { i.min = somarDias(hoje, -LIMITE_DIAS); i.max = hoje }
    inicio.value = de
    fim.value = ate
    modo.value = estado.recuo === 0 ? 'off' : estado.recuo == null ? 'auto' : 'manual'
    if (estado.recuo) inicioRef.value = somarDias(de, -estado.recuo)
    function conferir() {
      const c = conferirPeriodos({ de: inicio.value, ate: fim.value, modo: modo.value, refDe: inicioRef.value, hoje, inicioDados })
      inicioRef.disabled = modo.value !== 'manual'
      campos.hidden = modo.value === 'off'
      if (modo.value === 'auto') inicioRef.value = c.refDe
      fimRef.value = c.refAte
      aplicar.disabled = !c.pronto
      aviso.textContent = c.texto
      return c
    }
    for (const b of form.querySelectorAll('button')) {
      if (!b.dataset.window) continue
      b.addEventListener('click', () => { inicio.value = somarDias(hoje, 1 - Number(b.dataset.window)); fim.value = hoje; modo.value = 'auto'; conferir() })
    }
    form.addEventListener('input', conferir)
    form.addEventListener('change', conferir)
    const { fechar } = abrirDialogo({ titulo: 'Comparar períodos', corpo: [form], reserva: () => comparar })
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      const c = conferir()
      if (!c.pronto) return
      recorte.mudarPeriodo(inicio.value, fim.value)
      Object.assign(estado, { recuo: c.desloca, passo: diasDoPeriodo(recorte.atual()) > 61 ? 7 : 1 })
      fechar()
      mudar({})
    })
    conferir()
  }

  // ===== o seletor de bairros =====
  // Os nomes vêm de admin_mapa_bairros, que não atende esta área: pede pela que a pessoa tiver. Sem nenhuma, servem os da análise.
  let temBairros = false
  const areaDosBairros = ['lista', 'geral', 'mapa'].find((a) => can(a, 'r'))
  let semArea = !areaDosBairros
  if (areaDosBairros) {
    dados.rpc('admin_mapa_bairros', { p_filtros: {}, p_area: areaDosBairros }, { sinal })
      .then((l) => { if (!sinal.aborted) definirBairros(l) })
      .catch(() => { semArea = true; if (analise && !sinal.aborted) { temBairros = true; definirBairros(analise.por_bairro) } })
  }

  function carregar() {
    pintarLimpar()
    blocoGeral.carregar()
    if (estado.aba === HORARIOS) blocoHorarios.carregar()
    if (estado.aba === RECORRENCIAS) pares.carregar()
  }
  if (estado.aba === HORARIOS) areaHorarios.append(carregando())
  if (estado.aba === RECORRENCIAS) abrirPares()
  pintarAbas()
  blocoGeral.carregar()
  if (estado.aba === HORARIOS) blocoHorarios.carregar()

  return {
    aoMudarRecorte: carregar,
    aoMudarTema: () => pares?.aoMudarTema(),
    exportar() {
      const dosPares = pares?.exportacao()
      if (!analise || (pares && !dosPares)) return avisar(falhou || pares?.falhou() ? 'A análise não carregou. Tente de novo antes de exportar.' : 'Espere a análise carregar para exportar.')
      const { outroConserto, ...extra } = dosPares ?? {}
      const { p_filtros, p_referencia } = pedido()
      const { valida, de, ate } = analise.referencia
      exportarDados({
        total: analise.atual.recebidos + (analise.anterior?.recebidos ?? 0),
        tipo: CONTEUDO[estado.aba],
        // Raio, escopo e ordem só estão à vista nas Recorrências.
        semTipos: pares ? [] : ['insight-points'],
        aviso: outroConserto ? 'O arquivo leva o par automático de cada ocorrência, e não o outro conserto escolhido na tela.' : undefined,
        referencia: valida ? { de, ate } : null,
        filtros: { ...p_filtros, referencia: p_referencia, passo: estado.passo, indicador: estado.indicador, ...extra },
      })
    },
    dispose() { controle.abort(); observador.disconnect(); fecharPares(); desfazer() },
  }
}
