// Detalhes dos "Números da cidade", abertos na própria home (porta de referencia/expandir.js e
// numeros.js do kit da referência final). As funções de escala e de texto são puras; a montagem
// usa no() e textContent, nunca innerHTML com dados.
import { no } from './dom.js'
import { categoria, srcMascote as srcPadrao } from './categorias.js'
import { linhasConsertadas } from './numeros.js'
import { contagem, plural } from './plural.js'

export const RODAPE = 'Os números contam só problemas confirmados por várias pessoas.'
export const RESSALVA = 'Bairro estimado pelo centro de bairro mais próximo do ponto marcado; pode não coincidir com o bairro oficial.'
const TXT_ABRIR = 'Ver detalhes'
const TXT_FECHAR = 'Recolher detalhes'
const TXT_TODOS = 'Ver todos os tipos'
const TXT_TRES = 'Ver só os 3 primeiros'

const fmt = (n) => Number(n).toLocaleString('pt-BR')
const pctDe = (parte, todo) => (todo > 0 ? (100 * parte) / todo : 0)

export function escalaTipos(porCategoria) {
  const lista = (porCategoria ?? [])
    .map((c) => ({ categoria: c.categoria, publicados: c.publicados ?? c.relatados ?? 0 }))
    .filter((c) => c.publicados > 0)
    .sort((a, b) => b.publicados - a.publicados)
  const maior = lista[0]?.publicados ?? 0
  return lista.map((c) => ({ ...c, pct: pctDe(c.publicados, maior) }))
}

export function escalaConsertos(porCategoria) {
  const base = (porCategoria ?? []).map((c) => ({ ...c, publicados: c.publicados ?? c.relatados ?? 0 }))
  const ordem = [...base].sort((a, b) => (b.publicados_resolvidos ?? 0) - (a.publicados_resolvidos ?? 0) || b.publicados - a.publicados)
  // linhasConsertadas fixa a ordem (só tipos com publicados); os sem publicados seguem no fim.
  const com = linhasConsertadas(base)
  const resto = ordem.filter((c) => !com.includes(c))
  return [...com, ...resto].map((c) => ({
    categoria: c.categoria,
    resolvidos: c.publicados_resolvidos ?? 0,
    publicados: c.publicados,
    pct: c.publicados ? (100 * (c.publicados_resolvidos ?? 0)) / c.publicados : 0,
  }))
}

export function escalaBairros(bairros) {
  const lista = (bairros ?? []).slice(0, 5)
  const maior = Math.max(0, ...lista.map((b) => b.abertos))
  return lista.map((b) => ({ bairro: b.bairro, abertos: b.abertos, pct: pctDe(b.abertos, maior) }))
}

export function textoResolvidos(resolvidos, publicados) {
  if (resolvidos == null || !publicados) return null
  return [`${fmt(resolvidos)} de ${fmt(publicados)}`,
    ` ${plural(publicados, 'problema publicado', 'problemas publicados')} no período já ${plural(publicados, 'foi resolvido', 'foram resolvidos')}.`]
}

export const textoBarraTipo = (n) => contagem(n, 'problema publicado', 'problemas publicados')
export const textoBarraConserto = (r, p) => `${fmt(r)} de ${fmt(p)} ${plural(p, 'resolvido', 'resolvidos')}`
export const textoBarraBairro = (n) => contagem(n, 'problema aberto', 'problemas abertos')

function barra(pct) {
  const trilho = no('div', 'numeros-trilho')
  trilho.setAttribute('aria-hidden', 'true')
  const b = no('div', 'numeros-barra')
  b.style.width = `${Math.max(0, Math.min(100, pct))}%`
  trilho.append(b)
  return trilho
}

function item(nome, sr, pct, cat, src) {
  const li = no('li', cat ? 'numeros-item' : 'numeros-item sem-icone')
  const texto = no('div', 'numeros-texto')
  const linha = no('div', 'numeros-linha')
  linha.append(no('span', null, nome), no('span', 'sr', sr))
  texto.append(linha, barra(pct))
  if (cat) {
    const img = no('img')
    img.alt = ''
    img.width = 52
    img.height = 52
    img.src = src(cat)
    li.append(img)
  }
  li.append(texto)
  return li
}

const nomeDe = (id) => categoria(id)?.curto ?? id

function secao(titulo, filho) {
  const s = no('section')
  s.append(no('h2', null, titulo), filho)
  return s
}

