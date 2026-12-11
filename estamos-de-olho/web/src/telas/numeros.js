import { no } from '../dom.js'
import { estatisticas, rankingCidadaos } from '../api.js'
import { categoria } from '../categorias.js'
import { urlIcone } from '../icones.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { seloVerificado } from '../selo.js'
import { porcentagem, textoPorcentagem, textoConsertados, textoTempo } from '../numeros.js'

const PERIODOS = [
  { id: '30d', rotulo: 'Últimos 30 dias' },
  { id: '12m', rotulo: '12 meses' },
  { id: 'tudo', rotulo: 'Tudo' },
]
const RODAPE = 'Os números contam só problemas confirmados por várias pessoas.'
const codigoDe = (err) => (err instanceof ErroApp ? err.codigo : 'desconhecido')

function barra(pct, verde) {
  const trilho = no('div', 'numeros-trilho')
  trilho.setAttribute('aria-hidden', 'true')
  const b = no('div', verde ? 'numeros-barra verde' : 'numeros-barra')
  b.style.width = `${Math.max(0, Math.min(100, pct))}%`
  trilho.append(b)
  return trilho
}

function item(cat, linha, sub, pct, verde) {
  const li = no('li', 'numeros-item')
  const img = no('img', 'numeros-icone')
  img.src = urlIcone(cat)
  img.alt = ''
  img.setAttribute('aria-hidden', 'true')
  const texto = no('div', 'numeros-texto')
  texto.append(linha)
  if (sub) texto.append(sub)
  texto.append(barra(pct, verde))
  li.append(img, texto)
  return li
}

function linhaTexto(nome, valor) {
  const l = no('div', 'numeros-linha')
  l.append(no('span', null, nome), no('strong', null, valor))
  return l
}

function secao(titulo, filho) {
  const s = no('section')
  s.append(no('h2', null, titulo), filho)
  return s
}

