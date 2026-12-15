begin;
\ir _helpers.psql
select plan(48);

update config set valor = 1 where chave = 'validacao_sorteio';
update config set valor = 3 where chave = 'relatos_para_publicar';
update config set valor = 100 where chave = 'sorteio_chance_pct';
select tests.em('2026-12-16 12:00-03');

-- Contas criadas com 1 hora de distância entre si (nenhuma regra de sequência de contas).
create sequence pg_temp.contas_seq;
create function pg_temp.conta() returns uuid language sql as $$
  select tests.criar_usuario('per_' || substr(gen_random_uuid()::text, 1, 8), true,
                             '2026-06-01 12:00-03'::timestamptz
                             + make_interval(hours => nextval('pg_temp.contas_seq')::int))
$$;

-- Pendente com um relator antigo.
create function pg_temp.pendente(p_norte_m float8) returns uuid language plpgsql as $$
begin
  return tests.relatar_em(
    tests.criar_usuario('rel_' || substr(gen_random_uuid()::text, 1, 8), true, '2026-01-01 12:00-03'),
    'buraco', p_norte_m);
end $$;

-- Aberto pela regra antiga por 3 relatores antigos de épocas diferentes.
create function pg_temp.aberto(p_norte_m float8) returns uuid language plpgsql as $$
declare
  v_id uuid;
  v_chave numeric := app.cfg('validacao_sorteio');
begin
  update config set valor = 0 where chave = 'validacao_sorteio';
  v_id := tests.relatar_em(tests.criar_usuario('ra_' || substr(gen_random_uuid()::text, 1, 8), true, '2026-01-01 12:00-03'),
                           'buraco', p_norte_m);
  perform tests.relatar_em(tests.criar_usuario('rb_' || substr(gen_random_uuid()::text, 1, 8), true, '2026-02-01 12:00-03'),
                           'buraco', p_norte_m);
  perform tests.relatar_em(tests.criar_usuario('rc_' || substr(gen_random_uuid()::text, 1, 8), true, '2026-03-01 12:00-03'),
                           'buraco', p_norte_m);
  update config set valor = v_chave where chave = 'validacao_sorteio';
  if (select status from problemas where id = v_id) <> 'aberto' then
    raise exception 'aberto: nao abriu';
  end if;
  return v_id;
end $$;

create function pg_temp.tick() returns void language sql as $$
  select tests.em(current_setting('app.agora_teste')::timestamptz + interval '1 minute')
$$;

create function pg_temp.sortear(p_u uuid, p_norte_m float8) returns uuid language plpgsql as $$
declare v jsonb;
begin
  perform tests.como(p_u);
  v := public.sortear_pergunta(tests.lat(p_norte_m), tests.lng());
  perform tests.como_admin_db();
  return (v->>'id')::uuid;
end $$;

create function pg_temp.responder(p_u uuid, p_id uuid, p_resposta text, p_norte_m float8)
returns text language plpgsql as $$
declare v jsonb;
begin
  perform tests.como(p_u);
  v := public.responder_pergunta(p_id, p_resposta, tests.lat(p_norte_m), tests.lng());
  perform tests.como_admin_db();
  return v->>'status';
end $$;

-- Um minuto depois, conta nova sorteada no ponto e já respondendo; devolve a conta.
create function pg_temp.resp_u(p_norte_m float8, p_resposta text) returns uuid language plpgsql as $$
declare u uuid := pg_temp.conta();
begin
  perform pg_temp.tick();
  perform pg_temp.responder(u, pg_temp.sortear(u, p_norte_m), p_resposta, p_norte_m);
  return u;
end $$;

create function pg_temp.analise(p uuid) returns text language sql as $$
  select case when em_analise then coalesce(analise_motivo, '?') else 'nao' end from problemas where id = p
$$;

select tests.criar_usuario('adm23', true, '2026-01-01 12:00-03') as adm \gset
update perfis set admin = true where id = :'adm';

-- ===== 2a. chance dobrada tem teto escondido (sorteio_chance_max_pct) =====
select is((select valor from config where chave = 'sorteio_chance_max_pct'), 75::numeric,
          'sorteio_chance_max_pct = 75');
select tests.como_anon();
select is((select count(*)::int from config where chave = 'sorteio_chance_max_pct'), 0,
          'anon não lê sorteio_chance_max_pct');
