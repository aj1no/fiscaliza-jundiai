// admin-v1:volume — enche a pilha descartável para medir o painel: 100.000 ocorrências, 300.000 relatos, 12.000 contas,
// 9.000 pendências na fila e 100.000 linhas de auditoria (20.000 delas decisões).
// - Parte da semente (admin-v1:semear) e das contas de teste (admin-v1:contas). Cada ocorrência nova copia o bairro, a
//   categoria, a situação, as datas e a duração de uma da semente, com o ponto deslocado até uns 400 m: a distribuição é a dela.
// - Duas contas grandes: conta_grande, autora em 2.020 ocorrências publicadas no mínimo (banir derruba 967: as outras já
//   foram resolvidas), e conta_consertos, que confirmou 2.020 consertos no mínimo (banir derruba todos).
// - Determinística: partindo da mesma semente, duas execuções dão as mesmas linhas (o acaso é um md5 do número da linha).
// - Fixa o relógio da pilha em 22/12/2026 15h30, o da semente, e o deixa assim.
// - Não mexe na semente. Para voltar a ela: admin-v1:ambiente -- recriar, admin-v1:semear -- --aplicar e admin-v1:contas
//   (a auditoria não se apaga, então não há "desfazer").
// Só roda na pilha descartável (comum.mjs recusa qualquer outro endereço ou container).
import { ehPrincipal, ErroCurto, lerAmbiente, rodar, sqlDescartavel } from './comum.mjs'
import { AGORA_FIXA, porRelogio } from './relogio.mjs'

export const ALVO = Object.freeze({
  ocorrencias: 100000, relatos: 300000, contas: 12000, pendencias: 9000, auditoria: 100000, decisoes: 20000, conta_grande: 2020,
})
export const CONTA_GRANDE = 'conta_grande'
export const CONTA_CONSERTOS = 'conta_consertos'
export const COMO_VOLTAR = 'Para voltar à semente, em web/: npm run admin-v1:ambiente -- recriar, npm run admin-v1:semear -- --aplicar e npm run admin-v1:contas.'

