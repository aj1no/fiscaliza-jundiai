// Peças comuns das provas do painel administrativo (Kit V1): a pilha Supabase descartável
// (project_id jdo-admin-v1, portas 5532x), a trava de host, o psql dessa pilha, o caminho do kit
// e a escolha de portas livres. Nada aqui toca a pilha local de uso (supabase_*_estamos-de-olho)
// nem banco remoto.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ErroCurto, hostLocal } from '../teste/comum.mjs'

export { cliente, ehPrincipal, ErroCurto, hostLocal, lit, rodar } from '../teste/comum.mjs'

// estamos-de-olho/ e web/
export const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
export const WEB = fileURLToPath(new URL('../../web/', import.meta.url))
export const AQUI = fileURLToPath(new URL('./', import.meta.url))

// Roda e depois faz cada limpeza, em ordem, mesmo que algo falhe no caminho: uma que falha não impede a seguinte. O erro que
// chega a quem chamou é o primeiro; os seguintes são ditos na tela.
export async function comLimpeza(fazer, ...limpezas) {
  let valor
  const erros = []
  try { valor = await fazer() } catch (e) { erros.push(e) }
  for (const limpar of limpezas) try { await limpar() } catch (e) { erros.push(e) }
  for (const e of erros.slice(1)) console.error(`A limpeza também falhou: ${e.message}`)
  if (erros.length) throw erros[0]
  return valor
}

// ===== pilha descartável =====
export const PROJETO = 'jdo-admin-v1'
export const CONTAINER_DB = `supabase_db_${PROJETO}`
export const CONTAINER_REST = `supabase_rest_${PROJETO}`
export const PORTAS = Object.freeze({
  shadow: 55320, api: 55321, db: 55322, studio: 55323, inbucket: 55324, analytics: 55327, pooler: 55329,
  provas: 55326, // a trava das provas (e2e/falhas.mjs); a pilha não a usa
})
export const API_URL = `http://127.0.0.1:${PORTAS.api}`
// Pasta de trabalho da pilha: uma cópia de supabase/ com o project_id e as portas trocados.
// Fica fora do repositório (pasta temporária do sistema).
export const DIR_TRABALHO = join(tmpdir(), PROJETO)
export const ARQUIVO_AMBIENTE = join(AQUI, '.ambiente.json')
export const ARQUIVO_CONTAS = join(AQUI, '.contas.json')

export const SO_DESCARTAVEL = `Este script só roda na pilha descartável ${PROJETO} (127.0.0.1:${PORTAS.api}).`
export const PILHA_PARADA = `A pilha descartável ${PROJETO} não está de pé. Suba com "npm run admin-v1:ambiente -- subir" em web/.`

// ===== portas =====
// Portas que nunca são usadas por prévias e servidores das provas (Global Constraints).
export const PORTAS_PROIBIDAS = Object.freeze([
  5173, 4180, 47832, 47833, 47838, 47839,
  ...Array.from({ length: 10 }, (_, i) => 54320 + i),
  ...Array.from({ length: 10 }, (_, i) => 55320 + i),
])
export const portaProibida = (p) => PORTAS_PROIBIDAS.includes(Number(p))

// Uma porta livre em 127.0.0.1 que não está na lista proibida (o sistema escolhe; se cair numa
// proibida, tenta de novo).
export async function portaLivre(tentativas = 20) {
  for (let i = 0; i < tentativas; i++) {
    const porta = await new Promise((ok, falha) => {
      const s = createServer()
      s.once('error', falha)
      s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) })
    })
    if (!portaProibida(porta)) return porta
  }
  throw new ErroCurto('Não achei porta livre fora da lista proibida.')
}

// ===== kit =====
// O kit é só leitura. O caminho vem de KIT e nunca é gravado em arquivo do repositório.
export function exigirKit(env = process.env) {
  const kit = env.KIT
  if (!kit) throw new ErroCurto('Defina KIT com a pasta do Kit Administrativo V1 (só leitura).')
  if (!existsSync(join(kit, 'referencia', 'painel', 'dash.js')) || !existsSync(join(kit, 'servir.mjs'))) {
    throw new ErroCurto('KIT não aponta para o Kit Administrativo V1 (faltam servir.mjs e referencia/painel/dash.js).')
  }
  return kit
}

