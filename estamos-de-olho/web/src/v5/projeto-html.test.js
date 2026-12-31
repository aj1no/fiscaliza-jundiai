// Estrutura estática da página "Sobre o projeto" (#v5-projeto em index.html).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { TEXTO_SERVICO } from './textos-servico.js'

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const i = html.indexOf('<template id="v5-projeto">')
const pagina = html.slice(i, html.indexOf('</template>', i))

const texto = (h) => h.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ') // sem as marcas

describe('#v5-projeto', () => {
  it('a marca é o link para o início e o "Voltar ao início" visível saiu', () => {
    expect(pagina).toMatch(/<a\s+class="assinatura"\s+href="#inicio-site"\s+aria-label="Fiscaliza Jundiaí — voltar ao início"\s+title="Voltar ao início"/)
    expect(pagina).not.toContain('class="retorno"')
    expect(pagina).not.toMatch(/>\s*Voltar ao início/)
  })
  it('usa o texto do serviço no lugar do da prévia', () => {
    expect(texto(pagina)).toContain(TEXTO_SERVICO)
    expect(pagina).not.toContain('Esta é uma prévia')
  })
  it('"Fiscaliza Jundiaí", na frase da iniciativa, é o único link para o site principal', () => {
    const links = [...html.matchAll(/<a\s[^>]*fiscalizajundiai\.com\.br[^>]*>[^<]*<\/a>/g)].map((m) => m[0])
    expect(links).toEqual(['<a href="https://fiscalizajundiai.com.br/" target="_blank" rel="noopener">Fiscaliza Jundiaí</a>'])
    expect(pagina).toContain(`iniciativa independente do ${links[0]}. Para relatar`)
  })
  it('licenças fechadas, download do TXT e assinatura única como último filho', () => {
    expect(pagina).toMatch(/<details id="licencas-app">/)
    expect(pagina).toContain('href="licencas.txt" download')
    expect(pagina).toContain('<div id="lista-creditos"></div>')
    for (const s of ['GeoJundiaí', 'SITU', 'colaboradores do OpenStreetMap', 'ODbL', 'Geofabrik']) expect(pagina).toContain(s)
    expect(pagina.match(/autor-app/g)).toHaveLength(1)
    expect(pagina.trimEnd().endsWith('<small class="autor-app">by: <b>Aj1no</b> · <span lang="en">since 2026</span></small>\n      </main>')).toBe(true)
  })
  it('Aj1no só aparece no Sobre', () => {
    expect(html.match(/Aj1no/g)).toHaveLength(1)
  })
})
