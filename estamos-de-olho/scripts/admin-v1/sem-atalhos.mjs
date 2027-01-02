// admin-v1:sem-atalhos [pasta] — o build (web/dist) sem atalho de simulação, nome fixo nem chave de serviço.
// - Procura cada termo no nome e no conteúdo de todos os arquivos, já desfeitos os escapes \uXXXX e \xXX do
//   empacotador.
// - Exceção é por arquivo, só para o termo dela, e com o porquê. Uma exceção de trecho tira só o trecho: o
//   mesmo termo em outro lugar do arquivo continua reprovando.
// - Chave de serviço: "service_role", chave sb_secret_ de verdade (o prefixo sozinho é da biblioteca) e JWT
//   cujo conteúdo diz role service_role. A chave anônima é pública e passa.
// Sem argumento, confere web/dist (rode "npm run build" antes). Sai com erro se achar algo.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { ehPrincipal, ErroCurto, rodar, WEB } from './comum.mjs'

export const TERMOS = [
  ['?revisar=', /\?revisar=/],
  ['revisar=', /revisar=/],
  ['revisar lido do endereço', /\.(get|has)\(\s*["'`]revisar["'`]/],
  ['jdo-demo-', /jdo-demo-/],
  ['Dados simulados', /dados simulados/i],
  ['Simulação local', /simulação local/i],
  ['Só ações locais', /só ações locais/i],
  ['simulado:true', /\bsimulado["']?\s*:\s*(true\b|!0)/],
  ['juntos-simulado-', /juntos-simulado-/],
  ['exemplos.png', /exemplos(-[\w-]+)?\.png/],
  ['Rodolfo', /rodolfo/i],
  ['seed', /seed/i],
  ['service_role', /service_role/],
  ['chave sb_secret_', /sb_secret_[A-Za-z0-9_-]{8,}/],
]

export const EXCECOES = [
  { termo: 'seed', arquivo: /^assets\/admin-pdf-[\w-]+\.js$/, porque: 'pdf-lib: semente do gerador de nomes internos do PDF, não é semente de dados' },
  { termo: 'seed', arquivo: /^assets\/exceljs\.min-[\w-]+\.js$/, porque: 'ExcelJS (cópia do kit): gerador de números das bibliotecas de compactação e cifra' },
  { termo: 'Rodolfo', arquivo: /^juntos\/locais\.json$/, trecho: /Praça Dom Rodolfo Ítalo Cherubini/g, porque: 'nome de praça de Jundiaí nos dados do mapa do cidadão' },
]

const desfazerEscapes = (t) => t.replace(/\\u([0-9a-fA-F]{4})|\\x([0-9a-fA-F]{2})/g, (_, u, x) => String.fromCharCode(parseInt(u ?? x, 16)))

function jwtDeServico(texto) {
  for (const [, corpo] of texto.matchAll(/eyJ[\w-]+\.(eyJ[\w-]+)\./g)) {
    try {
      if (JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8')).role === 'service_role') return true
    } catch { /* não é um JWT */ }
  }
  return false
}

export function conferir(pasta) {
  if (!existsSync(join(pasta, 'admin.html'))) throw new ErroCurto('Não achei o build do painel (admin.html). Rode "npm run build" em web/ antes.')
  const achados = []
  let arquivos = 0
  for (const e of readdirSync(pasta, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue
    arquivos++
    const caminho = join(e.parentPath, e.name)
    const nome = relative(pasta, caminho).split('\\').join('/')
    const texto = desfazerEscapes(readFileSync(caminho, 'utf8'))
    for (const [termo, padrao] of TERMOS) {
      let alvo = `${nome}\n${texto}`
      const dela = EXCECOES.filter((x) => x.termo === termo && x.arquivo.test(nome))
      if (dela.some((x) => !x.trecho)) continue
      for (const x of dela) alvo = alvo.replace(x.trecho, '')
      const m = padrao.exec(alvo)
      if (m) achados.push({ arquivo: nome, termo, onde: alvo.slice(Math.max(0, m.index - 30), m.index + 60).replace(/\s+/g, ' ') })
    }
    if (jwtDeServico(texto)) achados.push({ arquivo: nome, termo: 'JWT de serviço', onde: '(não impresso)' })
  }
  return { arquivos, achados }
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const pasta = resolve(process.argv[2] ?? join(WEB, 'dist'))
    const { arquivos, achados } = conferir(pasta)
    // o trecho de um achado de chave não vai para a tela
    for (const a of achados) console.error(`${a.arquivo}: ${a.termo}${/chave|service|JWT/.test(a.termo) ? '' : ` — ${a.onde}`}`)
    if (achados.length) throw new ErroCurto(`sem-atalhos REPROVADO: ${achados.length} achado(s) em ${arquivos} arquivos.`)
    console.log(`sem-atalhos OK: ${arquivos} arquivos, ${TERMOS.length} termos, ${EXCECOES.length} exceções por arquivo.`)
  })
}