// ===== travas =====
// A URL tem de ser local E da pilha descartável (porta 55321). Qualquer outra é recusada.
export function exigirUrlDescartavel(url) {
  if (!hostLocal(url)) throw new ErroCurto(SO_DESCARTAVEL)
  if (Number(new URL(url).port) !== PORTAS.api) throw new ErroCurto(SO_DESCARTAVEL)
  return url
}
// Só os containers da pilha descartável.
export function exigirContainerDescartavel(nome) {
  if (typeof nome !== 'string' || !nome.endsWith(`_${PROJETO}`) || !nome.startsWith('supabase_')) {
    throw new ErroCurto(SO_DESCARTAVEL)
  }
  return nome
}

// ===== psql na pilha descartável =====
// Roda SQL como `usuario` (postgres por padrão) e devolve a saída (-At). Erro vira ErroCurto com a
// primeira linha do psql. comAvisos põe antes o que o banco avisou (os planos de auto_explain).
export function sqlDescartavel(texto, { usuario = 'postgres', container = CONTAINER_DB, at = true, comAvisos = false } = {}) {
  exigirContainerDescartavel(container)
  const r = spawnSync('docker', [
    'exec', '-i', container, 'psql', '-U', usuario, '-d', 'postgres', ...(at ? ['-At'] : []), '-q',
    '-v', 'ON_ERROR_STOP=1',
  ], { input: texto, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (r.error?.code === 'ENOENT') throw new ErroCurto('docker não encontrado.')
  if (r.status !== 0) {
    const detalhe = String(r.stderr ?? '').trim()
    if (/No such container|is not running|cannot connect|error during connect/i.test(detalhe)) throw new ErroCurto(PILHA_PARADA)
    const erro = new ErroCurto('Erro no banco descartável: ' + (detalhe.split(/\r?\n/).find((l) => /ERROR|FATAL/.test(l)) || detalhe.split(/\r?\n/)[0]))
    erro.stderr = detalhe
    throw erro
  }
  return (comAvisos ? String(r.stderr) : '') + String(r.stdout).trim()
}

// Containers da pilha descartável que estão de pé (nome → status).
export function containersDescartaveis() {
  try {
    const saida = execFileSync('docker', ['ps', '-a', '--filter', `name=_${PROJETO}`, '--format', '{{.Names}}\t{{.Status}}'], { encoding: 'utf8' })
    return Object.fromEntries(saida.split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'))
      .filter(([n]) => n.endsWith(`_${PROJETO}`)))
  } catch {
    throw new ErroCurto('docker não respondeu.')
  }
}

// Supabase CLI sobre a pasta de trabalho da pilha descartável (nunca sobre estamos-de-olho/supabase).
export function supabaseDescartavel(args, { saida = 'pipe' } = {}) {
  // Uma linha só, com aspas: no Windows o npx é um .cmd e precisa do shell.
  for (const a of args) if (!/^[\w.,:=-]+$/.test(a)) throw new ErroCurto(`argumento recusado: ${a}`)
  const linha = ['npx', 'supabase', ...args, '--workdir', `"${DIR_TRABALHO}"`].join(' ')
  const r = spawnSync(linha, {
    cwd: RAIZ, encoding: 'utf8', shell: true, stdio: ['ignore', saida, saida], maxBuffer: 64 * 1024 * 1024,
  })
  return { status: r.status, stdout: String(r.stdout ?? ''), stderr: String(r.stderr ?? '') }
}

// URL e chaves da pilha descartável (status do CLI). A chave de serviço fica só em memória.
export function statusDescartavel() {
  const r = supabaseDescartavel(['status', '-o', 'json'])
  const i = r.stdout.indexOf('{')
  if (r.status !== 0 || i < 0) throw new ErroCurto(PILHA_PARADA)
  const s = JSON.parse(r.stdout.slice(i))
  const url = exigirUrlDescartavel(s.API_URL)
  if (!s.ANON_KEY || !s.SERVICE_ROLE_KEY) throw new ErroCurto(PILHA_PARADA)
  return { url, anon: s.ANON_KEY, service: s.SERVICE_ROLE_KEY, segredo: s.JWT_SECRET }
}

// Lê scripts/admin-v1/.ambiente.json (URL e chave anônima local) e passa pela trava.
// API_URL no ambiente pode trocar a URL, mas também passa pela trava.
export function lerAmbiente(env = process.env) {
  if (env.API_URL) exigirUrlDescartavel(env.API_URL)
  if (!existsSync(ARQUIVO_AMBIENTE)) throw new ErroCurto(PILHA_PARADA)
  const a = JSON.parse(readFileSync(ARQUIVO_AMBIENTE, 'utf8'))
  return { ...a, api_url: exigirUrlDescartavel(env.API_URL || a.api_url) }
}
