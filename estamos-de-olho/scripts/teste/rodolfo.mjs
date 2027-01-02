// teste:rodolfo — cria no Supabase local o perfil sintético "Rodolfo" da referência de 18/12:
// 71 relatos, 45 resolvidos e 8 de 13 emblemas, com os exemplos de conta/perfil.js do kit
// (buraco 23/6, mato 8/4, luz 2/1, lixo 30/8, calçada 1/1, água 3/2, outros 1/1, fiscal 21/4,
// confirmador 10/3, pioneiro 6/3) e os 3 pendentes (iluminação ontem, árvore há 6 dias,
// sinalização há 9 dias).
//
// É fixture de dados local: nada disto existe no app. Os registros seguem o formato do servidor
// (relato, ciclo, eventos e os créditos que app.publicar e a resolução lançam), escritos direto
// por SQL. Os níveis saem do cálculo real (app.emblemas_de). Os vizinhos sintéticos só relatam
// antes de Rodolfo (para ele não ser pioneiro em tudo): nenhum vizinho confirma, vê, contesta
// nem responde pergunta. Os problemas "resolvidos" são fechados pela fixture, sem votos de vizinhos.
//
// A senha de Rodolfo é gerada a cada execução e vai só para scripts/teste/.contas.json (chave
// "rodolfo"); nunca é impressa. Rodar de novo apaga o Rodolfo anterior e recria tudo.
// teste:criar apaga Rodolfo (e-mail @teste.local): rode teste:rodolfo depois dele.
//
// --festa <primeiro_relato|cacador_buracos|rua_limpa>: apaga a linha de exibição do nível mais alto desse
// código na fila de comemorações (app.conquistas_exibicao), para a próxima abertura comemorar.
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { ambienteLocal, apagarNotasDosProblemas, cliente, ehPrincipal, ErroCurto, lit, rodar, sql } from './comum.mjs'

export const EMAIL_RODOLFO = 'rodolfo@teste.local'
export const APELIDO_RODOLFO = 'Rodolfo'
const VIZINHOS = [
  { email: 'vizinho_a_teste@teste.local', apelido: 'vizinho_a_teste' },
  { email: 'vizinho_b_teste@teste.local', apelido: 'vizinho_b_teste' },
]
const ARQUIVO_CONTAS = new URL('./.contas.json', import.meta.url)
export const FESTAS = ['primeiro_relato', 'cacador_buracos', 'rua_limpa']

const HORA = 3600000
const DIA = 24 * HORA
const SEMANA = 7 * DIA
// Jundiaí: UTC-3 o ano todo (sem horário de verão desde 2019), a mesma convenção de app.semana_local.
const FUSO = -3 * HORA

// Segunda-feira 00:00 (São Paulo) da semana de t, em ms UTC.
export function semanaLocal(t) {
  const local = new Date(t + FUSO)
  const diasDesdeSegunda = (local.getUTCDay() + 6) % 7
  const meiaNoite = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate())
  return meiaNoite - diasDesdeSegunda * DIA - FUSO
}

// Semanas antigas, da mais velha (1) à mais nova (8). Cada letra é uma contribuição de relato:
// L lixo, B buraco, M mato, V vazamento/água, I iluminação, O outros. "a" = no bairro do fiscal.
// Ordem pensada para as datas de conquista: confirmador, pioneiro, primeiro relato, água e
// fiscal fecham nas semanas 1–3; olho_no_mato fecha na 5 (3º mato); caçador II na 6 (1º buraco
// da 3ª semana com buraco); rua_limpa III no lixo de 5 dias atrás.
const SEMANAS = [
  'La La La La Va',                        // 1: fiscal 5
  'La La La La Ia Vb Vb Ob Ib',            // 2: fiscal 10 (lixo, água, iluminação)
  'La La La La Ba Bb Bb Bb Bb',            // 3: fiscal 15 com 4 categorias: fiscal II
  'La La La La Ba Ba Bb Bb Bb',            // 4: fiscal 21
  'Mb Mb Mb',                              // 5: olho_no_mato I
  'Bb Lb Mb Lb Bb Lb Mb Bb Lb Bb',         // 6: caçador II no primeiro B
  'Lb Bb Lb Mb Bb Lb Bb Mb Lb Bb Lb',      // 7
  'Lb Bb Lb Bb Lb Bb Lb Bb',               // 8
]
const CATEGORIA = { L: 'lixo_entulho', B: 'buraco', M: 'mato_alto', V: 'vazamento_esgoto', I: 'iluminacao', O: 'outros' }
// Pioneiro: 2 relatos em cada uma das semanas 1, 2 e 3 (6 em 3 semanas).
const PIONEIRO = { 1: [0, 1], 2: [0, 1], 3: [0, 1] }
// Confirmações de Rodolfo (problemas relatados por vizinhos): 4 + 3 + 3 em 3 semanas.
const CONFIRMACOES = { 1: 4, 2: 3, 3: 3 }

