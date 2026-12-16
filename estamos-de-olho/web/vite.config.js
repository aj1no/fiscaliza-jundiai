import { defineConfig, loadEnv } from 'vite'
import { politicaCsp } from './src/csp.js'

// Só no build: põe a CSP no index.html publicado.
const csp = (env) => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml: (html) => html.replace(
    '<meta charset="UTF-8" />',
    `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${politicaCsp(env)}" />`,
  ),
})

export default defineConfig(({ mode }) => ({
  plugins: [csp(loadEnv(mode, process.cwd(), 'VITE_'))],
  test: {
    environment: 'node',
    // os testes dos scripts de dados de teste ficam fora de web/
    include: ['src/**/*.test.js', '../scripts/teste/*.test.js', '../scripts/fotos/*.test.js'],
  },
}))
