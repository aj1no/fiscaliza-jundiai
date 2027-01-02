// O DOM falso com o que as telas do painel usam a mais: textos soltos em append, classList,
// removeAttribute, closest e eventos com stopPropagation. Só para os testes de Vitest.
import { vi } from 'vitest'
import { criarDocumentoFalso } from './dom-falso.js'

export function instalarDom() {
  const doc = criarDocumentoFalso()
  const proto = Object.getPrototypeOf(doc.body)
  const vestir = (e) => {
    const classes = () => e.className.split(/\s+/).filter(Boolean)
    e.classList = {
      contains: (c) => classes().includes(c),
      add: (...c) => { e.className = [...new Set([...classes(), ...c])].join(' ') },
      remove: (...c) => { e.className = classes().filter((x) => !c.includes(x)).join(' ') },
      toggle(c, liga = !this.contains(c)) { this[liga ? 'add' : 'remove'](c); return liga },
    }
    e.removeAttribute = (k) => { e.attributes.delete(k); if (k === 'src') e.src = '' }
    e.closest = (s) => { for (let n = e; n; n = n.parent) if (n.casa(s)) return n; return null }
    e.scrollIntoView = () => {}
    e.before = (...nos) => { const pai = e.parent; const i = pai.children.indexOf(e); const [antes, depois] = [pai.children.slice(0, i), pai.children.slice(i)]; pai.replaceChildren(...antes, ...nos, ...depois) }
    e.getBoundingClientRect = () => ({ left: 900, top: 0 })
    return e
  }
  const criar = doc.createElement
  doc.createElement = (t) => vestir(criar(t))
  doc.createElementNS = (_n, t) => doc.createElement(t)
  doc.createTextNode = (t) => { const e = doc.createElement('texto'); e.textContent = t; return e }
  vestir(doc.body)
  for (const nome of ['append', 'prepend']) {
    const original = proto[nome]
    vi.spyOn(proto, nome).mockImplementation(function (...nos) {
      original.apply(this, nos.map((n) => (n instanceof proto.constructor ? n : doc.createTextNode(String(n)))))
    })
  }
  vi.stubGlobal('document', doc)
  return doc
}

export const assentar = () => new Promise((ok) => setTimeout(ok))
export const todos = (raiz, filtro) => raiz.querySelectorAll('').filter(filtro)
export const comDado = (raiz, chave, valor) => todos(raiz, (e) => (valor === undefined ? chave in e.dataset : e.dataset[chave] === String(valor)))[0] ?? null
export const comTexto = (raiz, tag, texto) => raiz.querySelectorAll(tag).find((e) => e.textContent.includes(texto)) ?? null
// Uma promessa que o teste resolve quando quiser: respostas fora de ordem.
export function adiada() {
  const p = {}
  p.promessa = new Promise((ok, falha) => { p.ok = ok; p.falha = falha })
  return p
}