select tests.como_admin_db();
update config set valor = 50 where chave = 'sorteio_chance_pct';
select pg_temp.pendente(99000) as pch \gset
select tests.criar_usuario('veterano', true, '2026-01-01 12:00-03') as vet \gset
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos) values (:'vet', :'pch', 1, 'relato', 10);
select is(app.chance_sorteio(:'vet', :'pch'), 75, 'chance dobrada fica no teto de 75');
update config set valor = 30 where chave = 'sorteio_chance_pct';
select is(app.chance_sorteio(:'vet', :'pch'), 60, 'chance dobrada abaixo do teto: 2 x base');
select tests.em('2026-12-23 12:01-03');
select is(app.chance_sorteio(:'vet', :'pch'), 100, 'pendente com 7 dias: segue 100');
select tests.em('2026-12-16 12:00-03');
update config set valor = 100 where chave = 'sorteio_chance_pct';

-- ===== 1. anel: A relata, B e C só respondem Sim nos pendentes de A =====
select tests.criar_usuario('anel_a', true, '2026-01-01 12:00-03') as ra \gset
select pg_temp.conta() as rb \gset
select pg_temp.conta() as rc \gset
create function pg_temp.rodada(p_a uuid, p_b uuid, p_c uuid, p_norte_m float8, p_quando timestamptz)
returns uuid language plpgsql as $$
declare v uuid;
begin
  perform tests.em(p_quando);
  v := tests.relatar_em(p_a, 'buraco', p_norte_m);
  perform tests.em(p_quando + interval '1 minute');
  perform pg_temp.responder(p_b, pg_temp.sortear(p_b, p_norte_m), 'sim', p_norte_m);
  perform tests.em(p_quando + interval '2 minutes');
  perform pg_temp.responder(p_c, pg_temp.sortear(p_c, p_norte_m), 'sim', p_norte_m);
  return v;
end $$;
select pg_temp.rodada(:'ra', :'rb', :'rc', 100000, '2026-12-16 12:00-03') is not null as ok \gset
select pg_temp.rodada(:'ra', :'rb', :'rc', 101000, '2026-12-16 13:00-03') is not null as ok \gset
select pg_temp.rodada(:'ra', :'rb', :'rc', 102000, '2026-12-16 14:00-03') is not null as ok \gset
select tests.em('2026-12-16 15:00-03');
select tests.relatar_em(:'ra', 'buraco', 103000) as p4 \gset
select is(app.independente(:'rb', :'p4'), false,
          'quem respondeu junto com o relator em 3 problemas não é independente');
select is(pg_temp.sortear(:'rb', 103000), null, 'e não é perguntado no próximo problema dele');
select pg_temp.conta() as rd \gset
select is(app.independente(:'rd', :'p4'), true, 'conta sem histórico com o relator segue independente');
select ok(app.varrer_suspeitas() >= 2, 'varredura: o anel gera candidatos');
select is((select em_observacao from perfis where id = :'rb'), true, 'varredura: B (só respostas) em observação');
select is((select em_observacao from perfis where id = :'rc'), true, 'varredura: C (só respostas) em observação');
select ok(exists (select 1 from sinais_suspeita where usuario_id = :'rb' and regra = 'grupinho'),
          'varredura: sinal grupinho para B');

-- toda resposta passa pelas regras na hora (rajada com 1 ação)
select tests.em('2026-12-16 15:30-03');
select pg_temp.pendente(104000) as pq \gset
select pg_temp.aberto(104500) as pqa \gset
update config set valor = 1 where chave = 'obs_rajada_acoes';
select pg_temp.resp_u(104000, 'nao') as ue \gset
select is((select resposta from sorteios where usuario_id = :'ue'), 'nao', 'regras na hora: a resposta vale');
select is((select em_observacao from perfis where id = :'ue'), true, 'resposta de publicar passa pelas regras na hora');
select pg_temp.resp_u(104500, 'nao') as ue2 \gset
select is((select em_observacao from perfis where id = :'ue2'), true, 'resposta Não de continua passa pelas regras na hora');
update config set valor = 5 where chave = 'obs_rajada_acoes';

-- ===== 2b. relato novo só re-sorteia o par se o autor não tinha linha e é independente =====
select tests.em('2026-12-16 16:00-03');
update config set valor = 0 where chave = 'sorteio_chance_pct';
select pg_temp.pendente(110000) as pr \gset
select pg_temp.conta() as uu \gset
select pg_temp.conta() as uy \gset
select is(pg_temp.sortear(:'uu', 110000), null, 're-sorteio: chance 0, U não sorteado');
select is(pg_temp.sortear(:'uy', 110000), null, 're-sorteio: chance 0, Y não sorteado (Y tem linha)');
update config set valor = 100 where chave = 'sorteio_chance_pct';
select tests.em('2026-12-16 17:00-03');
select is(tests.relatar_em(:'uy', 'buraco', 110000), :'pr', 're-sorteio: Y relata no mesmo pendente');
select is(pg_temp.sortear(:'uu', 110000), null, 'relato de quem já tinha linha de sorteio não re-sorteia o par');
select tests.em('2026-12-16 18:00-03');
select pg_temp.conta() as uz \gset
select is(tests.relatar_em(:'uz', 'buraco', 110000), :'pr', 're-sorteio: Z (sem linha) relata no mesmo pendente');
select isnt(pg_temp.sortear(:'uu', 110000), null, 'relato de conta independente sem linha re-sorteia o par');

