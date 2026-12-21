// Peças compartilhadas por capturas.mjs, comparar.mjs e comparar-mapa.mjs: Playwright, vite preview, banco local e comparação de imagens.
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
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

// Filtro SQL: problemas que não são da fixture de teste:rodolfo (Rodolfo e os vizinhos sintéticos). As provas
// que escolhem "o primeiro problema aberto" usam isto, para o resultado não mudar com Rodolfo no banco.
export const SEM_FIXTURE_RODOLFO = "not exists (select 1 from relatos r join auth.users u on u.id = r.usuario_id where r.problema_id = problemas.id and u.email in ('rodolfo@teste.local', 'vizinho_a_teste@teste.local', 'vizinho_b_teste@teste.local'))"

export function primeiroProblema() {
  const out = execFileSync('docker', ['exec', '-i', process.env.DB_CONTAINER || 'supabase_db_estamos-de-olho', 'psql', '-U', 'postgres', '-d', 'postgres',
    '-At', '-c', "select id from problemas where status='aberto' and " + SEM_FIXTURE_RODOLFO + " order by id limit 1"], { encoding: 'utf8' }).trim()
  if (!out) throw new Error('Nenhum problema aberto: rode `npm run teste:criar`.')
  return out
}

// Consulta no Postgres do Supabase local (psql no contêiner). Devolve o texto (-At).
export function sqlLocal(q) {
  return execFileSync('docker', ['exec', '-i', process.env.DB_CONTAINER || 'supabase_db_estamos-de-olho', 'psql', '-U', 'postgres', '-d', 'postgres',
    '-At', '-c', q], { encoding: 'utf8' }).trim()
}

// Diferença entre duas imagens PNG, medida num canvas do navegador (`pagina`, uma página qualquer).
// Conta os pixels da área comum em que algum canal difere em mais de `tol` (de 255). Devolve as
// medidas e `mapa`, o PNG (base64) da diferença em rosa sobre a imagem `a` esmaecida.
export async function compararImagens(pagina, a, b, tol) {
  const lerB64 = (f) => readFileSync(f).toString('base64')
  return pagina.evaluate(async ({ a64, b64, tol }) => {
    const carregar = (s) => new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = 'data:image/png;base64,' + s })
    const [ia, ib] = await Promise.all([carregar(a64), carregar(b64)])
    const dados = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height) }
    const A = dados(ia); const B = dados(ib)
    const w = Math.min(A.width, B.width); const h = Math.min(A.height, B.height)
    const saida = document.createElement('canvas'); saida.width = w; saida.height = h
    const sx = saida.getContext('2d'); const out = sx.createImageData(w, h)
    let n = 0; let primeira = -1; let ultima = -1
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const pa = (y * A.width + x) * 4; const pb = (y * B.width + x) * 4; const po = (y * w + x) * 4
      let dif = false
      for (let k = 0; k < 4; k++) if (Math.abs(A.data[pa + k] - B.data[pb + k]) > tol) dif = true
      if (dif) {
        n++; if (primeira < 0) primeira = y; ultima = y
        out.data[po] = 255; out.data[po + 1] = 0; out.data[po + 2] = 80; out.data[po + 3] = 255
      } else {
        out.data[po] = A.data[pa]; out.data[po + 1] = A.data[pa + 1]; out.data[po + 2] = A.data[pa + 2]; out.data[po + 3] = 90
      }
    }
    sx.putImageData(out, 0, 0)
    return { larguraA: A.width, alturaA: A.height, larguraB: B.width, alturaB: B.height, pixels: n, area: w * h, primeira, ultima, mapa: saida.toDataURL('image/png').split(',')[1] }
  }, { a64: lerB64(a), b64: lerB64(b), tol })
}

// Avalia cada par contra as explicações ({ id: texto } ou { id: { texto, teto } }): diferença sem
// explicação ou acima do teto (padrão `tetoPadrao`, em % de pixels) reprova. Devolve, por par, o
// texto da coluna Explicação e a lista de falhas ({ nome, ok: false, detalhe }).
export function avaliarPares(resultados, explicacoes, tetoPadrao) {
  const fmt = (n) => n.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
  const avaliados = new Map()
  const falhas = []
  for (const x of resultados) {
    const info = explicacoes[x.id]
    const texto = typeof info === 'string' ? info : info?.texto
    const teto = (typeof info === 'object' && info?.teto) || tetoPadrao
    const mudouTamanho = x.r.alturaA !== x.r.alturaB || x.r.larguraA !== x.r.larguraB
    const identica = x.pct === 0 && !mudouTamanho
    if (!identica && !texto) falhas.push({ nome: `Diferença sem explicação: ${x.id}`, ok: false, detalhe: '' })
    if (x.pct > teto) falhas.push({ nome: `Teto de diferença excedido: ${x.id}`, ok: false, detalhe: `${fmt(x.pct)}% > ${teto}%` })
    const exp = identica ? 'Idêntica.' : `${texto || '**sem explicação**'} (teto ${String(teto).replace('.', ',')}%)`
    avaliados.set(x.id, { exp, teto })
  }
  for (const f of falhas) console.log(`FALHA ${f.nome}${f.detalhe ? ' — ' + f.detalhe : ''}`)
  return { avaliados, falhas }
}
