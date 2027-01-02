// Ícones de traço da página Eu (os mesmos desenhos de conta/perfil.js do kit), montados no DOM: nada de innerHTML.
const SVG = 'http://www.w3.org/2000/svg'

const LINHAS = {
  user: [['circle', { cx: 12, cy: 7, r: 4 }], ['path', { d: 'M4 21a8 8 0 0116 0' }]],
  ok: [['path', { d: 'm5 13 4 4 10-11' }]],
  lock: [['rect', { x: 5, y: 10, width: 14, height: 11, rx: 3 }], ['path', { d: 'M8 10V7a4 4 0 0 1 8 0v3m-4 5v2' }]],
  right: [['path', { d: 'm9 6 6 6-6 6' }]],
  seta: [['path', { d: 'M4 12h16m-7-7 7 7-7 7' }]],
  close: [['path', { d: 'M6 6l12 12M6 18 18 6' }]],
  // shareIcon de conta/story.js
  share: [['circle', { cx: 5, cy: 12, r: 3 }], ['circle', { cx: 18, cy: 5, r: 3 }], ['circle', { cx: 18, cy: 19, r: 3 }], ['path', { d: 'M8 10.5l7-4M8 13.5l7 4' }]],
  verified: [
    ['path', { d: 'M12 1l3 2 4 .5.8 3.8L22.7 12l-2.9 3.5L19 20l-4 .6-3 2.4-3-2.4L5 20l-.8-4.5-2.9-3.5 2.9-4.7.8-3.8L9 3Z', fill: 'currentColor' }],
    ['path', { d: 'm7.5 12 3.2 3 5.8-6.4', stroke: 'var(--menta)', 'stroke-width': '2.4' }],
  ],
}

export function icone(tipo, tam = 20) {
  const svg = document.createElementNS(SVG, 'svg')
  for (const [k, v] of Object.entries({
    width: tam, height: tam, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })) svg.setAttribute(k, v)
  // O CSS das telas antigas dimensiona todo svg dentro de button (21 px): ajustes-conta.css devolve o tamanho pedido.
  svg.style.setProperty('--tam', `${tam}px`)
  for (const [tag, atributos] of LINHAS[tipo]) {
    const e = document.createElementNS(SVG, tag)
    for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, v)
    svg.append(e)
  }
  return svg
}