// Os 7 mais recentes, na ordem da referência (perfil.js, montarHistorico).
const RECENTES = [
  { categoria: 'buraco', status: 'aberto', atras: 2 * HORA },
  { categoria: 'iluminacao', status: 'pendente', atras: DIA },
  { categoria: 'mato_alto', status: 'resolvido', atras: 3 * DIA },
  { categoria: 'lixo_entulho', status: 'resolvido', atras: 5 * DIA },
  { categoria: 'arvore', status: 'pendente', atras: 6 * DIA },
  { categoria: 'calcada', status: 'aberto', atras: 7 * DIA },
  { categoria: 'sinalizacao', status: 'pendente', atras: 9 * DIA },
]

// Quantas horas cada relato é mais velho que o primeiro da lista, o mais novo. Não depende da hora em que a prova roda.
export const horasAtrasDoMaisNovo = (datas) => datas.map((d) => Math.round((Date.parse(datas[0]) - Date.parse(d)) / HORA))

// Histórico de Rodolfo a partir de `agora` (ms). Puro: sem banco. Cada item é um problema:
//   { categoria, status, bairro: 0..3 (0 = o do fiscal), rodolfoEm, vizinhoEm, vizinho, pioneiro,
//     criadoEm, publicadoEm, resolvidoEm, confirmacaoEm }
// rodolfoEm nulo = problema só do vizinho, com a confirmação de Rodolfo.
export function montarHistorico(agora) {
  const itens = []
  const vizinho = () => itens.length % 2
  // bairros 1..3 em rodízio para o que não é do fiscal (cada um fica abaixo de 21)
  let rodizio = 0
  const outroBairro = () => 1 + (rodizio++ % 3)

  // ===== recentes =====
  for (const r of RECENTES) {
    const em = agora - r.atras
    if (r.status === 'pendente') {
      itens.push({ categoria: r.categoria, status: 'pendente', bairro: outroBairro(), rodolfoEm: em,
        vizinhoEm: null, vizinho: null, pioneiro: null, criadoEm: em, publicadoEm: null, resolvidoEm: null,
        confirmacaoEm: null })
      continue
    }
    const v = vizinho()
    itens.push({ categoria: r.categoria, status: r.status, bairro: outroBairro(), rodolfoEm: em,
      vizinhoEm: em - 20 * HORA, vizinho: v, pioneiro: 'vizinho', criadoEm: em - 20 * HORA, publicadoEm: em,
      resolvidoEm: r.status === 'resolvido' ? Math.min(em + DIA, agora - HORA) : null, confirmacaoEm: null })
  }

  // ===== semanas antigas =====
  // A semana 8 termina antes da semana do relato de 9 dias atrás: nenhuma semana antiga encosta
  // nas dos recentes, então as contagens não dependem do dia em que o script roda.
  const seg8 = semanaLocal(agora - 9 * DIA) - SEMANA
  const antigos = []
  SEMANAS.forEach((linha, i) => {
    const semana = i + 1
    const segunda = seg8 - (8 - semana) * SEMANA
    const fichas = linha.split(' ')
    fichas.forEach((f, j) => {
      // segunda 09:00 (São Paulo) + 13 h por item: até 11 itens ficam na mesma semana
      const em = segunda + 9 * HORA + j * 13 * HORA
      const pioneiro = (PIONEIRO[semana] ?? []).includes(j)
      antigos.push({ categoria: CATEGORIA[f[0]], bairro: f[1] === 'a' ? 0 : outroBairro(), em, pioneiro })
    })
    for (let c = 0; c < (CONFIRMACOES[semana] ?? 0); c++) {
      // vizinho relata na segunda, Rodolfo confirma na terça e a fixture fecha uma hora depois
      const relato = segunda + 8 * HORA + c * 5 * 60000
      const conf = segunda + DIA + 10 * HORA + c * 20 * 60000
      itens.push({ categoria: 'calcada', status: 'resolvido', bairro: outroBairro(), rodolfoEm: null,
        vizinhoEm: relato, vizinho: c % 2, pioneiro: 'vizinho', criadoEm: relato, publicadoEm: relato + HORA,
        resolvidoEm: conf + HORA, confirmacaoEm: conf })
    }
  })
  // do mais novo para o mais velho: o 3º de cada 3 fica aberto (21 abertos e 43 resolvidos)
  antigos.sort((a, b) => b.em - a.em)
  antigos.forEach((a, pos) => {
    const status = pos % 3 === 2 ? 'aberto' : 'resolvido'
    const v = vizinho()
    const viz = a.pioneiro ? a.em + 3 * HORA : a.em - 6 * HORA
    itens.push({ categoria: a.categoria, status, bairro: a.bairro, rodolfoEm: a.em, vizinhoEm: viz, vizinho: v,
      pioneiro: a.pioneiro ? 'rodolfo' : 'vizinho', criadoEm: Math.min(a.em, viz),
      publicadoEm: Math.max(a.em, viz), resolvidoEm: status === 'resolvido' ? Math.max(a.em, viz) + 3 * DIA : null,
      confirmacaoEm: null })
  })
  return itens
}

