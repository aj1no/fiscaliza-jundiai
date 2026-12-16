// Peças compartilhadas por capturas.mjs e comparar.mjs: Playwright, vite preview e problema de teste.
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

export const WEB = fileURLToPath(new URL('../../web/', import.meta.url))
export const { chromium } = createRequire(WEB + 'x.js')('playwright')

const portaLivre = () => new Promise((ok, falha) => {
  const s = createServer()
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) })
  s.on('error', falha)
})

// Sobe `vite preview` (exige `npm run build` feito). Devolve { base, parar }.
export async function subirPreview() {
  const porta = await portaLivre()
  const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(porta), '--strictPort'],
    { cwd: WEB, stdio: ['ignore', 'pipe', 'pipe'] })
  let pronto = false
  vite.stdout.on('data', (d) => { if (String(d).includes(String(porta))) pronto = true })
  for (let i = 0; i < 100 && !pronto; i++) await new Promise((r) => setTimeout(r, 100))
  if (!pronto) { vite.kill(); throw new Error('vite preview não subiu') }
  return { base: `http://127.0.0.1:${porta}/`, parar: () => vite.kill() }
}

export function primeiroProblema() {
  const out = execFileSync('docker', ['exec', '-i', process.env.DB_CONTAINER || 'supabase_db_estamos-de-olho', 'psql', '-U', 'postgres', '-d', 'postgres',
    '-At', '-c', "select id from problemas where status='aberto' order by id limit 1"], { encoding: 'utf8' }).trim()
  if (!out) throw new Error('Nenhum problema aberto: rode `npm run teste:criar`.')
  return out
}
