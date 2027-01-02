// O painel monta o DOM com no()/textContent e <template>: nada de innerHTML com dados, nada de
// armazenamento do navegador e nenhum atalho de simulação do protótipo.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const RAIZ = fileURLToPath(new URL('.', import.meta.url))
const arquivos = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f)
  return statSync(p).isDirectory() ? arquivos(p) : [p]
})
const codigo = arquivos(RAIZ).filter((f) => /\.(js|css)$/.test(f) && !/\.test\.js$/.test(f) && !/[\\/]vendor[\\/]/.test(f))

describe('web/src/admin-app/**', () => {
  it('tem os módulos do lote 02', () => {
    const nomes = codigo.map((f) => f.slice(RAIZ.length).replace(/\\/g, '/'))
    for (const n of ['main.js', 'sessao.js', 'rotas.js', 'permissoes.js', 'dados.js', 'erros.js', 'formato.js', 'estados.js', 'dialogo.js', 'icones.js', 'shell.js', 'telas/administradores.js', 'telas/historico.js', 'css/dash.css', 'css/administradores.css', 'css/historico.css', 'css/segunda-etapa.css']) {
      expect(nomes, n).toContain(n)
    }
  })
  it.each(codigo.filter((f) => f.endsWith('.js')).map((f) => [f.slice(RAIZ.length), f]))('%s: sem innerHTML, outerHTML, insertAdjacentHTML, document.write nem armazenamento', (_, f) => {
    const s = readFileSync(f, 'utf8')
    for (const proibido of [/\.innerHTML\b/, /\.outerHTML\b/, /insertAdjacentHTML/, /document\.write/, /localStorage/, /sessionStorage/, /createIcons/, /data-lucide/]) {
      expect(s, String(proibido)).not.toMatch(proibido)
    }
  })
  it.each(codigo.map((f) => [f.slice(RAIZ.length), f]))('%s: sem textos de simulação nem identidade fixa', (_, f) => {
    const s = readFileSync(f, 'utf8')
    for (const p of ['Rodolfo', 'Dados simulados', 'Simulação local', 'Só ações locais', 'Cadastros locais', 'neste navegador', 'jdo-demo', 'juntos-simulado-', 'simulado:', 'example.com', 'exemplos.png', '?revisar=']) {
      expect(s, p).not.toContain(p)
    }
  })
})