function lerContas() {
  if (!existsSync(ARQUIVO_CONTAS)) return {}
  return JSON.parse(readFileSync(ARQUIVO_CONTAS, 'utf8'))
}

// Apaga Rodolfo, os vizinhos e os problemas em que só eles relataram (mesma lógica de limpar.mjs,
// restrita a estas contas).
function limparRodolfo() {
  const emails = [EMAIL_RODOLFO, ...VIZINHOS.map((v) => v.email)].map(lit).join(', ')
  return Number(sql(`
begin;
create temp table _contas on commit drop as
  select u.id from auth.users u where lower(u.email) in (${emails});
create temp table _problemas on commit drop as
  select pr.id from public.problemas pr
   where exists (select 1 from public.relatos r where r.problema_id = pr.id)
     and not exists (select 1 from public.relatos r
                      where r.problema_id = pr.id and r.usuario_id not in (select id from _contas));
${apagarNotasDosProblemas('select id from _problemas')}
delete from public.problemas where id in (select id from _problemas);
delete from public.denuncias where usuario_id in (select id from _contas);
delete from public.relatos where usuario_id in (select id from _contas);
delete from public.confirmacoes_resolucao where usuario_id in (select id from _contas);
delete from public.contestacoes where usuario_id in (select id from _contas);
delete from public.vistos where usuario_id in (select id from _contas);
delete from public.pontos_lancamentos where usuario_id in (select id from _contas);
delete from public.sinais_suspeita where usuario_id in (select id from _contas);
delete from public.sorteios where usuario_id in (select id from _contas);
do $$ begin
  if to_regclass('app.conquistas_exibicao') is not null then
    execute 'delete from app.conquistas_exibicao where usuario_id in (select id from _contas)';
  end if;
end $$;
delete from public.perfis where id in (select id from _contas);
delete from auth.users where id in (select id from _contas);
select count(*) from _contas;
commit;`))
}

// Os 4 bairros: centros dentro da área, a pelo menos 2 km uns dos outros, pela ordem de id.
function escolherBairros() {
  const linhas = sql(`
select b.id from public.bairros b
 where b.centro is not null and app.dentro_da_area(b.centro)
 order by b.id`).split(/\r?\n/).filter(Boolean).map(Number)
  const escolhidos = []
  for (const id of linhas) {
    const longe = escolhidos.length === 0 || sql(`
select bool_and(not ST_DWithin(a.centro, b.centro, 2000)) from public.bairros a, public.bairros b
 where a.id = ${id} and b.id in (${escolhidos.join(', ')})`) === 't'
    if (longe) escolhidos.push(id)
    if (escolhidos.length === 4) return escolhidos
  }
  throw new ErroCurto('Não há 4 bairros dentro da área para os dados de Rodolfo.')
}

