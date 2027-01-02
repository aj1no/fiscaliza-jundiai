// admin-v1:ambiente subir|derrubar|recriar|estado — a pilha Supabase descartável das provas do painel.
// - Copia supabase/ (migrações, testes, reversões, config) para uma pasta temporária, com
//   project_id "jdo-admin-v1" e as portas 5532x no lugar das 5432x.
// - Sobe com `npx supabase start --workdir <tmp>`, que aplica todas as migrações num banco novo.
// - Grava scripts/admin-v1/.ambiente.json (git-ignorado) só com a URL e a chave anônima locais.
//   A chave de serviço nunca vai para arquivo: quem precisa lê do status, em memória.
// A pilha de uso (supabase_*_estamos-de-olho, 5432x) não é tocada.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  API_URL, ARQUIVO_AMBIENTE, ARQUIVO_CONTAS, CONTAINER_DB, containersDescartaveis, DIR_TRABALHO, ehPrincipal, ErroCurto,
  exigirUrlDescartavel, PILHA_PARADA, PORTAS, PROJETO, RAIZ, rodar, sqlDescartavel, statusDescartavel,
  supabaseDescartavel,
} from './comum.mjs'

// Serviços que as provas não usam: ficam de fora para poupar memória.
export const EXCLUIDOS = ['studio', 'postgres-meta', 'imgproxy', 'logflare', 'vector', 'edge-runtime', 'realtime', 'supavisor']

// Troca o project_id e as portas 5432x por 5532x no config.jsonc. Recusa se sobrar alguma 5432x.
export function configDescartavel(texto) {
  let t = texto.replace(/"project_id"\s*:\s*"[^"]*"/, `"project_id": "${PROJETO}"`)
  t = t.replace(/\b5432(\d)\b/g, '5532$1')
  if (/\b5432\d\b/.test(t) || !t.includes(`"project_id": "${PROJETO}"`)) throw new ErroCurto('config.jsonc: troca de portas incompleta.')
  for (const [nome, porta] of Object.entries({ api: PORTAS.api, db: PORTAS.db, shadow: PORTAS.shadow })) {
    if (!t.includes(String(porta))) throw new ErroCurto(`config.jsonc: porta ${nome} ${porta} ausente.`)
  }
  return t
}

// Copia supabase/ para a pasta de trabalho (sem o estado local do CLI) e ajusta o config.
export function prepararPasta() {
  const origem = join(RAIZ, 'supabase')
  const destino = join(DIR_TRABALHO, 'supabase')
  rmSync(destino, { recursive: true, force: true })
  mkdirSync(DIR_TRABALHO, { recursive: true })
  cpSync(origem, destino, {
    recursive: true,
    filter: (f) => !/[\\/]supabase[\\/](\.temp|\.branches)([\\/]|$)/.test(f),
  })
  const cfg = join(destino, 'config.jsonc')
  writeFileSync(cfg, configDescartavel(readFileSync(cfg, 'utf8')))
  return destino
}

export function estaDePe() {
  const c = containersDescartaveis()
  return Boolean(c[CONTAINER_DB]?.startsWith('Up'))
}

function gravarAmbiente() {
  const { url, anon } = statusDescartavel()
  exigirUrlDescartavel(url)
  writeFileSync(ARQUIVO_AMBIENTE, JSON.stringify({
    projeto: PROJETO, api_url: url, anon_key: anon, db_container: CONTAINER_DB,
  }, null, 2) + '\n')
  return url
}

export function migracoesAplicadas() {
  return sqlDescartavel('select count(*) || \' \' || max(version) from supabase_migrations.schema_migrations')
}

export function subir() {
  if (estaDePe()) {
    const url = gravarAmbiente()
    console.log(`A pilha ${PROJETO} já está de pé em ${url} (migrações: ${migracoesAplicadas()}).`)
    return
  }
  prepararPasta()
  console.log(`Subindo ${PROJETO} (API ${PORTAS.api}, DB ${PORTAS.db})…`)
  const r = supabaseDescartavel(['start', '-x', EXCLUIDOS.join(',')])
  if (r.status !== 0) {
    const linhas = (r.stderr + '\n' + r.stdout).split(/\r?\n/).filter((l) => /error|failed|port|bind/i.test(l)).slice(0, 5)
    throw new ErroCurto(`supabase start falhou:\n${linhas.join('\n')}`)
  }
  const url = gravarAmbiente()
  console.log(`Pilha ${PROJETO} de pé em ${url}. Migrações: ${migracoesAplicadas()}.`)
}

export function derrubar() {
  if (!existsSync(join(DIR_TRABALHO, 'supabase', 'config.jsonc'))) prepararPasta()
  const r = supabaseDescartavel(['stop', '--no-backup'])
  if (r.status !== 0) throw new ErroCurto('supabase stop falhou: ' + (r.stderr.split(/\r?\n/).find(Boolean) ?? ''))
  rmSync(ARQUIVO_AMBIENTE, { force: true })
  // as contas morreram com os volumes: o arquivo de senhas sai junto
  rmSync(ARQUIVO_CONTAS, { force: true })
  const sobra = Object.keys(containersDescartaveis())
  if (sobra.length) throw new ErroCurto(`Sobraram containers: ${sobra.join(', ')}`)
  console.log(`Pilha ${PROJETO} derrubada (volumes apagados).`)
}

export function recriar() {
  if (estaDePe()) derrubar()
  subir()
}

export function estado() {
  // a trava vem antes de qualquer consulta: API_URL não local é recusada
  if (process.env.API_URL) exigirUrlDescartavel(process.env.API_URL)
  const c = containersDescartaveis()
  const nomes = Object.keys(c)
  if (!estaDePe()) {
    console.log(`Pilha ${PROJETO}: parada${nomes.length ? ` (${nomes.length} containers sem estar de pé)` : ''}.`)
    return { dePe: false }
  }
  const url = gravarAmbiente()
  const relogio = sqlDescartavel("select coalesce(nullif(current_setting('app.agora_teste', true), ''), '(real)')")
  console.log(`Pilha ${PROJETO}: de pé em ${url}; ${nomes.length} containers; migrações ${migracoesAplicadas()}; relógio ${relogio}.`)
  return { dePe: true, url }
}

const COMANDOS = { subir, derrubar, recriar, estado }

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const cmd = process.argv[2]
    if (!COMANDOS[cmd]) throw new ErroCurto('Uso: admin-v1:ambiente subir|derrubar|recriar|estado')
    if (cmd !== 'estado' && process.env.API_URL) exigirUrlDescartavel(process.env.API_URL)
    await COMANDOS[cmd]()
  })
}

export { API_URL, PILHA_PARADA }
