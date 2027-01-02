// Tela B · Central de ocorrências (kit: central, centralTable e filtersCases, dash.js:528-582; captura 07).
// Abas, busca, ordem e páginas são do servidor (admin_ocorrencias_listar). A situação do recorte vira a aba:
// enviada como situacao, ela filtraria também as contagens das outras abas. Sair da tela solta a busca e os
// filtros extras, como no kit; a ordem e o tamanho da página ficam até a troca de conta.
import { no } from '../../dom.js'
import { criarBloco } from '../bloco.js'
import { arte, etiqueta } from '../detalhe.js'
import { abrirDialogo, dialogosAbertos } from '../dialogo.js'
import { EXIBICOES } from '../exportar.js'
import { paraServidor } from '../filtros.js'
import { SEM_BAIRRO, contagem, data, dataDoDia, diaDe, duracao, hora, numero, protocoloTexto, rotuloCategoria } from '../formato.js'
import { icone } from '../icones.js'
import { botao, carregando, estadoDoErro, linhaInfo, paginaCerta } from '../pecas.js'
import { registrarCache } from '../sessao.js'
import { abrirFicha, acompanhar, botaoMarca, dizerFalha } from './ficha.js'

const ABAS = [['todas', 'Todas'], ['aberto', 'Em aberto', 'st0'], ['validacao', 'Em validação', 'st1'], ['resolvido', 'Resolvidas', 'st2'], ['recusado', 'Recusadas', 'st3'], ['expirado', 'Expiradas', 'expirado']]
const COLUNAS = [['categoria', 'Ocorrência'], ['local', 'Localização'], ['registro', 'Registro'], ['duracao', 'Duração'], ['apoios', 'Apoios'], ['situacao', 'Situação']]
const TAMANHOS = [10, 25, 50]
const ESPERAS = [[0, 'Qualquer duração'], [7, '7 dias ou mais'], [15, '15 dias ou mais'], [30, '30 dias ou mais']]
// "Sinalizadas" é da moderação: sem moderação R o servidor não sinaliza nenhuma, e a opção não é oferecida.
const EXIBIR = [['', 'Todas as ocorrências'], ['acompanhadas', 'Somente as que acompanho'], ['sinalizadas', 'Sinalizadas para revisão'], ['com_foto', 'Com foto']]
const DEMORA = 15 * 1440 // minutos: pendente há 15 dias ou mais ganha destaque
const ESPERA_BUSCA = 300
const NAO_CARREGOU = 'A lista não carregou. Tente de novo antes de exportar.'

const PADRAO = { ordem: 'registro', dir: -1, tamanho: 10 }
const preferencias = registrarCache({ ...PADRAO, clear() { Object.assign(this, PADRAO) } })

export const filtrosDaLista = (r, { busca, dias, exibir }) => ({
  ...paraServidor(r), situacao: null, aba: r.situacao ?? 'todas', busca: busca.trim() || null, dias_sem_resolucao: dias, exibir: exibir || null,
})
// O que o servidor lê como protocolo exato (app.admin_lista_filtros): acha a ocorrência de qualquer data.
export const ehProtocolo = (t) => /^(jo[- ]?)?\d{1,18}$/i.test(t.trim())

// O dia do registro da ocorrência achada pelo protocolo, quando ele está fora do período escolhido.
const diaForaDoPeriodo = (r, f) => {
  if (!ehProtocolo(f.busca ?? '') || !r.itens.length) return null
  const dia = diaDe(r.itens[0].registrado_em)
  return dia < f.de || dia > f.ate ? dia : null
}

