// Tela H · Central de Relatórios (kit: relatorios.js; capturas 24 e 25): a pessoa escolhe o conteúdo à esquerda e vê, à direita, a folha
// que vai para o PDF e o Excel. Os números são os de admin_relatorio_dados, e só a resposta do último pedido é pintada. Baixar só fica
// disponível com a folha inteira à vista, com o mapa.
import { no } from '../../dom.js'
import { CATEGORIAS } from '../../categorias.js'
import { criarConsulta } from '../bloco.js'
import { TAXA_COM_SITUACAO } from '../comparacao.js'
import { abrirCamada } from '../dialogo.js'
import { ErroPainel } from '../erros.js'
import { LIMITE_DIAS, SITUACOES, erroDoPeriodo } from '../filtros.js'
import { contagem, rotuloSituacao, somarDias } from '../formato.js'
import { icone } from '../icones.js'
import { botao } from '../pecas.js'
import { criarCaptura } from '../relatorios/captura-mapa.js'
import { FONTES, comporPaginas, desenharFolha } from '../relatorios/desenho.js'
import { gerarRelatorio } from '../relatorios/gerar.js'
import { LIMITE_DA_NOTA, LIMITE_DO_TITULO, MAPAS, MODELOS, PERIODOS, SECOES, configInicial, filtrosDe, mapaDoModelo, modoDoMapa, montarModelo, periodoDe, secoesDoPedido, usarModelo } from '../relatorios/modelo.js'
import { registrarCache } from '../sessao.js'

const NOME_DO_FORMATO = { pdf: 'PDF', xlsx: 'Excel' }
const SEM_MAPA = 'Seu acesso não inclui o Mapa: a tabela de bairros entra no lugar dele.'
const SEM_LISTA = 'Seu acesso não inclui Ocorrências: o Excel sai sem a planilha com a lista delas.'

// O que a pessoa montou fica para a volta (como no kit) e some na troca de conta. Os contornos não mudam: uma leitura por sessão.
const guardado = registrarCache({ cfg: null, contornos: null, clear() { this.cfg = null; this.contornos = null } })

function opcoes(seletor, itens) {
  seletor.replaceChildren(...itens.map(([v, t]) => { const o = no('option', null, t); o.value = String(v); return o }))
  return seletor
}
function campo(tag, id, atributos = {}) {
  const e = no(tag)
  e.id = id
  for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, v)
  return e
}
function rotulado(texto, controle) {
  const l = no('label', null, texto)
  l.append(controle)
  return l
}

