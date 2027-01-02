// admin-v1:metas-concorrencia [trecho do título] — salvar regras e recalcular emblemas em conexões simultâneas. Só na pilha descartável.
// - Dois salvamentos da mesma versão: o segundo espera o primeiro e recebe versao_conflito.
// - Salvar metas com um lote em curso não espera por ele; dois processadores não fazem o mesmo lote.
// - Crédito ganho no meio do recálculo, nas duas ordens: o nível fica certo pela meta nova, e a festa é só a do crédito.
// - Queda no meio (a sessão do processador é morta): o que já tinha commit fica, e a volta seguinte continua do cursor.
// - Exclusão da própria conta e banimento, nas duas ordens, contra o lote e contra quem perde crédito: nenhum deadlock.
// - Muitos créditos e estornos durante os lotes: nenhum deadlock e, no fim, todos os níveis certos.
// - O cron de verdade conclui um recálculo sozinho.
// O pgTAP não prova isto: cada arquivo é uma conexão só. Cria contas e ocorrências próprias, e no fim as apaga e devolve as
// metas, as versões e o cron. A auditoria fica (é imutável) até recriar a pilha.
// Só na pilha sem a semente: o lote para em 1 s, e com as contas dela não chegaria às desta prova.
// Uso (em web/, depois de admin-v1:ambiente -- recriar): npm run admin-v1:metas-concorrencia
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { CONTAINER_DB, ErroCurto, exigirContainerDescartavel, lerAmbiente, lit, rodar, sqlDescartavel } from './comum.mjs'

const APP = 'metas_concorrencia_teste'
const DAQUI = `(select id from auth.users where email like '${APP.replaceAll('_', '\\_')}%')`
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const N = 40

