// Gráfico "Evolução" da Visão geral (kit: dash.js:70-103), em SVG montado nó a nó, e a tabela equivalente.
// As caixas vêm prontas de admin_painel_serie: a mais antiga pode ser parcial, e a tela diz isso.
import { no } from '../dom.js'
import { dataDoDia, diaCurto, diasEntre, numero } from './formato.js'

export const PASSOS = { D: 1, S: 7, M: 30 }
export const SERIES = [
  { chave: 'recebidos', rotulo: 'Recebidos', curto: 'Recebidos', cor: 'var(--line)' },
  { chave: 'resolvidos', rotulo: 'Resolvidos', curto: 'Resolvidos', cor: 'var(--second)' },
  { chave: 'anterior', rotulo: 'Período anterior', curto: 'Anterior', cor: '#93a3ab' },
]

export function alternarSerie(ligadas, k) {
  if (ligadas[k] && ligadas.filter(Boolean).length === 1) return ligadas
  return ligadas.map((v, i) => (i === k ? !v : v))
}
export const temAnterior = (caixas) => caixas.some((c) => c.anterior != null)
// O que aparece: sem período anterior no servidor, a terceira série não existe (não é zero).
export function mostradas(ligadas, caixas) {
  const m = ligadas.map((v, i) => v && (i !== 2 || temAnterior(caixas)))
  return m.some(Boolean) ? m : [true, true, false]
}

const valor = (caixa, k) => caixa[SERIES[k].chave] ?? 0
export const tetoDaEscala = (caixas, mostrar) =>
  Math.ceil(Math.max(1, ...caixas.flatMap((c) => SERIES.map((_, k) => (mostrar[k] ? valor(c, k) : 0)))) / 4) * 4

export function medidas({ largura, altura, n, teto }) {
  const w = largura - 48
  const h = altura - 36
  const ultimo = n - 1
  return {
    w, h,
    x: (i) => 32 + (ultimo ? i / ultimo : 0.5) * w,
    y: (v) => h + 8 - (v * h) / teto,
    indice: (px) => Math.min(ultimo, Math.max(0, Math.round(((px - 32) / w) * ultimo))),
  }
}
export function curva(valores, m) {
  return valores.map((v, i) => {
    if (!i) return `M${m.x(0)} ${m.y(v)}`
    const meio = (m.x(i) + m.x(i - 1)) / 2
    return `C${meio} ${m.y(valores[i - 1])} ${meio} ${m.y(v)} ${m.x(i)} ${m.y(v)}`
  }).join('')
}
export function indicesDosRotulos(n, w) {
  if (n <= 1) return [0]
  const marcas = Math.max(1, Math.min(n - 1, Math.floor(w / 77)))
  return Array.from({ length: marcas + 1 }, (_, k) => Math.round((k * (n - 1)) / marcas))
}

export function rotuloDaCaixa(c, passo) {
  return {
    datas: diaCurto(c.de) + (c.de !== c.ate ? ' – ' + diaCurto(c.ate) : ''),
    parcial: c.parcial ? `Intervalo parcial: ${diasEntre(c.de, c.ate) + 1} de ${passo} dias` : '',
  }
}

export function linhasDaTabela(caixas, mostrar, passo) {
  const ks = SERIES.map((_, k) => k).filter((k) => mostrar[k])
  return {
    cabecalho: ['Período', ...ks.map((k) => SERIES[k].rotulo)],
    linhas: caixas.map((c) => {
      const { parcial } = rotuloDaCaixa(c, passo)
      const datas = dataDoDia(c.de) + (c.de !== c.ate ? ' a ' + dataDoDia(c.ate) : '')
      return [datas + (parcial ? ` (${parcial})` : ''), ...ks.map((k) => numero(valor(c, k)))]
    }),
  }
}

// ===== DOM =====
export const svg = (tag, atributos = {}, texto) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, v)
  if (texto !== undefined) e.textContent = texto
  return e
}

