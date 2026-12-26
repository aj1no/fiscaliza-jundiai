// DOM mínimo só para os testes de Vitest (ambiente node): elementos com filhos, atributos, eventos e
// <dialog> com pilha de diálogos modais (Escape fecha só o de cima, como o navegador). Não é usado no app.
export class NoFalso {
  constructor(doc, tag) {
    this.doc = doc
    this.tagName = tag.toUpperCase()
    this.children = []
    this.parent = null
    this.attributes = new Map()
    this.dataset = {}
    this.style = { setProperty() {} }
    this.ouvintes = new Map()
    this.className = ''
    this.hidden = false
    this.disabled = false
    this._texto = ''
    this.open = false
  }
  get textContent() { return this._texto + this.children.map((c) => c.textContent).join('') }
  set textContent(v) { this._texto = String(v); this.children = [] }
  get isConnected() { let n = this; while (n.parent) n = n.parent; return n === this.doc.raiz }
  setAttribute(k, v) { this.attributes.set(k, String(v)) }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null }
  append(...nos) { for (const n of nos) { if (n.parent) n.remove(); n.parent = this; this.children.push(n) } }
  prepend(...nos) { for (const n of [...nos].reverse()) { if (n.parent) n.remove(); n.parent = this; this.children.unshift(n) } }
  replaceChildren(...nos) { for (const c of this.children) c.parent = null; this.children = []; this._texto = ''; this.append(...nos) }
  replaceWith(no) { const p = this.parent; if (!p) return; no.remove(); p.children[p.children.indexOf(this)] = no; no.parent = p; this.parent = null }
  remove() { if (this.parent) { this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null } }
  addEventListener(tipo, fn, opcoes) { (this.ouvintes.get(tipo) ?? this.ouvintes.set(tipo, []).get(tipo)).push({ fn, once: !!opcoes?.once }) }
  disparar(tipo, evento = {}) {
    const lista = [...(this.ouvintes.get(tipo) ?? [])]
    const ev = { type: tipo, target: this, ...evento }
    for (const o of lista) {
      if (o.once) this.ouvintes.set(tipo, this.ouvintes.get(tipo).filter((x) => x !== o))
      o.fn(ev)
    }
  }
  click() { if (!this.disabled) this.disparar('click') }
  contains(n) { for (; n; n = n.parent) if (n === this) return true; return false }
  focus() { this.doc.activeElement = this }
  casa(seletor) {
    const m = /^([a-z0-9]*)(?:\.([\w-]+))?(?:#([\w-]+))?$/i.exec(seletor)
    if (!m) throw new Error(`seletor não suportado no DOM falso: ${seletor}`)
    const [, tag, cls, id] = m
    return (!tag || this.tagName === tag.toUpperCase()) && (!cls || this.className.split(/\s+/).includes(cls)) && (!id || this.getAttribute('id') === id || this.id === id)
  }
  querySelectorAll(seletor) {
    const r = []
    const ir = (n) => { for (const c of n.children) { if (c.casa(seletor)) r.push(c); ir(c) } }
    ir(this)
    return r
  }
  querySelector(seletor) { return this.querySelectorAll(seletor)[0] ?? null }
  // <dialog>
  // Como o navegador: showModal() num diálogo fora do documento ou já aberto lança InvalidStateError.
  showModal() {
    if (!this.isConnected || this.open) throw Object.assign(new Error('InvalidStateError'), { name: 'InvalidStateError' })
    this.open = true
    this.doc.topo.push(this)
  }
  // O evento close é enfileirado (tarefa assíncrona), não síncrono: open já é false quando ele chega.
  close() {
    if (!this.open) return
    this.open = false
    this.doc.topo = this.doc.topo.filter((d) => d !== this)
    queueMicrotask(() => this.disparar('close'))
  }
}

export function criarDocumentoFalso() {
  const doc = {
    topo: [], activeElement: null,
    createElement: (tag) => new NoFalso(doc, tag),
    createElementNS: (_ns, tag) => new NoFalso(doc, tag),
    getElementById(id) {
      const achar = (n) => { for (const c of n.children) { if (c.id === id) return c; const r = achar(c); if (r) return r } return null }
      return achar(doc.raiz)
    },
    querySelectorAll: (s) => doc.raiz.querySelectorAll(s),
    querySelector: (s) => doc.raiz.querySelector(s),
    // Escape: o navegador fecha só o diálogo modal de cima.
    teclarEscape() {
      const d = doc.topo[doc.topo.length - 1]
      if (!d) return
      d.disparar('cancel')
      d.close()
    },
  }
  doc.raiz = new NoFalso(doc, 'html')
  doc.body = new NoFalso(doc, 'body')
  doc.raiz.append(doc.body)
  return doc
}
