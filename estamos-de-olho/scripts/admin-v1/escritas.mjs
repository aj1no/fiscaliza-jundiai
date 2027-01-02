// admin-v1:escritas <rótulo> — quanto custa cada escrita grande do painel, na pilha descartável com o volume (admin-v1:volume).
// Cada medida roda numa transação desfeita no fim, com o papel e a sessão do dono de teste (aal2), e separa:
//   ação   a chamada da função, sujeita ao limite de 8 s da API;
//   commit os emblemas de quem ganhou ou perdeu ponto, refeitos pelos gatilhos no fim da transação: outro comando, outro limite.
// As ocorrências travadas pela ação ficam assim até o fim das duas partes: quem relata ou confirma nelas espera a soma.
// O preparo (o banimento que vai ser revertido, os relatos novos) roda na mesma transação e não entra na conta.
// Também mede o relato de um morador, o gasto que um índice novo aumenta. Grava docs/admin-v1/provas/explain/escritas-<rótulo>.json
// --espera mede só o que acontece com um morador que relata, no papel e com o limite da API, numa das ocorrências travadas: espera-<rótulo>.json.
// --indice mede só o maior banimento, sem e com o índice das confirmações: indice-<rótulo>.json.
// "-- --so=texto|outro" limita os casos e --vezes=1 as repetições (são 3). --recalculo mede só o recálculo das metas, que não dá para desfazer (um commit por
// lote): muda as metas, recalcula, e faz o caminho de volta. Ficam duas versões a mais no histórico das regras.
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CONTAINER_DB, comLimpeza, ehPrincipal, ErroCurto, exigirContainerDescartavel, lerAmbiente, lit, RAIZ, rodar, sqlDescartavel } from './comum.mjs'
import { metasMudadas, percentil } from './desempenho.mjs'
import { AGORA_FIXA, porRelogio, relogioFixado } from './relogio.mjs'
import { comVolume, CONTA_CONSERTOS, CONTA_GRANDE } from './volume.mjs'

const PASTA = join(RAIZ, 'docs', 'admin-v1', 'provas', 'explain')
const VEZES = Number(process.argv.find((x) => x.startsWith('--vezes='))?.slice(8) ?? 3)
const conta = (apelido) => `(select id from public.perfis where apelido = ${lit(apelido)})`
const op = (n) => `'00000000-0000-4000-8000-${String(n).padStart(12, '0')}'`
const sessao = (id) => `set local role authenticated; select set_config('request.jwt.claims', json_build_object('sub', ${id}, 'role', 'authenticated', 'aal', 'aal2')::text, true) \\g /dev/null`
const dono = () => sessao(":'dono'")
const banir = () => `select public.admin_penalidade_aplicar(:'alvo', 'banimento', null, 'Medida de desempenho.', ${op(1)})`
const reverter = `select public.admin_penalidade_reverter(:penalidade, 'Medida de desempenho.', :versao, ${op(2)})`
// Depois do banimento, com os emblemas dele já refeitos: a penalidade e a versão em que ela está.
const depoisDeBanir = `${banir()} \\g /dev/null
set constraints all immediate; set constraints all deferred; reset role;
select id as penalidade, versao from app.penalidades where usuario_id = :'alvo' and encerrada_em is null \\gset`
// Um morador de conta válida, sem penalidade, que ainda não está na tabela daquela ocorrência, sempre o mesmo para a mesma ocorrência.
const MORADORES = `create temp table moradores on commit drop as select row_number() over (order by pf.id) - 1 as n, pf.id from public.perfis pf where app.conta_valida(pf.id) and pf.apelido like 'morador\\_%'
  and not exists (select 1 from app.penalidades x where x.usuario_id = pf.id);
alter table moradores add primary key (n);
analyze moradores;`
const umMorador = (tabela, problema) => `(select m.id from generate_series(0, 200) k join moradores m on m.n = (abs(hashtext(${problema}::text))::bigint + k) % (select count(*) from moradores)
                        where not exists (select 1 from ${tabela} x where x.problema_id = ${problema} and x.usuario_id = m.id) order by k limit 1)`
// n ocorrências que caíram recebem um relato de outra pessoa, ainda com o conserto caído.
const relatosNovos = (n) => `insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, criado_em)
select pr.id, pr.ciclo_atual, u.id, pr.categoria, pr.ponto, 'O problema voltou.', app.agora()
  from (select q.problema_id from app.penalidade_quedas q where q.parte = 'resolucao' order by q.problema_id limit ${n}) q
  join public.problemas pr on pr.id = q.problema_id
 cross join lateral ${umMorador('public.relatos', 'pr.id')} u;`