function sessao(nome) {
  const p = spawn('docker', ['exec', '-i', '-e', `PGAPPNAME=${APP}`, exigirContainerDescartavel(CONTAINER_DB), 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-q'],
    { stdio: ['pipe', 'pipe', 'pipe'] })
  let saida = ''
  let erros = ''
  p.stdout.on('data', (d) => { saida += d })
  p.stderr.on('data', (d) => { erros += d })
  p.stdin.on('error', () => {})
  const fim = new Promise((r) => p.on('close', r))
  const s = {
    envia: (texto) => p.stdin.write(texto + '\n'),
    async ate(marca, ms = 30000) {
      for (const limite = Date.now() + ms; !saida.includes(marca);) {
        if (Date.now() > limite) throw new ErroCurto(`${nome}: a marca ${marca} não chegou em ${ms} ms. ${erros.trim()}`)
        await espera(10)
      }
    },
    saida: () => saida,
    erros: () => erros.trim(),
    fechar: () => { p.stdin.end(); return fim },
  }
  abertas.push(s)
  return s
}

const CONFIG = sqlDescartavel("select valor from public.config where chave = 'confirmacoes_para_resolver'")
const METAS = sqlDescartavel('select app.metas_atuais()')
const VERSAO = Number(sqlDescartavel('select max(versao) from app.config_versoes'))
const RECALCULO = Number(sqlDescartavel('select coalesce(max(id), 0) from app.recalculos_metas'))
const ligarCron = (ligado) => `select cron.alter_job(jobid, active := ${ligado}) from cron.job where jobname = 'recalcular-metas';`

// O banco antes desta prova: sem as contas dela, e com as metas e as versões que havia.
function limpar() {
  sqlDescartavel(`
select pg_terminate_backend(pid) from pg_stat_activity where application_name = ${lit(APP)};
begin;
delete from app.recalculos_metas where id > ${RECALCULO};
delete from app.config_versoes where versao > ${VERSAO};
update app.metas_especialidades m set quantidade = n.quantidade, variedade = n.variedade from app.metas_linhas(${lit(METAS)}) n
 where (n.codigo, n.nivel) = (m.codigo, m.nivel) and (n.quantidade, n.variedade) <> (m.quantidade, m.variedade);
-- a conta que se excluiu já não está em auth.users
create temp table _c on commit drop as select id from auth.users where id in ${DAQUI}
  union select id from public.perfis p where p.excluido and not exists (select 1 from auth.users u where u.id = p.id);
update public.config set valor = ${CONFIG} where chave = 'confirmacoes_para_resolver';
delete from public.config_historico where alterado_por in (select id from _c);
delete from app.admin_operacoes where ator in (select id from _c);
delete from app.admin_equipe where usuario_id in (select id from _c);
delete from public.problemas where id in (select problema_id from public.pontos_lancamentos where usuario_id in (select id from _c))
  or id in (select problema_id from public.confirmacoes_resolucao where usuario_id in (select id from _c));
delete from public.perfis where id in (select id from _c);
delete from auth.users where id in (select id from _c);
commit;
${ligarCron(true)}`)
}

async function paradas(n) {
  for (const fim = Date.now() + 15000; ;) {
    const x = Number(sqlDescartavel(`select count(*) from pg_stat_activity where application_name = ${lit(APP)} and wait_event_type = 'Lock'`))
    if (x === n) return
    if (Date.now() > fim) throw new ErroCurto(`esperava ${n} sessões paradas numa trava, há ${x}. ${abertas.map((s) => s.erros()).filter(Boolean).join(' | ')}`)
    await espera(50)
  }
}

const abertas = []
let contas // em ordem de id; a 0 é quem salva
const membro = () => contas[0]
// 'iluminacao' conta para luz_na_rua: com a meta 3, 10 e 30
const credito = (conta, n = 1) => `
with p as (insert into public.problemas (categoria, ponto, status, criado_em, publicado_em)
  select 'iluminacao', app.ponto_de(-23.1857, -46.8978), 'aberto', now(), now() from generate_series(1, ${n}) returning id)
insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos) select ${lit(conta)}, id, 1, 'relato', 10 from p;`
const perder = (conta) => `delete from public.pontos_lancamentos where id = (select id from public.pontos_lancamentos where usuario_id = ${lit(conta)} limit 1);`
const metas = (q) => JSON.stringify([{ codigo: 'luz_na_rua', niveis: [{ q, v: 0 }, { q: 50, v: 0 }, { q: 60, v: 0 }] }])
const versao = () => Number(sqlDescartavel('select max(versao) from app.config_versoes'))
const comoMembro = `select set_config('request.jwt.claims', `
const salvar = (q, v = versao(), conserto = null) => `${comoMembro}${lit(JSON.stringify({ sub: membro(), role: 'authenticated', aal: 'aal2' }))}, true) is null;
set local role authenticated;
select 'SALVO ' || public.admin_config_salvar(${conserto ? lit(JSON.stringify({ confirmacoes_para_resolver: conserto })) : 'null'}, ${lit(metas(q))}, null, ${v}, ${lit(randomUUID())})::text;
reset role;`
const excluir = (conta) => `${comoMembro}${lit(JSON.stringify({ sub: conta, role: 'authenticated', aal: 'aal1' }))}, true) is null;
set local role authenticated;
select public.excluir_minha_conta();
reset role;`
const banir = (conta) => `update public.perfis set banido = true where id = ${lit(conta)};`
const nivel = (conta) => Number(sqlDescartavel(`select coalesce(max(nivel), 0) from app.emblemas_nivel where usuario_id = ${lit(conta)} and codigo = 'luz_na_rua'`))
const vistos = (conta) => sqlDescartavel(`select coalesce(string_agg(nivel::text, ',' order by nivel), '') from app.conquistas_exibicao where usuario_id = ${lit(conta)} and codigo = 'luz_na_rua' and exibido_em is not null`)
const ultimo = () => JSON.parse(sqlDescartavel('select to_jsonb(r) from app.recalculos_metas r order by id desc limit 1'))
const errados = () => Number(sqlDescartavel(`select count(*) from (select p.id, e.codigo, e.nivel::int from public.perfis p cross join lateral app.emblemas_de(p.id) e
  where not p.banido and not p.excluido and e.nivel >= 1) c full join (select usuario_id as id, codigo, nivel::int from app.emblemas_nivel) t using (id, codigo, nivel) where c.id is null or t.id is null`))
const ateOFim = () => sqlDescartavel('call app.processar_recalculo_metas()')

function montar() {
  limpar()
  contas = Array.from({ length: N }, () => randomUUID()).sort()
  sqlDescartavel(`
${ligarCron(false)}
begin;
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values ${contas.map((c, i) => `(${lit(c)}, 'authenticated', 'authenticated', '${APP}_${i}@teste.local', now(), now(), now())`).join(',\n')};
insert into public.perfis (id, criado_em) values ${contas.map((c) => `(${lit(c)}, now())`).join(', ')} on conflict do nothing;
with m as (insert into app.admin_equipe (usuario_id, email, nome, perfil, convite) values (${lit(membro())}, '${APP}_0@teste.local', 'Concorrência de teste', 'personalizado', 'vinculado') returning id)
insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar) select id, 'configuracoes', true, true, false from m;
commit;`)
}

function conferir(titulo, ok, detalhe) {
  if (!ok) throw new ErroCurto(`FALHOU ${titulo}: ${detalhe}`)
}

const CASOS = {
  'dois salvamentos da mesma versão': async (t) => {
    const a = sessao('A')
    const b = sessao('B')
    const v = versao()
    a.envia(`begin;\n${salvar(5, v)}\n\\echo A1`)
    await a.ate('A1')
    b.envia(`begin;\n${salvar(6, v)}\n\\echo B1`)
    await paradas(1)
    a.envia('commit;')
    await b.ate('B1')
    b.envia('rollback;')
    await Promise.all([a.fechar(), b.fechar()])
    conferir(t, a.saida().includes('SALVO') && /versao_conflito/.test(b.erros()) && versao() === v + 1, `A ${a.saida()} ${a.erros()} B ${b.erros()}`)
    conferir(t, sqlDescartavel(`select quantidade from app.metas_especialidades where codigo = 'luz_na_rua' and nivel = 1`) === '5', 'devia valer a meta de A')
  },
  'salvar com um lote em curso': async (t) => {
    sqlDescartavel(`begin;\n${salvar(5)}\ncommit;`)
    const r1 = ultimo().id
    const a = sessao('A')
    a.envia('begin;\nselect app.recalcular_metas_lote(500);\n\\echo A1')
    await a.ate('A1')
    const antes = Date.now()
    sqlDescartavel(`set lock_timeout = '2s';\nbegin;\n${salvar(2)}\ncommit;`)
    const ms = Date.now() - antes
    const r2 = ultimo().id
    conferir(t, r2 > r1, 'devia haver um recálculo novo')
    conferir(t, sqlDescartavel(`set lock_timeout = '2s'; select estado from app.recalculos_metas where id = ${r2}`) === 'pendente', 'o novo devia estar pendente')
    a.envia('commit;')
    await a.fechar()
    ateOFim()
    conferir(t, ultimo().estado === 'concluido' && errados() === 0, `no fim: ${ultimo().estado}, ${errados()} errados`)
    return `salvou em ${ms} ms, com o lote aberto`
  },
  'dois processadores': async (t) => {
    sqlDescartavel(`begin;\n${salvar(5)}\ncommit;`)
    const a = sessao('A')
    a.envia('begin;\nselect app.recalcular_metas_lote(10);\n\\echo A1')
    await a.ate('A1')
    conferir(t, sqlDescartavel(`set lock_timeout = '2s'; select app.recalcular_metas_lote(10)`) === 'f', 'o segundo devia sair sem esperar')
    a.envia('commit;')
    await a.fechar()
    conferir(t, ultimo().feitos === 10, `devia ter 10 feitas, há ${ultimo().feitos}`)
  },
  'crédito que espera o lote': async (t) => {
    // c[5] tem 1 e a meta cai para 2: o segundo crédito completa o nível
    sqlDescartavel(credito(contas[5]) + credito(contas[6], 2))
    sqlDescartavel(`begin;\n${salvar(2)}\ncommit;`)
    const a = sessao('A')
    const b = sessao('B')
    a.envia('begin;\nselect app.recalcular_metas_lote(500);\n\\echo A1')
    await a.ate('A1')
    b.envia(`begin;${credito(contas[5])}\ncommit;\n\\echo B1`)
    await paradas(1)
    a.envia('commit;')
    await b.ate('B1')
    await Promise.all([a.fechar(), b.fechar()])
    conferir(t, !a.erros() && !b.erros(), a.erros() + b.erros())
    conferir(t, nivel(contas[5]) === 1 && vistos(contas[5]) === '', `quem contribuiu: nível ${nivel(contas[5])}, vistos "${vistos(contas[5])}"`)
    conferir(t, nivel(contas[6]) === 1 && vistos(contas[6]) === '1', `quem só subiu pela meta: nível ${nivel(contas[6])}, vistos "${vistos(contas[6])}"`)
  },
  'lote que espera o crédito': async (t) => {
    // B fez a conta com a meta velha e ainda não deu commit quando a meta muda; é o primeiro crédito da conta
    const b = sessao('B')
    b.envia(`begin;${credito(contas[7], 2)}\nset constraints all immediate;\n\\echo B1`)
    await b.ate('B1')
    sqlDescartavel(`begin;\n${salvar(2)}\ncommit;`)
    const a = sessao('A')
    a.envia('call app.processar_recalculo_metas();\n\\echo A1')
    await paradas(1)
    b.envia('commit;')
    await a.ate('A1')
    await Promise.all([a.fechar(), b.fechar()])
    conferir(t, !a.erros() && !b.erros(), a.erros() + b.erros())
    conferir(t, nivel(contas[7]) === 1 && errados() === 0, `nível ${nivel(contas[7])}, ${errados()} errados`)
  },
  // X segura o nível guardado da conta: quem recalcula para ali, já com a trava da pessoa, e a exclusão chega nessa hora.
  ...Object.fromEntries([
    ['exclusão durante o lote', excluir, () => 'call app.processar_recalculo_metas();'],
    ['banimento durante o lote', banir, () => 'call app.processar_recalculo_metas();'],
    ['exclusão durante a perda de crédito', excluir, (c) => `begin;${perder(c)}\ncommit;`],
  ].map(([titulo, sair, recalcular]) => [titulo, async (t) => {
    const conta = contas[9]
    sqlDescartavel(contas.slice(8, 12).map((c) => credito(c, 4)).join('') + `update public.perfis set apelido = 'mc_9' where id = ${lit(conta)};`)
    sqlDescartavel(`begin;\n${salvar(2)}\ncommit;`)
    const [x, a, e] = ['X', 'A', 'E'].map(sessao)
    x.envia(`begin;\nselect 1 from app.emblemas_nivel where usuario_id = ${lit(conta)} for update;\n\\echo X1`)
    await x.ate('X1')
    a.envia(`${recalcular(conta)}\n\\echo A1`)
    await paradas(1)
    e.envia(`begin;${sair(conta)}\ncommit;\n\\echo E1`)
    await paradas(2)
    x.envia('commit;')
    await Promise.all([a.ate('A1'), e.ate('E1')])
    await Promise.all([x, a, e].map((s) => s.fechar()))
    conferir(t, !a.erros() && !e.erros(), `${a.erros()} ${e.erros()}`)
    ateOFim()
    conferir(t, nivel(conta) === 0 && errados() === 0 && ultimo().estado === 'concluido' && ultimo().tentativas === 0, `nível ${nivel(conta)}, ${errados()} errados, ${JSON.stringify(ultimo())}`)
  }])),
  'lote que espera a exclusão': async (t) => {
    const conta = contas[9]
    sqlDescartavel(contas.slice(8, 12).map((c) => credito(c, 4)).join('') + `update public.perfis set apelido = 'mc_9' where id = ${lit(conta)};`)
    sqlDescartavel(`begin;\n${salvar(2)}\ncommit;`)
    const [a, e] = ['A', 'E'].map(sessao)
    e.envia(`begin;${excluir(conta)}\n\\echo E1`)
    await e.ate('E1')
    a.envia('call app.processar_recalculo_metas();\n\\echo A1')
    await paradas(1)
    e.envia('commit;\n\\echo E2')
    await Promise.all([a.ate('A1'), e.ate('E2')])
    await Promise.all([a.fechar(), e.fechar()])
    conferir(t, !a.erros() && !e.erros(), `${a.erros()} ${e.erros()}`)
    conferir(t, ultimo().estado === 'concluido' && nivel(conta) === 0 && errados() === 0, `${JSON.stringify(ultimo())}, ${errados()} errados`)
  },
  'queda no meio': async (t) => {
    sqlDescartavel(contas.slice(1).map((c) => credito(c, 2)).join(''))
    sqlDescartavel(`begin;\n${salvar(2)}\ncommit;`)
    // segura uma conta do meio: o processador faz commit de alguns lotes e para nela
    const meio = contas[20]
    const x = sessao('X')
    x.envia(`begin;\nselect pg_advisory_xact_lock(hashtextextended('emblemas_nivel:${meio}', 0));\n\\echo X1`)
    await x.ate('X1')
    const a = sessao('A')
    a.envia('call app.processar_recalculo_metas(3);')
    await paradas(1)
    const antes = ultimo()
    conferir(t, antes.feitos > 0 && antes.estado === 'rodando' && antes.cursor < meio, JSON.stringify(antes))
    sqlDescartavel(`select pg_terminate_backend(pid) from pg_stat_activity where application_name = ${lit(APP)} and wait_event_type = 'Lock'`)
    await a.fechar()
    conferir(t, ultimo().feitos === antes.feitos && ultimo().cursor === antes.cursor, 'a queda não devia mudar o progresso')
    x.envia('commit;')
    await x.fechar()
    conferir(t, nivel(contas[1]) === 1 && nivel(contas[N - 1]) === 0, 'devia estar pela metade')
    ateOFim()
    const fim = ultimo()
    conferir(t, fim.estado === 'concluido' && fim.feitos === fim.total && errados() === 0, `${JSON.stringify(fim)}, ${errados()} errados`)
    return `parou em ${antes.feitos} de ${antes.total} e continuou dali`
  },
  'créditos e estornos durante os lotes': async (t) => {
    sqlDescartavel(contas.slice(1).map((c, i) => credito(c, 1 + (i % 4))).join(''))
    const sorteada = () => contas[1 + Math.floor(Math.random() * (N - 1))]
    const gente = Array.from({ length: 6 }, (_, k) => sessao(`G${k}`))
    sqlDescartavel(`update public.perfis set apelido = 'mc_' || left(replace(id::text, '-', ''), 12) where id in ${DAQUI};`)
    const saem = sessao('S')
    for (const [i, c] of contas.slice(25).entries()) saem.envia(`begin;${i % 3 ? excluir(c) : banir(c)}\ncommit;\nselect pg_sleep(0.1);`)
    saem.envia('\\echo FIM')
    gente.push(saem)
    gente.slice(0, -1).forEach((g) => {
      for (let i = 0; i < 60; i++) g.envia(`begin;${i % 3 ? credito(sorteada()) + credito(sorteada()) : perder(sorteada()) + perder(sorteada())}\ncommit;`)
      g.envia('\\echo FIM')
    })
    const p = [sessao('P1'), sessao('P2')]
    for (let i = 0; i < 6; i++) {
      sqlDescartavel(`begin;\n${salvar(2 + (i % 3))}\ncommit;`)
      p.forEach((s) => s.envia('call app.processar_recalculo_metas(3);'))
    }
    p.forEach((s) => s.envia('\\echo FIM'))
    await Promise.all([...gente, ...p].map((s) => s.ate('FIM', 90000)))
    await Promise.all([...gente, ...p].map((s) => s.fechar()))
    ateOFim()
    const erros = [...gente, ...p].map((s) => s.erros()).filter(Boolean)
    conferir(t, !erros.length, erros.join('\n').slice(0, 500))
    conferir(t, ultimo().estado === 'concluido' && ultimo().tentativas === 0 && errados() === 0, `${JSON.stringify(ultimo())}, ${errados()} errados`)
    return '6 pessoas, 15 contas que saem, 2 processadores e 6 mudanças de meta'
  },
  'salvamento que resolve muitas, com saídas e o lote': async (t) => {
    // 60 ocorrências com duas confirmações cada, cruzadas: salvar 2 resolve todas e credita as 39 contas de uma vez
    sqlDescartavel(contas.slice(1).map((c) => credito(c, 2)).join('') + `update public.perfis set apelido = 'mc_' || left(replace(id::text, '-', ''), 12) where id in ${DAQUI};`
      + Array.from({ length: 60 }, (_, i) => `
with p as (insert into public.problemas (categoria, ponto, status, criado_em, publicado_em) values ('buraco', app.ponto_de(-23.1857, -46.8978), 'aberto', now(), now()) returning id),
  c as (insert into public.ciclos (problema_id, numero, inicio) select id, 1, now() from p)
insert into public.confirmacoes_resolucao (problema_id, ciclo, usuario_id) select p.id, 1, u::uuid from p, unnest(array[${lit(contas[39 - (i % 39)])}, ${lit(contas[1 + ((i * 7) % 38)])}]) u on conflict do nothing;`).join(''))
    const [s, e, b, p] = ['S', 'E', 'B', 'P'].map(sessao)
    sqlDescartavel(`begin;\n${salvar(5)}\ncommit;`)
    p.envia('call app.processar_recalculo_metas(5);\ncall app.processar_recalculo_metas(5);\n\\echo FIM')
    s.envia(`begin;\n${salvar(2, versao(), 2)}\ncommit;\n\\echo FIM`)
    for (const c of contas.slice(28)) e.envia(`begin;${excluir(c)}\ncommit;`)
    for (const c of contas.slice(16, 22)) b.envia(`begin;${banir(c)}\ncommit;`)
    for (const x of [e, b]) x.envia('\\echo FIM')
    await Promise.all([s, e, b, p].map((x) => x.ate('FIM', 60000)))
    await Promise.all([s, e, b, p].map((x) => x.fechar()))
    ateOFim()
    const erros = [s, e, b, p].map((x) => x.erros()).filter(Boolean)
    conferir(t, !erros.length, erros.join('\n').slice(0, 500))
    const resolvidos = Number(/"resolvidos": (\d+)/.exec(s.saida())?.[1] ?? 0)
    conferir(t, resolvidos > 20 && ultimo().estado === 'concluido' && ultimo().tentativas === 0 && errados() === 0, `${resolvidos} resolvidas, ${JSON.stringify(ultimo())}, ${errados()} errados`)
    return `${resolvidos} ocorrências resolvidas, 12 exclusões e 6 banimentos ao mesmo tempo`
  },
  'o cron conclui sozinho': async (t) => {
    sqlDescartavel(credito(contas[3], 2))
    sqlDescartavel(ligarCron(true))
    sqlDescartavel(`begin;\n${salvar(2)}\ncommit;`)
    const inicio = Date.now()
    while (ultimo().estado !== 'concluido') {
      conferir(t, Date.now() - inicio < 130000, `não concluiu: ${JSON.stringify(ultimo())}`)
      await espera(1000)
    }
    conferir(t, nivel(contas[3]) === 1 && errados() === 0, `nível ${nivel(contas[3])}, ${errados()} errados`)
    return `em ${Math.round((Date.now() - inicio) / 1000)} s`
  },
}

async function main() {
  lerAmbiente()
  if (Number(sqlDescartavel('select count(*) from public.perfis')) > 100) throw new ErroCurto('Esta prova precisa da pilha sem a semente: npm run admin-v1:ambiente -- recriar.')
  const filtro = process.argv[2] ?? ''
  const interromper = () => { limpar(); process.exit(130) }
  process.once('SIGINT', interromper)
  process.once('SIGTERM', interromper)
  try {
    for (const [titulo, caso] of Object.entries(CASOS)) {
      if (!titulo.includes(filtro)) continue
      montar()
      const nota = await caso(titulo)
      console.log(`OK ${titulo}${nota ? `: ${nota}` : ''}`)
    }
  } finally {
    limpar()
    process.off('SIGINT', interromper)
    process.off('SIGTERM', interromper)
  }
}

rodar(main)
