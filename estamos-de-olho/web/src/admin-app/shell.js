// Shell do painel (kit: index.html e dash.js:414-489): menu em dois grupos filtrado por can, tema,
// bloco da pessoa vindo de admin_sessao, título por tela, período e barra de filtros. O recorte (filtros.js)
// e o tema ficam só em memória.
import { no } from '../dom.js'
import { CATEGORIAS } from '../categorias.js'
import { icone } from './icones.js'
import { MENU, tituloDe } from './rotas.js'
import { NOMES_PERFIS } from './permissoes.js'
import { abrirDialogo } from './dialogo.js'
import { ATALHOS, LIMITE_DIAS, SITUACOES, diasDoPeriodo, erroDoPeriodo, rotuloPeriodo } from './filtros.js'
import { contagem, dataDoDia, diaDe, iniciais, numero, rotuloSituacao, somarDias } from './formato.js'

const $ = (s, raiz = document) => raiz.querySelector(s)

// <span data-icone="nome"> vira o svg do Lucide (dentro de um nó ou de um fragmento de <template>).
export function trocarIcones(raiz) {
  for (const s of raiz.querySelectorAll('[data-icone]')) s.replaceWith(icone(s.dataset.icone))
  return raiz
}

// Cópia do <template id> de admin.html, com os ícones já trocados.
export function modelo(id) {
  const t = document.getElementById(id)
  if (!t) throw new Error(`template ausente: ${id}`)
  return trocarIcones(t.content.cloneNode(true))
}

// Letra do data-filter do kit para a chave do recorte.
const CAMPOS = { b: 'bairro', c: 'categoria', s: 'situacao' }

// Escolhe `v` no <select>. Um valor fora do catálogo (o bairro do endereço antes de a lista chegar, ou uma
// situação que só a lista de ocorrências mostra) ganha uma opção que existe só enquanto está escolhida.
export function escolherOpcao(s, v, rotulo) {
  const valor = v == null ? '' : String(v)
  for (const o of [...s.options]) if (o.dataset.avulsa && o.value !== valor) o.remove()
  if (![...s.options].some((o) => o.value === valor)) {
    const o = no('option', null, rotulo)
    o.value = valor
    o.dataset.avulsa = '1'
    s.append(o)
  }
  s.value = valor
}

// As pendências da Moderação no item do menu (kit: nav em). O nome lido leva o número: o menu recolhido não o mostra.
export function contagemNoItem(a, rotulo, n) {
  a.querySelector('em')?.remove()
  if (n) a.append(no('em', null, numero(n)))
  a.setAttribute('aria-label', n ? `${rotulo}, ${contagem(n, 'pendência', 'pendências')}` : rotulo)
}