// Monta as 3 seções, a ressalva e o rodapé em `destino`. Não repete métricas, período nem moradores.
export function montarDetalhes(destino, est, { srcMascote = srcPadrao } = {}) {
  const e = est ?? {}
  const cats = e.por_categoria ?? []
  const corpo = no('div', 'numeros-corpo')
  const filhos = []

  const resolvidos = textoResolvidos(e.publicados_resolvidos, e.publicados ?? e.relatados)
  if (resolvidos) {
    const p = no('p', 'numeros-resolvidos')
    p.append(no('strong', null, resolvidos[0]), resolvidos[1])
    filhos.push(p)
  }

  // O que mais é relatado: 3 tipos, com "Ver todos os tipos".
  const tipos = escalaTipos(cats)
  let todos = false
  const ul = no('ul', 'numeros-lista')
  const desenhar = () => {
    ul.replaceChildren(...(todos ? tipos : tipos.slice(0, 3)).map((t) =>
      item(nomeDe(t.categoria), textoBarraTipo(t.publicados), t.pct, categoria(t.categoria), srcMascote)))
  }
  const sRelatado = secao('O que mais é relatado', tipos.length ? ul : no('p', 'dica', 'Nenhum problema novo neste período.'))
  if (tipos.length) desenhar()
  if (tipos.length > 3) {
    const b = no('button', 'btn-texto', TXT_TODOS)
    b.type = 'button'
    b.setAttribute('aria-expanded', 'false')
    b.addEventListener('click', () => {
      todos = !todos
      b.textContent = todos ? TXT_TRES : TXT_TODOS
      b.setAttribute('aria-expanded', String(todos))
      desenhar()
    })
    sRelatado.append(b)
  }
  filhos.push(sRelatado)

  // O que mais foi consertado.
  const cons = escalaConsertos(cats).filter((c) => c.publicados > 0)
  const ulC = no('ul', 'numeros-lista')
  for (const c of cons) {
    ulC.append(item(nomeDe(c.categoria), textoBarraConserto(c.resolvidos, c.publicados), c.pct, categoria(c.categoria), srcMascote))
  }
  filhos.push(secao('O que mais foi consertado', cons.length ? ulC : no('p', 'dica', 'Nenhum problema publicado neste período.')))

  // Bairros com mais problemas abertos.
  const bairros = escalaBairros(e.bairros)
  const ulB = no('ul', 'numeros-lista')
  for (const b of bairros) ulB.append(item(b.bairro, textoBarraBairro(b.abertos), b.pct, null, srcMascote))
  const sBairros = secao('Bairros com mais problemas abertos agora', bairros.length ? ulB : no('p', 'dica', 'Nenhum bairro com problema aberto.'))
  sBairros.append(no('p', 'numeros-sub', RESSALVA))
  filhos.push(sBairros)

  filhos.push(no('p', 'numeros-rodape', RODAPE))
  corpo.append(...filhos)
  destino.replaceChildren(corpo)
}

// Liga o botão "Ver detalhes". `montar()` roda uma vez, na primeira abertura. A URL não muda.
// `reduzido()` diz se o movimento reduzido está ligado; `rotulo` (opcional) é o elemento do texto.
export function ligarExpansor({ botao, area, fim, montar, reduzido = () => false, janela = globalThis }) {
  const rotulo = botao.querySelector?.('span') ?? null
  let criado = false
  const alternar = (abrir) => {
    if (abrir && !criado) {
      montar()
      criado = true
    }
    area.hidden = !abrir
    botao.setAttribute('aria-expanded', String(abrir))
    if (rotulo) rotulo.textContent = abrir ? TXT_FECHAR : TXT_ABRIR
    if (abrir) {
      if (botao.getBoundingClientRect().top > janela.innerHeight * 0.5) {
        botao.scrollIntoView({ block: 'start', behavior: reduzido() ? 'instant' : 'smooth' })
      }
    } else {
      botao.focus({ preventScroll: true })
      if (botao.getBoundingClientRect().top < 0) botao.scrollIntoView({ block: 'center', behavior: reduzido() ? 'instant' : 'smooth' })
    }
  }
  const aoClicar = () => alternar(area.hidden)
  const aoFim = () => alternar(false)
  const aoTecla = (ev) => { if (ev.key === 'Escape') alternar(false) }
  botao.disabled = false
  botao.addEventListener('click', aoClicar)
  fim.addEventListener('click', aoFim)
  area.addEventListener('keydown', aoTecla)
  return {
    abrir: () => { if (area.hidden) alternar(true) },
    fechar: () => { if (!area.hidden) alternar(false) },
    destruir: () => {
      botao.removeEventListener('click', aoClicar)
      fim.removeEventListener('click', aoFim)
      area.removeEventListener('keydown', aoTecla)
    },
  }
}
