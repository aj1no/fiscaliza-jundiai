begin;
\ir _helpers.psql
select plan(23);

update config set valor = 1 where chave = 'validacao_sorteio';
update config set valor = 3 where chave = 'relatos_para_publicar';
update config set valor = 100 where chave = 'sorteio_chance_pct';
select tests.em('2026-12-16 12:00-03');

-- Pendente com um relator antigo (independente da conta perguntada).
create function pg_temp.pendente(p_cat public.categoria, p_norte_m float8) returns uuid
language plpgsql as $$
begin
  return tests.relatar_em(
    tests.criar_usuario('rel_' || substr(gen_random_uuid()::text, 1, 8), true, '2026-01-01 12:00-03'),
    p_cat, p_norte_m);
end $$;

create function pg_temp.conta() returns uuid language sql as $$
  select tests.criar_usuario('per_' || substr(gen_random_uuid()::text, 1, 8), true, '2026-12-01 12:00-03')
$$;

create function pg_temp.sortear(p_u uuid, p_norte_m float8) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform tests.como(p_u);
  v := public.sortear_pergunta(tests.lat(p_norte_m), tests.lng());
  perform tests.como_admin_db();
  return v;
end $$;

create function pg_temp.marcar(p_u uuid, p_id uuid) returns void language plpgsql as $$
begin
  perform tests.como(p_u);
  perform public.marcar_pergunta_exibida(p_id);
  perform tests.como_admin_db();
end $$;

-- ---------------------------------------------------------------------------------------------
-- marcar_pergunta_exibida
select pg_temp.pendente('buraco', -12500) as p1 \gset
select pg_temp.conta() as u1 \gset
select (pg_temp.sortear(:'u1', -12500))->>'id' as s1 \gset
select isnt(:'s1'::uuid, null::uuid, 'pergunta sorteada');
select is((select exibida_em from sorteios where id = :'s1'), null, 'recém-sorteada: exibida_em nula');

select pg_temp.marcar(:'u1', :'s1');
select is((select exibida_em from sorteios where id = :'s1'), '2026-12-16 12:00-03'::timestamptz,
          'marcar guarda o horário');
select tests.em('2026-12-16 12:03-03');
select pg_temp.marcar(:'u1', :'s1');
select is((select exibida_em from sorteios where id = :'s1'), '2026-12-16 12:00-03'::timestamptz,
          'segunda chamada não muda o primeiro horário');

select pg_temp.conta() as outra \gset
select tests.como(:'outra');
select throws_ok(format($$ select marcar_pergunta_exibida(%L) $$, :'s1'), 'P0001', 'nao_encontrado',
                 'pergunta de outra conta: nao_encontrado');
select throws_ok(format($$ select marcar_pergunta_exibida(%L) $$, gen_random_uuid()), 'P0001', 'nao_encontrado',
                 'pergunta inexistente: nao_encontrado');
select tests.como_anon();
select throws_ok(format($$ select marcar_pergunta_exibida(%L) $$, :'s1'), '42501', null,
                 'anon não pode marcar');
select tests.como_admin_db();

-- ---------------------------------------------------------------------------------------------
-- sortear_pergunta: a pergunta aberta só volta perto do problema, e longe não gasta cota
select (select count(*)::int from sorteios where usuario_id = :'u1' and sorteada) as cota_antes \gset
select is(pg_temp.sortear(:'u1', -10500), null, 'a 2 km da pergunta aberta: null');
select is((select count(*)::int from sorteios where usuario_id = :'u1'), :'cota_antes'::int,
          'a 2 km: nenhuma linha nova');
select is((select count(*)::int from sorteios where usuario_id = :'u1' and sorteada), :'cota_antes'::int,
          'a 2 km: não gasta cota');
select is((pg_temp.sortear(:'u1', -12500))->>'id', :'s1', 'de volta perto: a mesma pergunta');
select is((pg_temp.sortear(:'u1', -12400))->>'id', :'s1', 'a 100 m (dentro do raio de presença): a mesma');

-- ---------------------------------------------------------------------------------------------
-- dispensar_pergunta grava dispensada_em
select tests.como(:'u1');
select dispensar_pergunta(:'s1');
select tests.como_admin_db();
select is((select dispensada_em from sorteios where id = :'s1'), '2026-12-16 12:03-03'::timestamptz,
          'dispensar grava dispensada_em');