export function montarLista({ raiz, dados, cliente, can, recorte, rota, mudar, avisar, definirBairros, personalizarFiltros, esquecerParametros, exportarDados, aoDecidir }) {
  const controle = new AbortController()
  const sinal = controle.signal
  const altera = can('lista', 'w')
  const extra = { busca: '', dias: 0, exibir: '' }
  let pagina = 1
  let resposta = null
  let contados = null // os filtros de `resposta`
  let espera
  let falhou = false // a última leitura da lista
  let exportando = false // à espera da leitura da busca, antes do diálogo

  const filtros = () => filtrosDaLista(recorte.atual(), extra)

  // ===== moldura =====
  const caixa = no('section', 'box central')
  const area = no('div')
  area.id = 'case-data'
  area.append(carregando())
  caixa.append(area)
  raiz.replaceChildren(caixa, linhaInfo('Duração até a resolução, a recusa ou a expiração, ou até agora para casos pendentes. Apoios são registros de “Eu também vi”.'))

  // ===== barra de filtros =====
  const campo = no('input')
  campo.id = 'findcase'
  campo.type = 'search'
  campo.maxLength = 100
  campo.placeholder = 'Protocolo, bairro ou descrição'
  campo.setAttribute('aria-label', 'Buscar protocolo, bairro ou descrição')
  const buscar = no('label', 'case-search')
  buscar.append(icone('search'), campo)
  const mais = botao('btn')
  mais.id = 'morecase'
  mais.addEventListener('click', maisFiltros)
  const limparTudo = botao('clear-report', 'Limpar')
  limparTudo.addEventListener('click', limpar)
  const ativos = no('div', 'activeCase')
  const depois = [mais, limparTudo, ativos]
  if (recorte.origem() === 'estatisticas') {
    const volta = no('a', 'btn')
    volta.href = '#estatisticas'
    volta.append(icone('arrow-left'), 'Voltar à análise')
    depois.push(volta)
  }
  const desfazer = personalizarFiltros({ classe: 'in-cases', antes: [buscar], depois })
  // Só os nomes para o seletor; uma falha aqui não impede a lista (a busca por bairro continua).
  dados.rpc('admin_mapa_bairros', { p_filtros: {}, p_area: 'lista' }, { sinal })
    .then((l) => { if (!sinal.aborted) definirBairros(l) }).catch(() => {})

  function pintarExtras() {
    mais.replaceChildren(icone('sliders-horizontal'), 'Mais filtros' + (extra.dias || extra.exibir ? ' •' : ''))
    ativos.textContent = [extra.dias && `Sem resolução há ${extra.dias} dias ou mais`, EXIBICOES[extra.exibir]].filter(Boolean).join(' · ')
    ativos.hidden = !ativos.textContent
  }
  pintarExtras()

  const recomecar = () => { clearTimeout(espera); pagina = 1; return bloco.carregar() }
  campo.addEventListener('input', () => {
    extra.busca = campo.value
    clearTimeout(espera)
    espera = setTimeout(recomecar, ESPERA_BUSCA)
  })
  campo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); recomecar() } })

  function limpar() {
    Object.assign(extra, { busca: '', dias: 0, exibir: '' })
    campo.value = ''
    pintarExtras()
    recorte.limpar()
    mudar({})
  }

  function maisFiltros() {
    const seletor = (rotulo, id, opcoes, valor) => {
      const s = no('select')
      s.id = id
      for (const [v, t] of opcoes) { const o = no('option', null, t); o.value = String(v); s.append(o) }
      s.value = String(valor)
      const l = no('label', null, rotulo)
      l.append(s)
      return [l, s]
    }
    const [l1, dias] = seletor('Tempo sem resolução', 'delay', ESPERAS, extra.dias)
    const [l2, exibir] = seletor('Exibir', 'special', EXIBIR.filter(([v]) => v !== 'sinalizadas' || can('moderacao', 'r')), extra.exibir)
    const form = no('form')
    form.append(l1, l2, no('button', 'primary', 'Aplicar filtros'))
    const { fechar } = abrirDialogo({ titulo: 'Mais filtros', corpo: [form] })
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      extra.dias = Number(dias.value)
      extra.exibir = exibir.value
      fechar()
      pintarExtras()
      // Só o que está pendente tem tempo sem resolução.
      if (extra.dias && !['aberto', 'validacao', null].includes(recorte.atual().situacao)) mudar({ situacao: null })
      else recomecar()
    })
  }

  // ===== tabela =====
  const comFoco = (el, chave) => { el.dataset.foco = chave; return el }
  const acharFoco = (chave) => [...area.querySelectorAll('button')].find((b) => b.dataset.foco === chave)

  function pintar(r) {
    const paginas = Math.max(1, Math.ceil(r.total / preferencias.tamanho))
    // A lista encolheu enquanto a pessoa estava no fim dela.
    if (pagina > paginas) { pagina = paginas; bloco.carregar(); return }
    resposta = r
    const chave = area.contains(document.activeElement) ? document.activeElement.dataset.foco : null
    area.replaceChildren(pintarAbas(r.abas), ...(r.itens.length ? [pintarTabela(r.itens), pintarPe(r, paginas)] : [pintarVazio()]))
    if (!chave) return
    const alvo = chave === 'tamanho' ? area.querySelector('select') : acharFoco(chave)
    const vivo = [alvo, acharFoco('pagina-anterior'), acharFoco('pagina-proxima'), acharFoco('aba-todas')].find((b) => b && !b.disabled)
    vivo?.focus({ preventScroll: true })
  }

  function pintarAbas(abas) {
    const atual = recorte.atual().situacao ?? 'todas'
    const linha = no('div', 'case-tabs')
    for (const [id, rotulo, cor] of ABAS) {
      const b = comFoco(botao('', ...(cor ? [no('i', 'st ' + cor)] : []), rotulo + ' ', no('b', null, numero(abas[id]))), 'aba-' + id)
      b.setAttribute('aria-pressed', String(id === atual))
      b.addEventListener('click', () => mudar({ situacao: id === 'todas' ? null : id }))
      linha.append(b)
    }
    return linha
  }

  function pintarTabela(itens) {
    const topo = no('tr')
    for (const [id, rotulo] of COLUNAS) {
      const { ordem, dir } = preferencias
      const th = no('th')
      th.scope = 'col'
      if (id === ordem) th.setAttribute('aria-sort', dir === 1 ? 'ascending' : 'descending')
      const b = comFoco(botao('', rotulo, icone(id === ordem ? (dir === 1 ? 'arrow-up' : 'arrow-down') : 'arrow-up-down')), 'ordem-' + id)
      b.addEventListener('click', () => {
        preferencias.dir = preferencias.ordem === id ? -preferencias.dir : 1
        preferencias.ordem = id
        recomecar()
      })
      th.append(b)
      topo.append(th)
    }
    const acoes = no('th')
    // Sem o marcador na prévia "Ver como", que não sabe o que a pessoa acompanha: a tabela fica como a de quem só lê.
    const comMarca = altera && itens.every((x) => x.acompanhando != null)
    acoes.colSpan = comMarca ? 2 : 1
    acoes.setAttribute('aria-label', 'Ações')
    topo.append(acoes)
    const thead = no('thead')
    thead.append(topo)
    const tbody = no('tbody')
    tbody.append(...itens.map((x) => pintarLinha(x, comMarca)))
    const t = no('table', 'cases')
    t.append(thead, tbody)
    const rolagem = no('div', 'scroll')
    rolagem.append(t)
    return rolagem
  }

  function pintarLinha(x, comMarca) {
    const jo = protocoloTexto(x.protocolo)
    const tr = no('tr')
    tr.dataset.record = jo
    const abrir = (e) => { e.stopPropagation?.(); abrirUma(x) }
    tr.addEventListener('click', abrir)

    const pequeno = no('small', null, jo)
    if (x.tem_foto) pequeno.append(comRotulo('camera', 'Com foto'))
    if (x.sinalizada) pequeno.append(comRotulo('flag', 'Revisão manual' + (x.motivo_sinal ? ' · ' + x.motivo_sinal : '')))
    const nome = no('span', null, rotuloCategoria(x.categoria))
    nome.append(pequeno)
    const principal = comFoco(botao('opencase', arte(x.categoria), nome), 'abrir-' + x.problema_id)
    principal.addEventListener('click', abrir)
    const registro = no('span', null, data(x.registrado_em))
    registro.append(no('small', null, hora(x.registrado_em)))
    const apoios = no('span', 'supports')
    apoios.append(icone('users'), numero(x.apoios))
    const seta = comFoco(botao('', icone('chevron-right')), 'seta-' + x.problema_id)
    seta.setAttribute('aria-label', 'Abrir ' + jo)
    seta.addEventListener('click', abrir)

    const pendente = x.situacao === 'aberto' || x.situacao === 'validacao'
    const celulas = [
      [principal], [no('b', null, x.bairro ?? SEM_BAIRRO)], [registro],
      [duracao(x.duracao_min, x.situacao), pendente && x.duracao_min >= DEMORA ? 'old' : null],
      [apoios], [etiqueta(x.situacao)],
      ...(comMarca ? [[comFoco(botaoMarca(x.protocolo, x.acompanhando, (b) => marcar(x, b)), 'marca-' + x.problema_id)]] : []),
      [seta],
    ]
    for (const [conteudo, classe] of celulas) {
      const td = no('td', classe)
      td.append(conteudo)
      tr.append(td)
    }
    return tr
  }
  function comRotulo(nomeDoIcone, texto) {
    const s = no('span')
    s.title = texto
    s.setAttribute('role', 'img')
    s.setAttribute('aria-label', texto)
    s.append(icone(nomeDoIcone))
    return s
  }

  function pintarPe(r, paginas) {
    const { tamanho } = preferencias
    const inicio = (pagina - 1) * tamanho
    const linhas = no('select', 'compact')
    linhas.id = 'case-size'
    linhas.dataset.foco = 'tamanho'
    linhas.setAttribute('aria-label', 'Linhas por página')
    for (const v of TAMANHOS) { const o = no('option', null, v + ' por página'); o.value = String(v); linhas.append(o) }
    linhas.value = String(tamanho)
    linhas.addEventListener('change', () => { preferencias.tamanho = Number(linhas.value); recomecar() })
    const passo = (n, rotulo, chave, desenho) => {
      const b = comFoco(botao('', icone(desenho)), chave)
      b.setAttribute('aria-label', rotulo)
      b.disabled = pagina + n < 1 || pagina + n > paginas
      b.addEventListener('click', () => { pagina = paginaCerta(pagina + n, paginas); bloco.carregar(); caixa.scrollIntoView({ block: 'start' }) })
      return b
    }
    const ferramentas = no('div', 'tools')
    ferramentas.append(linhas, passo(-1, 'Anterior', 'pagina-anterior', 'chevron-left'), `${numero(pagina)} / ${numero(paginas)}`, passo(1, 'Próxima', 'pagina-proxima', 'chevron-right'))
    const pe = no('div', 'row footcase')
    const fora = diaForaDoPeriodo(r, contados)
    pe.append(no('span', null, `${numero(inicio + 1)}–${numero(Math.min(r.total, inicio + tamanho))} de ${contagem(r.total, 'ocorrência', 'ocorrências')}${fora ? ` · registrada em ${dataDoDia(fora)}, fora do período escolhido` : ''}`), ferramentas)
    return pe
  }

  function pintarVazio() {
    const r = recorte.atual()
    const limparAqui = botao('', 'Limpar filtros')
    limparAqui.addEventListener('click', limpar)
    if (!ehProtocolo(extra.busca)) {
      const v = no('div', 'empty', 'Nenhuma ocorrência encontrada. ')
      v.append(limparAqui)
      return v
    }
    const v = no('div', 'empty protocolo')
    const jo = protocoloTexto(extra.busca.replace(/\D/g, '').replace(/^0+(?=\d)/, ''))
    const outros = r.bairro != null || r.categoria != null || r.situacao != null || extra.dias || extra.exibir
    v.append(
      no('p', null, `Nenhuma ocorrência com o protocolo ${jo}${outros ? ' e os outros filtros escolhidos' : ''}.`),
      no('p', null, `A busca por protocolo olha todas as datas${outros ? ', mas os outros filtros continuam valendo' : ''}.`),
      limparAqui,
    )
    return v
  }

  const listar = (f, p, tamanho, s) => dados.rpc('admin_ocorrencias_listar', {
    p_filtros: f, p_ordem: preferencias.ordem, p_dir: preferencias.dir, p_pagina: p, p_tamanho: tamanho,
  }, { sinal: s })
  const bloco = criarBloco({
    alvos: [caixa],
    sinal,
    pedir: async (s) => {
      const f = filtros()
      falhou = false
      return { r: await listar(f, pagina, preferencias.tamanho, s), f }
    },
    pintar({ r, f }) { contados = f; pintar(r) },
    aoFalhar: (e, tentar) => { falhou = true; resposta = null; area.replaceChildren(estadoDoErro(e, tentar)) },
  })

  // ===== acompanhar e ficha =====
  // true: com "Somente as que acompanho", marcar muda quem está na lista.
  function aoMarcar(id, ligado) {
    const x = resposta?.itens.find((i) => i.problema_id === id)
    if (x) x.acompanhando = ligado
    if (sinal.aborted) return false
    if (extra.exibir === 'acompanhadas') { bloco.carregar(); return true }
    // Com outra página a caminho, as linhas à vista são as velhas, e a resposta pode ter saído antes da mudança.
    if (caixa.getAttribute('aria-busy') === 'true') bloco.carregar()
    else if (x) pintar(resposta)
    return false
  }
  async function marcar(x, b) {
    b.setAttribute('aria-busy', 'true')
    try {
      aoMarcar(x.problema_id, await acompanhar(dados, x.problema_id, !x.acompanhando))
    } catch (e) {
      if (sinal.aborted || e.codigo === 'abortado') return
      b.removeAttribute('aria-busy')
      dizerFalha(x.problema_id, { minha: e.message, outra: `O acompanhamento de ${protocoloTexto(x.protocolo)} não mudou. ${e.message}`, fora: e.message }, avisar)
    }
  }

  // Fora do filtro (uma possível duplicata, por exemplo), como no kit: Próxima é quem está agora no último lugar
  // em que a pessoa esteve, e Anterior, quem vem antes.
  async function aoRedor(lugarAntigo, s) {
    const ler = (n) => listar(filtros(), Math.ceil(n / TAMANHOS[0]), TAMANHOS[0], s)
    const em = (r, n) => { const i = r.itens[(n - 1) % TAMANHOS[0]]; return i ? { id: i.problema_id, protocolo: i.protocolo } : null }
    let n = lugarAntigo
    let r = await ler(n)
    if (n > r.total + 1) { n = r.total + 1; r = await ler(n) }
    const antes = n === 1 ? null : em((n - 1) % TAMANHOS[0] ? r : await ler(n - 1), n - 1)
    return { anterior: antes, proxima: n > r.total ? null : em(r, n) }
  }

  function abrirUma(x, aoSairDaPrimeira) {
    let ultimoLugar = 1
    abrirFicha({ id: x.problema_id, protocolo: x.protocolo }, {
      modo: 'lista', dados, cliente, can, avisar, aoSairDaPrimeira, aoDecidir,
      foco: (item) => acharFoco('abrir-' + item.id),
      reserva: () => acharFoco('aba-' + (recorte.atual().situacao ?? 'todas')) ?? campo,
      sequencia: {
        async lugar(item, s) {
          const v = await dados.rpc('admin_ocorrencia_vizinhas', { p_filtros: filtros(), p_ordem: preferencias.ordem, p_dir: preferencias.dir, p_problema: item.id }, { sinal: s })
          if (v.fora_do_filtro) return { ...await aoRedor(ultimoLugar, s), fora: true, rotulo: 'Fora do filtro' }
          ultimoLugar = v.posicao
          return {
            anterior: v.anterior ? { id: v.anterior } : null, proxima: v.proxima ? { id: v.proxima } : null, posicao: v.posicao,
            fora: false, rotulo: `${numero(v.posicao)} de ${numero(v.total)}`,
          }
        },
        // A lista por baixo acompanha a página da ficha aberta.
        aoMostrar(_item, l) {
          const p = l.posicao ? Math.ceil(l.posicao / preferencias.tamanho) : pagina
          if (p !== pagina && !sinal.aborted) { pagina = p; bloco.carregar() }
        },
        aoMarcar,
      },
    })
  }

  // #lista?protocolo=N (o detalhe da Visão geral e do Mapa): a ficha só abre pelo id, que sai da própria lista.
  async function abrirDoEndereco(n) {
    const jo = protocoloTexto(n)
    let r
    try {
      r = await dados.rpc('admin_ocorrencias_listar', {
        p_filtros: { ...filtros(), aba: 'todas', busca: jo }, p_ordem: 'registro', p_dir: -1, p_pagina: 1, p_tamanho: 10,
      }, { sinal })
    } catch (e) {
      if (!sinal.aborted && e.codigo !== 'abortado') avisar(e.message)
      return
    }
    if (sinal.aborted || dialogosAbertos() || extra.busca) return
    const x = r.itens.find((i) => i.protocolo === n)
    if (x) return abrirUma(x, () => { if (!sinal.aborted) esquecerParametros() })
    esquecerParametros()
    extra.busca = campo.value = jo
    recomecar()
  }

  bloco.carregar()
  if (/^\d{1,15}$/.test(rota.params?.protocolo ?? '')) abrirDoEndereco(Number(rota.params.protocolo))

  return {
    aoMudarRecorte: recomecar,
    aoDecidir: () => bloco.carregar(),
    // O total só vale para os filtros com que foi contado (a busca pode ter acabado de mudar).
    async exportar() {
      const lida = () => (resposta && JSON.stringify(filtros()) === JSON.stringify(contados) ? resposta : null)
      // A busca por protocolo pode achar uma ocorrência de fora do período: só a resposta diz de que dia.
      if (!ehProtocolo(extra.busca)) return exportarDados({ filtros: filtros(), total: lida()?.total ?? null, dia: null })
      if (exportando) return
      exportando = true
      try {
        if (!lida()) await recomecar()
        if (sinal.aborted) return
        const r = lida()
        if (!r) return avisar(falhou ? NAO_CARREGOU : 'Espere a lista carregar para exportar.')
        const f = contados
        // Na aba de outra situação a ocorrência não vem, mas o servidor usa o dia dela do mesmo jeito.
        const dela = r.itens.length || !r.abas.todas ? r : await listar({ ...f, aba: 'todas' }, 1, TAMANHOS[0], sinal)
        if (sinal.aborted) return
        if (lida() !== r) return avisar('Espere a lista carregar para exportar.')
        exportarDados({ filtros: f, total: r.total, dia: diaForaDoPeriodo(dela, f) })
      } catch (e) {
        if (!sinal.aborted && e.codigo !== 'abortado') avisar(NAO_CARREGOU)
      } finally { exportando = false }
    },
    dispose() { clearTimeout(espera); controle.abort(); desfazer() },
  }
}