// Desenha em `alvo` (.graph). aoEscolher(caixa): clique num ponto do gráfico. `nota`: a linha sob o gráfico que
// diz, sem depender da dica, que o primeiro intervalo é parcial.
export function desenharGrafico(alvo, { caixas, ligadas, passo, aoEscolher, nota }) {
  const primeira = rotuloDaCaixa(caixas[0], passo)
  nota.textContent = primeira.parcial && `${primeira.datas} · ${primeira.parcial}`
  nota.hidden = !primeira.parcial
  const mostrar = mostradas(ligadas, caixas)
  alvo.onpointermove = alvo.onpointerleave = alvo.onclick = null
  alvo.style.cursor = ''
  if (caixas.length === 1) {
    const [c] = caixas
    const maior = Math.max(1, ...SERIES.map((_, k) => valor(c, k)))
    const lista = no('div', 'single')
    SERIES.forEach((s, k) => {
      if (!mostrar[k]) return
      const b = no('button')
      b.type = 'button'
      b.dataset.bin = '1'
      const trilho = no('div', 'track')
      const barra = no('div')
      barra.style.width = (100 * valor(c, k)) / maior + '%'
      trilho.append(barra)
      b.append(no('span', null, s.rotulo), no('b', null, numero(valor(c, k))), trilho)
      b.addEventListener('click', () => aoEscolher(c))
      lista.append(b)
    })
    alvo.replaceChildren(lista)
    return
  }
  const largura = alvo.clientWidth
  const altura = alvo.clientHeight
  const n = caixas.length
  const teto = tetoDaEscala(caixas, mostrar)
  const m = medidas({ largura, altura, n, teto })
  const s = svg('svg', { class: 'chart', role: 'img', 'aria-label': 'Ocorrências recebidas e, destas, quantas estão resolvidas, por data de registro. Os mesmos números estão em "Ver em tabela".' })
  const degrade = svg('linearGradient', { id: 'fill', x2: '0', y2: '1' })
  degrade.append(svg('stop', { 'stop-color': '#38be89', 'stop-opacity': '.26' }), svg('stop', { offset: '1', 'stop-color': '#38be89', 'stop-opacity': '.01' }))
  const defs = svg('defs')
  defs.append(degrade)
  s.append(defs)
  for (let i = 0; i <= 4; i++) {
    const y = m.y((teto * i) / 4)
    s.append(
      svg('path', { d: `M32 ${y}h${m.w}`, stroke: 'var(--edge)', 'stroke-dasharray': '4 4' }),
      svg('text', { x: 23, y: y + 4, 'text-anchor': 'end' }, numero((teto * i) / 4)),
    )
  }
  for (const i of new Set(indicesDosRotulos(n, m.w))) {
    s.append(svg('text', { x: m.x(i), y: altura - 3, 'text-anchor': i === n - 1 ? 'end' : i === 0 ? 'start' : 'middle' }, diaCurto(caixas[i].de)))
  }
  SERIES.forEach((serie, k) => {
    if (!mostrar[k]) return
    const valores = caixas.map((c) => valor(c, k))
    const d = curva(valores, m)
    if (!k) s.append(svg('path', { fill: 'url(#fill)', d: `${d}V${m.y(0)}H32Z` }))
    s.append(svg('path', { d, fill: 'none', stroke: serie.cor, 'stroke-width': 3, ...(k === 2 ? { 'stroke-dasharray': '5 6' } : {}) }))
    valores.forEach((v, i) => {
      if (i === n - 1 || n <= 12) s.append(svg('circle', { cx: m.x(i), cy: m.y(v), r: 4, stroke: 'var(--card)', 'stroke-width': 2, fill: serie.cor }))
    })
  })
  const guia = svg('path', { id: 'guide', stroke: 'var(--mute)', 'stroke-dasharray': '4 4' })
  s.append(guia)
  const dica = no('div', 'tip')
  dica.hidden = true
  alvo.replaceChildren(s, dica)

  const qual = (e) => m.indice(e.clientX - alvo.getBoundingClientRect().left)
  alvo.onpointermove = (e) => {
    const i = qual(e)
    const c = caixas[i]
    const r = rotuloDaCaixa(c, passo)
    const partes = [document.createTextNode(r.datas)]
    if (r.parcial) partes.push(no('br'), document.createTextNode(r.parcial))
    SERIES.forEach((serie, k) => {
      if (mostrar[k]) partes.push(no('br'), document.createTextNode(serie.curto + ' '), no('b', null, numero(valor(c, k))))
    })
    dica.replaceChildren(...partes)
    dica.hidden = false
    const x = m.x(i)
    dica.style.left = Math.max(0, Math.min(largura - dica.offsetWidth, x + (x > largura / 2 ? -dica.offsetWidth - 10 : 10))) + 'px'
    guia.setAttribute('d', `M${x} 8v${m.h}`)
  }
  alvo.onpointerleave = () => { dica.hidden = true; guia.removeAttribute('d') }
  alvo.style.cursor = 'pointer'
  alvo.onclick = (e) => aoEscolher(caixas[qual(e)])
}

// A mesma série em tabela, para leitor de tela e teclado: o período de cada linha abre as ocorrências dele.
export function tabelaDaSerie({ caixas, ligadas, passo, aoEscolher }) {
  const { cabecalho, linhas } = linhasDaTabela(caixas, mostradas(ligadas, caixas), passo)
  const tabela = no('table')
  const topo = no('tr')
  for (const t of cabecalho) { const th = no('th', null, t); th.scope = 'col'; topo.append(th) }
  const thead = no('thead')
  thead.append(topo)
  const tbody = no('tbody')
  linhas.forEach(([datas, ...valores], i) => {
    const tr = no('tr')
    const td = no('td')
    if (aoEscolher) {
      const b = no('button', null, datas)
      b.type = 'button'
      b.title = 'Abrir ocorrências deste período'
      b.addEventListener('click', () => aoEscolher(caixas[i]))
      td.append(b)
    } else td.textContent = datas
    tr.append(td, ...valores.map((v) => no('td', null, v)))
    tbody.append(tr)
  })
  tabela.append(thead, tbody)
  return tabela
}