select is((select expira_em from sorteios where id = :'s1'), '2026-12-16 12:03-03'::timestamptz,
          'dispensar continua vencendo a pergunta agora');

-- ---------------------------------------------------------------------------------------------
-- admin_metricas_perguntas: começa do zero dentro desta transação
delete from sorteios;
select tests.em('2026-12-16 12:00-03');

create function pg_temp.problema(p_norte_m float8) returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into problemas (id, categoria, ponto, status, criado_em)
  values (v_id, 'buraco', app.ponto_de(tests.lat(p_norte_m), tests.lng()), 'pendente', app.agora());
  return v_id;
end $$;

select pg_temp.conta() as um \gset
insert into sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, criado_em, expira_em,
                      exibida_em, resposta, respondida_em, dispensada_em) values
  -- só gerado (ainda vale)
  (:'um', pg_temp.problema(-9000), 1, 'publicar', true, '2026-12-16 11:55-03', '2026-12-16 12:05-03', null, null, null, null),
  -- exibido (ainda vale)
  (:'um', pg_temp.problema(-9100), 1, 'publicar', true, '2026-12-16 11:56-03', '2026-12-16 12:06-03', '2026-12-16 11:56-03', null, null, null),
  -- respondido
  (:'um', pg_temp.problema(-9200), 1, 'publicar', true, '2026-12-15 10:00-03', '2026-12-15 10:10-03', null, 'sim', '2026-12-15 10:02-03', null),
  -- dispensado
  (:'um', pg_temp.problema(-9300), 1, 'publicar', true, '2026-12-14 10:00-03', '2026-12-14 10:01-03', null, null, null, '2026-12-14 10:01-03'),
  -- vencido
  (:'um', pg_temp.problema(-9400), 1, 'publicar', true, '2026-12-13 10:00-03', '2026-12-13 10:10-03', null, null, null, null),
  -- não sorteado: não conta
  (:'um', pg_temp.problema(-9500), 1, 'publicar', false, '2026-12-13 10:00-03', null, null, null, null, null),
  -- fora da janela de 30 dias: não conta
  (:'um', pg_temp.problema(-9600), 1, 'publicar', true, '2026-11-01 10:00-03', '2026-11-01 10:10-03', null, null, null, null);

select pg_temp.conta() as adm \gset
update perfis set admin = true where id = :'adm';
update config set valor = 1 where chave = 'admin_exige_mfa';

select tests.como(:'um');
select throws_ok($$ select admin_metricas_perguntas() $$, 'P0001', 'sem_permissao', 'conta comum: sem_permissao');
select tests.como_aal1(:'adm');
select throws_ok($$ select admin_metricas_perguntas() $$, 'P0001', 'mfa_necessario', 'admin sem aal2: mfa_necessario');

select tests.como(:'adm');
select admin_metricas_perguntas() as m \gset
select is(:'m'::jsonb - 'desde',
          '{"geradas": 5, "exibidas": 1, "respondidas": 1, "dispensadas": 1, "vencidas": 1}'::jsonb,
          'cinco sorteios: 1 de cada estado');
select is(((:'m'::jsonb)->>'desde')::timestamptz, '2026-11-16 12:00-03'::timestamptz, 'desde: 30 dias antes de agora');
select is((admin_metricas_perguntas(60)->>'geradas')::int, 6, '60 dias inclui o sorteio antigo');
select ok(not exists (select 1 from jsonb_object_keys(:'m'::jsonb) k where k ~ '(lat|lng|ponto)'),
          'nenhuma chave com coordenada');
select throws_ok($$ select admin_metricas_perguntas(0) $$, 'P0001', 'parametros_invalidos', 'p_dias 0: parametros_invalidos');
select throws_ok($$ select admin_metricas_perguntas(366) $$, 'P0001', 'parametros_invalidos', 'p_dias 366: parametros_invalidos');
select throws_ok($$ select admin_metricas_perguntas(null) $$, 'P0001', 'parametros_invalidos', 'p_dias nulo: parametros_invalidos');
select tests.como_admin_db();

select * from finish();
rollback;