export function montarRelatorios({ raiz, cabecalho, dados, can, recorte, avisar }) {
  const controle = new AbortController()
  const sinal = controle.signal
  const hoje = () => recorte.hoje()
  const podeMapa = can('mapa', 'r')
  const comLista = can('lista', 'r')
  const cfg = guardado.cfg ??= configInicial(recorte.atual(), hoje())
  const consulta = criarConsulta(sinal)
  const logo = document.querySelector('.brand')?.querySelector('img')
  let nomes = new Map() // bairros, pelo id
  let indice = 0
  let revisao = 0
  let ocupado = false
  let lido = null // { chave, resposta }: a última leitura dos números
  let perdeuMapa = false // o servidor respondeu sem os pontos: o acesso ao Mapa caiu com a tela aberta
  let folha = null // { m, composicao, mapa }: o que está à vista

  // ===== moldura =====
  const estudio = no('div')
  estudio.id = 'report-studio'
  const acoes = no('div', 'report-actions')
  const excel = botao('btn', icone('sheet'), 'Excel')
  excel.id = 'make-xlsx'
  const pdf = botao('primary', icone('download'), 'Baixar PDF')
  pdf.id = 'make-pdf'
  if (can('relatorios', 'x')) acoes.append(excel, pdf)
  cabecalho.append(acoes)
  document.body.classList.add('report-mode')

  const editor = no('div', 'report-editor box')
  const topo = no('div', 'row')
  const redefinir = botao('', icone('rotate-ccw'), 'Redefinir')
  redefinir.id = 'r-reset'
  topo.append(no('h2', null, 'Personalizar'), redefinir)
  const qualModelo = opcoes(campo('select', 'r-model'), MODELOS.map((m, i) => [i, m.nome]))
  const titulo = campo('input', 'r-title', { maxlength: LIMITE_DO_TITULO, placeholder: 'Digite um título' })
  const periodo = opcoes(campo('select', 'r-period'), [...PERIODOS.map((d) => [d, `Últimos ${d} dias`]), [0, 'Personalizado']])
  const datas = no('div')
  datas.id = 'r-dates'
  const [de, ate] = ['r-first', 'r-last'].map((id) => campo('input', id, { type: 'date', min: somarDias(hoje(), -LIMITE_DIAS), max: hoje() }))
  datas.append(rotulado('De', de), rotulado('Até', ate))
  const erroDasDatas = campo('small', 'r-err', { role: 'alert' })
  const situacao = opcoes(campo('select', 'r-status', { 'aria-label': 'Situação' }), [['', 'Todas as situações'], ...SITUACOES.map((s) => [s, rotuloSituacao(s)])])
  const escolhas = [
    criarEscolha('bairros', 'Todos os bairros', 'bairros'),
    criarEscolha('categorias', 'Todas as categorias', 'categorias'),
  ]
  const filtros = no('div', 'r-filters')
  filtros.append(...escolhas.map((e) => e.raiz), situacao)
  const conteudo = no('div', 'row r-content')
  const quantas = no('small')
  quantas.id = 'r-count'
  conteudo.append(no('h3', null, 'Conteúdo'), quantas)
  const mapa = opcoes(campo('select', 'r-map', { 'aria-label': 'Tipo de mapa' }), MAPAS)
  const notaDoMapa = no('small', 'r-nota')
  const partes = new Map()
  const linhas = SECOES.flatMap(([chave, desenho, rotulo]) => {
    const l = no('label', 'r-part')
    const marca = campo('input', `r-part-${chave}`, { type: 'checkbox' })
    marca.type = 'checkbox'
    marca.addEventListener('change', () => {
      const ficam = new Set(cfg.secoes)
      ficam[marca.checked ? 'add' : 'delete'](chave)
      cfg.secoes = SECOES.map(([k]) => k).filter((k) => ficam.has(k))
      mudou()
    })
    l.append(icone(desenho), rotulo, marca)
    partes.set(chave, marca)
    return chave === 'map' ? [l, mapa, notaDoMapa] : [l]
  })
  const nota = campo('textarea', 'r-note', { maxlength: LIMITE_DA_NOTA, placeholder: 'Contexto para quem vai ler o relatório…', rows: 3 })
  editor.append(topo, rotulado('Modelo', qualModelo), rotulado('Título do relatório', titulo), rotulado('Período', periodo), datas, erroDasDatas, filtros, conteudo, ...linhas, rotulado('Observação opcional', nota))
  if (can('relatorios', 'x') && !comLista) editor.append(no('small', 'r-nota', SEM_LISTA))

  const obra = no('section', 'report-work')
  const barra = no('div', 'row r-toolbar')
  const previa = no('div', 'r-live')
  const registros = no('span')
  registros.id = 'r-hits'
  previa.append(icone('eye'), 'Prévia ', registros)
  const paginas = no('div', 'r-pages')
  const seta = (id, desenho, rotulo) => { const b = botao('', icone(desenho)); b.id = id; b.setAttribute('aria-label', rotulo); return b }
  const anterior = seta('r-prev', 'chevron-left', 'Página anterior')
  const proxima = seta('r-next', 'chevron-right', 'Próxima página')
  const ampliar = seta('r-expand', 'maximize-2', 'Ampliar prévia')
  const qualPagina = no('span')
  qualPagina.id = 'r-page'
  paginas.append(anterior, qualPagina, proxima, ampliar)
  barra.append(previa, paginas)
  const papel = no('div', 'r-paper')
  papel.id = 'r-paper'
  const recado = campo('div', 'r-msg', { role: 'status' })
  obra.append(barra, papel, recado)
  const leiaute = no('div', 'report-layout')
  leiaute.append(editor, obra)
  estudio.append(leiaute)
  raiz.replaceChildren(estudio)
  const captura = criarCaptura({ raiz: estudio })

  // ===== as listas de vários (bairros e categorias) =====
  function criarEscolha(chave, todos, varios) {
    const d = no('details', 'r-choose')
    const resumo = no('summary')
    const rotulo = no('span')
    rotulo.id = 'lab-' + chave
    resumo.append(rotulo, icone('chevron-down'))
    const limpar = botao('', 'Limpar seleção')
    const caixa = no('div')
    caixa.append(limpar)
    d.append(resumo, caixa)
    let marcas = []
    const nomeDe = (id) => marcas.find(([i]) => i === id)?.[1] ?? 'Bairro selecionado'
    const pintar = () => {
      const ids = cfg[chave]
      rotulo.textContent = ids.length > 1 ? `${ids.length} ${varios}` : ids.length ? nomeDe(ids[0]) : todos
      for (const [id, , marca] of marcas) marca.checked = ids.includes(id)
    }
    limpar.addEventListener('click', () => { cfg[chave] = []; mudou() })
    return {
      raiz: d,
      pintar,
      falhou(aoTentar) {
        const outra = botao('', 'Tentar novamente')
        outra.addEventListener('click', aoTentar)
        caixa.replaceChildren(limpar, no('small', null, 'Não foi possível carregar os bairros.'), outra)
      },
      definir(itens) {
        marcas = itens.map(([id, nome]) => {
          const marca = campo('input', `sel-${chave}-${id}`, { type: 'checkbox' })
          marca.type = 'checkbox'
          marca.addEventListener('change', () => { cfg[chave] = marcas.filter(([, , m]) => m.checked).map(([i]) => i); mudou() })
          return [id, nome, marca]
        })
        caixa.replaceChildren(limpar, ...marcas.map(([, nome, marca]) => { const l = no('label'); l.append(marca, nome); return l }))
        pintar()
      },
    }
  }
  const [escolhaDeBairros, escolhaDeCategorias] = escolhas

  // Os nomes vêm de admin_mapa_bairros, pela área que a pessoa tiver. Sem nenhuma, servem os bairros com ocorrência no último ano.
  let bairros = null
  function carregarBairros() {
    const area = ['lista', 'geral', 'mapa'].find((a) => can(a, 'r'))
    bairros ??= (area
      ? dados.rpc('admin_mapa_bairros', { p_filtros: {}, p_area: area }, { sinal })
      : dados.rpc('admin_relatorio_dados', { p_filtros: { de: somarDias(hoje(), -LIMITE_DIAS), ate: hoje() }, p_secoes: ['districts'] }, { sinal }).then((r) => r.por_bairro))
      .then((lista) => {
        if (sinal.aborted) return
        const comNome = lista.filter((b) => b.bairro_id != null).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
        nomes = new Map(comNome.map((b) => [b.bairro_id, b.nome]))
        escolhaDeBairros.definir(comNome.map((b) => [b.bairro_id, b.nome]))
      })
    bairros.catch(() => { bairros = null; if (!sinal.aborted) escolhaDeBairros.falhou(() => carregarBairros().then(mudou, () => {})) })
    return bairros
  }

  // ===== o editor =====
  const datasErradas = () => !cfg.dias && erroDoPeriodo(cfg.de, cfg.ate, hoje()) != null
  function pintarEditor() {
    if (titulo.value !== cfg.titulo) titulo.value = cfg.titulo
    if (nota.value !== cfg.nota) nota.value = cfg.nota
    qualModelo.value = String(cfg.modelo)
    periodo.value = String(cfg.dias)
    datas.hidden = cfg.dias > 0
    if (cfg.dias) Object.assign(cfg, periodoDe(cfg, hoje()))
    de.value = cfg.de
    ate.value = cfg.ate
    erroDasDatas.textContent = datasErradas() ? 'Confira as datas do período.' : ''
    situacao.value = cfg.situacao ?? ''
    for (const e of escolhas) e.pintar()
    quantas.textContent = `${cfg.secoes.length} de ${SECOES.length}`
    for (const [k, marca] of partes) marca.checked = cfg.secoes.includes(k)
    const temMapa = cfg.secoes.includes('map')
    mapa.hidden = !temMapa || !podeMapa || perdeuMapa
    mapa.value = modoDoMapa(cfg)
    for (const o of mapa.children) o.disabled = o.value === 'resolution' && cfg.situacao != null
    notaDoMapa.textContent = !temMapa ? '' : !podeMapa || perdeuMapa ? SEM_MAPA : cfg.mapa === 'resolution' && cfg.situacao != null ? TAXA_COM_SITUACAO : ''
    notaDoMapa.hidden = !notaDoMapa.textContent
  }
  function mudou() { pintarEditor(); atualizar() }
  const aoMudar = (e, tipo, fn) => e.addEventListener(tipo, () => { fn(); mudou() })
  aoMudar(qualModelo, 'change', () => { usarModelo(cfg, Number(qualModelo.value)); indice = 0 })
  aoMudar(titulo, 'input', () => { cfg.titulo = titulo.value })
  aoMudar(nota, 'input', () => { cfg.nota = nota.value })
  aoMudar(periodo, 'change', () => { cfg.dias = Number(periodo.value) })
  aoMudar(de, 'change', () => { cfg.de = de.value })
  aoMudar(ate, 'change', () => { cfg.ate = ate.value })
  aoMudar(situacao, 'change', () => { cfg.situacao = situacao.value || null })
  aoMudar(mapa, 'change', () => { cfg.mapa = mapa.value })
  redefinir.addEventListener('click', () => { Object.assign(cfg, configInicial({}, hoje())); indice = 0; mudou() })

  // ===== a prévia =====
  const pronta = (sim) => { pdf.disabled = excel.disabled = !sim || ocupado; ampliar.disabled = !sim }
  function dizer(texto, aoTentar) {
    recado.replaceChildren(...(texto ? [texto] : []))
    if (!aoTentar) return
    const b = botao('', 'Tentar novamente')
    b.addEventListener('click', aoTentar)
    recado.append(' ', b)
  }
  function desenhar({ m, composicao, mapa: imagem }, i) {
    const f = desenharFolha(m, composicao, i, { mapa: imagem, logo })
    f.setAttribute('role', 'img')
    f.setAttribute('aria-label', `${m.titulo} · ${m.periodo} · ${contagem(m.total, 'registro', 'registros')} · Página ${i + 1}`)
    return f
  }
  function pintar() {
    const n = folha?.composicao.paginas.length ?? 0
    indice = Math.max(0, Math.min(indice, n - 1))
    qualPagina.textContent = n ? `${indice + 1} de ${n}` : '—'
    anterior.disabled = !indice
    proxima.disabled = indice >= n - 1
    papel.replaceChildren(...(n ? [desenhar(folha, indice)] : []))
  }
  const esvaziar = (texto, aoTentar) => { folha = null; registros.textContent = ''; pintar(); dizer(texto, aoTentar) }
  anterior.addEventListener('click', () => { indice--; pintar() })
  proxima.addEventListener('click', () => { indice++; pintar() })

  let letras = null
  const prepararLetras = () => (letras ??= Promise.all([...FONTES.map((f) => document.fonts.load(f)), logo?.decode?.()].map((p) => Promise.resolve(p).catch(() => {}))))

  async function mapaDe(m, resposta) {
    if (!m.blocos.includes('map')) return null
    const porArea = m.modo === 'districts' || m.modo === 'resolution'
    if (porArea) guardado.contornos ??= await dados.rpc('admin_bairros_contornos', {}, { sinal })
    const desenho = mapaDoModelo({ modo: m.modo, mapa: resposta.mapa, contornos: guardado.contornos })
    return { ...desenho, imagem: await captura.pedir(JSON.stringify([m.modo, resposta.mapa]), desenho) }
  }
  function montar(resposta) {
    const m = montarModelo({ cfg, resposta, nomes, podeMapa })
    if (perdeuMapa !== (podeMapa && m.semMapa)) { perdeuMapa = !perdeuMapa; pintarEditor() }
    return m
  }

  // Cada mudança recomeça daqui. Título e observação só redesenham: os números são os mesmos.
  async function atualizar() {
    const minha = ++revisao
    const vale = () => minha === revisao && !sinal.aborted
    pronta(false)
    if (datasErradas() || !cfg.secoes.length) {
      consulta.cancelar()
      return esvaziar(datasErradas() ? 'Selecione um período válido.' : 'Selecione pelo menos uma seção.')
    }
    const pedido = { p_filtros: filtrosDe(cfg, hoje()), p_secoes: secoesDoPedido(cfg, podeMapa) }
    const chave = JSON.stringify(pedido)
    try {
      if (lido?.chave !== chave) {
        registros.textContent = ''
        dizer('Carregando…')
        const r = await consulta((s) => dados.rpc('admin_relatorio_dados', pedido, { sinal: s }))
        if (r.velha || !vale()) return
        lido = { chave, resposta: r.dados }
      }
      if (cfg.bairros.some((id) => !nomes.has(id))) await carregarBairros()
      await prepararLetras()
    } catch (e) {
      if (vale()) esvaziar(e.message, atualizar)
      return
    }
    if (!vale()) return
    const { resposta } = lido
    if (!resposta.total) return esvaziar('Nenhuma ocorrência encontrada. Tente outros filtros.')
    const m = montar(resposta)
    folha = { m, composicao: comporPaginas(m), mapa: null }
    registros.textContent = contagem(m.total, 'registro', 'registros')
    try {
      const espera = mapaDe(m, resposta)
      if (m.blocos.includes('map')) { pintar(); dizer('Preparando mapa…') }
      folha.mapa = await espera
    } catch {
      if (!vale()) return
      folha.mapa = { falhou: true }
      pintar()
      dizer('Mapa indisponível.', atualizar)
      return
    }
    if (!vale()) return
    dizer('')
    pintar()
    pronta(true)
  }

  // ===== baixar =====
  async function baixar(formato, b) {
    if (ocupado || b.disabled) return
    ocupado = true
    let mudaram = false
    const antes = [...b.childNodes ?? b.children]
    b.textContent = 'Gerando…'
    pronta(true)
    editor.inert = true
    try {
      await gerarRelatorio({
        dados, formato, comLista, sinal, montar,
        filtros: lido.resposta.filtros,
        secoes: secoesDoPedido(cfg, podeMapa),
        async desenhar(m, resposta) {
          const nova = { m, composicao: comporPaginas(m), mapa: await mapaDe(m, resposta).catch(() => { throw new ErroPainel('mapa_indisponivel') }) }
          // A prévia passa a mostrar a mesma leitura do arquivo.
          lido = { ...lido, resposta }
          folha = nova
          registros.textContent = contagem(m.total, 'registro', 'registros')
          pintar()
          return nova.composicao.paginas.map((_, i) => desenhar(nova, i))
        },
      })
      if (!sinal.aborted) avisar(`Relatório gerado em ${NOME_DO_FORMATO[formato]}`)
    } catch (e) {
      if (!sinal.aborted) avisar(e instanceof ErroPainel ? e.message : 'Falha ao gerar arquivo. Tente novamente.')
      mudaram = e.codigo === 'recorte_mudou' || e.codigo === 'relatorio_nao_fecha'
    } finally {
      ocupado = false
      if (!sinal.aborted) {
        b.replaceChildren(...antes)
        editor.inert = false
        pronta(true)
        if (document.activeElement === document.body) b.focus()
        if (mudaram) { lido = null; atualizar() } // a prévia pode ser de antes da mudança
      }
    }
  }
  pdf.addEventListener('click', () => baixar('pdf', pdf))
  excel.addEventListener('click', () => baixar('xlsx', excel))

  // ===== ampliar =====
  ampliar.addEventListener('click', () => {
    const d = no('dialog', 'r-zoom')
    d.setAttribute('aria-label', 'Relatório ampliado')
    const fechar = botao('btn', 'Fechar ', icone('x'))
    const todas = no('div')
    todas.append(...folha.composicao.paginas.map((_, i) => desenhar(folha, i)))
    d.append(fechar, todas)
    fechar.addEventListener('click', abrirCamada(d))
    d.scrollTop = 0
  })

  // Clique fora ou Escape fecha a lista aberta.
  function fecharListas(e) {
    for (const { raiz: d } of escolhas) {
      if (!d.open || (e.type === 'click' ? d.contains(e.target) : e.key !== 'Escape')) continue
      if (e.key === 'Escape' && d.contains(document.activeElement)) d.querySelector('summary').focus()
      d.open = false
    }
  }
  document.addEventListener('click', fecharListas, { signal: sinal })
  document.addEventListener('keydown', fecharListas, { signal: sinal })

  escolhaDeCategorias.definir(CATEGORIAS.map((c) => [c.id, c.rotulo]))
  carregarBairros().catch(() => {})
  mudou()

  return {
    dispose() {
      controle.abort()
      captura.dispose()
      acoes.remove()
      document.body.classList.remove('report-mode')
    },
  }
}