export function montar(el) {
  let ativo = true
  let seq = 0
  let periodo = '30d'
  let todos = false

  const raiz = no('section', 'numeros')
  const botoes = no('div', 'numeros-periodos')
  botoes.setAttribute('role', 'group')
  botoes.setAttribute('aria-label', 'Período')
  const mapaBotoes = new Map()
  for (const p of PERIODOS) {
    const b = no('button', 'chip', p.rotulo)
    b.type = 'button'
    b.addEventListener('click', () => {
      if (periodo === p.id) return
      periodo = p.id
      todos = false
      marcar()
      carregar()
    })
    mapaBotoes.set(p.id, b)
    botoes.append(b)
  }
  const corpo = no('div', 'numeros-corpo')
  raiz.append(no('h1', null, 'Números da cidade'), botoes, corpo)
  el.replaceChildren(raiz)

  function marcar() {
    for (const [id, b] of mapaBotoes) b.setAttribute('aria-pressed', String(id === periodo))
  }

  async function carregar() {
    const minha = ++seq
    corpo.replaceChildren(no('p', 'dica', 'Carregando...'))
    try {
      const [est, ranking] = await Promise.all([
        estatisticas(periodo),
        rankingCidadaos().catch(() => []),
      ])
      if (!ativo || minha !== seq) return
      desenhar(est, ranking ?? [])
    } catch (err) {
      if (!ativo || minha !== seq) return
      const p = no('p', 'detalhe-msg erro', mensagemDe(codigoDe(err)))
      p.setAttribute('role', 'alert')
      corpo.replaceChildren(p)
    }
  }

  function desenhar(est, ranking) {
    const filhos = []
    const grandes = no('dl', 'numeros-grandes')
    for (const [rotulo, valor] of [
      ['Problemas relatados', String(est.relatados)],
      ['Consertados', String(est.consertados)],
      ['Ainda abertos', String(est.abertos)],
      ['Tempo médio até o conserto', textoTempo(est.tempo_medio_dias)],
    ]) {
      const g = no('div', 'numeros-grande')
      g.append(no('dt', null, rotulo), no('dd', null, valor))
      grandes.append(g)
    }
    filhos.push(grandes)

    const cats = est.por_categoria ?? []
    if (est.relatados + est.consertados + est.abertos === 0) {
      filhos.push(no('p', 'dica', 'Ainda não há problemas neste período.'))
    } else {
      filhos.push(secaoRelatados(cats), secaoConsertados(cats), secaoBairros(est.bairros ?? []))
    }
    const rank = secaoRanking(ranking.slice(0, 10))
    if (rank) filhos.push(rank)
    filhos.push(no('p', 'numeros-rodape', RODAPE))
    corpo.replaceChildren(...filhos)
  }

  function secaoRelatados(cats) {
    const ordenadas = cats.filter((c) => c.relatados > 0).sort((a, b) => b.relatados - a.relatados)
    const maior = ordenadas[0]?.relatados ?? 1
    const ul = no('ul', 'numeros-lista')
    const desenhar = () => {
      ul.replaceChildren(...(todos ? ordenadas : ordenadas.slice(0, 3)).map((c) =>
        item(c.categoria, linhaTexto(categoria(c.categoria)?.curto ?? c.categoria, String(c.relatados)), null, (100 * c.relatados) / maior, false)))
    }
    desenhar()
    const s = secao('O que mais é relatado', ordenadas.length ? ul : no('p', 'dica', 'Nenhum problema novo neste período.'))
    if (ordenadas.length > 3) {
      const b = no('button', 'btn-texto', 'Ver todos os tipos')
      b.type = 'button'
      b.setAttribute('aria-expanded', 'false')
      b.addEventListener('click', () => {
        todos = !todos
        b.textContent = todos ? 'Ver só os 3 primeiros' : 'Ver todos os tipos'
        b.setAttribute('aria-expanded', String(todos))
        desenhar()
      })
      s.append(b)
    }
    return s
  }

  function secaoConsertados(cats) {
    const linhas = cats
      .filter((c) => c.consertados + c.abertos > 0)
      .map((c) => ({ c, pct: porcentagem(c.consertados, c.consertados + c.abertos) }))
      .sort((a, b) => b.pct - a.pct)
    const ul = no('ul', 'numeros-lista')
    for (const { c, pct } of linhas) {
      ul.append(item(
        c.categoria,
        linhaTexto(categoria(c.categoria)?.curto ?? c.categoria, textoPorcentagem(pct)),
        no('span', 'numeros-sub', textoConsertados(c)),
        pct,
        true,
      ))
    }
    return secao('O que a prefeitura mais conserta', ul.children.length ? ul : no('p', 'dica', 'Ainda não há conserto neste período.'))
  }

  function secaoBairros(bairros) {
    const ul = no('ul', 'numeros-lista')
    for (const b of bairros.slice(0, 5)) {
      const li = no('li', 'numeros-item sem-icone')
      li.append(linhaTexto(b.bairro, `${b.abertos} ${b.abertos === 1 ? 'aberto' : 'abertos'}`))
      ul.append(li)
    }
    return secao('Bairros com mais problemas abertos', ul.children.length ? ul : no('p', 'dica', 'Nenhum bairro com problema aberto.'))
  }

  function secaoRanking(itens) {
    if (!itens.length) return null
    const ol = no('ol', 'numeros-rank')
    for (const i of itens) {
      const li = no('li')
      const a = no('a')
      a.href = `#/u/${encodeURIComponent(i.id)}`
      a.append(no('span', null, i.apelido))
      if (i.verificado) a.append(seloVerificado())
      a.append(no('span', 'pontos', `${i.pontos_total} pts`))
      li.append(a)
      ol.append(li)
    }
    return secao('🏅 Quem mais ajuda a cidade', ol)
  }

  marcar()
  carregar()
  return () => { ativo = false }
}
