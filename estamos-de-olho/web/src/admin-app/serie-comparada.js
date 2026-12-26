// O gráfico das Estatísticas (kit: chart, inteligencia.js): um indicador no período e, tracejado, na referência. Uma régua
// invisível por cima dele leva o cursor com o mouse e com o teclado; a linha embaixo diz os valores do intervalo escolhido.
// O primeiro intervalo, quando é menor que os outros, é dito numa linha sempre à vista (como na Visão geral): sem ela, a curva
// parece começar baixa. Intervalo sem valor (taxa sem ocorrência, tempo sem conserto) é um buraco na linha, não um zero.
import { no } from '../dom.js'
import { textoDoValor } from './comparacao.js'
import { diaCurto, numero } from './formato.js'
import { rotuloDaCaixa, svg } from './graficos.js'
import { botao, vazio } from './pecas.js'

const ESQUERDA = 43
const ALTURA = 202
export const curtas = (de, ate) => diaCurto(de) + (de === ate ? '' : ' – ' + diaCurto(ate))

// alvo: #series-area; detalhes: #bin-details; nota: a linha do intervalo parcial. aoAbrir(caixa) ou nulo: quem não vê a lista não abre nada.
export function desenharSerie(alvo, detalhes, { caixas, chave, passo, aoAbrir, nota }) {
  const taxa = chave === 'taxa'
  const n = caixas.length
  const valores = caixas.flatMap((c) => [c.atual[chave], c.anterior?.[chave]]).filter((v) => v != null)
  const primeira = rotuloDaCaixa(caixas[0], passo)
  nota.hidden = !primeira.parcial || !valores.length
  nota.textContent = nota.hidden ? '' : `${primeira.datas} · ${primeira.parcial}`
  if (!valores.length) {
    alvo.replaceChildren(vazio('Sem dados para este indicador.'))
    detalhes.replaceChildren()
    return
  }
  const largura = Math.max(270, alvo.clientWidth || 0)
  const w = largura - ESQUERDA - 15
  const h = ALTURA - 38
  const teto = taxa ? 100 : Math.max(4, Math.ceil(Math.max(...valores) / 4) * 4)
  const x = (i) => ESQUERDA + w * (n === 1 ? 0.5 : i / (n - 1))
  const y = (v) => h + 10 - (h * v) / teto

  const s = svg('svg', { viewBox: `0 0 ${largura} ${ALTURA}`, 'aria-hidden': 'true' })
  const degrade = svg('linearGradient', { id: 'mist', x2: '0', y2: '1' })
  degrade.append(svg('stop', { 'stop-color': '#47ce8e', 'stop-opacity': '.38' }), svg('stop', { offset: '1', 'stop-color': '#47ce8e', 'stop-opacity': '.02' }))
  const defs = svg('defs')
  defs.append(degrade)
  s.append(defs)
  for (let j = 0; j <= 4; j++) {
    const v = (teto * j) / 4
    s.append(
      svg('path', { d: `M${ESQUERDA} ${y(v)}h${w}`, stroke: 'var(--edge)', 'stroke-dasharray': '4 4' }),
      svg('text', { x: ESQUERDA - 9, y: y(v) + 4, 'text-anchor': 'end' }, numero(v) + (taxa ? '%' : '')),
    )
  }
  const marcas = Math.min(n - 1, Math.floor(w / 78))
  for (let j = 0; j <= marcas; j++) {
    const i = marcas ? Math.round((j * (n - 1)) / marcas) : 0
    s.append(svg('text', { x: x(i), y: ALTURA - 5, 'text-anchor': n === 1 ? 'middle' : j === marcas ? 'end' : j === 0 ? 'start' : 'middle' }, diaCurto(caixas[i].de)))
  }
  // A referência primeiro: a do período fica por cima.
  for (const [lado, cor] of [['anterior', 'var(--iris)'], ['atual', 'var(--line)']]) {
    const antiga = lado === 'anterior'
    const trechos = [[]]
    caixas.forEach((c, i) => { const v = c[lado]?.[chave]; if (v == null) trechos.push([]); else trechos.at(-1).push([i, v]) })
    for (const t of trechos.filter((l) => l.length)) {
      const d = 'M' + t.map(([i, v]) => `${x(i)},${y(v)}`).join(' L')
      if (!antiga) s.append(svg('path', { d: `${d} V${y(0)} H${x(t[0][0])} Z`, fill: 'url(#mist)' }))
      s.append(svg('path', { d, fill: 'none', stroke: cor, 'stroke-width': antiga ? 2 : 3, 'stroke-linejoin': 'round', ...(antiga ? { 'stroke-dasharray': '5 5' } : {}) }))
      if (t.length === 1 || n <= 12) for (const [i, v] of t) s.append(svg('circle', { cx: x(i), cy: y(v), r: 3.5, fill: cor }))
    }
  }
  const cursor = svg('g', { id: 'cursor-stat' })
  s.append(cursor)

  const regua = no('input')
  regua.type = 'range'
  regua.min = '0'
  regua.max = String(n - 1)
  regua.value = String(n - 1)
  regua.setAttribute('aria-label', 'Explorar datas no gráfico')
  regua.dataset.foco = 'serie'

  const abrir = (c) => { if (aoAbrir && c.atual.recebidos) aoAbrir(c) }
  function inspecionar(i) {
    const c = caixas[i]
    const texto = `${curtas(c.de, c.ate)} · ${textoDoValor(chave, c.atual[chave])}`
    const outro = c.anterior ? `${curtas(c.anterior_de, c.anterior_ate)} · ${textoDoValor(chave, c.anterior[chave])}` : null
    const { parcial } = rotuloDaCaixa(c, passo)
    regua.value = String(i)
    regua.setAttribute('aria-valuetext', [texto, outro, parcial].filter(Boolean).join('; '))
    cursor.replaceChildren(
      svg('path', { d: `M${x(i)} 8 V${y(0)}`, stroke: 'var(--mute)', 'stroke-dasharray': '3 4' }),
      ...[[c.atual[chave], 'var(--line)'], [c.anterior?.[chave], 'var(--iris)']].filter(([v]) => v != null)
        .map(([v, cor]) => svg('circle', { cx: x(i), cy: y(v), r: 5, fill: cor, stroke: 'var(--card)', 'stroke-width': 2 })),
    )
    const partes = [no('span', null, texto), outro && no('span', null, outro), parcial && no('small', null, parcial)].filter(Boolean)
    if (aoAbrir) {
      const b = botao('', 'Ver ocorrências ↗')
      b.disabled = !c.atual.recebidos
      b.addEventListener('click', () => abrir(c))
      partes.push(b)
    }
    detalhes.replaceChildren(...partes)
  }
  regua.addEventListener('input', () => inspecionar(Number(regua.value)))
  regua.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return
    const i = Math.round(((e.clientX - regua.getBoundingClientRect().left) / regua.clientWidth) * (n - 1))
    inspecionar(Math.max(0, Math.min(n - 1, i)))
  })
  regua.addEventListener('keydown', (e) => { if (e.key === 'Enter') abrir(caixas[Number(regua.value)]) })
  alvo.replaceChildren(s, regua)
  inspecionar(n - 1)
}