// Carga sem gatilhos (session_replication_role exige supabase_admin): os emblemas são refeitos no fim, conta a conta.
export const sqlVolume = (n = ALVO) => `
begin;
set local session_replication_role = replica;
set local search_path = public, extensions, app, pg_temp;
set local work_mem = '256MB';
-- acaso determinístico em [0, 1)
create function pg_temp.a(t text) returns float8 language sql immutable as
  $$ select ('x' || substr(md5(t), 1, 8))::bit(32)::bigint / 4294967296.0 $$;
create temp table agora on commit drop as select '2026-12-22 15:30:00-03'::timestamptz as t;

-- ===== contas =====
insert into public.perfis (id, apelido, criado_em)
select md5('jdo-volume:perfil:' || i)::uuid,
       case i when 1 then '${CONTA_GRANDE}' when 2 then '${CONTA_CONSERTOS}' else 'morador_' || i end,
       '2025-12-01 12:00-03'::timestamptz - make_interval(mins => (pg_temp.a('conta' || i) * 500000)::int)
  from generate_series(1, ${n.contas} - (select count(*)::int from public.perfis)) i;
-- quem participa: nem banida, nem em observação, nem da equipe, nem as duas grandes. Ordem embaralhada.
create temp table conta on commit drop as
select (row_number() over (order by md5(pf.id::text)) - 1)::int as n, pf.id from public.perfis pf
 where not pf.banido and not pf.em_observacao and not pf.excluido and pf.apelido not in ('${CONTA_GRANDE}', '${CONTA_CONSERTOS}')
   and not exists (select 1 from app.admin_equipe e where e.usuario_id = pf.id);
create unique index on conta (n);
create temp table total on commit drop as select count(*)::int as contas from conta;
analyze conta;

-- ===== ocorrências =====
create temp table base on commit drop as
select row_number() over (order by md5(p.id::text)) as n, p.*, c.fim, r.descricao, r.foto_path
  from public.problemas p join public.ciclos c on c.problema_id = p.id and c.numero = 1
  join public.relatos r on r.problema_id = p.id;
-- as primeiras 2 x ${n.conta_grande} são das contas grandes: publicadas (1a parte) e resolvidas (2a parte)
create temp table nova on commit drop as
with alvo as (select ${n.ocorrencias} - count(*)::int as novas from public.problemas),
publicadas as (select row_number() over (order by b.n) as k, b.* from base b where b.status in ('aberto', 'resolvido')),
resolvidas as (select row_number() over (order by b.n) as k, b.* from base b where b.status = 'resolvido'),
outras as (select row_number() over (order by b.n) as k, b.* from base b),
q as (select (select count(*) from publicadas) as p, (select count(*) from resolvidas) as r, (select count(*) from outras) as o),
m as (
  select i, 'grande' as grupo, b.* from q, generate_series(1, ${n.conta_grande}) i join publicadas b on b.k = 1 + (i - 1) % (select p from q)
  union all
  select i, 'consertos', b.* from q, generate_series(${n.conta_grande} + 1, 2 * ${n.conta_grande}) i join resolvidas b on b.k = 1 + (i - 1) % (select r from q)
  union all
  select i, 'comum', b.* from q, alvo, generate_series(2 * ${n.conta_grande} + 1, alvo.novas) i join outras b on b.k = 1 + (i - 1) % (select o from q)
)
select m.i, m.grupo, md5('jdo-volume:problema:' || m.i)::uuid as id, m.categoria, m.bairro_id, m.status,
       ST_SetSRID(ST_MakePoint(ST_X(m.ponto::geometry) + (pg_temp.a('x' || m.i) - 0.5) * 0.008,
                               ST_Y(m.ponto::geometry) + (pg_temp.a('y' || m.i) - 0.5) * 0.008), 4326)::geography as ponto,
       m.criado_em - d.recuo as criado_em, m.publicado_em - d.recuo as publicado_em, m.resolvido_em - d.recuo as resolvido_em,
       m.fim - d.recuo as fim, m.descricao, m.foto_path, 0::bigint as protocolo
  from m cross join lateral (
    -- até 3 dias antes, sem sair do ano nem passar dos 60 dias em que uma pendente expira
    select case when m.criado_em < timestamptz '2025-12-27 00:00-03'
                  or (m.status = 'pendente' and m.criado_em < timestamptz '2026-10-28 00:00-03') then interval '0'
                else make_interval(mins => (pg_temp.a('d' || m.i) * 4320)::int) end as recuo) d;
create unique index on nova (i);
update nova set protocolo = x.p
  from (select v.i, (select max(protocolo) from public.problemas) + row_number() over (order by v.criado_em, v.i) as p from nova v) x
 where x.i = nova.i;
analyze nova;
insert into public.problemas (id, protocolo, categoria, ponto, bairro_id, status, criado_em, publicado_em, resolvido_em, limiar_publicacao)
select v.id, v.protocolo, v.categoria, v.ponto, v.bairro_id, v.status, v.criado_em, v.publicado_em, v.resolvido_em,
       case when v.publicado_em is not null then 3 end
  from nova v order by v.protocolo;
select setval('public.problemas_protocolo_seq', (select max(protocolo) from public.problemas));
insert into public.ciclos (problema_id, numero, inicio, fim, limiar_resolucao)
select v.id, 1, v.criado_em, v.fim, case when v.fim is not null then 3 end from nova v;

-- ===== relatos: 3 nas publicadas das contas grandes, 1 ou 2 nas que não publicaram, e o resto nas outras publicadas =====
create temp table quantos on commit drop as
with b as (
  select v.i, v.grupo = 'comum' and v.publicado_em is not null as recebe,
         case when v.publicado_em is not null then 3 when pg_temp.a('q' || v.i) < 0.5 then 2 else 1 end as n
    from nova v
), f as (
  select ${n.relatos} - (select count(*) from public.relatos) - (select sum(b.n) from b) as falta, (select count(*) from b where b.recebe) as q
), o as (select b.*, row_number() over (partition by b.recebe order by md5('o' || b.i)) as k from b)
select o.i, (o.n + case when o.recebe then f.falta / f.q + (o.k <= f.falta % f.q)::int else 0 end)::int as n from o, f;
-- autores distintos na mesma ocorrência: um começo (com umas contas bem mais ativas) e um passo
create temp table autor on commit drop as
select v.i, j, case when j = 1 and v.grupo = 'grande' then g.id else c.id end as usuario_id,
       case when j = 1 then v.criado_em
            when v.publicado_em is not null and j <= 3 then v.criado_em + (v.publicado_em - v.criado_em) * ((j - 1) / 2.0)
            else least(v.criado_em + make_interval(mins => j * (30 + (pg_temp.a('t' || v.i) * 9000)::int)), coalesce(v.resolvido_em, a.t), a.t) end as criado_em
  from nova v join quantos q on q.i = v.i cross join lateral generate_series(1, q.n) j cross join total t cross join agora a
  join conta c on c.n = ((t.contas * power(pg_temp.a('u' || v.i), 1.3))::int + j * (1 + (pg_temp.a('s' || v.i) * (t.contas / 50 - 2))::int)) % t.contas
 cross join (select id from public.perfis where apelido = '${CONTA_GRANDE}') g;
insert into public.relatos (id, problema_id, ciclo, usuario_id, categoria, ponto, descricao, foto_path, criado_em)
select md5('jdo-volume:relato:' || x.i || ':' || x.j)::uuid, v.id, 1, x.usuario_id, v.categoria, v.ponto,
       v.descricao || ' Perto do número ' || (1 + (pg_temp.a('r' || x.i || ':' || x.j) * 3000)::int) || '.',
       case when x.j = 1 or pg_temp.a('f' || x.i || ':' || x.j) < 0.3 then v.foto_path end, x.criado_em
  from autor x join nova v on v.i = x.i order by x.criado_em, x.i, x.j;
insert into public.eventos (problema_id, ciclo, tipo, criado_em)
select e.id, 1, e.tipo, e.em from (
  select v.id, 'relatado' as tipo, x.criado_em as em from autor x join nova v on v.i = x.i
  union all select v.id, 'publicado', v.publicado_em from nova v where v.publicado_em is not null
  union all select v.id, 'resolvido', v.resolvido_em from nova v where v.resolvido_em is not null
  union all select v.id, 'expirado', least(v.criado_em + interval '61 days', a.t) from nova v, agora a where v.status = 'expirado') e
 order by e.em, e.id;
insert into public.pontos_lancamentos (id, usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select md5('jdo-volume:ponto:' || t.tipo || ':' || x.i || ':' || x.j)::uuid, x.usuario_id, v.id, 1, t.tipo, t.pontos, greatest(v.publicado_em, x.criado_em)
  from autor x join nova v on v.i = x.i and v.publicado_em is not null
  join (values ('relato', 10), ('pioneiro', 5)) t(tipo, pontos) on t.tipo = 'relato' or x.j = 1;

-- ===== consertos: três confirmações em cada resolvida, e uma em uma a cada dez abertas =====
create temp table confirma on commit drop as
select v.i, j, case when j = 1 and v.grupo = 'consertos' then g.id else c.id end as usuario_id,
       case when v.resolvido_em is not null then v.resolvido_em - (v.resolvido_em - v.publicado_em) * ((3 - j) * 0.1)
            else v.publicado_em + (a.t - v.publicado_em) * 0.5 end as criado_em
  from nova v cross join generate_series(1, 3) j cross join total t cross join agora a
  join conta c on c.n = ((pg_temp.a('k' || v.i) * (t.contas - 1))::int + j * 7) % t.contas
 cross join (select id from public.perfis where apelido = '${CONTA_CONSERTOS}') g
 where v.status = 'resolvido' or (v.status = 'aberto' and j = 1 and pg_temp.a('c' || v.i) < 0.1);
insert into public.confirmacoes_resolucao (id, problema_id, ciclo, usuario_id, criado_em)
select md5('jdo-volume:confirmacao:' || x.i || ':' || x.j)::uuid, v.id, 1, x.usuario_id, x.criado_em
  from confirma x join nova v on v.i = x.i order by x.criado_em, x.i, x.j;
insert into public.pontos_lancamentos (id, usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select md5('jdo-volume:ponto:confirmacao:' || x.i || ':' || x.j)::uuid, x.usuario_id, v.id, 1, 'confirmacao', 5, v.resolvido_em
  from confirma x join nova v on v.i = x.i and v.status = 'resolvido';

-- ===== apoios ("Eu também vi"): a mesma média da semente =====
insert into public.vistos (id, problema_id, usuario_id, dia, criado_em)
select md5('jdo-volume:visto:' || v.i || ':' || j)::uuid, v.id, c.id, app.dia_local(e.em), e.em
  from nova v cross join total t cross join agora a
  cross join lateral generate_series(1, (pg_temp.a('v' || v.i) * 2 * (select count(*)::float8 from public.vistos) / (select count(*) from base))::int) j
  cross join lateral (select least(v.criado_em + make_interval(mins => j * 97), a.t) as em) e
  join conta c on c.n = ((pg_temp.a('w' || v.i) * (t.contas - 1))::int + j * 13) % t.contas;

-- ===== fila: 1/3 em validação, 1/6 contas, 1/6 fraudes e o resto denúncias =====
create temp table meta on commit drop as
select ${n.pendencias} / 3 - (select count(*) from public.problemas pr where app.em_analise_decidivel(pr)) as validacao,
       ${n.pendencias} / 6 - (select count(*) from app.fila_itens() i where i.tipo = 'conta') as contas,
       ${n.pendencias} / 6 - (select count(*) from app.fila_itens() i where i.tipo = 'fraude') as fraudes;
with e as (
  select v.id, v.status, row_number() over (order by v.status <> 'pendente', md5('an' || v.i)) as k from nova v
   where v.grupo = 'comum' and v.status in ('pendente', 'aberto') and v.criado_em >= timestamptz '2026-09-01 00:00-03'
)
update public.problemas pr
   set em_analise = true, analise_motivo = case when e.status = 'pendente' then 'publicacao' when e.k % 2 = 0 then 'resolucao' else 'verificacao' end
  from e, meta m where pr.id = e.id and e.k <= m.validacao;
insert into app.analise_causa (problema_id, causa, criado_em)
select pr.id, case when pr.protocolo % 3 = 0 then 'respostas_divididas' else 'contas_novas' end, pr.criado_em
  from public.problemas pr join nova v on v.id = pr.id where pr.em_analise and pr.analise_motivo = 'publicacao';
-- contas: as últimas da lista. Um terço em observação (rajada e confirmação em massa), as outras com deslocamento.
create temp table suspeita on commit drop as
select row_number() over (order by c.n desc) as k, c.id from conta c, meta m, total t where c.n >= t.contas - m.contas;
update public.perfis pf set em_observacao = true, observacao_desde = a.t - make_interval(mins => (s.k * 30)::int)
  from suspeita s, agora a where s.id = pf.id and s.k % 3 = 0;
insert into public.sinais_suspeita (id, usuario_id, regra, detalhe, criado_em)
select md5('jdo-volume:sinal:conta:' || s.k)::uuid, s.id,
       case when s.k % 3 <> 0 then 'deslocamento' when s.k % 2 = 0 then 'rajada' else 'confirmacao_em_massa' end,
       case when s.k % 3 <> 0 then jsonb_build_object('de_evento', 'relato:' || md5('de' || s.k)::uuid, 'ate_evento', 'relato:' || coalesce(r.id, md5('ate' || s.k)::uuid), 'metros', 9000 + s.k, 'minutos', 4)
            when s.k % 2 = 0 then jsonb_build_object('acoes', 6, 'minutos', 3) else jsonb_build_object('confirmacoes', 7) end,
       a.t - make_interval(mins => (s.k * 30)::int)
  from suspeita s cross join agora a
  left join lateral (select r.id from public.relatos r where r.usuario_id = s.id order by r.criado_em desc, r.id limit 1) r on true;
-- fraudes: grupos de duas contas em três ocorrências
create temp table fraude on commit drop as
select (row_number() over (order by md5('fr' || v.i)) - 1) as k, v.id from nova v, meta m where v.grupo = 'comum' and v.publicado_em is not null
 order by 1 limit (select fraudes from meta);
insert into public.sinais_suspeita (id, usuario_id, regra, detalhe, criado_em)
select md5('jdo-volume:sinal:grupo:' || g.g || ':' || l)::uuid, case l when 1 then c1.id else c2.id end, 'grupinho',
       jsonb_build_object('com', case l when 1 then c2.id else c1.id end, 'problemas', g.ids), a.t - make_interval(mins => (g.g * 45)::int)
  from (select f.k / 3 as g, jsonb_agg(f.id order by f.k) as ids from fraude f group by 1) g
 cross join generate_series(1, 2) l cross join agora a
  join conta c1 on c1.n = g.g * 2 join conta c2 on c2.n = g.g * 2 + 1;
-- sinais já revisados, que não entram na fila
insert into public.sinais_suspeita (id, usuario_id, regra, detalhe, criado_em)
select md5('jdo-volume:sinal:revisado:' || i)::uuid, c.id, 'rajada', '{"acoes":6,"minutos":3}', a.t - make_interval(hours => i)
  from generate_series(1, 5000) i cross join total t cross join agora a join conta c on c.n = (i * 7) % (t.contas / 2);
insert into app.sinais_revisao (sinal_id, decisao, motivo, criado_em)
select s.id, 'sem_restricao', 'Ações conferidas, sem irregularidade.', s.criado_em + interval '1 hour' from public.sinais_suspeita s, generate_series(1, 5000) i where s.id = md5('jdo-volume:sinal:revisado:' || i)::uuid;
-- denúncias até completar a fila
insert into public.denuncias (id, relato_id, usuario_id, motivo, criado_em)
select md5('jdo-volume:denuncia:' || x.k)::uuid, x.id, c.id, 'Moradores indicaram que a descrição não corresponde ao local.', least(x.criado_em + interval '3 hours', a.t)
  from (select r.id, r.criado_em, row_number() over (order by md5('de' || r.id)) as k from public.relatos r
         where not exists (select 1 from public.denuncias d where d.relato_id = r.id)) x
 cross join total t cross join agora a join conta c on c.n = (x.k * 11) % t.contas
 where x.k <= ${n.pendencias} - (select count(*) from app.fila_itens());

-- ===== decisões e auditoria =====
-- 2.000 publicações recusadas pela equipe, das que não publicaram
create temp table recusada on commit drop as
select row_number() over (order by md5('re' || v.i)) as k, v.id, v.protocolo, least(v.criado_em + interval '2 days', a.t) as em from nova v, agora a
 where v.status = 'expirado' or (v.status = 'pendente' and not (select pr.em_analise from public.problemas pr where pr.id = v.id)) order by 1 limit 2000;
update public.problemas pr set analise_recusada_em = r.em from recusada r where r.id = pr.id;
-- o que a equipe decidiu antes de r.em não recebe relato depois: a recusa segue valendo
update public.relatos x set criado_em = least(x.criado_em, r.em) from recusada r where x.problema_id = r.id;
create temp table ator on commit drop as
select row_number() over (order by e.email) - 1 as n, e.usuario_id, e.nome from app.admin_equipe e where e.ativo and e.usuario_id is not null;
insert into app.admin_auditoria (operacao_id, ator, ator_nome, acao, area, objeto_tipo, objeto_id, protocolo, antes, depois, motivo, contexto, fase, criado_em)
select md5('jdo-volume:auditoria:' || z.k)::uuid, t.usuario_id, t.nome, z.acao, z.area, z.objeto_tipo, z.objeto_id, z.protocolo, z.antes, z.depois, z.motivo, z.contexto, 'concluida', z.em
  from (
    -- metade das decisões em ocorrências: as recusas de verdade e aprovações
    select r.k, 'recusa' as acao, 'moderacao' as area, 'problema' as objeto_tipo, r.id::text as objeto_id, r.protocolo,
           '{"status":"pendente","em_analise":true,"analise_motivo":"publicacao","situacao":"validacao"}'::jsonb as antes,
           '{"status":"pendente","em_analise":false,"situacao":"recusado","decisao":"recusar"}'::jsonb as depois,
           'Os relatos não mostram um problema de manutenção da cidade.' as motivo,
           jsonb_build_object('origem', 'painel', 'rotulo', 'Publicação recusada', 'tipo', 'validacao', 'causa', 'publicacao', 'item', 'problema:' || r.id || ':publicacao') as contexto, r.em
      from recusada r
    union all
    select 10000 + x.k, 'aprovacao', 'moderacao', 'problema', x.id::text, x.protocolo,
           '{"status":"pendente","em_analise":true,"analise_motivo":"publicacao","situacao":"validacao"}', '{"status":"aberto","em_analise":false,"situacao":"aberto","decisao":"aprovar"}',
           'Foto e local conferidos pela equipe.', jsonb_build_object('origem', 'painel', 'rotulo', 'Publicação aprovada', 'tipo', 'validacao', 'causa', 'publicacao', 'item', 'problema:' || x.id || ':publicacao'), x.publicado_em
      from (select row_number() over (order by md5('ap' || v.i)) as k, v.* from nova v where v.publicado_em is not null) x
     where x.k <= ${n.decisoes} / 2 - (select count(*) from recusada)
    union all
    select 30000 + x.k, 'decisao', 'moderacao', 'relato', x.id::text, x.protocolo, '{"oculto":false,"denuncias_abertas":1}', '{"oculto":false,"denuncias_abertas":0,"decisao":"dispensada"}',
           'O relato corresponde ao local.', jsonb_build_object('origem', 'painel', 'rotulo', 'Denúncia dispensada', 'tipo', 'denuncia', 'causa', 'denuncia', 'item', 'relato:' || x.id), x.criado_em + interval '1 minute'
      from (select row_number() over (order by md5('dd' || r.id)) as k, r.id, r.criado_em, pr.protocolo from public.relatos r join public.problemas pr on pr.id = r.problema_id
             where not exists (select 1 from public.denuncias d where d.relato_id = r.id)) x where x.k <= ${n.decisoes} / 4
    union all
    select 50000 + i, 'decisao', 'moderacao', 'conta', c.id::text, null, '{"em_observacao":false}', '{"em_observacao":false,"decisao":"sem_restricao","sinais_revisados":1,"problemas_mudaram":0}',
           'Ações conferidas, sem irregularidade.', jsonb_build_object('origem', 'painel', 'rotulo', 'Sinal revisado, sem restrição', 'tipo', 'conta', 'causa', 'rajada', 'item', 'conta:' || c.id), a.t - make_interval(hours => i)
      from generate_series(1, ${n.decisoes} / 4) i cross join total t cross join agora a join conta c on c.n = (i * 7) % (t.contas / 2)
    union all
    -- consultas e exportações: o resto
    select 100000 + q, x.acao, x.area, x.objeto_tipo, x.objeto_id, x.protocolo, null, null, null, x.contexto, a.t - make_interval(mins => (pg_temp.a('au' || q) * 524000)::int)
      from generate_series(1, ${n.auditoria} - ${n.decisoes} - (select count(*)::int from app.admin_auditoria)) q cross join agora a cross join total t
      join nova v on v.i = 1 + (q * 3) % (select count(*) from nova) join conta c on c.n = q % t.contas
     cross join lateral (
       select 'consulta' as acao, 'lista' as area, 'ficha' as objeto_tipo, v.id::text as objeto_id, v.protocolo, '{"origem":"painel","rotulo":"Abriu a ficha da ocorrência"}'::jsonb as contexto where q % 10 < 6
       union all select 'consulta', 'comunidade', 'perfil', c.id::text, null, '{"origem":"painel","rotulo":"Consultou o perfil na Comunidade"}' where q % 10 between 6 and 8
       union all select 'exportacao', 'lista', 'exportacao', 'all', null, '{"origem":"painel","rotulo":"Exportação concluída","alvo":"lista · all · CSV","tipo":"all","formato":"csv","linhas":1000}' where q % 10 = 9) x
  ) z join ator t on t.n = z.k % (select count(*) from ator)
 order by z.em, z.k;

-- ===== penalidades: 1.000 suspensões encerradas, 100 em vigor e 100 banimentos =====
create temp table punida on commit drop as
select c.n as k, c.id, case when c.n < 3000 then 'encerrada' when c.n < 3100 then 'suspensa' else 'banida' end as s
  from conta c where c.n between 2000 and 2999 or c.n between 3000 and 3199;
insert into app.penalidades (usuario_id, tipo, dias, inicio, termina_em, motivo, aplicada_por, encerrada_em, encerrada_motivo, revisado_em)
select p.id, case when p.s = 'banida' then 'banimento' else 'suspensao' end, case when p.s <> 'banida' then 7 end, d.ini,
       case when p.s <> 'banida' then d.ini + interval '7 days' end, 'Relatos repetidos fora do local.', (select usuario_id from ator where n = p.k % (select count(*) from ator)),
       case when p.s = 'encerrada' then d.ini + interval '7 days' end, case when p.s = 'encerrada' then 'expirou' end, case when p.s = 'banida' then d.ini end
  from punida p cross join agora a
 cross join lateral (select case when p.s = 'suspensa' then a.t - make_interval(hours => (p.k % 100)::int) else a.t - make_interval(days => 10, hours => (p.k % 1000) * 8) end as ini) d
 order by p.k;
update public.perfis pf set banido = true from punida p where p.id = pf.id and p.s = 'banida';
-- o dono acompanha 200 ocorrências
insert into app.admin_acompanhamentos (membro_id, problema_id)
select e.id, v.id from app.admin_equipe e join nova v on v.i % 430 = 0 where e.proprietario limit 200;
commit;
`

