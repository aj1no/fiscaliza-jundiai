import { describe, it, expect } from 'vitest'
import { escopar } from './escopo-css.mjs'

describe('escopo-css: raiz só no primeiro composto', () => {
  it('aceita html, :root e ::view-transition no primeiro composto', () => {
    expect(escopar('html.noite a{color:red}', 'v5')).toContain('html.noite:where(.v5) a')
    expect(escopar(':root{--x:1}', 'v5')).toContain(':root:where(.v5){')
    expect(escopar('html::view-transition-group(root){a:b}', 'v5')).toContain('html:where(.v5)::view-transition-group(root)')
  })
  it('não confunde atributo ou string com o elemento html', () => {
    expect(() => escopar('a[href$=".html"]{x:y}', 'v5')).not.toThrow()
    expect(() => escopar('a[title="html :root"]{x:y}', 'v5')).not.toThrow()
  })
  it('falha quando html aparece depois de um combinador', () => {
    expect(() => escopar('body html{x:y}', 'v5')).toThrow(/"html" fora do primeiro composto/)
    expect(() => escopar('.a > html{x:y}', 'v5')).toThrow(/html/)
  })
  it('falha quando :root aparece depois de um combinador', () => {
    expect(() => escopar('.a :root{x:y}', 'v5')).toThrow(/":root" fora do primeiro composto/)
    expect(() => escopar('a, .b + :root{x:y}', 'v5')).toThrow(/:root/)
  })
  it('falha quando :root ou ::view-transition colam em outro seletor de um composto posterior', () => {
    expect(() => escopar('.a b:root{x:y}', 'v5')).toThrow(/":root" fora/)
    expect(() => escopar('.a b::view-transition-group(root){x:y}', 'v5')).toThrow(/::view-transition/)
    expect(() => escopar('.a b:html{x:y}', 'v5')).not.toThrow()
    expect(() => escopar('.a .html{x:y}', 'v5')).not.toThrow()
  })
  it('falha com ::view-transition fora do primeiro composto ou sem html antes', () => {
    expect(() => escopar('.a ::view-transition-old(root){x:y}', 'v5')).toThrow(/::view-transition/)
    expect(() => escopar('::view-transition-old(root){x:y}', 'v5')).toThrow(/sem html\/:root/)
  })
  it('vale também dentro de @media', () => {
    expect(() => escopar('@media (min-width:1px){.a html{x:y}}', 'v5')).toThrow(/html/)
  })
})

