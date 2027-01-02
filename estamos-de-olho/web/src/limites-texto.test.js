import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { preencherLimites } from './limites-texto.js'

const el = (limite, texto) => ({ dataset: { limite }, textContent: texto })
const raiz = (...es) => ({ querySelectorAll: () => es })

describe('preencherLimites (auditoria C-17)', () => {
  it('troca os dois números pelos da configuração, no formato pt-BR', () => {
    const r = el('raio', '150'), p = el('precisao', '100')
    preencherLimites(raiz(r, p), { raioM: 1200, precisaoMaxM: 80 })
    expect(r.textContent).toBe('1.200')
    expect(p.textContent).toBe('80')
  })
  it('sem leitura (ou valor inválido) mantém os números de hoje', () => {
    for (const l of [undefined, null, {}, { raioM: NaN, precisaoMaxM: 0 }, { raioM: -1 }]) {
      const r = el('raio', '150'), p = el('precisao', '100')
      preencherLimites(raiz(r, p), l)
      expect([r.textContent, p.textContent]).toEqual(['150', '100'])
    }
  })
  it('o markup de "Dados do mapa" mantém as mesmas palavras, com os números dentro de spans', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
    const i = html.indexOf('<template id="v5-info">')
    const t = html.slice(i, html.indexOf('</template>', i)).replace(/\s+/g, ' ')
    expect(t).toContain('Para relatar, você precisa estar a até <span data-limite="raio">150</span> m do problema, com margem de erro do GPS de até <span data-limite="precisao">100</span> m. A localização é conferida novamente ao salvar.')
  })
})