export const contagens = () => JSON.parse(sqlDescartavel(`set work_mem = '64MB'; select json_build_object(
  'ocorrencias', (select count(*) from public.problemas), 'relatos', (select count(*) from public.relatos), 'contas', (select count(*) from public.perfis),
  'apoios', (select count(*) from public.vistos), 'confirmacoes', (select count(*) from public.confirmacoes_resolucao), 'eventos', (select count(*) from public.eventos),
  'pontos', (select count(*) from public.pontos_lancamentos), 'pendencias', (select count(*) from app.fila_itens()),
  'auditoria', (select count(*) from app.admin_auditoria), 'decisoes', (select count(*) from app.admin_auditoria a where a.acao in ('aprovacao', 'recusa', 'decisao')),
  'conta_grande', (select count(*) from public.relatos r join public.perfis p on p.id = r.usuario_id where p.apelido = '${CONTA_GRANDE}'),
  'conta_consertos', (select count(*) from public.confirmacoes_resolucao r join public.perfis p on p.id = r.usuario_id where p.apelido = '${CONTA_CONSERTOS}'),
  'por_status', (select json_object_agg(status, n) from (select status, count(*) n from public.problemas group by 1 order by 1) s))`))

// A pilha já tem o volume?
export const comVolume = () => sqlDescartavel(`select exists (select 1 from public.perfis where apelido = '${CONTA_GRANDE}')`) === 't'