function gravarHistorico(rodolfo, vizinhos, bairros, itens) {
  const iso = (t) => (t == null ? null : new Date(t).toISOString())
  const linhas = itens.map((it, k) => ({
    k, id: randomUUID(), categoria: it.categoria, status: it.status, bairro: bairros[it.bairro],
    rodolfo_em: iso(it.rodolfoEm), vizinho: it.vizinho == null ? null : vizinhos[it.vizinho],
    vizinho_em: iso(it.vizinhoEm), pioneiro: it.pioneiro, criado_em: iso(it.criadoEm),
    publicado_em: iso(it.publicadoEm), resolvido_em: iso(it.resolvidoEm), confirmacao_em: iso(it.confirmacaoEm),
  }))
  const r = `${lit(rodolfo)}::uuid`
  sql(`
begin;
create temp table _p on commit drop as
select x.*, row_number() over (partition by x.bairro order by x.k) as n
  from jsonb_to_recordset(${lit(JSON.stringify(linhas))}::jsonb) as x(
    k int, id uuid, categoria public.categoria, status public.status_problema, bairro int,
    rodolfo_em timestamptz, vizinho uuid, vizinho_em timestamptz, pioneiro text, criado_em timestamptz,
    publicado_em timestamptz, resolvido_em timestamptz, confirmacao_em timestamptz);

-- FIXTURE: não é dado válido do fluxo real (publicado sem os relatos ou o sorteio exigidos,
-- resolvido sem as confirmações exigidas). Pontos em espiral em volta do centro do bairro.
insert into public.problemas (id, categoria, ponto, bairro_id, status, criado_em, publicado_em,
                              resolvido_em, limiar_publicacao)
select p.id, p.categoria, ST_Project(b.centro, 60 + 22 * p.n, radians(p.n * 137.508)), p.bairro, p.status,
       p.criado_em, p.publicado_em, p.resolvido_em,
       case when p.publicado_em is not null then app.cfg('relatos_para_publicar')::int end
  from _p p join public.bairros b on b.id = p.bairro;

insert into public.ciclos (problema_id, numero, inicio, fim, limiar_resolucao)
select p.id, 1, p.criado_em, p.resolvido_em,
       case when p.resolvido_em is not null then app.cfg('confirmacoes_para_resolver')::int end
  from _p p;

-- relatos na ordem do tempo (a coluna ordem acompanha)
insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em)
select q.id, 1, q.usuario, q.categoria, pr.ponto, q.em
  from (select p.id, ${r} as usuario, p.categoria, p.rodolfo_em as em from _p p where p.rodolfo_em is not null
        union all
        select p.id, p.vizinho, p.categoria, p.vizinho_em from _p p where p.vizinho_em is not null) q
  join public.problemas pr on pr.id = q.id
 order by q.em;

insert into public.eventos (problema_id, ciclo, tipo, criado_em)
select id, 1, 'relatado', criado_em from _p
union all select id, 1, 'publicado', publicado_em from _p where publicado_em is not null
union all select id, 1, 'resolvido', resolvido_em from _p where resolvido_em is not null;

-- créditos de app.publicar: 'relato' para cada relator e 'pioneiro' para o primeiro
insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select ${r}, id, 1, 'relato', 10, publicado_em from _p where publicado_em is not null and rodolfo_em is not null
union all
select vizinho, id, 1, 'relato', 10, publicado_em from _p where publicado_em is not null and vizinho_em is not null
union all
select case when pioneiro = 'rodolfo' then ${r} else vizinho end, id, 1, 'pioneiro', 5, publicado_em
  from _p where publicado_em is not null;

-- FIXTURE: não é dado válido do fluxo real (1 confirmação fecha o problema; o real exige
-- confirmacoes_para_resolver). Confirmações de Rodolfo e o crédito que a resolução lança.
insert into public.confirmacoes_resolucao (problema_id, ciclo, usuario_id, criado_em)
select id, 1, ${r}, confirmacao_em from _p where confirmacao_em is not null;
insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select ${r}, id, 1, 'confirmacao', 5, resolvido_em from _p where confirmacao_em is not null;
commit;`)
}

// Fila de comemorações (Tarefa 9): como na carga histórica da migração (C4), todo nível alcançado fica
// marcado como exibido; --festa apaga a linha do nível mais alto daquele código. A próxima abertura
// autenticada chama minhas_conquistas_novas, que recria a linha (não exibida) e a festa aparece.
// Nada disto concede ponto: os níveis já existem pela fixture; só a marca de exibição muda.
const temFila = () => sql(`select to_regclass('app.conquistas_exibicao') is not null`) === 't'
const SEM_FILA = '--festa precisa da fila de comemorações (app.conquistas_exibicao, migração 20261218000400).'

export function prepararFesta(rodolfo, festa) {
  if (!temFila()) {
    if (festa) throw new ErroCurto(SEM_FILA)
    return null
  }
  const r = `${lit(rodolfo)}::uuid`
  sql(`
insert into app.conquistas_exibicao (usuario_id, codigo, nivel, exibido_em)
select n.usuario_id, n.codigo, k, app.agora()
  from app.emblemas_nivel n cross join lateral generate_series(1, n.nivel) k
 where n.usuario_id = ${r}
on conflict (usuario_id, codigo, nivel) do update
   set exibido_em = coalesce(app.conquistas_exibicao.exibido_em, excluded.exibido_em), reservado_ate = null;`)
  if (!festa) return null
  return Number(sql(`
with apagado as (
  delete from app.conquistas_exibicao x
   where x.usuario_id = ${r} and x.codigo = ${lit(festa)}
     and x.nivel = (select max(y.nivel) from app.conquistas_exibicao y
                     where y.usuario_id = ${r} and y.codigo = ${lit(festa)})
  returning x.nivel)
select coalesce(max(nivel), 0) from apagado;`))
}

