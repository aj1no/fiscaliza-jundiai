// fotos:limpar — retenção das fotos do bucket `fotos`.
// Sem argumentos, só mostra a prévia (total, apagáveis, tamanho e motivo); nada é apagado.
// Com `-- --apagar`, apaga pela API do Storage (remove) só o que fotos_para_limpar() marca como
// apagável, com a chave service_role. Só roda no Supabase local, a não ser com --permitir-remoto
// (e aí URL e chave vêm de API_URL e SERVICE_ROLE_KEY no ambiente).
import { ambienteLocal, cliente, ehPrincipal, ErroCurto, hostLocal, rodar } from '../teste/comum.mjs'

const LOTE = 100

// true para host local; para remoto, só com --permitir-remoto. URL inválida: false.
export function podeRodar(url, argv = []) {
  try {
    new URL(url)
  } catch {
    return false
  }
  return hostLocal(url) || argv.includes('--permitir-remoto')
}

// Resumo das linhas de fotos_para_limpar(): { total, apagaveis, bytesApagaveis, porMotivo },
// com porMotivo[motivo] = { total, apagaveis, bytesApagaveis }. Tamanho ausente conta como 0.
export function resumoLimpeza(linhas = []) {
  const r = { total: 0, apagaveis: 0, bytesApagaveis: 0, porMotivo: {} }
  for (const l of linhas) {
    const m = (r.porMotivo[l.motivo] ??= { total: 0, apagaveis: 0, bytesApagaveis: 0 })
    const bytes = Number(l.bytes) || 0
    r.total++
    m.total++
    if (l.apagavel === true) {
      r.apagaveis++
      m.apagaveis++
      r.bytesApagaveis += bytes
      m.bytesApagaveis += bytes
    }
  }
  return r
}

const tamanho = (b) => (b < 1024 ? `${b} B`
  : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`)

function ambiente(argv) {
  const remoto = process.env.API_URL && !hostLocal(process.env.API_URL)
  if (!remoto) return ambienteLocal()
  if (!podeRodar(process.env.API_URL, argv)) {
    throw new ErroCurto('fotos:limpar só roda no Supabase local (ou com --permitir-remoto).')
  }
  if (!process.env.SERVICE_ROLE_KEY) throw new ErroCurto('Falta SERVICE_ROLE_KEY no ambiente.')
  return { url: process.env.API_URL, service: process.env.SERVICE_ROLE_KEY }
}

async function main() {
  const argv = process.argv.slice(2)
  const apagar = argv.includes('--apagar')
  const env = ambiente(argv)
  const c = cliente(env.url, env.service)

  const { data, error } = await c.rpc('fotos_para_limpar')
  if (error) throw new ErroCurto(`fotos_para_limpar: ${error.message}`)
  const linhas = data ?? []
  const r = resumoLimpeza(linhas)

  console.log(`Fotos fora de uso: ${r.total}. Apagáveis agora: ${r.apagaveis} (${tamanho(r.bytesApagaveis)}).`)
  for (const [motivo, m] of Object.entries(r.porMotivo).sort()) {
    console.log(`  ${motivo}: ${m.total}, apagáveis ${m.apagaveis} (${tamanho(m.bytesApagaveis)})`)
  }
  if (!apagar) {
    console.log('Prévia: nada foi apagado. Para apagar os apagáveis: npm run fotos:limpar -- --apagar')
    return
  }

  const paths = linhas.filter((l) => l.apagavel === true).map((l) => l.path)
  let apagadas = 0
  for (let i = 0; i < paths.length; i += LOTE) {
    const { data: removidas, error: e } = await c.storage.from('fotos').remove(paths.slice(i, i + LOTE))
    if (e) throw new ErroCurto(`Storage remove: ${e.message} (${apagadas} apagadas antes do erro)`)
    apagadas += removidas?.length ?? 0
  }
  console.log(`Apagadas: ${apagadas} de ${paths.length}.`)
}

if (ehPrincipal(import.meta.url)) rodar(main)