const caso = (nome, alvo, prepara, chama, o = {}) => ({ nome, alvo, prepara, chama, ...o })
function casos() {
  return [
    caso('Banir · autora de 2.020 publicações, 967 caem', CONTA_GRANDE, '', banir()),
    caso('Reverter · autora de 2.020 publicações', CONTA_GRANDE, depoisDeBanir, reverter),
    caso('Banir · 2.020 consertos caem', CONTA_CONSERTOS, '', banir()),
    ...[0, 200, 950, 2020].map((n) => caso(`Reverter · 2.020 consertos, ${n} com relato novo`, CONTA_CONSERTOS, depoisDeBanir + '\n' + (n ? relatosNovos(n) : ''), reverter)),
    caso('Devolver aos moradores · autora de 2.020 publicações', CONTA_GRANDE, `${depoisDeBanir}
update public.perfis set excluido = true, apelido = null where id = :'alvo';
set constraints all immediate; set constraints all deferred;
select problema_id as problema from app.penalidade_quedas where parte = 'publicacao' order by problema_id limit 1 \\gset
select c->>'caso' as caso, c->>'estado' as estado from (select public.admin_devolucao_ocorrencia(:'problema')->'casos'->0 as c) x \\gset`,
    `select public.admin_devolver_banimento(:'problema', :'caso', 'Medida de desempenho.', :'estado', ${op(3)})`),
    caso('Salvar metas · os 12 emblemas', null, '', `select public.admin_config_salvar(null, :'metas'::jsonb, 'Medida de desempenho.', :cfg, ${op(4)})`, { dono: true }),
    ...[500, 2000, 3900].map((n) => caso(`Conserto com 2 confirmações · até ${n} ocorrências se resolvem`, null, `insert into public.confirmacoes_resolucao (problema_id, ciclo, usuario_id, criado_em)
select c.problema_id, 1, u.id, c.criado_em from (select c.problema_id, min(c.criado_em) as criado_em from public.confirmacoes_resolucao c
    join public.problemas pr on pr.id = c.problema_id and pr.status = 'aberto' and not pr.em_analise and c.ciclo = pr.ciclo_atual group by 1 having count(*) = 1 order by 1 limit ${n}) c
 cross join lateral ${umMorador('public.confirmacoes_resolucao', 'c.problema_id')} u;`,
    `select public.admin_config_salvar('{"confirmacoes_para_resolver": 2}', null, 'Medida de desempenho.', :cfg, ${op(5)})`)),
  ]
}

const COMECOU = 'a ação começou'
const numero = (x) => Math.round(Number(x))
function transacao(c, metas) {
  return `\\set metas ${lit(JSON.stringify(metas))}
select usuario_id as dono from app.admin_equipe where email = 'dono_teste@teste.local' \\gset
${c.alvo ? `select ${conta(c.alvo)} as alvo \\gset` : ''}
begin;
${c.antes ?? ''}
${MORADORES}
select app.config_versao_atual() as cfg \\gset
${dono()}
${c.prepara.includes('insert into') && !c.alvo ? 'reset role;' : ''}
${c.prepara}
reset role;
${dono()}
\\echo ${COMECOU}
select clock_timestamp() as t0 \\gset
${c.chama} as r \\gset
select clock_timestamp() as t1 \\gset
reset role;
select count(*) as contas from app.emblemas_pendentes \\gset
set constraints all immediate;
select clock_timestamp() as t2 \\gset
select json_build_object('acao', extract(epoch from :'t1'::timestamptz - :'t0'::timestamptz) * 1000, 'commit', extract(epoch from :'t2'::timestamptz - :'t1'::timestamptz) * 1000,
  'contas', :contas, 'travas', (select count(*) from pg_locks where pid = pg_backend_pid()), 'resposta', :'r'::jsonb);
rollback;`
}