-- ===== 3. admin "era falso": tira pontos de relato, pioneiro e confirmação sorteada =====
select tests.em('2026-12-16 19:00-03');
select pg_temp.pendente(120000) as pf \gset
select usuario_id as pf_rel from relatos where problema_id = :'pf' \gset
select pg_temp.resp_u(120000, 'sim') as pf_s1 \gset
select pg_temp.resp_u(120000, 'sim') as pf_s2 \gset
select is((select status::text from problemas where id = :'pf'), 'aberto', 'falso: publicado por 2 Sim');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'pf'
            and tipo in ('relato', 'pioneiro', 'confirmacao_sorteada')), 4,
          'falso: antes, relato + pioneiro + 2 confirmacao_sorteada');
select pg_temp.resp_u(120000, 'nao') is not null as ok \gset
select pg_temp.resp_u(120000, 'nao') is not null as ok \gset
select pg_temp.resp_u(120000, 'nao') is not null as ok \gset
select is(pg_temp.analise(:'pf'), 'verificacao', 'falso: em verificação');
select tests.como(:'adm');
select is(admin_decidir_verificacao(:'pf', 'falso')::text, 'expirado', 'falso: expirado');
select tests.como_admin_db();
select is((select count(*)::int from pontos_lancamentos where problema_id = :'pf'
            and tipo in ('relato', 'pioneiro', 'confirmacao_sorteada')), 0,
          'falso: pontos de relato, pioneiro e confirmacao_sorteada saem');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'pf' and tipo = 'verificacao_sorteada'), 3,
          'falso: os Não seguem com +5');
select isnt((select fim from ciclos where problema_id = :'pf' and numero = 1), null, 'falso: o ciclo é fechado');
select is((select array_agg(usuario_id order by usuario_id) from sinais_suspeita
            where regra = 'problema_falso' and detalhe->>'problema' = :'pf'),
          (select array_agg(x order by x) from unnest(array[:'pf_rel', :'pf_s1', :'pf_s2']::uuid[]) x),
          'falso: sinal problema_falso para o relator e os Sim');
select is((select count(*)::int from perfis where id in (:'pf_rel', :'pf_s1', :'pf_s2') and em_observacao), 0,
          'falso: o sinal não põe ninguém em observação');

-- ===== 5. continua: a mesma conta pode ser perguntada de novo depois de dias_ampliar_sorteio =====
select tests.em('2026-12-16 20:00-03');
select pg_temp.aberto(130000) as pc \gset
select pg_temp.conta() as cu \gset
select pg_temp.sortear(:'cu', 130000) as cq1 \gset
select is(pg_temp.responder(:'cu', :'cq1', 'nao', 130000), 'aberto', 'continua: primeiro Não');
select pg_temp.resp_u(130000, 'nao') is not null as ok \gset
select tests.em('2026-12-22 20:00-03');
select is(pg_temp.sortear(:'cu', 130000), null, 'continua: antes de 7 dias não pergunta de novo');
select tests.em('2026-12-23 20:01-03');
select coalesce(pg_temp.sortear(:'cu', 130000)::text, 'null') as cq2 \gset
select isnt(:'cq2'::text, 'null', 'continua: depois de 7 dias pergunta de novo');
select isnt(:'cq2'::text, :'cq1'::text, 'continua: numa linha nova');
select is(pg_temp.responder(:'cu', nullif(:'cq2', 'null')::uuid, 'nao', 130000), 'aberto', 'continua: segundo Não da mesma conta');
select is((select count(*)::int from sorteios where usuario_id = :'cu' and problema_id = :'pc' and tipo = 'continua'), 2,
          'continua: duas linhas da mesma conta');
select is((select resposta from sorteios where id = :'cq1'), 'nao', 'continua: a linha antiga não muda');
select is(app.nao_seguidos(:'pc'), 3, 'continua: o Não antigo segue na sequência');
select is(pg_temp.analise(:'pc'), 'verificacao', 'continua: 3 Não (um repetido 7 dias depois) põem em verificação');
select throws_ok(format($$insert into sorteios (usuario_id, problema_id, ciclo, tipo, sorteada)
                         select usuario_id, problema_id, ciclo, tipo, false from sorteios
                          where usuario_id = %L and tipo = 'publicar' limit 1$$, :'uu'),
                 '23505', null, 'publicar segue com uma linha por conta, problema e ciclo');

