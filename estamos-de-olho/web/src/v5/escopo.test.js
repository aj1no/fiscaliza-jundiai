import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { escopar, gerar, ARQUIVOS_V5 } from '../../../scripts/v5/escopo-css.mjs'

const ler = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

describe('escopar', () => {
  it('v5: prefixo sem especificidade, raiz e tema no próprio composto', () => {
    const css = ':root { --a: 1 }\n:root.noite { --a: 2 }\nbody, h1 > a { x: y }\n.noite .b { c: d }\n'
      + '@media (max-width: 10px) { :root { e: f } #x:is(.a, .b) { g: h } }\n@font-face { font-family: z }\n'
    expect(escopar(css, 'v5')).toBe(':root:where(.v5) { --a: 1 }\n:root.noite:where(.v5) { --a: 2 }\n'
      + ':where(.v5) body, :where(.v5) h1 > a { x: y }\n:where(:root.v5).noite .b { c: d }\n'
      + '@media (max-width: 10px) { :root:where(.v5) { e: f } :where(.v5) #x:is(.a, .b) { g: h } }\n@font-face { font-family: z }\n')
  })

  it('antigo: só fora da v5; @keyframes e @import intactos', () => {
    const css = "@import 'x.css';\nhtml, body { a: b }\n@keyframes k { from { c: d } }\n.f { content: '{,}' }\n"
    expect(escopar(css, 'antigo')).toBe("@import 'x.css';\nhtml:where(:not(.v5)), :where(:root:not(.v5)) body { a: b }\n"
      + "@keyframes k { from { c: d } }\n:where(:root:not(.v5)) .f { content: '{,}' }\n")
  })

  it('é idempotente', () => {
    const uma = escopar('a { b: c } :root { d: e }', 'antigo')
    expect(escopar(uma, 'antigo')).toBe(uma)
  })
})

describe('folhas do app', () => {
  it.each(ARQUIVOS_V5)('v5/escopo/%s está em dia com a cópia da v5', (nome) => {
    expect(ler(`./escopo/${nome}`)).toBe(gerar(ler(`./${nome}`), nome))
  })

  it('estilo.css antigo tem todo seletor restrito às telas antigas', () => {
    const css = ler('../estilo.css')
    expect(escopar(css, 'antigo')).toBe(css)
  })
})

describe('integracao.css', () => {
  it('todo seletor vale só nas telas da v5', () => {
    const css = ler('./integracao.css')
    expect(escopar(css, 'v5')).toBe(css)
  })
})
