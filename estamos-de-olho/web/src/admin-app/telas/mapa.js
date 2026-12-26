// Tela B · Mapa (kit: dash.js:104-323; capturas 03 a 06 e 36). Três modos (?camada=calor|bairros): pontos reais
// agrupados, calor e bairros por quantidade ou taxa. Os pontos entram por fontes e camadas do MapLibre; só os
// grupos visíveis são elementos da página. Bairro sem contorno no cadastro nunca ganha um desenho: vai para a
// lista "Sem contorno no mapa" com os números (D4).
import { no } from '../../dom.js'
import { criarBloco, criarConsulta } from '../bloco.js'
import { abrirDetalhe, arte, etiqueta } from '../detalhe.js'
import { paraServidor } from '../filtros.js'
import { SEM_BAIRRO, contagem, dias, numero, parte, plural, rotuloCategoria } from '../formato.js'
import { icone } from '../icones.js'
import { SEM_DADOS, criarEscala, maiorTotal, resumoDosPontos, separarContornos } from '../mapa-classes.js'
import { criarControleDoMapa } from '../mapa-controle.js'
import { botao, caixa, carregando, estadoDoErro, itemDeRanking, linhaInfo, posicao, vazio } from '../pecas.js'
import { registrarCache } from '../sessao.js'

const MODOS = [['points', 'Ocorrências', 'map-pin'], ['heat', 'Mapa de calor', 'flame'], ['areas', 'Bairros', 'layers']]
const CAMADA_DO_MODO = { points: null, heat: 'calor', areas: 'bairros' }
const MODO_DA_CAMADA = { calor: 'heat', bairros: 'areas' }
export const modoDaCamada = (camada) => (Object.hasOwn(MODO_DA_CAMADA, camada) ? MODO_DA_CAMADA[camada] : 'points')

// Os contornos não mudam com o filtro: uma leitura por sessão.
const contornos = registrarCache(new Map())

export function textoDoModo({ modo, taxa, contagemBairros }) {
  if (modo !== 'areas') return 'No mapa de calor, clique em uma mancha para selecionar o bairro do ponto mais próximo. A intensidade depende dos filtros e do zoom.'
  const { bairros, comContorno, semContorno } = contagemBairros
  const semBairro = semContorno.some((b) => b.bairro_id == null)
  return [
    `${contagem(comContorno, 'bairro tem', 'bairros têm')} contorno no cadastro, de ${numero(bairros)}.`,
    semContorno.some((b) => b.bairro_id != null)
      ? `Os demais com ocorrências estão em “Sem contorno no mapa”${semBairro ? ', junto das ocorrências sem bairro' : ''}.`
      : 'Os demais não têm ocorrências neste recorte.' + (semBairro ? ' As ocorrências sem bairro estão em “Sem contorno no mapa”.' : ''),
    taxa ? 'Taxa = resolvidos ÷ total registrado no período e na categoria, incluindo todas as situações.' : 'A escala acompanha o maior total filtrado.',
    'Passe o mouse para consultar e clique para filtrar.',
  ].join(' ')
}
// A explicação da caixa "Sem contorno no mapa". A linha "Sem bairro" não é um bairro à espera de contorno.
export function textoSemContorno({ semContorno, vazios }) {
  const n = semContorno.filter((b) => b.bairro_id != null).length
  const frases = []
  if (n) frases.push(n === 1 ? 'Este bairro tem ocorrências, mas o cadastro ainda não tem o contorno dele.' : 'Estes bairros têm ocorrências, mas o cadastro ainda não tem o contorno deles.')
  if (n && vazios) frases.push(vazios === 1 ? 'Outro sem contorno não tem ocorrências neste recorte.' : `Outros ${numero(vazios)} sem contorno não têm ocorrências neste recorte.`)
  if (n < semContorno.length) frases.push('“Sem bairro” reúne as ocorrências fora dos bairros cadastrados.')
  return frases.join(' ')
}
export function notaDoMapa(situacoes) {
  const e = situacoes.expirado ?? 0
  return ['Por data de registro. Resolvidos são ocorrências do período já concluídas.',
    e ? `Inclui ${contagem(e, 'expirada', 'expiradas')} sem confirmação.` : '', 'Recusadas não entram.'].filter(Boolean).join(' ')
}
// Taxa: da maior para a menor, e pelo total no empate (kit: rateList).
export const porTaxa = (l) => [...l].sort((a, b) => b.resolvidos / b.total - a.resolvidos / a.total || b.total - a.total)

