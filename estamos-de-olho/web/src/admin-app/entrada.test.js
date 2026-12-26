// Entrada do painel (D1): página própria admin.html; o app cidadão não leva o código do painel.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const ler = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')
const mainCidadao = ler('../main.js')
const html = ler('../../admin.html')
const config = ler('../../vite.config.js')

describe('web/src/main.js (cidadão)', () => {
  it('não importa estaticamente telas/admin.js nem admin-app', () => {
    const estaticos = [...mainCidadao.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1])
    expect(estaticos.length).toBeGreaterThan(5)
    expect(estaticos.filter((m) => /telas\/admin(\.js)?$|admin-app/.test(m))).toEqual([])
    expect(mainCidadao).toMatch(/import\(\s*['"]\.\/telas\/admin\.js['"]\s*\)/)
    expect(mainCidadao).not.toMatch(/admin-app/)
  })
})

describe('web/admin.html', () => {
  it('tem a linha exata do charset (o plugin de CSP depende dela) e carrega admin-app/main.js', () => {
    expect(html).toContain('<meta charset="UTF-8" />')
    expect(html).toMatch(/<script type="module" src="\/src\/admin-app\/main\.js"><\/script>/)
    expect(html).toContain('<html lang="pt-BR">')
  })
  it('tem o shell do kit (aside, nav, #theme, .person, header, #date, #export, #filters, #work, #toast)', () => {
    for (const s of ['<aside>', '<nav', 'id="theme"', 'class="person"', '<header>', 'id="date"', 'id="export"', 'id="filters"', 'id="work"', 'id="toast"', 'class="eyebrow"']) {
      expect(html, s).toContain(s)
    }
  })
  it('o markup estático das telas fica em <template>', () => {
    for (const id of ['tpl-equipe', 'tpl-editor', 'tpl-historico', 'tpl-detalhe']) expect(html, id).toContain(`<template id="${id}">`)
  })
  it('sem atalhos de simulação nem identidade fixa', () => {
    for (const p of ['Rodolfo', 'Dados simulados', 'Só ações locais', 'Cadastros locais', 'Cadastro de demonstração', 'Exemplo', 'example.com', 'jdo-demo', 'localStorage', 'lucide.min.js', 'exemplos.png']) {
      expect(html, p).not.toContain(p)
    }
    expect(html).toContain('O acesso vale depois que a pessoa entrar com este e-mail.')
  })
  it('não registra service worker', () => {
    expect(html).not.toMatch(/serviceWorker|sw\.js/)
  })
})

describe('vite.config.js', () => {
  it('tem as duas entradas', () => {
    expect(config).toMatch(/main:\s*resolve\([^)]*'index\.html'\)/)
    expect(config).toMatch(/admin:\s*resolve\([^)]*'admin\.html'\)/)
  })
})
