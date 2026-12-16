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