describe('escopo-css: modo conta (página Eu)', () => {
  it('descarta @font-face', () => {
    expect(escopar('@font-face{font-family:Manrope;src:url(marca/manrope.woff2)}\n.a{b:c}', 'conta')).toBe('\n:where(.conta-v5) .a{b:c}')
  })
  it(':root vira :where(.conta-v5) e body vira :where(.conta-v5.conta-pagina)', () => {
    expect(escopar(':root{--a:1}', 'conta')).toBe(':where(.conta-v5){--a:1}')
    expect(escopar('body{x:y}', 'conta')).toBe(':where(.conta-v5.conta-pagina){x:y}')
  })
  it('* vira :where(.conta-v5) * mais :where(.conta-v5)', () => {
    expect(escopar('*{box-sizing:border-box}', 'conta')).toBe(':where(.conta-v5) *,:where(.conta-v5){box-sizing:border-box}')
  })
  it('.dark X vai para um bloco prefers-color-scheme: dark; .dark sozinho vira :where(.conta-v5)', () => {
    expect(escopar('.dark .tag{color:red}', 'conta')).toBe('@media (prefers-color-scheme: dark){:where(.conta-v5) .tag{color:red}}')
    expect(escopar('.dark{--bg:#000}.a{b:c}', 'conta')).toBe(':where(.conta-v5) .a{b:c}@media (prefers-color-scheme: dark){:where(.conta-v5){--bg:#000}}')
  })
  it('lista de seletores mistos separa os .dark dos demais', () => {
    expect(escopar('.a,.dark .b{x:y}', 'conta')).toBe(':where(.conta-v5) .a{x:y}@media (prefers-color-scheme: dark){:where(.conta-v5) .b{x:y}}')
  })
  it('.dark dentro de outro at-rule falha (a regra ficaria morta)', () => {
    expect(() => escopar('@media (max-width:1px){.dark .a{x:y}}', 'conta')).toThrow(/\.dark/)
  })
  it('os demais seletores recebem o prefixo, inclusive dentro de @media', () => {
    expect(escopar('.a>b{x:y}@media(max-width:1px){.c{d:e}}', 'conta')).toBe(':where(.conta-v5) .a>b{x:y}@media(max-width:1px){:where(.conta-v5) .c{d:e}}')
  })
  it('Spartan e Manrope viram as fontes do app', () => {
    expect(escopar('.a{font-family:Spartan}', 'conta')).toContain("font-family:'League Spartan Variable'")
    expect(escopar('.a{font:800 14px/1.2 Manrope,sans-serif}', 'conta')).toContain("'Manrope Variable',sans-serif")
    expect(escopar('.a{b:url(marca/manrope.woff2)}', 'conta')).toContain('marca/manrope.woff2')
  })
  it('url(marca/…) aponta para a pasta pública juntos/marca', () => {
    expect(escopar('.a{background:url(marca/bairro.svg) right}', 'conta')).toContain('url(/juntos/marca/bairro.svg)')
  })
  it('a folha gerada reforça a especificidade de todo seletor (vence o CSS das telas antigas)', async () => {
    const { gerarConta, CABECALHO_CONTA } = await import('./escopo-css.mjs')
    const css = gerarConta('body{z:w}.a,.b{x:y}:root{--c:1}@media (max-width:1px){.d{e:f}}.dark .g{h:i}')
    expect(css).toContain(':root:not(#a):not(#b) :where(.conta-v5) .a,:root:not(#a):not(#b) :where(.conta-v5) .b{x:y}')
    expect(css).toContain(':root:not(#a):not(#b) :where(.conta-v5){--c:1}')
    expect(css).toContain(':root:not(#a):not(#b) :where(.conta-v5.conta-pagina){z:w}')
    expect(css).toContain('@media (max-width:1px){:root:not(#a):not(#b) :where(.conta-v5) .d{e:f}}')
    expect(css).toContain('@media (prefers-color-scheme: dark){:root:not(#a):not(#b) :where(.conta-v5) .g{h:i}}')
    expect(css.slice(CABECALHO_CONTA.length).replaceAll(':root:not(#a):not(#b) :where(.conta-v5', '').includes(':where(.conta-v5')).toBe(false)
  })
  it('ajustes-conta.css só tem seletores com o prefixo reforçado (PREFIXO_CONTA)', async () => {
    const { readFileSync } = await import('node:fs')
    const { PREFIXO_CONTA } = await import('./escopo-css.mjs')
    const css = readFileSync(new URL('../../web/src/v5/ajustes-conta.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    // regras no topo e dentro de @media: o seletor é o texto antes de cada "{" (até a regra anterior), e cada
    // item de uma lista separada por vírgulas (fora de parênteses) é conferido, mesmo em várias linhas
    const listas = [...css.matchAll(/([^{};]+)\{/g)].map((m) => m[1].trim()).filter((sel) => !sel.startsWith('@'))
    const itens = (lista) => {
      const r = []
      let nivel = 0
      let atual = ''
      for (const ch of lista) {
        if (ch === '(') nivel++
        if (ch === ')') nivel--
        if (ch === ',' && nivel === 0) { r.push(atual.trim()); atual = '' } else atual += ch
      }
      return [...r, atual.trim()]
    }
    const seletores = listas.flatMap(itens)
    expect(seletores.length).toBeGreaterThan(5)
    const fora = seletores.filter((sel) => !sel.startsWith(PREFIXO_CONTA) && !sel.startsWith(':root:not(.v5) #tela:has(.conta-v5)'))
    expect(fora).toEqual([])
    // o próprio conferidor pega o segundo item de uma lista sem o prefixo
    expect(itens(`${PREFIXO_CONTA} .a, .b`).filter((sel) => !sel.startsWith(PREFIXO_CONTA))).toEqual(['.b'])
    expect(itens(`${PREFIXO_CONTA} :where(h1, h2)`)).toHaveLength(1)
  })
  it('a folha gerada está em dia com a cópia do kit', async () => {
    const { readFileSync } = await import('node:fs')
    const { gerarConta } = await import('./escopo-css.mjs')
    const ler = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')
    expect(ler('../../web/src/v5/escopo/conta.css')).toBe(gerarConta(ler('../../web/src/v5/conta/perfil.css')))
  })
})
