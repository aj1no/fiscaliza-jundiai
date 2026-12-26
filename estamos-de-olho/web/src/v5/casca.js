// Casca das telas da v5 (home, página do projeto e mapa) dentro do roteador do app.
// Enquanto uma delas está aberta, o <html> tem a classe `v5`: o CSS da v5 (v5/escopo/*.css) só
// vale com ela, e o estilo.css antigo só vale sem ela. A barra e o cabeçalho antigos somem
// (v5/integracao.css) e #tela perde o papel de `main`, porque o markup da v5 traz o próprio <main>.
import { icon } from './lugares.js'

let ultimaTela = null

// main.js chama a cada troca de tela (evento `tela`, disparado depois de montar).
export function registrarTela(nome) {
  ultimaTela = nome
}

// Tela aberta antes desta (null na primeira montagem da página).
export const telaAnterior = () => ultimaTela

// Clona o <template> da v5, põe os ícones Lucide nos [data-i] (como o main.js da v5) e liga a
// casca. Devolve o conteúdo e a função que desfaz a casca. Com `mapa`, o <body> ganha a classe
// `em-mapa` (sem rolagem, como no navegar() da v5) até fechar.
export function abrirV5(el, idTemplate, titulo, { mapa = false } = {}) {
  const raiz = document.documentElement
  const tela = document.getElementById('tela')
  const tituloAntes = document.title
  const conteudo = document.getElementById(idTemplate).content.firstElementChild.cloneNode(true)
  for (const e of conteudo.querySelectorAll('[data-i]')) e.append(icon(e.dataset.i))
  raiz.classList.add('v5')
  if (mapa) document.body.classList.add('em-mapa')
  tela?.removeAttribute('role')
  document.title = titulo
  el.replaceChildren(conteudo)
  // Barra do navegador (<meta name="theme-color">, a clara e a do media escuro): na home e na
  // página do projeto, sempre o papel da v5, como o tema() da v5 com o mapa fechado; o mapa cuida
  // da dele. Ao sair, as cores de antes voltam para as telas antigas.
  const barra = mapa ? [] : [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => [m, m.content])
  if (barra.length) {
    const papel = getComputedStyle(conteudo).getPropertyValue('--papel').trim() || '#f9f8f4'
    for (const [m] of barra) m.content = papel
  }
  return {
    conteudo,
    fechar() {
      for (const [m, cor] of barra) m.content = cor
      raiz.classList.remove('v5')
      if (mapa) document.body.classList.remove('em-mapa')
      tela?.setAttribute('role', 'main')
      document.title = tituloAntes
    },
  }
}
