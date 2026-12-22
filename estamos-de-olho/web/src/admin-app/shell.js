// Shell do painel (kit: index.html e dash.js:414-489): menu em dois grupos filtrado por can, tema,
// bloco da pessoa vindo de admin_sessao, título por tela, período e barra de filtros. O estado do
// período, dos filtros e do tema fica só em memória.
import { no } from '../dom.js'
import { CATEGORIAS } from '../categorias.js'
import { ESTADOS } from '../v5/pinos.js'
import { icone } from './icones.js'
import { MENU, tituloDe } from './rotas.js'
import { NOMES_PERFIS } from './permissoes.js'
import { abrirDialogo } from './dialogo.js'
import { dataDoDia, diaCurto, diaDe, diasEntre, iniciais, somarDias } from './formato.js'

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

// Situações na ordem do kit (dash.js:15), com os rótulos do app cidadão (v5/pinos.js).
const SITUACOES = ['aberto', 'pendente', 'resolvido']
const PADRAO = 30

export function iniciarShell({ aoMudarRecorte = () => {} } = {}) {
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
  let hoje = diaDe(Date.now())
  let periodo = { de: somarDias(hoje, -(PADRAO - 1)), ate: hoje }
  let filtro = { b: '', c: '', s: '' }
  let relogio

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
  tema.addEventListener('click', () => { document.body.classList.toggle('dark'); pintarTema() })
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

  function rotuloPeriodo() {
    const n = diasEntre(periodo.de, periodo.ate) + 1
    if (periodo.ate === hoje && [7, 30, 90].includes(n)) return `Últimos ${n} dias`
    return `${diaCurto(periodo.de)} – ${diaCurto(periodo.ate)}`
  }

  function pintarData() {
    botaoData.replaceChildren(icone('calendar-days'), document.createTextNode(rotuloPeriodo()), icone('chevron-down'))
  }

  // Diálogo do período (dash.js:49-53): 7/30/90 e datas de hoje−364 até hoje.
  function escolherPeriodo() {
    const corpo = modelo('tpl-periodo')
    const de = $('#from', corpo)
    const ate = $('#to', corpo)
    for (const i of [de, ate]) { i.min = somarDias(hoje, -364); i.max = hoje }
    de.value = periodo.de
    ate.value = periodo.ate
    const n = diasEntre(periodo.de, periodo.ate) + 1
    for (const b of corpo.querySelectorAll('[data-span]')) {
      if (periodo.ate === hoje && Number(b.dataset.span) === n) b.className = 'sel'
      b.addEventListener('click', () => { de.value = somarDias(hoje, -(Number(b.dataset.span) - 1)); ate.value = hoje })
    }
    const form = $('form', corpo)
    const aviso = $('p', form)
    const { fechar } = abrirDialogo({ titulo: 'Período de análise', corpo: [...corpo.childNodes] })
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      if (!de.value || !ate.value || de.value > ate.value) { aviso.textContent = 'A data inicial deve ser anterior ou igual à final.'; return }
      periodo = { de: de.value, ate: ate.value }
      fechar()
      pintarData()
      pintarFiltros()
      aoMudarRecorte(recorte())
    })
  }
  botaoData.addEventListener('click', escolherPeriodo)

  const padrao = () => !filtro.b && !filtro.c && !filtro.s && periodo.ate === hoje && diasEntre(periodo.de, periodo.ate) === PADRAO - 1

  function pintarFiltros() {
    for (const s of filtros.querySelectorAll('[data-filter]')) {
      s.value = filtro[s.dataset.filter]
      s.parentElement.className = 'filter' + (filtro[s.dataset.filter] ? ' on' : '')
    }
    $('#reset', filtros).hidden = padrao()
    $('.count', filtros).textContent = `${dataDoDia(periodo.de)} — ${dataDoDia(periodo.ate)}`
  }

  // Barra de filtros (dash.js:437). Os bairros chegam com os contornos (D4); categorias e situações vêm do
  // catálogo do app cidadão.
  function montarFiltros() {
    filtros.replaceChildren(modelo('tpl-filtros'))
    const opcoes = { c: CATEGORIAS.map((c) => [c.id, c.rotulo]), s: SITUACOES.map((s) => [s, ESTADOS[s]]) }
    for (const s of filtros.querySelectorAll('[data-filter]')) {
      for (const [v, t] of opcoes[s.dataset.filter] ?? []) {
        const o = no('option', null, t)
        o.value = v
        s.append(o)
      }
      s.addEventListener('change', () => { filtro = { ...filtro, [s.dataset.filter]: s.value }; pintarFiltros(); aoMudarRecorte(recorte()) })
    }
    $('#reset', filtros).addEventListener('click', () => {
      filtro = { b: '', c: '', s: '' }
      periodo = { de: somarDias(hoje, -(PADRAO - 1)), ate: hoje }
      pintarData(); pintarFiltros(); aoMudarRecorte(recorte())
    })
    pintarFiltros()
  }
  montarFiltros()

  const recorte = () => ({ ...periodo, ...filtro })

  return {
    avisar,
    recorte,
    // Hoje no fuso de São Paulo, pela hora do servidor (admin_sessao.agora).
    definirHoje(agora) {
      const novo = diaDe(agora ?? Date.now())
      if (novo !== hoje) {
        const n = diasEntre(periodo.de, periodo.ate)
        hoje = novo
        periodo = { de: somarDias(hoje, -n), ate: hoje }
      }
      pintarData(); pintarFiltros()
    },
    // Uma tela: título, menu, ferramentas e filtros. `area` = tela das áreas (com período e filtros).
    pintar({ tela, historico = false, can, membro, area = false }) {
      const titulo = tituloDe(tela, historico)
      document.title = titulo + ' · Juntos de Olho'
      h1.textContent = titulo
      pintarMenu(can, tela)
      pintarPessoa(membro)
      sair.hidden = !membro
      document.body.classList.toggle('team-mode', tela === 'administradores')
      botaoData.hidden = !area
      botaoExportar.hidden = true // exportações: lote 10
      filtros.hidden = !area
      if (area) { pintarData(); pintarFiltros() }
    },
    // Sem sessão pronta (visitante, cidadão, segunda etapa, erro): nada do painel na tela.
    vazio({ titulo = 'Administração', membro = null, comSair = false } = {}) {
      document.title = titulo + ' · Juntos de Olho'
      h1.textContent = titulo
      nav.replaceChildren()
      pintarPessoa(membro)
      sair.hidden = !comSair
      botaoData.hidden = true
      botaoExportar.hidden = true
      filtros.hidden = true
      document.body.classList.remove('team-mode')
    },
    cabecalho: () => ferramentas.parentElement,
    aoSair(fn) { sair.addEventListener('click', fn) },
  }
}