// recorte: criarRecorte() de filtros.js. aoMudarRecorte: a pessoa trocou período ou filtro. aoMudarTema: as
// telas com mapa trocam a cartografia.
export function iniciarShell({ recorte, aoMudarRecorte = () => {}, aoMudarTema = () => {} }) {
  trocarIcones(document.body)
  const nav = $('aside nav')
  const tema = $('#theme')
  const pessoa = $('.person')
  const sair = $('#sair')
  const h1 = $('main header h1')
  const ferramentas = $('main header .tools')
  const botaoData = $('#date')
  const botaoExportar = $('#export')
  const filtros = $('#filters')
  const toast = $('#toast')
  let bairros = []
  let propria = null // a barra da tela aberta (personalizarFiltros)
  let relogio
  let pendencias = null

  function avisar(texto) {
    toast.textContent = texto
    clearTimeout(relogio)
    relogio = setTimeout(() => { toast.textContent = '' }, 3100)
  }

  function pintarTema() {
    const escuro = document.body.classList.contains('dark')
    tema.replaceChildren(icone(escuro ? 'sun' : 'moon'), no('span', null, escuro ? 'Modo claro' : 'Modo escuro'))
  }
  // Sem guardar (decisão de fidelidade ao kit, dash.js:488-489).
  tema.addEventListener('click', () => { document.body.classList.toggle('dark'); pintarTema(); aoMudarTema() })
  pintarTema()

  function pintarMenu(can, atual) {
    const itens = []
    let grupo = null
    for (const m of MENU) {
      if (!can(m.tela, 'r')) continue
      if (m.grupo !== grupo) { grupo = m.grupo; itens.push(no('small', null, grupo)) }
      const a = no('a')
      a.href = '#' + m.tela
      a.setAttribute('aria-label', m.rotulo)
      a.title = m.rotulo
      if (m.tela === atual) { a.className = 'active'; a.setAttribute('aria-current', 'page') }
      a.append(icone(m.icone), no('span', null, m.rotulo))
      if (m.tela === 'moderacao') contagemNoItem(a, m.rotulo, pendencias)
      itens.push(a)
    }
    nav.replaceChildren(...itens)
  }

  function pintarPessoa(membro) {
    pessoa.hidden = !membro
    if (!membro) return
    $('b', pessoa).textContent = iniciais(membro.nome).slice(0, 1) || '·'
    $('.person-nome', pessoa).textContent = membro.nome
    $('small', pessoa).textContent = membro.proprietario ? 'Proprietário' : NOMES_PERFIS[membro.perfil] ?? 'Administrador'
  }

  function pintarData() {
    botaoData.replaceChildren(icone('calendar-days'), document.createTextNode(rotuloPeriodo(recorte.atual(), recorte.hoje())), icone('chevron-down'))
  }

  // Diálogo do período (dash.js:49-53): 7/30/90 e datas de hoje−364 até hoje.
  function escolherPeriodo() {
    const hoje = recorte.hoje()
    const atual = recorte.atual()
    const corpo = modelo('tpl-periodo')
    const de = $('#from', corpo)
    const ate = $('#to', corpo)
    for (const i of [de, ate]) { i.min = somarDias(hoje, -LIMITE_DIAS); i.max = hoje }
    de.value = atual.de
    ate.value = atual.ate
    for (const b of corpo.querySelectorAll('[data-span]')) {
      const n = Number(b.dataset.span)
      if (ATALHOS.includes(n) && atual.ate === hoje && diasDoPeriodo(atual) === n) b.className = 'sel'
      b.addEventListener('click', () => { de.value = somarDias(hoje, -(n - 1)); ate.value = hoje })
    }
    const form = $('form', corpo)
    const aviso = $('p', form)
    const { fechar } = abrirDialogo({ titulo: 'Período de análise', corpo: [...corpo.childNodes] })
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      const erro = erroDoPeriodo(de.value, ate.value, hoje)
      if (erro) { aviso.setAttribute('role', 'alert'); aviso.textContent = erro; return }
      recorte.mudarPeriodo(de.value, ate.value)
      fechar()
      pintarRecorte()
      aoMudarRecorte()
    })
  }
  // As Estatísticas têm o diálogo delas, que escolhe também a referência (aoEscolherPeriodo da barra).
  botaoData.addEventListener('click', () => (propria?.aoEscolherPeriodo ?? escolherPeriodo)())

  const opcao = (v, t) => { const o = no('option', null, t); o.value = v; return o }

  function pintarRecorte() {
    const r = recorte.atual()
    pintarData()
    for (const s of filtros.querySelectorAll('[data-filter]')) {
      const v = r[CAMPOS[s.dataset.filter]]
      escolherOpcao(s, v, s.dataset.filter === 'b' ? 'Bairro selecionado' : rotuloSituacao(v))
      s.parentElement.className = 'filter' + (v == null ? '' : ' on')
    }
    $('#reset', filtros).hidden = Boolean(propria) || recorte.padrao()
    $('.count', filtros).hidden = Boolean(propria)
    $('[data-filter=s]', filtros).parentElement.hidden = Boolean(propria)
    for (const k of ['b', 'c']) $(`[data-filter=${k}]`, filtros).parentElement.hidden = Boolean(propria?.semRecorte)
    $('.count', filtros).textContent = `${dataDoDia(r.de)} — ${dataDoDia(r.ate)}`
  }

  function pintarBairros() {
    const s = $('[data-filter=b]', filtros)
    s.replaceChildren(s.options[0], ...bairros.map((b) => opcao(String(b.bairro_id), b.nome)))
    pintarRecorte()
  }

  // Barra de filtros (dash.js:437). Categorias e situações vêm do catálogo do app cidadão; os bairros, da
  // resposta de admin_mapa_bairros da tela aberta.
  function montarFiltros() {
    filtros.replaceChildren(modelo('tpl-filtros'))
    const itens = { c: CATEGORIAS.map((c) => [c.id, c.rotulo]), s: SITUACOES.map((s) => [s, rotuloSituacao(s)]) }
    for (const s of filtros.querySelectorAll('[data-filter]')) {
      s.append(...(itens[s.dataset.filter] ?? []).map(([v, t]) => opcao(v, t)))
      s.addEventListener('change', () => {
        const v = s.value === '' ? null : s.dataset.filter === 'b' ? Number(s.value) : s.value
        recorte.mudar({ [CAMPOS[s.dataset.filter]]: v })
        pintarRecorte()
        aoMudarRecorte()
      })
    }
    $('#reset', filtros).addEventListener('click', () => { recorte.limpar(); pintarRecorte(); aoMudarRecorte() })
    pintarRecorte()
  }
  montarFiltros()

  return {
    avisar,
    pintarRecorte,
    pintarPendencias(n) {
      pendencias = n
      const a = $('a[href="#moderacao"]', nav)
      if (a) contagemNoItem(a, a.title, n)
    },
    // Lista de admin_mapa_bairros, em ordem alfabética no filtro.
    definirBairros(lista) {
      bairros = lista.filter((b) => b.bairro_id != null).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
      pintarBairros()
    },
    // A lista troca a barra (dash.js: filtersCases): busca antes; "Mais filtros", "Limpar" e o resto depois.
    // Situação, "Limpar" comum e período por extenso saem. semRecorte (Penalidades): saem também bairro, categoria e
    // o período, que não valem na tela. Devolve como desfazer.
    personalizarFiltros(barra) {
      propria = barra
      filtros.prepend(...barra.antes)
      filtros.append(...barra.depois)
      document.body.classList.add(barra.classe)
      if (barra.semRecorte) botaoData.hidden = true
      pintarRecorte()
      return () => {
        if (propria !== barra) return
        propria = null
        for (const el of [...barra.antes, ...barra.depois]) el.remove()
        document.body.classList.remove(barra.classe)
        if (barra.semRecorte) botaoData.hidden = false
        pintarRecorte()
      }
    },
    // A faixa da prévia "Ver como" (kit: .tm-preview, antes do cabeçalho). nome nulo: sai.
    pintarPrevia(nome, aoSair) {
      $('.tm-preview')?.remove()
      if (nome == null) return
      const faixa = no('div', 'tm-preview')
      const sairDela = no('button', null, 'Sair da prévia ×')
      sairDela.type = 'button'
      sairDela.addEventListener('click', aoSair)
      faixa.append(no('strong', null, 'Prévia de ' + nome), no('span', null, 'Alterações não serão salvas'), sairDela)
      $('main').prepend(faixa)
      sairDela.focus({ preventScroll: true })
    },
    nomeDoBairro: (id) => bairros.find((b) => b.bairro_id === id)?.nome ?? null,
    // Modo taxa do mapa (dash.js:160-162): a situação não se aplica.
    travarSituacao(travada) {
      const s = $('[data-filter=s]', filtros)
      s.disabled = travada
      s.title = travada ? 'A taxa considera todas as situações.' : ''
    },
    // Hoje no fuso de São Paulo, pela hora do servidor (admin_sessao.agora).
    definirHoje(agora) {
      recorte.definirHoje(diaDe(agora ?? Date.now()))
      pintarRecorte()
    },
    // Uma tela: título, menu, ferramentas e filtros. `area` = tela das áreas (com período e filtros).
    pintar({ tela, historico = false, can, membro, area = false, exporta = false }) {
      const titulo = tituloDe(tela, historico)
      document.title = titulo + ' · Juntos de Olho'
      h1.textContent = titulo
      pintarMenu(can, tela)
      pintarPessoa(membro)
      sair.hidden = !membro
      document.body.classList.toggle('team-mode', tela === 'administradores')
      botaoData.hidden = !area
      botaoExportar.hidden = !exporta
      filtros.hidden = !area
      $('[data-filter=s]', filtros).disabled = false
      if (area) pintarRecorte()
    },
    // Sem sessão pronta (visitante, cidadão, segunda etapa, erro): nada do painel na tela.
    vazio({ titulo = 'Administração', membro = null, comSair = false } = {}) {
      document.title = titulo + ' · Juntos de Olho'
      h1.textContent = titulo
      nav.replaceChildren()
      pendencias = null
      pintarPessoa(membro)
      sair.hidden = !comSair
      botaoData.hidden = true
      botaoExportar.hidden = true
      filtros.hidden = true
      bairros = []
      pintarBairros()
      document.body.classList.remove('team-mode')
    },
    cabecalho: () => ferramentas.parentElement,
    aoExportar(fn) { botaoExportar.addEventListener('click', fn) },
    aoSair(fn) { sair.addEventListener('click', fn) },
  }
}
