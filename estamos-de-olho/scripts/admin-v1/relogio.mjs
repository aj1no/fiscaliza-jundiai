// admin-v1:relogio fixar|soltar|provar|estado — o relógio do banco da pilha descartável.
// app.agora() (20261210000100_base.sql) lê o parâmetro app.agora_teste e, sem ele, usa now().
// `fixar` grava o parâmetro no banco (alter database), então toda sessão nova vê a hora fixa,
// inclusive as do PostgREST; o container rest é reiniciado para abrir conexões novas.
// No Supabase local (PG17) o papel postgres não pode gravar esse parâmetro no banco
// ("permission denied to set parameter"): o script tenta postgres e, se for negado, supabase_admin.
// Só na pilha descartável. Quem fixa solta no finally (comRelogioFixo).
import { execFileSync } from 'node:child_process'
import { entrar, lerContas } from './previa.mjs'
import {
  cliente, CONTAINER_REST, ehPrincipal, ErroCurto, exigirContainerDescartavel, lerAmbiente, lit, rodar, sqlDescartavel,
} from './comum.mjs'

// 22/12/2026 15h30 em America/Sao_Paulo, a mesma hora das capturas do kit.
export const AGORA_FIXA = '2026-12-22 15:30:00-03'
export const AGORA_FIXA_ISO = '2026-12-22T15:30:00-03:00'

function alterarBanco(comando) {
  try {
    sqlDescartavel(comando)
    return 'postgres'
  } catch (e) {
    if (!/permission denied/i.test(e.message)) throw e
    sqlDescartavel(comando, { usuario: 'supabase_admin' })
    return 'supabase_admin'
  }
}

function reiniciarRest() {
  execFileSync('docker', ['restart', exigirContainerDescartavel(CONTAINER_REST)], { stdio: 'ignore' })
}

// Espera o PostgREST da pilha responder de novo depois do reinício.
async function esperarRest(url, anon, tentativas = 60) {
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetch(`${url}/rest/v1/`, { headers: { apikey: anon } })
      if (r.status < 500) return
    } catch { /* ainda subindo */ }
    await new Promise((ok) => setTimeout(ok, 500))
  }
  throw new ErroCurto('O PostgREST da pilha descartável não voltou depois do reinício.')
}

export async function fixar(agora = AGORA_FIXA) {
  const papel = alterarBanco(`alter database postgres set app.agora_teste = ${lit(agora)};`)
  reiniciarRest()
  const a = lerAmbiente()
  await esperarRest(a.api_url, a.anon_key)
  return papel
}

export async function soltar() {
  const papel = alterarBanco('alter database postgres reset app.agora_teste;')
  reiniciarRest()
  const a = lerAmbiente()
  await esperarRest(a.api_url, a.anon_key)
  return papel
}

// A hora em que o relógio está fixado, ou 'solto'.
export const relogioFixado = () => sqlDescartavel("select coalesce(nullif(current_setting('app.agora_teste', true), ''), 'solto')")

// Deixa o relógio como pedido: solto, ou fixado na hora dada.
export async function porRelogio(hora = 'solto') {
  if (hora !== relogioFixado()) await (hora === 'solto' ? soltar() : fixar(hora))
}

// Hora vista por uma sessão nova de psql (ISO em UTC).
export const agoraSql = () => sqlDescartavel("select to_char(app.agora() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')")

// A hora que o painel recebe: admin_sessao().agora, com a sessão aal2 do dono de teste.
export async function agoraDaSessao(sessao) {
  const a = lerAmbiente()
  const c = cliente(a.api_url, a.anon_key)
  const posta = await c.auth.setSession({ access_token: sessao.access_token, refresh_token: sessao.refresh_token })
  if (posta.error) throw new ErroCurto(`sessão do dono de teste: ${posta.error.message}`)
  const { data, error } = await c.rpc('admin_sessao')
  if (error || !data?.agora) throw new ErroCurto(`admin_sessao: ${error?.message ?? 'sem agora'}`)
  return new Date(data.agora).toISOString().replace('.000Z', 'Z')
}

// Hora vista por uma sessão do PostgREST sem conta (comando `estado`, que não depende das contas de teste):
// função de sonda criada só durante a prova, só na pilha descartável, e apagada no fim.
export async function agoraHttp() {
  const a = lerAmbiente()
  sqlDescartavel(`
create or replace function public.jdo_admin_v1_sonda_relogio() returns text
language sql stable security definer set search_path = public, app, pg_temp
as $$ select to_char(app.agora() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') $$;
revoke all on function public.jdo_admin_v1_sonda_relogio() from public;
grant execute on function public.jdo_admin_v1_sonda_relogio() to anon;
notify pgrst, 'reload schema';`)
  try {
    for (let i = 0; i < 40; i++) {
      const r = await fetch(`${a.api_url}/rest/v1/rpc/jdo_admin_v1_sonda_relogio`, {
        method: 'POST', headers: { apikey: a.anon_key, 'content-type': 'application/json' }, body: '{}',
      })
      if (r.ok) return await r.json()
      await new Promise((ok) => setTimeout(ok, 250))
    }
    throw new ErroCurto('A sonda do relógio não respondeu pelo PostgREST.')
  } finally {
    sqlDescartavel("drop function if exists public.jdo_admin_v1_sonda_relogio(); notify pgrst, 'reload schema';")
  }
}

// Roda fn com o relógio fixo e solta no fim, mesmo com erro.
export async function comRelogioFixo(fn, agora = AGORA_FIXA) {
  await fixar(agora)
  try {
    return await fn()
  } finally {
    await soltar()
  }
}

// Prova: com o relógio fixo, psql, PostgREST e admin_sessao() veem 18:30Z; depois de soltar, os três voltam
// à hora real. Precisa das contas de teste (admin-v1:contas).
export async function provar() {
  const esperado = new Date(AGORA_FIXA_ISO).toISOString().replace('.000Z', 'Z')
  const dono = await entrar(lerContas().dono_teste)
  let papel
  const fixo = await comRelogioFixo(async () => {
    papel = sqlDescartavel("select coalesce(nullif(current_setting('app.agora_teste', true), ''), '')")
    return { sql: agoraSql(), http: await agoraHttp(), sessao: await agoraDaSessao(dono) }
  })
  const solto = { sql: agoraSql(), http: await agoraHttp(), sessao: await agoraDaSessao(dono) }
  const vias = ['sql', 'http', 'sessao']
  const ok = vias.every((v) => fixo[v] === esperado) && vias.every((v) => solto[v] !== esperado)
  return { ok, esperado, parametro: papel, fixo, solto }
}

const COMANDOS = {
  fixar: async () => console.log(`Relógio fixo em ${AGORA_FIXA} (gravado por ${await fixar()}).`),
  soltar: async () => console.log(`Relógio solto (por ${await soltar()}).`),
  estado: async () => console.log(`app.agora(): psql ${agoraSql()} · PostgREST ${await agoraHttp()}`),
  provar: async () => {
    const p = await provar()
    console.log(JSON.stringify(p))
    if (!p.ok) throw new ErroCurto('A prova do relógio falhou.')
  },
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const cmd = process.argv[2]
    if (!COMANDOS[cmd]) throw new ErroCurto('Uso: node relogio.mjs fixar|soltar|provar|estado')
    lerAmbiente()
    await COMANDOS[cmd]()
  })
}