export function montarMapa({ raiz, dados, can, recorte, rota, navegar, mudar, avisar, definirBairros, travarSituacao, guardarCamada, exportarDados }) {
  const controle = new AbortController()
  const sinal = controle.signal
  let modo = modoDaCamada(rota.consulta.camada)
  const inicial = recorte.atual()
  let taxa = modo === 'areas' && rota.params?.medida === 'taxa' && inicial.situacao == null // "Ver mapa" das Estatísticas na taxa
  let dimensao = inicial.bairro != null && inicial.categoria == null ? 'c' : 'b'
  let d = null // {pontos, bairros, matriz, resumo}, sempre do mesmo recorte

  const veLista = can('lista', 'r')

  // ===== moldura =====
  const leiaute = no('div', 'geo-layout')
  const geobox = no('div', 'geobox')
  const caixaMapa = no('div', 'map')
  caixaMapa.id = 'map'
  const aviso = no('div', 'loading-geo', 'Carregando mapa…')
  aviso.setAttribute('role', 'status')
  const seletor = no('div', 'switcher')
  const abas = no('div', 'geo-tabs')
  seletor.append(abas)
  const medida = no('div', 'geo-tabs')
  medida.id = 'metricGeo'
  medida.hidden = true
  const centralizar = botao('', icone('locate-fixed'))
  centralizar.id = 'recenter'
  centralizar.title = 'Centralizar mapa'
  centralizar.setAttribute('aria-label', 'Centralizar mapa')
  const legenda = no('div', 'scale')
  const semNada = no('div', 'no-geo', 'Sem ocorrências neste recorte')
  semNada.hidden = true
  geobox.append(caixaMapa, aviso, seletor, medida, centralizar, legenda, semNada)
  const lateral = no('section', 'box')
  lateral.id = 'sidegeo'
  lateral.append(carregando())
  leiaute.append(geobox, lateral)
  const info = no('p', 'info geo-info')
  const semContorno = caixa('Sem contorno no mapa', null, 'section')
  semContorno.id = 'sem-contorno'
  semContorno.hidden = true
  const corpoSemContorno = no('div')
  semContorno.append(corpoSemContorno)
  let exportarTabela = null
  if (can('mapa', 'x')) {
    exportarTabela = botao('', icone('download'), 'Exportar tabela')
    exportarTabela.id = 'export-matrix'
    exportarTabela.addEventListener('click', () => abrirExportar('matrix'))
  }
  const matriz = caixa('Bairros por categoria', exportarTabela, 'section')
  const corpoMatriz = no('div')
  corpoMatriz.append(carregando())
  matriz.append(corpoMatriz)
  const nota = no('div')
  raiz.replaceChildren(leiaute, info, semContorno, matriz, nota)

  const abrirExportar = (tipo) => exportarDados({ total: d?.pontos.length ?? null, tipo })
  const naTaxa = () => modo === 'areas' && taxa

  // Escolher um bairro mostra as categorias dele, e o contrário (kit: pick).
  function filtrar(chave, id) {
    if (id != null) dimensao = chave === 'bairro' ? 'c' : 'b'
    mudar({ [chave]: id })
  }

  // ===== lateral =====
  function pintarLateral() {
    if (!d) return
    const r = recorte.atual()
    const total = d.pontos.length
    const chave = dimensao === 'b' ? 'bairro' : 'categoria'
    const conta = no('div', 'sidecount')
    const quanto = no('div')
    quanto.append(
      no('strong', null, naTaxa() ? parte(d.resumo.situacoes.resolvido ?? 0, total) : numero(total)),
      no('span', null, naTaxa() ? ` de ${numero(total)} ${plural(total, 'resolvida', 'resolvidas')}` : ' ' + plural(total, 'ocorrência', 'ocorrências')),
    )
    conta.append(quanto)
    if (veLista) {
      const ver = botao('', 'Ver lista', no('i')) // o ícone vazio guarda o espaço dele, como no kit
      ver.addEventListener('click', () => navegar('lista'))
      conta.append(ver)
    }
    const troca = no('div', 'geo-tabs')
    for (const [k, t] of [['b', 'Por bairro'], ['c', 'Por categoria']]) {
      const b = botao('', t)
      b.dataset.dim = k
      b.setAttribute('aria-pressed', String(dimensao === k))
      b.addEventListener('click', () => { dimensao = k; pintarLateral(); lateral.querySelector(`[data-dim=${k}]`).focus() })
      troca.append(b)
    }
    let itens = dimensao === 'b'
      ? d.bairros.filter((b) => b.total).map((b) => ({ id: b.bairro_id, nome: b.nome ?? SEM_BAIRRO, total: b.total, resolvidos: b.resolvidos }))
      : d.resumo.categorias.map((c) => ({ id: c.categoria, nome: rotuloCategoria(c.categoria), total: c.total, resolvidos: c.resolvidos }))
    if (naTaxa()) itens = porTaxa(itens)
    const lista = no('div', 'rank georank')
    lista.append(...itens.map((x, i) => itemDoGrupo(x, i, { chave, dim: dimensao, total, maior: itens[0].total, atual: r[chave] })))
    if (!itens.length) lista.append(vazio())
    lateral.replaceChildren(conta, troca, lista)
    if (r.bairro != null && r.categoria != null) lateral.append(situacoes(r))
  }

  const escalaDaTaxa = criarEscala({ taxa: true, maior: 0 })
  function itemDoGrupo(x, i, { chave, dim, total, maior, atual }) {
    const comTaxa = naTaxa()
    const b = itemDeRanking({
      classe: 'group-line', figura: dim === 'c' ? arte(x.id) : posicao(i), nome: x.nome,
      valor: comTaxa ? parte(x.resolvidos, x.total) : numero(x.total),
      detalhe: comTaxa ? `${numero(x.resolvidos)}/${numero(x.total)}` : parte(x.total, total),
      barra: comTaxa ? (100 * x.resolvidos) / x.total : (100 * x.total) / maior,
      cor: comTaxa ? escalaDaTaxa.cor(x.total, x.resolvidos) : null,
    })
    b.dataset.place = x.id ?? ''
    b.disabled = x.id == null
    const marcado = x.id != null && atual === x.id
    b.setAttribute('aria-pressed', String(marcado))
    b.title = x.id == null ? 'Ocorrências fora dos bairros cadastrados'
      : comTaxa ? `${x.nome} · ${numero(x.resolvidos)} ${plural(x.resolvidos, 'resolvida', 'resolvidas')} de ${numero(x.total)}`
        : `${marcado ? 'Remover filtro' : 'Filtrar'} · ${x.nome}`
    b.addEventListener('click', () => {
      if (marcado) { dimensao = dim === 'b' ? 'c' : 'b'; mudar({ [chave]: null }) } else filtrar(chave, x.id)
    })
    return b
  }

  // Com bairro e categoria escolhidos: a situação das ocorrências e, para quem vê a Visão geral, o tempo médio.
  const consultaTempo = criarConsulta(sinal)
  function situacoes(r) {
    const mais = no('div', 'geo-more')
    mais.append(no('h3', null, 'Situação das ocorrências'))
    const chaves = ['aberto', 'validacao', 'resolvido', ...(d.resumo.situacoes.expirado ? ['expirado'] : [])]
    for (const s of chaves) {
      const b = botao('row', etiqueta(s), no('b', null, numero(d.resumo.situacoes[s] ?? 0)))
      b.dataset.status = s
      b.disabled = !veLista || (r.situacao != null && r.situacao !== s)
      b.addEventListener('click', () => navegar('lista', { situacao: s }))
      mais.append(b)
    }
    if (can('geral', 'r')) {
      const linha = no('div', 'row')
      const valor = no('b', null, '…')
      linha.append(no('span', null, 'Tempo médio de conserto'), valor)
      mais.append(linha)
      consultaTempo((s) => dados.rpc('admin_painel_geral', { p_filtros: paraServidor(r) }, { sinal: s }))
        .then((x) => { if (!x.velha) valor.textContent = dias(x.dados.atual.tempo_medio) }, () => { valor.textContent = 'Indisponível' })
    }
    return mais
  }

  // ===== sem contorno (D4) =====
  function pintarSemContorno() {
    semContorno.hidden = true
    if (!d || modo !== 'areas') return
    const s = separarContornos(d.bairros)
    if (!s.semContorno.length) return
    const itens = s.semContorno.map((b) => ({ id: b.bairro_id, nome: b.nome ?? SEM_BAIRRO, total: b.total, resolvidos: b.resolvidos }))
    const lista = no('div', 'rank sem-contorno')
    const total = d.pontos.length
    const atual = recorte.atual().bairro
    const ordenados = naTaxa() ? porTaxa(itens) : itens
    lista.append(...ordenados.map((x, i) => itemDoGrupo(x, i, { chave: 'bairro', dim: 'b', total, maior: itens[0].total, atual })))
    corpoSemContorno.replaceChildren(
      no('p', 'info', textoSemContorno(s)),
      lista,
    )
    semContorno.hidden = false
  }

  // ===== matriz =====
  function pintarMatriz() {
    const m = d.matriz
    if (exportarTabela) exportarTabela.disabled = !m.total
    if (!m.total) return corpoMatriz.replaceChildren(vazio())
    const cats = m.categorias.map((c) => c.categoria)
    const pico = Math.max(1, ...m.linhas.flatMap((l) => cats.map((c) => l.celulas[c])))
    const th = (texto, escopo) => { const e = no('th', null, texto); if (escopo) e.scope = escopo; return e }
    const topo = no('tr')
    topo.append(th('Bairro', 'col'), ...cats.map((c) => { const e = th('', 'col'); e.append(arte(c), rotuloCategoria(c)); return e }), th('Total', 'col'))
    const thead = no('thead')
    thead.append(topo)
    const tbody = no('tbody')
    for (const l of m.linhas) {
      const nome = l.nome ?? SEM_BAIRRO
      const tr = no('tr')
      tr.append(th(nome, 'row'))
      for (const c of cats) {
        const v = l.celulas[c]
        const a = v / pico
        const b = botao(v && l.bairro_id == null ? 'sem-filtro' : '', numero(v))
        b.disabled = !v || l.bairro_id == null
        b.dataset.cross = `${l.bairro_id ?? ''},${c}`
        b.setAttribute('aria-label', `${nome}, ${rotuloCategoria(c)}, ${numero(v)}`)
        b.style.background = `hsl(155 51% ${96 - 74 * a}%)`
        b.style.color = a > 0.66 ? 'white' : '#06372b'
        b.addEventListener('click', () => { mapa.esquecerCamera(); mudar({ bairro: l.bairro_id, categoria: c }); window.scrollTo(0, 0) })
        const td = no('td')
        td.append(b)
        tr.append(td)
      }
      tr.append(th(numero(l.total)))
      tbody.append(tr)
    }
    const fim = no('tr')
    fim.append(th('Total', 'row'), ...m.categorias.map((c) => th(numero(c.total))), th(numero(m.total)))
    tbody.append(fim)
    const tabela = no('table', 'matrix')
    tabela.append(thead, tbody)
    const rolagem = no('div', 'scroll')
    rolagem.append(tabela)
    corpoMatriz.replaceChildren(no('p', 'info', 'Selecione um valor para localizar as ocorrências no mapa. Quanto mais escuro o verde, maior o total.'), rolagem)
  }

  // ===== mapa =====
  const mapa = criarControleDoMapa({
    caixa: caixaMapa,
    aviso,
    contornos,
    avisar,
    vista: { get modo() { return modo }, get taxa() { return taxa }, get bairro() { return recorte.atual().bairro }, get d() { return d } },
    aoAbrirPonto: (p) => abrirDetalhe(p, { can, navegar, avisar }),
    aoEscolherNoCalor: (id) => { if (recorte.atual().bairro !== id) filtrar('bairro', id); else if (veLista) navegar('lista') },
    aoEscolherArea: (id) => filtrar('bairro', recorte.atual().bairro === id ? null : id),
  })

  // ===== modos =====
  function pintarModo() {
    abas.replaceChildren(...MODOS.map(([k, t, ic]) => {
      const b = botao('', icone(ic), t)
      b.dataset.layer = k
      b.setAttribute('aria-pressed', String(modo === k))
      b.addEventListener('click', () => { trocarModo(k); abas.querySelector(`[data-layer=${k}]`).focus() })
      return b
    }))
    const areas = modo === 'areas'
    geobox.classList.toggle('byArea', areas)
    medida.hidden = !areas
    medida.replaceChildren(...[['total', 'Quantidade', false], ['rate', 'Taxa de resolução', true]].map(([k, t, v]) => {
      const b = botao('', t)
      b.dataset.measure = k
      b.setAttribute('aria-pressed', String(taxa === v))
      b.addEventListener('click', () => {
        taxa = v
        if (!v) guardarCamada(CAMADA_DO_MODO.areas)
        if (v && recorte.atual().situacao != null) { avisar('A taxa inclui todas as situações.'); mudar({ situacao: null }) }
        pintarModo()
        medida.querySelector(`[data-measure=${k}]`).focus()
      })
      return b
    }))
    travarSituacao(naTaxa())
    pintarLegenda()
    // O ícone vazio guarda o recuo do texto, como no kit.
    info.replaceChildren(...(d ? [no('i'), textoDoModo({ modo, taxa, contagemBairros: separarContornos(d.bairros) })] : []))
    pintarLateral()
    pintarSemContorno()
    mapa.pintarModo()
  }
  function pintarLegenda() {
    if (modo === 'points') {
      const expiradas = d?.resumo.situacoes.expirado
      return legenda.replaceChildren(no('span', null, 'Toque nos grupos para ampliar e nos pinos para ver detalhes.' + (expiradas ? ' Emblema sem pino: expirada.' : '')))
    }
    if (modo === 'heat') return legenda.replaceChildren(no('span', null, 'Menor'), no('b'), no('span', null, 'Maior concentração'))
    const chaves = no('div', 'keys')
    const chave = (cor, t) => { const s = no('span'); const i = no('i'); i.style.background = cor; s.append(i, t); return s }
    const e = d ? criarEscala({ taxa, maior: maiorTotal(d.bairros) }) : null
    if (e && d.pontos.length) chaves.append(...e.rotulos.map((t, i) => chave(e.cores[i], t)))
    chaves.append(chave(SEM_DADOS, 'Sem dados'))
    legenda.replaceChildren(no('strong', null, taxa ? 'Taxa de resolução' : 'Quantidade de ocorrências'), chaves)
  }
  function trocarModo(k) {
    modo = k
    taxa = false
    guardarCamada(CAMADA_DO_MODO[k])
    pintarModo()
  }
  centralizar.addEventListener('click', () => mapa.enquadrar(true))

  // ===== dados =====
  // Pontos, bairros e matriz juntos: a tela troca de uma vez, sempre com os três do mesmo recorte.
  const bloco = criarBloco({
    alvos: [leiaute, matriz, semContorno],
    sinal,
    async pedir(s) {
      d = null
      consultaTempo.cancelar()
      const args = { p_filtros: paraServidor(recorte.atual()) }
      const [pontos, bairros, m, geo] = await Promise.all([
        dados.rpc('admin_mapa_pontos', args, { sinal: s }),
        dados.rpc('admin_mapa_bairros', { ...args, p_area: 'mapa' }, { sinal: s }),
        dados.rpc('admin_matriz_bairro_categoria', args, { sinal: s }),
        contornos.get('geo') ?? dados.rpc('admin_bairros_contornos', {}, { sinal: s }),
      ])
      return { pontos: pontos.pontos, bairros, matriz: m, geo }
    },
    pintar({ geo, ...r }) {
      contornos.set('geo', geo)
      d = { ...r, resumo: resumoDosPontos(r.pontos) }
      definirBairros(d.bairros)
      semNada.hidden = d.pontos.length > 0
      nota.replaceChildren(linhaInfo(notaDoMapa(d.resumo.situacoes)))
      pintarMatriz()
      pintarModo()
      mapa.mostrar()
    },
    // Nada do recorte anterior fica na tela como se fosse deste.
    aoFalhar(e, tentar) {
      mapa.vazio()
      info.replaceChildren()
      semNada.hidden = true
      semContorno.hidden = true
      lateral.replaceChildren(estadoDoErro(e, tentar))
      corpoMatriz.replaceChildren(vazio('Indisponível.'))
      nota.replaceChildren()
      pintarLegenda()
    },
  })
  pintarModo()
  bloco.carregar()

  return {
    aoMudarRecorte: bloco.carregar,
    aoMudarTema: () => mapa.recriar(),
    exportar: () => abrirExportar(),
    dispose() { controle.abort(); mapa.dispose(); travarSituacao(false) },
  }
}
