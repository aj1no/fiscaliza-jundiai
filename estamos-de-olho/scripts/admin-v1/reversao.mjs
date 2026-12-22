// admin-v1:reversao — prova que cada migração do V1 se desfaz e se refaz, só na pilha descartável:
// 1. para cada migração do V1, tira o retrato do catálogo antes dela (db reset --version <anterior>);
// 2. aplica todas (db reset) e tira o retrato completo;
// 3. da última à primeira, roda supabase/reversao/<migração>.sql e confere o retrato contra o de antes dela;
// 4. reaplica as migrações do V1 (psql, em ordem) e confere contra o retrato completo;
// 5. roda o pgTAP inteiro (supabase test db) na pilha descartável.
// Apaga os dados da pilha descartável (semente e contas): rode admin-v1:semear --aplicar depois, se precisar.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { prepararPasta } from './ambiente.mjs'
import {
  DIR_TRABALHO, ehPrincipal, ErroCurto, lerAmbiente, rodar, sqlDescartavel, supabaseDescartavel,
} from './comum.mjs'

export const PRIMEIRA_V1 = '20261222000100'

// Retrato do catálogo de app e public (e dos jobs do pg_cron): funções, colunas, relações com RLS e
// ACL, constraints, índices, gatilhos e policies. Texto estável, uma linha por objeto.
// O corpo das funções entra sem \r: com core.autocrlf, migrações antigas saem do checkout com CRLF e o
// banco guarda o \r; a reversão (LF) devolve o mesmo corpo, só sem o \r.
export const SQL_RETRATO = `
with s(n) as (values ('app'), ('public'))
select linha from (
  select 'func ' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') -> '
         || coalesce(pg_get_function_result(p.oid), '') || ' secdef=' || p.prosecdef::text || ' vol=' || p.provolatile::text
         || ' cfg=' || coalesce(array_to_string(p.proconfig, ','), '') || ' acl=' || coalesce(p.proacl::text, '')
         || ' src=' || md5(replace(p.prosrc, chr(13), '')) as linha
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in (select n from s)
  union all
  select 'col ' || c.table_schema || '.' || c.table_name || '.' || c.column_name || ' ' || c.data_type || ' '
         || c.udt_name || ' null=' || c.is_nullable || ' def=' || coalesce(c.column_default, '')
         || ' ident=' || coalesce(c.identity_generation, '')
    from information_schema.columns c where c.table_schema in (select n from s)
  union all
  select 'rel ' || n.nspname || '.' || r.relname || ' kind=' || r.relkind::text || ' rls=' || r.relrowsecurity::text
         || ' acl=' || coalesce(r.relacl::text, '')
    from pg_class r join pg_namespace n on n.oid = r.relnamespace
   where n.nspname in (select n from s) and r.relkind in ('r', 'v', 'm', 'S', 'p')
  union all
  select 'con ' || n.nspname || '.' || r.relname || '.' || k.conname || ' ' || pg_get_constraintdef(k.oid)
    from pg_constraint k join pg_class r on r.oid = k.conrelid join pg_namespace n on n.oid = r.relnamespace
   where n.nspname in (select n from s)
  union all
  select 'idx ' || i.schemaname || '.' || i.indexname || ' ' || i.indexdef
    from pg_indexes i where i.schemaname in (select n from s)
  union all
  select 'trg ' || n.nspname || '.' || r.relname || '.' || t.tgname || ' ' || pg_get_triggerdef(t.oid)
    from pg_trigger t join pg_class r on r.oid = t.tgrelid join pg_namespace n on n.oid = r.relnamespace
   where not t.tgisinternal and n.nspname in (select n from s)
  union all
  select 'pol ' || schemaname || '.' || tablename || '.' || policyname || ' ' || cmd || ' ' || coalesce(qual, '')
         || ' ' || coalesce(with_check, '') || ' ' || roles::text
    from pg_policies where schemaname in (select n from s) or schemaname = 'storage'
  union all
  select 'cron ' || jobname || ' ' || schedule || ' ' || command from cron.job
) x order by linha collate "C";`

export const retrato = () => sqlDescartavel(SQL_RETRATO)

// Linhas que estão num retrato e não no outro (no máximo `max`).
export function diferenca(a, b, max = 20) {
  const la = new Set(a.split('\n'))
  const lb = new Set(b.split('\n'))
  const so = (x, y) => [...x].filter((l) => !y.has(l))
  return { faltam: so(la, lb).slice(0, max), sobram: so(lb, la).slice(0, max) }
}