export async function encher({ dizer = () => {} } = {}) {
  lerAmbiente()
  if (comVolume()) throw new ErroCurto(`A pilha descartável já tem o volume. ${COMO_VOLTAR}`)
  if (sqlDescartavel('select count(*) > 0 and count(*) < 20000 from public.problemas') !== 't' || sqlDescartavel("select exists (select 1 from app.admin_equipe where proprietario and usuario_id is not null)") !== 't') {
    throw new ErroCurto('O volume parte da semente e das contas de teste: rode antes admin-v1:semear -- --aplicar e admin-v1:contas.')
  }
  // O relógio fica fixo na hora da semente: na hora real, o cron encerraria as suspensões e expiraria as pendentes.
  await porRelogio(AGORA_FIXA)
  const inicio = Date.now()
  sqlDescartavel('vacuum analyze;', { usuario: 'supabase_admin' })
  sqlDescartavel(sqlVolume(), { usuario: 'supabase_admin' })
  dizer(`Linhas gravadas em ${Math.round((Date.now() - inicio) / 1000)} s. Refazendo os emblemas de cada conta…`)
  sqlDescartavel('vacuum analyze;', { usuario: 'supabase_admin' })
  for (let i = 0; i < 16; i++) {
    sqlDescartavel(`select count(*) from (select app.recalcular_emblemas(id) from public.perfis where left(id::text, 1) = '${i.toString(16)}' offset 0) x`)
  }
  sqlDescartavel('vacuum analyze;', { usuario: 'supabase_admin' })
  const c = contagens()
  for (const [k, v] of Object.entries(ALVO)) if (c[k] !== v) throw new ErroCurto(`Volume incompleto: ${k} ${c[k]}, esperado ${v}.`)
  return { segundos: Math.round((Date.now() - inicio) / 1000), contagens: c }
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const r = await encher({ dizer: console.log })
    console.log(`Volume pronto em ${r.segundos} s: ${JSON.stringify(r.contagens)}`)
    console.log(COMO_VOLTAR)
  })
}
