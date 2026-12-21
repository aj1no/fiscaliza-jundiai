// teste:emblemas-concorrencia — duas sessões do banco local recalculam a mesma pessoa ao mesmo
// tempo (app.recalcular_emblemas, que roda no commit pela fila app.emblemas_pendentes). Cada sessão
// abre uma transação e insere um lançamento da mesma conta sintética. A roda o recálculo antes de
// confirmar ("set constraints all immediate": o passo do commit, agora) e segura a trava; o commit
// de B espera A. Nenhuma pode falhar (23505, deadlock) e no fim os níveis guardados têm de ser
// iguais aos calculados ao vivo.
// Roda 3 rodadas. Usa psql via docker (só o Supabase local) e
// apaga a conta e os problemas sintéticos no fim.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { ambienteLocal, CONTAINER_DB, ErroCurto, lit, rodar, sql } from './comum.mjs'

const EMAIL = 'concorrencia_teste@teste.local'
const espera = (ms) => new Promise((r) => setTimeout(r, ms))

// Uma sessão psql aberta. envia() manda comandos; ate() espera uma marca impressa por \echo.
function sessao(nome) {
  const p = spawn('docker', ['exec', '-i', CONTAINER_DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-q'],
    { stdio: ['pipe', 'pipe', 'pipe'] })
  let saida = ''
  let erros = ''
  p.stdout.on('data', (d) => { saida += d })
  p.stderr.on('data', (d) => { erros += d })
  return {
    envia: (texto) => p.stdin.write(texto + '\n'),
    viu: (marca) => saida.includes(marca),
    async ate(marca, ms = 20000) {
      const fim = Date.now() + ms
      while (!saida.includes(marca)) {
        if (Date.now() > fim) throw new ErroCurto(`${nome}: a marca ${marca} não chegou em ${ms} ms. ${erros.trim()}`)
        await espera(20)
      }
    },
    erros: () => erros.trim(),
    fechar: () => new Promise((r) => { p.on('close', r); p.stdin.end() }),
  }
}

function limparConta() {
  sql(`
begin;
create temp table _c on commit drop as select id from auth.users where email = ${lit(EMAIL)};
delete from public.problemas where id in (select problema_id from public.pontos_lancamentos
                                           where usuario_id in (select id from _c));
delete from public.perfis where id in (select id from _c);
delete from auth.users where id in (select id from _c);
commit;`)
}

// Problema publicado com o crédito 'relato' da conta (sem relato: o crédito basta para o cálculo).
const problemaSql = (u, id, i) => `
insert into public.problemas (id, categoria, ponto, status, criado_em, publicado_em)
values (${lit(id)}::uuid, 'buraco', ST_SetSRID(ST_MakePoint(-46.8978, -23.1857 + ${i} / 111320.0), 4326)::geography,
        'aberto', now() - interval '${i} days', now() - interval '${i} days');`
const lancamentoSql = (u, id, i) => `
insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
values (${lit(u)}::uuid, ${lit(id)}::uuid, 1, 'relato', 10, now() - interval '${i} days');`

const guardadoIgualAoVivo = (u) => sql(`
select (select coalesce(string_agg(codigo || ':' || nivel, ' ' order by codigo), '')
          from app.emblemas_nivel where usuario_id = ${lit(u)}::uuid)
     = (select coalesce(string_agg(codigo || ':' || nivel, ' ' order by codigo), '')
          from app.emblemas_de(${lit(u)}::uuid) where nivel >= 1)`) === 't'

async function main() {
  ambienteLocal()
  limparConta()
  const u = randomUUID()
  // 3 buracos: a pessoa já tem linhas guardadas (caçador e primeiro relato) antes da disputa
  const base = [1, 2, 3].map((i) => [randomUUID(), i])
  sql(`
begin;
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values (${lit(u)}::uuid, 'authenticated', 'authenticated', ${lit(EMAIL)}, now(), now(), now());
${base.map(([id, i]) => problemaSql(u, id, i) + lancamentoSql(u, id, i)).join('\n')}
commit;`)

  let n = 0
  try {
    if (Number(sql(`select count(*) from app.emblemas_nivel where usuario_id = ${lit(u)}::uuid`)) < 2) {
      throw new ErroCurto('A conta sintética não ficou com linhas guardadas antes da disputa.')
    }
    for (let rodada = 1; rodada <= 3; rodada++) {
      const ids = [randomUUID(), randomUUID()]
      sql(`begin;\n${ids.map((id, k) => problemaSql(u, id, 10 * rodada + k)).join('\n')}\ncommit;`)
      const a = sessao('A')
      const b = sessao('B')
      try {
        // A insere, recalcula já e segura a transação aberta; B insere e confirma (o recálculo de B,
        // no commit, esbarra no de A); depois A confirma.
        a.envia(`begin;${lancamentoSql(u, ids[0], 10 * rodada)}set constraints all immediate;\\echo A1`)
        await a.ate('A1')
        b.envia(`begin;${lancamentoSql(u, ids[1], 10 * rodada + 1)}\\echo B1\ncommit;\\echo B2`)
        await b.ate('B1')
        await espera(400)
        // prova de que houve disputa: o commit de B ainda espera o recálculo de A
        if (b.viu('B2')) throw new ErroCurto(`FALHOU rodada ${rodada}: B não esperou A (sem disputa, a prova não vale)`)
        a.envia('commit;\\echo A2')
        await a.ate('A2')
        await b.ate('B2')
      } finally {
        await Promise.all([a.fechar(), b.fechar()])
      }
      const falhas = [a.erros(), b.erros()].filter(Boolean)
      n++
      if (falhas.length) throw new ErroCurto(`FALHOU rodada ${rodada}: ${falhas.join(' | ')}`)
      const total = Number(sql(`select count(*) from public.pontos_lancamentos
 where usuario_id = ${lit(u)}::uuid and problema_id in (${ids.map((id) => `${lit(id)}::uuid`).join(', ')})`))
      if (total !== 2) throw new ErroCurto(`FALHOU rodada ${rodada}: ${total} de 2 lançamentos gravados`)
      if (!guardadoIgualAoVivo(u)) throw new ErroCurto(`FALHOU rodada ${rodada}: níveis guardados diferentes dos ao vivo`)
      console.log(`OK ${n}. rodada ${rodada}: B esperou A; as duas confirmaram sem erro; guardado = ao vivo`)
    }
    const niveis = sql(`select string_agg(codigo || ' ' || nivel, ', ' order by codigo)
  from app.emblemas_nivel where usuario_id = ${lit(u)}::uuid`)
    console.log(`OK ${n + 1}. níveis guardados no fim: ${niveis}`)
  } finally {
    limparConta()
  }
}

rodar(main)
