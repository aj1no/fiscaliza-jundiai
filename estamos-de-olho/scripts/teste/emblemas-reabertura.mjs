// teste:emblemas-reabertura — duas reaberturas simultâneas (public.relatar) com confirmadores
// cruzados não podem cair em deadlock (40P01) no recálculo dos emblemas.
//
// Cada rodada cria 3 contas sintéticas, em ordem de id: X < Y < Z.
//   P1 (buraco, resolvido ontem): relatado por Z, confirmado por X e Y.
//   P2 (iluminação, resolvido ontem): relatado por X, confirmado por Z.
// A: Z reabre P1 (estorno de X e Y, depois o relato de Z).
// B: X reabre P2 (estorno de Z, depois o relato de X).
// C: outra transação, ainda aberta, recalculando Y (um lançamento de Y, já recalculado).
// Com o recálculo por comando, A trava X e espera Y (C); B trava Z e espera X (A); quando C
// confirma, A pede Z (B): deadlock. Com o recálculo único na hora do commit, em ordem de id, as
// duas esperam a vez e confirmam.
// Nenhuma pode falhar; no fim os dois problemas estão reabertos e os níveis guardados das três
// contas são iguais aos calculados ao vivo. 3 rodadas. Só o Supabase local (psql via docker);
// apaga as contas e os problemas sintéticos no fim.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { ambienteLocal, CONTAINER_DB, ErroCurto, lit, rodar, sql } from './comum.mjs'

const PADRAO = 'reabertura_%@teste.local'
const espera = (ms) => new Promise((r) => setTimeout(r, ms))

