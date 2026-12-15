begin;
\ir _helpers.psql
select plan(5);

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

select tests.criar_usuario('adm24', true, '2026-01-01 12:00-03') as adm \gset
update perfis set admin = true where id = :'adm';

-- ciclo 1: publicado por 2 Sim e resolvido de verdade; ciclo 2: reaberto e julgado falso
select pg_temp.pendente(200000) as p \gset
select usuario_id as rel1 from relatos where problema_id = :'p' \gset
select pg_temp.resp_u(200000, 'sim') is not null as ok \gset
select pg_temp.resp_u(200000, 'sim') is not null as ok \gset
select is((select status::text from problemas where id = :'p'), 'aberto', 'ciclo 1: publicado por 2 Sim');
select tests.confirmar_em(pg_temp.conta(), :'p') is not null as ok \gset
select tests.confirmar_em(pg_temp.conta(), :'p') is not null as ok \gset
select tests.confirmar_em(pg_temp.conta(), :'p') is not null as ok \gset
select tests.em('2026-12-17 12:00-03');
select pg_temp.conta() as rel2 \gset
select is(tests.relatar_em(:'rel2', 'buraco', 200000), :'p', 'ciclo 2: relato reabre o mesmo problema');
select pg_temp.resp_u(200000, 'nao') is not null as ok \gset
select pg_temp.resp_u(200000, 'nao') is not null as ok \gset
select pg_temp.resp_u(200000, 'nao') is not null as ok \gset
select is((select ciclo_atual || ':' || pg_temp.analise(id) from problemas where id = :'p'), '2:verificacao',
          'ciclo 2 em verificação');
select tests.como(:'adm');
select admin_decidir_verificacao(:'p', 'falso') is not null as ok \gset
select tests.como_admin_db();
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p' and ciclo = 1
            and tipo in ('relato', 'pioneiro', 'confirmacao_sorteada')), 4,
          'falso no ciclo 2: relato, pioneiro e confirmacao_sorteada do ciclo 1 ficam');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p' and ciclo = 2 and tipo = 'relato'), 0,
          'falso no ciclo 2: relato do ciclo 2 sai');

select * from finish();
rollback;
