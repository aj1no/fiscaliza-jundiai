// Peças comuns dos dados de teste: ambiente local, trava de host, psql via docker e cliente.
// Os dados de teste só existem no Supabase local, nunca no publicado.
import { execFileSync, execSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// estamos-de-olho/, onde o Supabase CLI precisa rodar
export const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
export const CONTAINER_DB = 'supabase_db_estamos-de-olho'
export const SO_LOCAL = 'Os dados de teste só rodam no Supabase local.'
const PARADO = 'O Supabase local não está respondendo. Suba com "npx supabase start" em estamos-de-olho/.'

// Erro com mensagem pronta para a pessoa: o script mostra só ela, sem stack trace.
export class ErroCurto extends Error {}

// true só para 127.0.0.1 e localhost, com comparação exata do host.
export function hostLocal(url) {
  try {
    const host = new URL(url).hostname
    return host === '127.0.0.1' || host === 'localhost'
  } catch {
    return false
  }
}

// URL e chaves do Supabase local, lidas de `npx supabase status -o json`.
// API_URL no ambiente pode trocar a URL, mas passa pela mesma trava.
export function ambienteLocal() {
  if (process.env.API_URL && !hostLocal(process.env.API_URL)) {
    throw new ErroCurto(SO_LOCAL)
  }
  let status
  try {
    const saida = execSync('npx supabase status -o json', {
      cwd: RAIZ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    })
    status = JSON.parse(saida.slice(saida.indexOf('{')))
  } catch {
    throw new ErroCurto(PARADO)
  }
  const url = process.env.API_URL || status.API_URL
  if (!hostLocal(url)) {
    throw new ErroCurto(SO_LOCAL)
  }
  if (!status.ANON_KEY || !status.SERVICE_ROLE_KEY) {
    throw new ErroCurto(PARADO)
  }
  return { url, anon: status.ANON_KEY, service: status.SERVICE_ROLE_KEY }
}

// Roda SQL no banco local como postgres e devolve a saída (-At: sem cabeçalho nem alinhamento).
export function sql(texto) {
  try {
    return execFileSync('docker', [
      'exec', '-i', CONTAINER_DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-q',
      '-v', 'ON_ERROR_STOP=1',
    ], { input: texto, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  } catch (e) {
    const detalhe = String(e.stderr ?? '').trim()
    if (/not running|No such container|cannot connect|error during connect|is the docker daemon/i.test(detalhe)
        || e.code === 'ENOENT') {
      throw new ErroCurto(PARADO)
    }
    throw new ErroCurto('Erro no banco: ' + (detalhe.split(/\r?\n/)[0] || e.message))
  }
}

// Literal SQL seguro para texto.
export const lit = (v) => `'${String(v).replaceAll("'", "''")}'`

// SQL que apaga as notas do painel feitas em ocorrências de teste (quais: consulta de ids de problemas), para
// rodar antes de apagar as ocorrências, na mesma transação e só por sql(), que fala com o container local.
// A tabela é só de acréscimo e segura a ocorrência: o gatilho sai e volta na mesma transação.
export const apagarNotasDosProblemas = (quais) => `
do $notas$ begin
  if to_regclass('app.admin_notas') is not null then
    alter table app.admin_notas disable trigger user;
    delete from app.admin_notas where problema_id in (${quais});
    alter table app.admin_notas enable trigger user;
  end if;
end $notas$;`

// supabase-js vem de web/node_modules.
const requireWeb = createRequire(new URL('../../web/package.json', import.meta.url))
export function cliente(url, chave) {
  const { createClient } = requireWeb('@supabase/supabase-js')
  return createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } })
}

// Verdadeiro quando o arquivo é o script chamado pelo node (e não importado).
// (sem diferença de maiúsculas: no Windows a letra do disco pode vir de um jeito ou de outro)
export const ehPrincipal = (metaUrl) =>
  Boolean(process.argv[1])
  && pathToFileURL(resolve(process.argv[1])).href.toLowerCase() === metaUrl.toLowerCase()

// Roda o script e, em caso de erro, mostra uma mensagem curta e sai com código 1.
export async function rodar(fn) {
  try {
    await fn()
  } catch (e) {
    const msg = e instanceof ErroCurto ? e.message
      : /fetch failed|ECONNREFUSED|ECONNRESET/i.test(String(e?.message) + String(e?.cause?.code)) ? PARADO
      : 'Falhou: ' + (e?.message ?? String(e))
    console.error(msg)
    process.exit(1)
  }
}
