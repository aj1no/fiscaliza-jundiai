import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8')

// Trecho do elemento que abre com `abertura` (um id ou classe) até o fechamento da sua tag.
function bloco(abertura, tag) {
  const i = html.indexOf(abertura)
  expect(i, abertura).toBeGreaterThan(-1)
  const ini = html.lastIndexOf('<' + tag, i)
  const fim = html.indexOf('</' + tag + '>', i)
  return html.slice(ini, fim)
}

describe('navegação e cabeçalhos (P1)', () => {
  it('não tem a aba Números', () => {
    expect(html).not.toContain('data-aba="numeros"')
  })
  it('tem exatamente um link do perfil na home, com rótulo e destino', () => {
    expect(html.match(/id="eu-home"/g)).toHaveLength(1)
    const a = bloco('id="eu-home"', 'a')
    expect(a).toContain('aria-label="Eu — Meu perfil"')
    expect(a).toContain('href="#/eu"')
  })
  it('não tem o atalho explorar-mapa', () => {
    expect(html).not.toContain('id="explorar-mapa"')
  })
  it('a chamada principal usa seta e não o +', () => {
    const b = bloco('id="relatar-capa"', 'button')
    expect(b).not.toContain('data-i="plus"')
    expect(b).toContain('<svg')
    const painel = bloco('id="relatar-painel"', 'button')
    expect(painel).not.toContain('data-i="plus"')
    expect(painel).toContain('<svg')
  })
  it('a barra móvel do mapa continua com o +', () => {
    expect(bloco('id="relatar-mapa"', 'button')).toContain('data-i="plus"')
  })
  it('as ações da home não têm o texto "Eu"', () => {
    const acoes = bloco('class="acoesHome"', 'div')
    const visivel = acoes.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ')
    expect(visivel).not.toMatch(/\bEu\b/)
    expect(acoes.indexOf('id="perto"')).toBeLessThan(acoes.indexOf('id="eu-home"'))
  })
  it('o rodapé da home não injeta "Minha conta"', () => {
    const inicio = readFileSync(new URL('./telas/inicio.js', import.meta.url), 'utf8')
    expect(inicio).not.toContain('Minha conta')
    expect(inicio).not.toContain('rodape-link')
    expect(bloco('class="rodape', 'nav')).not.toContain('Minha conta')
  })
  it('o roteador não conhece a aba numeros', () => {
    const m = main.match(/ABA_DA_TELA\s*=\s*\{[^}]*\}/)
    expect(m).toBeTruthy()
    expect(m[0]).not.toMatch(/\bnumeros\b/)
    expect(m[0]).toMatch(/perfil:\s*'eu'/)
  })
})