// Uma sessão psql aberta, com o código do erro (VERBOSITY verbose: "ERROR:  40P01: ...").
function sessao(nome) {
  const p = spawn('docker', ['exec', '-i', CONTAINER_DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-q'],
    { stdio: ['pipe', 'pipe', 'pipe'] })
  let saida = ''
  let erros = ''
  p.stdout.on('data', (d) => { saida += d })
  p.stderr.on('data', (d) => { erros += d })
  p.stdin.write('\\set VERBOSITY verbose\n')
  return {
    envia: (texto) => p.stdin.write(texto + '\n'),
    viu: (marca) => saida.includes(marca),
    async ate(marca, ms = 30000) {
      const fim = Date.now() + ms
      while (!saida.includes(marca)) {
        if (Date.now() > fim) throw new ErroCurto(`${nome}: a marca ${marca} não chegou em ${ms} ms. ${erros.trim()}`)
        await espera(20)
      }
    },
    erros: () => erros.trim().split(/\r?\n/).filter((l) => /ERROR|FATAL/.test(l)).join(' '),
    fechar: () => new Promise((r) => { p.on('close', r); p.stdin.end() }),
  }
}

function limpar() {
  sql(`
begin;
create temp table _c on commit drop as select id from auth.users where email like ${lit(PADRAO)};
delete from public.problemas where id in (select problema_id from public.pontos_lancamentos
                                           where usuario_id in (select id from _c))
                                or id in (select problema_id from public.relatos where usuario_id in (select id from _c));
delete from public.perfis where id in (select id from _c);
delete from auth.users where id in (select id from _c);
commit;`)
}

const ponto = (norte) => `ST_SetSRID(ST_MakePoint(-46.8978, -23.1857 + ${norte} / 111320.0), 4326)::geography`
const lat = (norte) => -23.1857 + norte / 111320.0

const contaSql = (id, apelido) => `
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values (${lit(id)}::uuid, 'authenticated', 'authenticated', ${lit(`reabertura_${apelido}@teste.local`)},
        now() - interval '60 days', now() - interval '60 days', now() - interval '60 days');
update public.perfis set apelido = ${lit(apelido)} where id = ${lit(id)}::uuid;`

// Problema resolvido ontem, ciclo 1: o relato (com o crédito) e as confirmações (+5) do ciclo.
const problemaSql = (id, cat, norte, relator, confirmadores) => `
insert into public.problemas (id, categoria, ponto, status, criado_em, publicado_em, resolvido_em)
values (${lit(id)}::uuid, '${cat}', ${ponto(norte)}, 'resolvido', now() - interval '10 days',
        now() - interval '9 days', now() - interval '1 day');
insert into public.ciclos (problema_id, numero, inicio, fim)
values (${lit(id)}::uuid, 1, now() - interval '10 days', now() - interval '1 day');
insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em)
values (${lit(id)}::uuid, 1, ${lit(relator)}::uuid, '${cat}', ${ponto(norte)}, now() - interval '10 days');
insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
values (${lit(relator)}::uuid, ${lit(id)}::uuid, 1, 'relato', 10, now() - interval '10 days')
${confirmadores.map((u) => `, (${lit(u)}::uuid, ${lit(id)}::uuid, 1, 'confirmacao', 5, now() - interval '2 days')`).join('')};`

// Reabre p (já conhecido) como a conta u, de pé no próprio ponto do problema.
const reabrirSql = (u, p, cat, norte) => `
begin;
select set_config('request.jwt.claims', ${lit(JSON.stringify({ sub: u, role: 'authenticated', aal: 'aal1' }))}, true);
set local role authenticated;
select public.relatar('${cat}', ${lat(norte)}, -46.8978, ${lat(norte)}, -46.8978, null, null, ${lit(p)}::uuid, null, 10) is not null;
commit;`

const guardadoIgualAoVivo = (u) => sql(`
select (select coalesce(string_agg(codigo || ':' || nivel, ' ' order by codigo), '')
          from app.emblemas_nivel where usuario_id = ${lit(u)}::uuid)
     = (select coalesce(string_agg(codigo || ':' || nivel, ' ' order by codigo), '')
          from app.emblemas_de(${lit(u)}::uuid) where nivel >= 1)`) === 't'

async function rodada(r) {
  const [x, y, z] = [randomUUID(), randomUUID(), randomUUID()].sort()
  const [p1, p2, p3] = [randomUUID(), randomUUID(), randomUUID()]
  const base = 3000 + 1000 * r
  sql(`begin;
${contaSql(x, `reab${r}x`)}${contaSql(y, `reab${r}y`)}${contaSql(z, `reab${r}z`)}
${problemaSql(p1, 'buraco', base, z, [x, y])}
${problemaSql(p2, 'iluminacao', base + 300, x, [z])}
insert into public.problemas (id, categoria, ponto, status, criado_em, publicado_em)
values (${lit(p3)}::uuid, 'calcada', ${ponto(base + 600)}, 'aberto', now() - interval '3 days', now() - interval '3 days');
commit;`)

  const a = sessao('A')
  const b = sessao('B')
  const c = sessao('C')
  try {
    // C: um lançamento de Y, recalculado já (set constraints all immediate) e sem confirmar
    c.envia(`begin;
insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
values (${lit(y)}::uuid, ${lit(p3)}::uuid, 1, 'confirmacao', 5, now());
set constraints all immediate;
\\echo C1`)
    await c.ate('C1')
    a.envia(`${reabrirSql(z, p1, 'buraco', base)}\n\\echo AF`)
    await espera(500)
    if (a.viu('AF')) throw new ErroCurto(`FALHOU rodada ${r}: A não esperou C (sem disputa, a prova não vale)`)
    b.envia(`${reabrirSql(x, p2, 'iluminacao', base + 300)}\n\\echo BF`)
    await espera(500)
    if (b.viu('BF')) throw new ErroCurto(`FALHOU rodada ${r}: B não esperou A (sem disputa, a prova não vale)`)
    c.envia('commit;\n\\echo C2')
    await c.ate('C2')
    await a.ate('AF')
    await b.ate('BF')
  } finally {
    await Promise.all([a.fechar(), b.fechar(), c.fechar()])
  }
  const falhas = [['A', a.erros()], ['B', b.erros()], ['C', c.erros()]].filter(([, e]) => e)
  if (falhas.length) throw new ErroCurto(`FALHOU rodada ${r}: ${falhas.map(([n, e]) => `${n}: ${e}`).join(' | ')}`)
  const reabertos = sql(`select count(*) from public.problemas
 where id in (${lit(p1)}::uuid, ${lit(p2)}::uuid) and status = 'aberto' and ciclo_atual = 2`)
  if (reabertos !== '2') throw new ErroCurto(`FALHOU rodada ${r}: ${reabertos} de 2 problemas reabertos`)
  const estornos = sql(`select count(*) from public.pontos_lancamentos
 where problema_id in (${lit(p1)}::uuid, ${lit(p2)}::uuid) and tipo = 'estorno_confirmacao'`)
  if (estornos !== '3') throw new ErroCurto(`FALHOU rodada ${r}: ${estornos} de 3 estornos`)
  for (const [nome, u] of [['X', x], ['Y', y], ['Z', z]]) {
    if (!guardadoIgualAoVivo(u)) throw new ErroCurto(`FALHOU rodada ${r}: níveis guardados de ${nome} diferentes dos ao vivo`)
  }
  console.log(`OK ${r}. rodada ${r}: A esperou C, B esperou A; as duas reaberturas confirmaram sem erro; guardado = ao vivo (X, Y, Z)`)
}

async function main() {
  ambienteLocal()
  limpar()
  try {
    for (let r = 1; r <= 3; r++) await rodada(r)
  } finally {
    limpar()
  }
}

rodar(main)
