// O <template id="conta-eu"> de index.html (a página Eu, de conta/perfil.html do kit) e o código que o usa.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const i = html.indexOf('<template id="conta-eu">')
const modelo = html.slice(i, html.indexOf('</template>', i))
const codigo = readFileSync(new URL('./eu.js', import.meta.url), 'utf8')

describe('template conta-eu', () => {
  it('é div.conta-v5.conta-pagina com <main> e dialog#ficha, sem o cabeçalho nem o rodapé da prévia', () => {
    expect(modelo).toMatch(/<div class="conta-v5 conta-pagina">/)
    expect(modelo).toContain('<main>')
    expect(modelo).toMatch(/<dialog id="ficha" aria-labelledby="tituloFicha">/)
    for (const proibido of ['<header', '<footer', 'class="marca"', 'class="modo"', 'id="visita"', 'id="voltar"', 'id="tema"', 'class="links"', '<script', 'Ajustes de demonstração', 'Prévia com dados fictícios']) {
      expect(modelo, proibido).not.toContain(proibido)
    }
  })
  it('tem todos os ids que eu.js procura', () => {
    const ids = new Set([...modelo.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))
    const usados = new Set([...codigo.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]))
    for (const id of usados) expect(ids.has(id), id).toBe(true)
  })
  it('o filtro tem as quatro situações e o link da coleção é #/eu?emblemas', () => {
    expect(modelo).toContain('<option value="todos">Todos</option><option value="pendente">Em validação</option><option value="aberto">Em aberto</option><option value="resolvido">Resolvidos</option>')
    expect(modelo).toContain('href="#/eu?emblemas" id="todosSelos"')
    expect(modelo).toContain('Minha conta')
    expect(modelo).not.toMatch(/<details id="ajustesEu" open/)
  })
  it('os campos de apelido mantêm a regra da referência (3 a 20, letras, números, ponto, traço e sublinhado)', () => {
    expect(modelo).toContain('minlength="3" maxlength="20"')
    expect(modelo).toContain('pattern="[\\p{L}0-9_.\\-]{3,20}"')
  })
})

describe('telas/eu.js', () => {
  it('não usa innerHTML nem insertAdjacentHTML', () => {
    expect(codigo).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML/)
  })
})

describe('exclusão de conta (auditoria I-05)', () => {
  it('o aviso diz o que é apagado e o que continua', () => {
    expect(html).toContain('<small id="avisoExcluir">Isso apaga seu e-mail, seu apelido e seus emblemas. Seus relatos e descrições continuam no mapa, sem identificação, e suas fotos deixam de aparecer. Não dá para desfazer.</small>')
    expect(html).not.toContain('seus dados pessoais')
  })
})

describe('perfil público e coleção', () => {
  const j = html.indexOf('<template id="conta-publico">')
  const publico = html.slice(j, html.indexOf('</template>', j))
  const perfil = readFileSync(new URL('./perfil.js', import.meta.url), 'utf8')
  const ui = readFileSync(new URL('./emblemas-ui.js', import.meta.url), 'utf8')
  it('o template público não tem relatos, filtros, retorno nem atalhos, e tem a ficha', () => {
    expect(publico).toMatch(/<div class="conta-v5 conta-pagina">/)
    expect(publico).toContain('<h2 id="titulo" tabindex="-1">Emblemas conquistados</h2>')
    expect(publico).toContain('<dialog id="ficha" aria-labelledby="tituloFicha">')
    for (const proibido of ['id="historico"', 'id="filtros"', 'id="retorno"', 'id="atalhoPub"', 'Meus relatos', 'Compartilhar', 'id="painelEu"']) {
      expect(publico, proibido).not.toContain(proibido)
    }
  })
  it('perfil.js só usa ids do template público e o texto fixo "Juntos de Olho · Jundiaí" (I-29: o app não sabe onde a pessoa mora)', () => {
    const ids = new Set([...publico.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))
    for (const id of new Set([...perfil.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]))) expect(ids.has(id), id).toBe(true)
    expect(perfil).toContain("'Juntos de Olho · Jundiaí'")
    expect(perfil).not.toContain("'Jundiaí, SP'")
    expect(perfil).not.toContain('Dados de exemplo')
  })
  it('perfil.js e emblemas-ui.js não usam innerHTML nem chamam meus_emblemas', () => {
    for (const fonte of [perfil, ui]) {
      expect(fonte).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML/)
      expect(fonte).not.toMatch(/meusEmblemas|meus_emblemas/)
    }
  })
  it('perfil.js: id que não é uuid não consulta, erro tem "Tentar de novo", título do kit e fecha a ficha ao sair', () => {
    expect(perfil).toMatch(/UUID\.test/)
    expect(perfil).toContain("'Tentar de novo'")
    expect(perfil).toContain("'Perfil público · Juntos de Olho'")
    expect(perfil).toMatch(/ficha\?\.open\) ficha\.close\(\)/)
  })
  it('acoesFicha oferece "Compartilhar conquista" só com nível >= 1 (emblema bloqueado não tem)', () => {
    expect(codigo).toMatch(/const acoesFicha = \(e\) => \(e\.nivel >= 1 \? \[botaoCompartilhar\(e\)\] : \[\]\)/)
  })
})
