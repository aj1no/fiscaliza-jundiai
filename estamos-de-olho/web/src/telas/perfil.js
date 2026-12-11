import { no } from '../dom.js'
import { perfilPublico } from '../api.js'
import { selosDe } from '../selos.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { seloVerificado } from '../selo.js'

const codigoDe = (err) => (err instanceof ErroApp ? err.codigo : 'desconhecido')

export function listaSelos(codigos) {
  const itens = selosDe(codigos)
  if (!itens.length) return no('p', 'dica', 'Nenhum selo ainda.')
  const ul = no('ul', 'selos')
  for (const s of itens) {
    const li = no('li', 'selo')
    const ic = no('span', 'selo-icone')
    ic.innerHTML = s.icone // constante do código (selos.js), nunca dado do banco
    ic.setAttribute('aria-hidden', 'true')
    const txt = no('span')
    txt.append(no('strong', null, s.nome), no('br'), no('small', 'dica', s.descricao))
    li.append(ic, txt)
    ul.append(li)
  }
  return ul
}

export function pontosTexto(pontos) {
  return `${pontos} ${pontos === 1 ? 'ponto' : 'pontos'}`
}

function secao(titulo, ...filhos) {
  const s = no('div', 'detalhe-secao')
  s.append(no('h2', null, titulo), ...filhos)
  return s
}

// Perfil público de outra pessoa (#/u/<id>). O perfil de quem está logado fica em eu.js.
export function montar(el, params = {}) {
  let ativo = true
  const raiz = no('section', 'perfil')
  raiz.append(no('p', 'dica', 'Carregando...'))
  el.replaceChildren(raiz)
  perfilPublico(params.id).then((p) => {
    if (!ativo) return
    if (!p) {
      const voltar = no('a', 'btn secundario', 'Ver os números da cidade')
      voltar.href = '#/numeros'
      raiz.replaceChildren(no('p', null, 'Perfil não encontrado.'), voltar)
      return
    }
    const topo = no('header', 'perfil-topo')
    const h1 = no('h1', null, p.apelido ?? 'Conta')
    if (p.verificado) h1.append(' ', seloVerificado())
    topo.append(h1, no('p', 'perfil-pontos', pontosTexto(p.pontos)))
    raiz.replaceChildren(topo, secao('Selos', listaSelos(p.selos)))
  }).catch((err) => {
    if (!ativo) return
    const p = no('p', 'detalhe-msg erro', mensagemDe(codigoDe(err)))
    p.setAttribute('role', 'alert')
    raiz.replaceChildren(p)
  })
  return () => { ativo = false }
}
