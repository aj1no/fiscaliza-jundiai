import { UsersRound } from 'lucide'
import { no } from '../dom.js'
import { estatisticas } from '../api.js'
import { categoria } from '../categorias.js'
import { simboloCategoria, desenho } from '../v5/simbolos.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { textoPeriodo, textoDeTotal, linhasConsertadas, textoTempo, textoMoradores } from '../numeros.js'

// Só os últimos 30 dias aqui; 12 meses e tudo ficam para a parte de relatórios.
const PERIODO = '30d'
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
  const img = simboloCategoria(cat, 'numeros-icone')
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
  let todos = false

  const raiz = no('section', 'numeros')
  const corpo = no('div', 'numeros-corpo')
  raiz.append(no('h1', null, 'Números da cidade'), no('p', 'numeros-periodo', 'Últimos 30 dias'), corpo)
  el.replaceChildren(raiz)

  async function carregar() {
    const minha = ++seq
    const espera = no('p', 'dica', 'Carregando…')
    espera.setAttribute('role', 'status')
    corpo.replaceChildren(espera)
    try {
      const est = await estatisticas(PERIODO)
      if (!ativo || minha !== seq) return
      desenhar(est)
    } catch (err) {
      if (!ativo || minha !== seq) return
      const p = no('p', 'detalhe-msg erro', mensagemDe(codigoDe(err)))
      p.setAttribute('role', 'alert')
      const tentar = no('button', null, 'Tentar de novo')
      tentar.onclick = carregar
      corpo.replaceChildren(p, tentar)
    }
  }

  function desenhar(est) {
    // Servidor antigo sem os campos novos: usa os antigos, sem "resolvidos hoje".
    const publicados = est.publicados ?? est.relatados
    const consertos = est.consertos ?? est.consertados
    const quando = textoPeriodo(PERIODO)
    const filhos = []
    const grandes = no('dl', 'numeros-grandes')
    for (const [rotulo, valor] of [
      [`Publicados ${quando}`, String(publicados)],
      [`Consertos confirmados ${quando}`, String(consertos)],
      ['Abertos agora', String(est.abertos)],
      ['Tempo médio por conserto', textoTempo(est.tempo_medio_dias)],
    ]) {
      const g = no('div', 'numeros-grande')
      g.append(no('dt', null, rotulo), no('dd', null, valor))
      grandes.append(g)
    }
    filhos.push(grandes)
    if (est.publicados_resolvidos != null) {
      const l = no('p', 'numeros-resolvidos')
      l.append(`Dos publicados ${quando}, resolvidos hoje: `, no('strong', null, textoDeTotal(est.publicados_resolvidos, est.publicados)))
      filhos.push(l)
    }

    const cats = (est.por_categoria ?? []).map((c) => ({ ...c, publicados: c.publicados ?? c.relatados }))
    if (publicados + consertos + est.abertos === 0) {
      filhos.push(no('p', 'dica', 'Ainda não há problemas neste período.'))
    } else {
      filhos.push(secaoRelatados(cats), secaoConsertados(cats), secaoBairros(est.bairros ?? []))
    }
    const juntos = textoMoradores(est.moradores)
    if (juntos) {
      const bloco = secao('Juntos pela cidade', no('p', 'numeros-juntos', juntos))
      bloco.className = 'numeros-comunidade'
      bloco.prepend(desenho(UsersRound))
      filhos.push(bloco)
    }
    filhos.push(no('p', 'numeros-rodape', RODAPE))
    corpo.replaceChildren(...filhos)
  }

  function secaoRelatados(cats) {
    const ordenadas = cats.filter((c) => c.publicados > 0).sort((a, b) => b.publicados - a.publicados)
    const maior = ordenadas[0]?.publicados ?? 1
    const ul = no('ul', 'numeros-lista')
    const desenhar = () => {
      ul.replaceChildren(...(todos ? ordenadas : ordenadas.slice(0, 3)).map((c) =>
        item(c.categoria, linhaTexto(categoria(c.categoria)?.curto ?? c.categoria, String(c.publicados)), null, (100 * c.publicados) / maior, false)))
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
    const ul = no('ul', 'numeros-lista')
    for (const c of linhasConsertadas(cats)) {
      const nome = categoria(c.categoria)?.curto ?? c.categoria
      const novo = c.publicados_resolvidos != null
      const texto = novo
        ? `${textoDeTotal(c.publicados_resolvidos, c.publicados)} resolvidos hoje`
        : `${c.consertados} ${c.consertados === 1 ? 'conserto' : 'consertos'}`
      ul.append(item(c.categoria, linhaTexto(nome, texto), null, novo ? (100 * c.publicados_resolvidos) / c.publicados : 0, true))
    }
    return secao('O que mais foi consertado', ul.children.length ? ul : no('p', 'dica', 'Ainda não há conserto neste período.'))
  }

  function secaoBairros(bairros) {
    const ul = no('ul', 'numeros-lista')
    for (const b of bairros.slice(0, 5)) {
      const li = no('li', 'numeros-item sem-icone')
      li.append(linhaTexto(b.bairro, `${b.abertos} ${b.abertos === 1 ? 'aberto' : 'abertos'}`))
      ul.append(li)
    }
    const s = secao('Bairros com mais problemas abertos', ul.children.length ? ul : no('p', 'dica', 'Nenhum bairro com problema aberto.'))
    s.append(no('p', 'numeros-sub', 'Bairro pelo ponto marcado no mapa; perto da divisa pode ser o vizinho.'))
    return s
  }

  carregar()
  return () => { ativo = false }
}