-- ===== M3. confirmação voluntária de contas novas não tira a verificação =====
select tests.em('2026-12-24 12:00-03');
update config set valor = 1 where chave = 'obs_base_contas_antigas';
select pg_temp.aberto(140000) as pm3 \gset
select pg_temp.resp_u(140000, 'nao') is not null as ok \gset
select pg_temp.resp_u(140000, 'nao') is not null as ok \gset
select pg_temp.resp_u(140000, 'nao') is not null as ok \gset
select is(pg_temp.analise(:'pm3'), 'verificacao', 'M3: em verificação');
select tests.confirmar_em(tests.criar_usuario('novo1'), :'pm3') is not null as ok \gset
select tests.confirmar_em(tests.criar_usuario('novo2'), :'pm3') is not null as ok \gset
select is(tests.confirmar_em(tests.criar_usuario('novo3'), :'pm3')::text, 'aberto', 'M3: 3 confirmações de contas novas não resolvem');
select is(pg_temp.analise(:'pm3'), 'verificacao', 'M3: segue em verificação (não vira resolucao)');
update config set valor = 30 where chave = 'obs_base_contas_antigas';

-- ===== M4. recálculo também põe em verificação =====
select pg_temp.aberto(150000) as pm4 \gset
select pg_temp.resp_u(150000, 'nao') is not null as ok \gset
select pg_temp.resp_u(150000, 'sim') as m4sim \gset
select pg_temp.resp_u(150000, 'nao') is not null as ok \gset
select pg_temp.resp_u(150000, 'nao') is not null as ok \gset
select is(pg_temp.analise(:'pm4'), 'nao', 'M4: Não, Sim, Não, Não: fora de verificação');
select app.colocar_em_observacao(:'m4sim', 'rajada', '{}') is not null as ok \gset
select is(app.nao_seguidos(:'pm4'), 3, 'M4: o Sim de conta em observação não conta');
select is(pg_temp.analise(:'pm4'), 'verificacao', 'M4: o recálculo põe em verificação');

-- ===== M5. limpar_sorteios apaga respondidas antigas de problemas encerrados ou de outro ciclo =====
select pg_temp.aberto(160000) as pexp \gset
update problemas set status = 'expirado' where id = :'pexp';
select pg_temp.aberto(161000) as pab \gset
select pg_temp.aberto(162000) as pres \gset
update problemas set status = 'resolvido', resolvido_em = app.agora(), publicado_sorteio_limiar = 2 where id = :'pres';
select pg_temp.conta() as lu \gset
insert into sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, criado_em, expira_em, resposta, respondida_em) values
  (:'lu', :'pexp', 1, 'continua', true, '2026-09-01 12:00-03', '2026-09-01 12:10-03', 'sim', '2026-09-01 12:05-03'),
  (:'lu', :'pab', 2, 'continua', true, '2026-09-01 12:00-03', '2026-09-01 12:10-03', 'nao', '2026-09-01 12:05-03'),
  (:'lu', :'pab', 1, 'continua', true, '2026-09-01 12:00-03', '2026-09-01 12:10-03', 'sim', '2026-09-01 12:05-03'),
  (:'lu', :'pres', 1, 'publicar', true, '2026-09-01 12:00-03', '2026-09-01 12:10-03', 'sim', '2026-09-01 12:05-03'),
  (:'lu', :'pres', 1, 'continua', true, '2026-09-01 12:00-03', '2026-09-01 12:10-03', 'sim', '2026-09-01 12:05-03'),
  (:'lu', :'pexp', 1, 'publicar', true, '2026-12-20 12:00-03', '2026-12-20 12:10-03', 'sim', '2026-12-20 12:05-03');
select is(app.limpar_sorteios(), 3, 'M5: apaga 3 respondidas antigas');
select is((select string_agg(problema_id::text || ':' || ciclo || ':' || tipo, ',' order by problema_id::text || ':' || ciclo || ':' || tipo)
             from sorteios where usuario_id = :'lu'),
          (select string_agg(x, ',' order by x) from unnest(array[
             :'pab' || ':1:continua', :'pres' || ':1:publicar', :'pexp' || ':1:publicar']) x),
          'M5: ficam a do aberto no ciclo atual, a publicar que sustenta a publicação e a recente');

select * from finish();
rollback;
