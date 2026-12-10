import { no } from '../dom.js'
import { rankingBairros, rankingCategorias, rankingCidadaos } from '../api.js'
import { categoria } from '../categorias.js'
import { textoDiasAberto } from '../formato.js'
import { ErroApp, mensagemDe } from '../erros.js'

const ABAS = [
  { id: 'bairros', rotulo: 'Bairros' },
  { id: 'categorias', rotulo: 'Categorias' },
  { id: 'cidadaos', rotulo: 'Cidadãos' },
]

const codigoDe = (err) => (err instanceof ErroApp ? err.codigo : 'desconhecido')
const num = (n) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 1 })

export const textoTempoMedio = (dias) => (dias == null ? '—' : `${num(dias)} dias`)
export const textoMaisAntigo = (abertos, dias) => (abertos > 0 ? textoDiasAberto(dias) : '—')

function tabela(colunas, linhas) {
  const t = no('table', 'ranking-tabela')
  const cab = no('tr')
  for (const c of colunas) {
    const th = no('th', null, c)
    th.scope = 'col'
    cab.append(th)
  }
  const thead = no('thead')
  thead.append(cab)
  const corpo = no('tbody')
  for (const l of linhas) {
    const tr = no('tr')
    l.forEach((cel, i) => {
      const td = i === 0 ? no('th') : no('td')
      if (i === 0) td.scope = 'row'
      if (cel instanceof Node) td.append(cel)
      else td.textContent = cel
      tr.append(td)
    })
    corpo.append(tr)
  }
  t.append(thead, corpo)
  const rolagem = no('div', 'ranking-rolagem')
  rolagem.append(t)
  return rolagem
}

function vazio() {
  return no('p', 'dica', 'Ainda não há dados para mostrar.')
}

function viewAgrupada(rotuloPrimeira, itens, nomeDe) {
  if (!itens.length) return vazio()
  return tabela(
    [rotuloPrimeira, 'Abertos', 'Mais antigo', 'Tempo médio de resolução'],
    itens.map((i) => [nomeDe(i), String(i.abertos), textoMaisAntigo(i.abertos, i.mais_antigo_dias), textoTempoMedio(i.tempo_medio_resolucao_dias)]),
  )
}

export function seloVerificado() {
  const s = no('span', 'selo-verificado', '✔')
  s.title = 'Verificado'
  s.setAttribute('role', 'img')
  s.setAttribute('aria-label', 'Verificado')
  return s
}

export function montar(el, params = {}) {
  const aba = ABAS.some((a) => a.id === params.aba) ? params.aba : 'bairros'
  let ativo = true
  let seq = 0
  let mes = false

  const raiz = no('section', 'ranking')
  const h1 = no('h1', null, 'Ranking')
  const nav = no('nav', 'ranking-abas')
  nav.setAttribute('aria-label', 'Tipo de ranking')
  for (const a of ABAS) {
    const l = no('a', a.id === aba ? 'chip ativa' : 'chip', a.rotulo)
    l.href = `#/ranking/${a.id}`
    if (a.id === aba) l.setAttribute('aria-current', 'page')
    nav.append(l)
  }
  const corpo = no('div', 'ranking-corpo')
  raiz.append(h1, nav, corpo)
  el.replaceChildren(raiz)

  function erro(err) {
    const p = no('p', 'detalhe-msg erro', mensagemDe(codigoDe(err)))
    p.setAttribute('role', 'alert')
    corpo.replaceChildren(p)
  }

  async function carregar() {
    const minha = ++seq
    corpo.replaceChildren(no('p', 'dica', 'Carregando...'))
    try {
      if (aba === 'bairros') {
        const d = await rankingBairros()
        if (!ativo || minha !== seq) return
        corpo.replaceChildren(viewAgrupada('Bairro', d ?? [], (i) => i.bairro))
      } else if (aba === 'categorias') {
        const d = await rankingCategorias()
        if (!ativo || minha !== seq) return
        corpo.replaceChildren(viewAgrupada('Categoria', d ?? [], (i) => categoria(i.categoria)?.rotulo ?? i.categoria))
      } else {
        const d = await rankingCidadaos({ mes })
        if (!ativo || minha !== seq) return
        desenharCidadaos(d ?? [])
      }
    } catch (err) {
      if (!ativo || minha !== seq) return
      erro(err)
    }
  }

  function desenharCidadaos(itens) {
    const alterna = no('div', 'abas-form')
    for (const [rotulo, valor] of [['Geral', false], ['Mês', true]]) {
      const b = no('button', 'secundario chip', rotulo)
      b.type = 'button'
      b.setAttribute('aria-pressed', String(mes === valor))
      b.addEventListener('click', () => { if (mes !== valor) { mes = valor; carregar() } })
      alterna.append(b)
    }
    const filhos = [alterna]
    if (!itens.length) filhos.push(vazio())
    else {
      filhos.push(tabela(['Apelido', 'Pontos'], itens.map((i) => {
        const cel = no('span', 'ranking-apelido')
        const a = no('a', null, i.apelido)
        a.href = `#/u/${encodeURIComponent(i.id)}`
        cel.append(a)
        if (i.verificado) cel.append(' ', seloVerificado())
        return [cel, String(mes ? i.pontos_mes : i.pontos_total)]
      })))
    }
    corpo.replaceChildren(...filhos)
  }

  carregar()
  return () => { ativo = false }
}
