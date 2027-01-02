// O painel de verdade contra a pilha descartável, para o E2E (e2e/) e as capturas (capturar.mjs):
// - build do web/ com a URL e a chave anônima da pilha, numa pasta temporária (o dist/ de uso não muda);
// - `vite preview` numa porta livre, com a CSP do build;
// - sessões reais das contas de teste (senha e, para aal2, TOTP), postas no armazenamento do navegador
//   como o supabase-js as guarda. Senha, segredo, código e token nunca são impressos.
import { spawn, spawnSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { totp } from '../teste/admin-mfa.mjs'
import { ARQUIVO_CONTAS, cliente, DIR_TRABALHO, ErroCurto, exigirUrlDescartavel, lerAmbiente, portaLivre, statusDescartavel, WEB } from './comum.mjs'

export const DIST = join(DIR_TRABALHO, 'web-dist')
const VITE = join(WEB, 'node_modules', 'vite', 'bin', 'vite.js')
export const { chromium } = createRequire(join(WEB, 'package.json'))('playwright')

export function construir() {
  const a = lerAmbiente()
  const r = spawnSync(process.execPath, [VITE, 'build', '--outDir', DIST, '--emptyOutDir', '--logLevel', 'error'], {
    cwd: WEB, encoding: 'utf8', env: { ...process.env, VITE_SUPABASE_URL: a.api_url, VITE_SUPABASE_ANON_KEY: a.anon_key },
  })
  if (r.status !== 0) throw new ErroCurto('vite build falhou: ' + String(r.stderr || r.stdout).slice(0, 500))
  return DIST
}

// Sobe a prévia do build da pilha descartável. Devolve { base, parar }.
export async function subirPrevia({ reconstruir = true } = {}) {
  if (reconstruir || !existsSync(join(DIST, 'admin.html'))) construir()
  const porta = await portaLivre()
  const vite = spawn(process.execPath, [VITE, 'preview', '--outDir', DIST, '--host', '127.0.0.1', '--port', String(porta), '--strictPort'],
    { cwd: WEB, stdio: 'ignore' })
  const base = `http://127.0.0.1:${porta}/`
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base + 'admin.html')).ok) return { base, parar: () => vite.kill() } } catch { /* subindo */ }
    await new Promise((r) => setTimeout(r, 100))
  }
  vite.kill()
  throw new ErroCurto('vite preview não subiu.')
}

export function lerContas() {
  if (!existsSync(ARQUIVO_CONTAS)) throw new ErroCurto('Sem contas de teste: rode "npm run admin-v1:contas" antes.')
  const { api_url: url, contas } = JSON.parse(readFileSync(ARQUIVO_CONTAS, 'utf8'))
  exigirUrlDescartavel(url)
  return Object.fromEntries(contas.map((c) => [c.nome, c]))
}

export const codigoDe = (conta) => totp(conta.totp)
export const aalDe = (sessao) => JSON.parse(Buffer.from(sessao.access_token.split('.')[1], 'base64url').toString('utf8')).aal

// Entra com a senha (aal1) e, com nivel 'aal2', confirma o TOTP. O Auth local limita as tentativas por
// minuto: um 429 espera e tenta de novo.
export async function entrar(conta, nivel = 'aal2') {
  const a = lerAmbiente()
  const c = cliente(a.api_url, a.anon_key)
  const insistir = async (fn) => {
    for (let i = 0; ; i++) {
      const r = await fn()
      if (r.error?.status !== 429 || i >= 5) return r
      await new Promise((ok) => setTimeout(ok, 61000))
    }
  }
  const e = await insistir(() => c.auth.signInWithPassword({ email: conta.email, password: conta.senha }))
  if (e.error) throw new ErroCurto(`entrar ${conta.nome}: ${e.error.message}`)
  if (nivel === 'aal2') {
    const v = await insistir(() => c.auth.mfa.challengeAndVerify({ factorId: conta.fator, code: codigoDe(conta) }))
    if (v.error) throw new ErroCurto(`segunda etapa de ${conta.nome}: ${v.error.message}`)
  }
  const { data } = await c.auth.getSession()
  if (aalDe(data.session) !== nivel) throw new ErroCurto(`${conta.nome}: sessão em ${aalDe(data.session)}, esperado ${nivel}`)
  return data.session
}

// A sessão de um morador da semente, que não tem login: o token é assinado aqui, com o segredo da pilha descartável. Não escreve
// nada no banco. Só aal1: nunca serve para o painel.
export function sessaoDoMorador(id) {
  const { segredo } = statusDescartavel()
  if (!segredo) throw new ErroCurto('A pilha descartável não disse o segredo dos tokens.')
  const agora = Math.floor(Date.now() / 1000)
  const corpo = [{ alg: 'HS256', typ: 'JWT' }, { sub: id, role: 'authenticated', aud: 'authenticated', aal: 'aal1', iat: agora, exp: agora + 3600 }]
    .map((x) => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.')
  const token = `${corpo}.${createHmac('sha256', segredo).update(corpo).digest('base64url')}`
  return { access_token: token, refresh_token: 'sem-renovacao', token_type: 'bearer', expires_in: 3600, expires_at: agora + 3600, user: { id, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }
}

// Chave do supabase-js: sb-<primeiro trecho do host>-auth-token.
export const chaveDaSessao = () => `sb-${new URL(lerAmbiente().api_url).hostname.split('.')[0]}-auth-token`
export const armazenamentoCom = (base, sessao) => ({
  cookies: [],
  origins: sessao ? [{ origin: new URL(base).origin, localStorage: [{ name: chaveDaSessao(), value: JSON.stringify(sessao) }] }] : [],
})

export async function abrirNavegador(canal, args = [], opcoes = {}) {
  try {
    return await chromium.launch({ channel: canal, headless: true, args, ...opcoes })
  } catch (e) {
    throw new ErroCurto(`Não abri o navegador ${canal}: ${String(e.message).split('\n')[0]}`)
  }
}