// O relato de um morador, com o papel e o limite de tempo de quem chama pela API, numa transação desfeita. "travada": numa ocorrência da conta
// que está sendo banida ou devolvida (a primeira que o banimento trava). "livre": noutra, aberta, da mesma categoria da travada.
// A escolha vem antes da medida: ela sozinha leva segundos.
function escolher(alvo, onde) {
  const travada = `(select pr.id from public.problemas pr where app.agrupavel(pr.status, pr.resolvido_em) and not pr.em_analise
    and (exists (select 1 from public.relatos r where r.problema_id = pr.id and r.usuario_id = ${conta(alvo)}) or exists (select 1 from public.confirmacoes_resolucao c where c.problema_id = pr.id and c.usuario_id = ${conta(alvo)}))
    order by pr.id limit 1)`
  const livre = `(select pr.id from public.problemas pr where pr.status = 'aberto' and not pr.em_analise and pr.categoria = (select t.categoria from public.problemas t where t.id = ${travada})
    and not exists (select 1 from public.relatos r where r.problema_id = pr.id and r.usuario_id in (${conta(CONTA_GRANDE)}, ${conta(CONTA_CONSERTOS)}))
    and not exists (select 1 from public.confirmacoes_resolucao c where c.problema_id = pr.id and c.usuario_id in (${conta(CONTA_GRANDE)}, ${conta(CONTA_CONSERTOS)}))
    order by pr.id limit 1)`
  return JSON.parse(sqlDescartavel(`select json_build_object('p', pr.id, 'cat', pr.categoria, 'lat', st_y(pr.ponto::geometry), 'lng', st_x(pr.ponto::geometry), 'quem',
  (select pf.id from public.perfis pf where app.conta_valida(pf.id) and pf.apelido like 'morador\\_%' and not exists (select 1 from public.relatos r where r.usuario_id = pf.id and (r.problema_id = pr.id or r.criado_em > app.agora() - interval '2 days'))
     order by md5(pf.id::text || ${lit(onde)}) limit 1),
  'limite', (select split_part(x, '=', 2) from pg_roles r cross join unnest(r.rolconfig) x where r.rolname = 'authenticated' and x like 'statement_timeout=%'))
  from public.problemas pr where pr.id = ${onde === 'travada' ? travada : livre}`))
}
// Responde quanto levou e o código do erro (00000 é sucesso; 57014, o limite de tempo).
async function relatoDeMorador({ p, cat, lat, lng, quem, limite }) {
  const saida = await psql(`\\set ON_ERROR_STOP off
begin;
set local session_replication_role = replica; -- a conta do volume não tem login: aqui ganha um, sem o gatilho que cria o perfil
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at) values (${lit(quem)}, 'authenticated', 'authenticated', ${lit(quem + '@teste.local')}, now(), now(), now()) on conflict do nothing;
set local session_replication_role = origin;
select set_config('request.jwt.claims', json_build_object('sub', ${lit(quem)}, 'role', 'authenticated')::text, true) \\g /dev/null
set local statement_timeout = ${lit(limite)};
set local role authenticated;
select clock_timestamp() as t0 \\gset
select public.relatar(${lit(cat)}, ${lat}, ${lng}, ${lat}, ${lng}, 'Relato da medida.', null, ${lit(p)}, null, 5) \\g /dev/null
\\set estado :SQLSTATE
rollback;
select json_build_object('ms', round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000), 'codigo', :'estado', 'limite', ${lit(limite)});`)
  return JSON.parse(saida.split('\n').at(-1))
}
// Roda sem travar o processo, para a outra sessão correr junto.
function psql(texto, aoComecar) {
  const p = spawn('docker', ['exec', '-i', exigirContainerDescartavel(CONTAINER_DB), 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-q', '-X', '-v', 'ON_ERROR_STOP=1'], { stdio: ['pipe', 'pipe', 'pipe'] })
  let [saida, erros] = ['', '']
  p.stdout.on('data', (d) => {
    saida += d
    if (aoComecar && saida.includes(COMECOU)) { aoComecar(); aoComecar = null }
  })
  p.stderr.on('data', (d) => { erros += d })
  p.stdin.end(texto + '\n')
  return new Promise((ok, falha) => p.on('close', (cod) => (cod ? falha(new ErroCurto(erros.trim().split('\n')[0])) : ok(saida.trim()))))
}
const limpar = () => sqlDescartavel('vacuum analyze;', { usuario: 'supabase_admin' })

// 200 relatos em ocorrências novas e 200 em abertas, cada um de um morador, com os gatilhos do fim. Só o tempo da função e deles.
async function relatar() {
  const texto = (problema) => `begin;
${MORADORES}
set local session_replication_role = replica; -- as contas do volume não têm login: aqui ganham um, sem o gatilho que cria o perfil
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
select m.id, 'authenticated', 'authenticated', m.id || '@teste.local', now(), now(), now() from moradores m on conflict do nothing;
set local session_replication_role = origin;
create function pg_temp.medir() returns setof numeric language plpgsql as $$
declare r record; t timestamptz;
begin
  for r in select pr.id, pr.categoria, st_y(pr.ponto::geometry) as lat, st_x(pr.ponto::geometry) as lng, u.id as quem
             from (select * from public.problemas where status = 'aberto' and not em_analise order by md5(id::text) limit 200) pr
            cross join lateral ${umMorador('public.relatos', 'pr.id')} u loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.quem, 'role', 'authenticated')::text, true);
    t := clock_timestamp();
    begin
      perform public.relatar(r.categoria, r.lat, r.lng, r.lat, r.lng, 'Relato da medida.', null, ${problema ? 'r.id' : 'null'}, null, 5);
      set constraints all immediate;
    exception when others then
      if sqlerrm not in ('outro_parecido', 'ja_relatou', 'fora_da_area', 'limite_diario') then raise; end if;
      continue;
    end;
    return next extract(epoch from clock_timestamp() - t) * 1000;
    set constraints all deferred;
  end loop;
end $$;
select string_agg(m::text, ' ') from pg_temp.medir() m;
rollback;`
  const r = []
  for (const [nome, p] of [['Relatar · em uma ocorrência aberta', true], ['Relatar · pelo lugar', false]]) {
    await psql(texto(p))
    const ms = []
    for (let i = 0; i < 5; i++) ms.push(...(await psql(texto(p))).split(' ').map(Number))
    const dec = (x) => Math.round(x * 100) / 100
    r.push({ nome, vezes: ms.length, p50: dec(percentil(ms, 0.5)), p95: dec(percentil(ms, 0.95)) })
    console.log(`${nome}: p50 ${r.at(-1).p50} ms, p95 ${r.at(-1).p95} ms em ${ms.length} relatos`)
  }
  return r
}

async function medir(rotulo, filtro) {
  const metas = metasMudadas(JSON.parse(sqlDescartavel('select app.metas_atuais()')), 'todos')
  const linhas = []
  for (const c of casos().filter(filtro)) {
    const medidas = []
    for (let i = 0; i < VEZES; i++) {
      limpar()
      medidas.push(JSON.parse((await psql(transacao(c, metas))).split('\n').at(-1)))
    }
    const meio = (k) => numero(percentil(medidas.map((m) => Number(m[k])), 0.5))
    const maior = (k) => numero(Math.max(...medidas.map((m) => Number(m[k]))))
    const r = medidas[0].resposta
    const linha = { nome: c.nome, acao_ms: meio('acao'), acao_maior_ms: maior('acao'), commit_ms: meio('commit'), commit_maior_ms: maior('commit'),
      travado_ms: numero(percentil(medidas.map((m) => m.acao + m.commit), 0.5)), contas: meio('contas'), travas: meio('travas'),
      mudaram: r.problemas_mudaram ?? r.ocorrencias_mudaram ?? r.resolvidos }
    linhas.push(linha)
    console.log(JSON.stringify(linha))
  }
  limpar()
  const relatos = filtro({ nome: 'Relatar' }) ? await relatar() : []
  mkdirSync(PASTA, { recursive: true })
  writeFileSync(join(PASTA, `escritas-${rotulo}.json`), JSON.stringify({ relogio: AGORA_FIXA, vezes: VEZES, limite_api_ms: 8000, escritas: linhas, relatos }, null, 1) + '\n')
  limpar()
}

// Um morador relata 0,3 s depois de a ação começar; outro, 1 s depois do começo, em ocorrência livre da mesma categoria.
async function espera(rotulo, filtro) {
  const linhas = []
  for (const c of casos().filter((x) => x.alvo && filtro(x))) {
    const quem = { travada: escolher(c.alvo, 'travada'), livre: escolher(c.alvo, 'livre') }
    const livre = await relatoDeMorador(quem.travada)
    if (livre.codigo !== '00000') throw new ErroCurto(`O relato de prova devia passar sem ninguém travando: ${livre.codigo}`)
    const vezes = []
    for (let i = 0; i < VEZES; i++) {
      limpar()
      let relatos
      const r = JSON.parse((await psql(transacao(c, []), () => {
        relatos = Promise.all([['travada', 300], ['livre', 1000]].map(async ([onde, ms]) => { await new Promise((ok) => setTimeout(ok, ms)); return relatoDeMorador(quem[onde]) }))
      })).split('\n').at(-1))
      const [travada, naCategoria] = await relatos
      vezes.push({ acao_ms: numero(r.acao), commit_ms: numero(r.commit), travada, mesma_categoria: naCategoria })
    }
    linhas.push({ nome: c.nome, sem_trava_ms: livre.ms, limite: livre.limite, vezes })
    console.log(JSON.stringify(linhas.at(-1)))
  }
  limpar()
  writeFileSync(join(PASTA, `espera-${rotulo}.json`), JSON.stringify({ relogio: AGORA_FIXA, papel: 'authenticated', linhas }, null, 1) + '\n')
}

// O mesmo banimento com e sem o índice das confirmações, com as funções que estiverem instaladas. O índice volta com a transação.
async function indice(rotulo) {
  const c = casos().find((x) => x.nome === 'Banir · 2.020 consertos caem')
  const linhas = []
  for (const com of [false, true]) {
    const vezes = []
    for (let i = 0; i < VEZES; i++) {
      limpar()
      const r = JSON.parse((await psql(transacao({ ...c, antes: com ? '' : 'drop index public.confirmacoes_resolucao_problema;' }, []))).split('\n').at(-1))
      vezes.push({ acao_ms: numero(r.acao), commit_ms: numero(r.commit) })
    }
    linhas.push({ nome: c.nome, indice: com, vezes })
    console.log(JSON.stringify(linhas.at(-1)))
  }
  limpar()
  writeFileSync(join(PASTA, `indice-${rotulo}.json`), JSON.stringify({ relogio: AGORA_FIXA, indice: 'public.confirmacoes_resolucao_problema', linhas }, null, 1) + '\n')
}

// O recálculo de verdade, na outra ponta: a tarefa do cron sai enquanto isso, para não dividir os lotes com a medida.
async function recalculo(rotulo) {
  const antigas = JSON.parse(sqlDescartavel('select app.metas_atuais()'))
  const salvar = (metas) => psql(`select usuario_id as dono from app.admin_equipe where email = 'dono_teste@teste.local' \\gset
begin;
select app.config_versao_atual() as cfg \\gset
${dono()}
select public.admin_config_salvar(null, ${lit(JSON.stringify(metas))}::jsonb, 'Medida de desempenho.', :cfg, gen_random_uuid()) \\g /dev/null
commit;`)
  const linhas = []
  sqlDescartavel("update cron.job set active = false where jobname = 'recalcular-metas'", { usuario: 'supabase_admin' })
  await comLimpeza(async () => {
    for (const [nome, metas] of [['metas maiores', metasMudadas(antigas, 'todos')], ['de volta às de antes', antigas.filter((m) => !m.unica).map((m) => ({ codigo: m.codigo, niveis: m.niveis.map((n) => ({ q: n.q, v: n.v })) }))]]) {
      await salvar(metas)
      const lotes = []
      for (let segue = true; segue;) {
        const [t, ms] = (await psql("select clock_timestamp() as t0 \\gset\nselect app.recalcular_metas_lote(500) as s \\gset\nselect :'s', extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000;")).split('|')
        segue = t === 't'
        lotes.push(Number(ms))
      }
      linhas.push({ nome: `Recálculo das metas · ${nome}`, contas: Number(sqlDescartavel('select count(*) from public.perfis')), lotes: lotes.length, total_ms: numero(lotes.reduce((a, b) => a + b, 0)), maior_lote_ms: numero(Math.max(...lotes)) })
      console.log(JSON.stringify(linhas.at(-1)))
    }
  }, () => sqlDescartavel("update cron.job set active = true where jobname = 'recalcular-metas'", { usuario: 'supabase_admin' }))
  writeFileSync(join(PASTA, `recalculo-${rotulo}.json`), JSON.stringify({ linhas }, null, 1) + '\n')
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const [rotulo] = process.argv.slice(2).filter((x) => !x.startsWith('--'))
    const so = process.argv.find((x) => x.startsWith('--so='))?.slice(5).split('|')
    if (!/^[\w-]+$/.test(rotulo ?? '')) throw new ErroCurto('Uso: admin-v1:escritas -- <rótulo> [--so=texto|outro] [--vezes=n] [--recalculo | --espera | --indice]')
    lerAmbiente()
    if (!comVolume()) throw new ErroCurto('Estas medidas precisam do volume: rode antes admin-v1:volume.')
    const hora = relogioFixado()
    await comLimpeza(async () => {
      await porRelogio(AGORA_FIXA)
      const filtro = (c) => !so || so.some((s) => c.nome.includes(s))
      const modo = { '--recalculo': recalculo, '--espera': espera, '--indice': indice }[process.argv.find((x) => ['--recalculo', '--espera', '--indice'].includes(x))] ?? medir
      await modo(rotulo, filtro)
    }, () => porRelogio(hora))
  })
}