function lerFesta(argv) {
  const i = argv.indexOf('--festa')
  if (i < 0) return null
  const codigo = argv[i + 1]
  if (!FESTAS.includes(codigo)) {
    throw new ErroCurto(`Use --festa com um destes códigos: ${FESTAS.join(', ')}.`)
  }
  return codigo
}

async function main() {
  const festa = lerFesta(process.argv.slice(2))
  const env = ambienteLocal()
  if (festa && !temFila()) throw new ErroCurto(SEM_FILA)
  const apagadas = limparRodolfo()
  if (apagadas) console.log(`Rodolfo anterior apagado (${apagadas} conta(s) sintética(s)).`)

  // ===== Rodolfo (com senha, para entrar no app) =====
  const senha = randomBytes(18).toString('base64url') + 'aA1!'
  const admin = cliente(env.url, env.service)
  const criada = await admin.auth.admin.createUser({ email: EMAIL_RODOLFO, password: senha, email_confirm: true })
  if (criada.error) throw new ErroCurto(`criar Rodolfo: ${criada.error.message}`)
  const rodolfo = criada.data.user.id
  writeFileSync(ARQUIVO_CONTAS, JSON.stringify({ ...lerContas(), rodolfo: { email: EMAIL_RODOLFO, senha } }, null, 2) + '\n')
  const c = cliente(env.url, env.anon)
  const login = await c.auth.signInWithPassword({ email: EMAIL_RODOLFO, password: senha })
  if (login.error) throw new ErroCurto(`entrar como Rodolfo: ${login.error.message}`)
  const apelido = await c.rpc('definir_apelido', { p_apelido: APELIDO_RODOLFO })
  if (apelido.error) throw new ErroCurto(`definir_apelido (Rodolfo): ${apelido.error.message}`)

  // ===== vizinhos (sem senha: não entram no app; só relatam antes de Rodolfo) =====
  const vizinhos = VIZINHOS.map(() => randomUUID())
  sql(`
begin;
${VIZINHOS.map((v, i) => `
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values (${lit(vizinhos[i])}::uuid, 'authenticated', 'authenticated', ${lit(v.email)},
        now() - interval '200 days', now() - interval '200 days', now() - interval '200 days');
update public.perfis set apelido = ${lit(v.apelido)}, criado_em = now() - interval '200 days'
 where id = ${lit(vizinhos[i])}::uuid;`).join('\n')}
-- conta antiga: verificada (mais de verificado_dias e mais de verificado_relatos relatos)
update public.perfis set criado_em = now() - interval '120 days' where id = ${lit(rodolfo)}::uuid;
commit;`)

  gravarHistorico(rodolfo, vizinhos, escolherBairros(), montarHistorico(Date.now()))
  const reaberto = prepararFesta(rodolfo, festa)

  // ===== resumo (tudo lido do banco) =====
  const r = `${lit(rodolfo)}::uuid`
  const [relatos, resolvidos] = sql(`
select count(*) || ' ' || count(*) filter (where pr.status = 'resolvido')
  from public.relatos rl join public.problemas pr on pr.id = rl.problema_id
 where rl.usuario_id = ${r}`).split(' ').map(Number)
  const niveis = sql(`select string_agg(codigo || ' ' || nivel, ', ' order by e.ordem)
  from app.emblemas_de(${r}) x join app.especialidades e using (codigo)`)
  const conquistados = Number(sql(`select count(*) from app.emblemas_de(${r}) where nivel >= 1`))
  const verificado = sql(`select verificado from public.perfil_publico where id = ${r}`) === 't'
  console.log(`Rodolfo: ${relatos} relatos, ${resolvidos} resolvidos, ${conquistados} de 13 emblemas`
    + `${verificado ? ', verificado' : ''} (senha em scripts/teste/.contas.json, chave "rodolfo").`)
  console.log(`Níveis: ${niveis}.`)
  if (festa) console.log(`--festa ${festa}: linha de exibição do nível ${reaberto} apagada; a próxima abertura comemora.`)
}

if (ehPrincipal(import.meta.url)) rodar(main)