// Migrações do repositório, em ordem, e as do V1 (a partir de PRIMEIRA_V1) com a reversão de cada uma.
export function migracoes(dir = join(DIR_TRABALHO, 'supabase')) {
  const todas = readdirSync(join(dir, 'migrations')).filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort()
  const reversoes = new Set(readdirSync(join(dir, 'reversao')))
  const v1 = todas.filter((f) => f.slice(0, 14) >= PRIMEIRA_V1)
  const semReversao = v1.filter((f) => !reversoes.has(f))
  if (semReversao.length) throw new ErroCurto(`Migrações do V1 sem reversão: ${semReversao.join(', ')}`)
  return { todas, v1, dir }
}

function reset(versao) {
  const r = supabaseDescartavel(['db', 'reset', ...(versao ? ['--version', versao] : [])])
  if (r.status !== 0) throw new ErroCurto(`db reset ${versao ?? ''} falhou: ${(r.stderr.split(/\r?\n/).find((l) => /error/i.test(l)) ?? r.stderr.slice(0, 300))}`)
}

const rodarArquivo = (arquivo) => sqlDescartavel(readFileSync(arquivo, 'utf8'))

export async function ciclo({ log = console.log } = {}) {
  lerAmbiente()
  prepararPasta()
  const { todas, v1, dir } = migracoes()
  if (!v1.length) throw new ErroCurto('Nenhuma migração do V1.')
  const resultado = { migracoes: v1, antes: {}, reversao: [], reaplicacao: null, pgtap: null }

  // 1. retrato antes de cada migração do V1
  const antes = {}
  for (const m of v1) {
    const anterior = todas[todas.indexOf(m) - 1]
    reset(anterior.slice(0, 14))
    antes[m] = retrato()
    resultado.antes[m] = { versao: anterior.slice(0, 14), linhas: antes[m].split('\n').length }
    log(`retrato antes de ${m}: ${resultado.antes[m].linhas} linhas (db reset --version ${anterior.slice(0, 14)})`)
  }
  // 2. tudo aplicado
  reset()
  const completo = retrato()
  log(`retrato completo: ${completo.split('\n').length} linhas`)

  // 3. reverte da última à primeira
  for (const m of [...v1].reverse()) {
    rodarArquivo(join(dir, 'reversao', m))
    const d = diferenca(antes[m], retrato())
    const ok = !d.faltam.length && !d.sobram.length
    resultado.reversao.push({ migracao: m, ok, ...d })
    log(`reverter ${m}: ${ok ? 'igual ao retrato de antes' : `DIFERENTE (${d.faltam.length} faltam, ${d.sobram.length} sobram)`}`)
  }

  // 4. reaplica em ordem
  for (const m of v1) rodarArquivo(join(dir, 'migrations', m))
  const d = diferenca(completo, retrato())
  resultado.reaplicacao = { ok: !d.faltam.length && !d.sobram.length, ...d }
  log(`reaplicar ${v1.length} migrações: ${resultado.reaplicacao.ok ? 'igual ao retrato completo' : 'DIFERENTE'}`)

  // 5. pgTAP inteiro
  const t = supabaseDescartavel(['test', 'db'])
  const saida = t.stdout + t.stderr
  const linha = saida.split(/\r?\n/).filter((l) => /^Files=|^Result:/.test(l.trim()))
  resultado.pgtap = { ok: t.status === 0 && /Result: PASS/.test(saida), resumo: linha.join(' ') }
  log(`pgTAP: ${resultado.pgtap.resumo || saida.split(/\r?\n/).slice(-5).join(' ')}`)
  // resultado completo fica na pasta de trabalho (fora do repositório)
  writeFileSync(join(DIR_TRABALHO, 'reversao.json'), JSON.stringify(resultado, null, 2) + '\n')
  return resultado
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const r = await ciclo()
    const ok = r.reversao.every((x) => x.ok) && r.reaplicacao.ok && r.pgtap.ok
    if (!ok) {
      for (const x of [...r.reversao, { migracao: 'reaplicação', ...r.reaplicacao }]) {
        for (const l of x.faltam ?? []) console.log(`  ${x.migracao} falta: ${l}`)
        for (const l of x.sobram ?? []) console.log(`  ${x.migracao} sobra: ${l}`)
      }
      throw new ErroCurto('O ciclo de reversão falhou.')
    }
    console.log('Ciclo aplicar → reverter → reaplicar → pgTAP: OK.')
  })
}
