begin;
\ir _helpers.psql
select plan(16);

update config set valor = 1000 where chave in ('obs_rajada_acoes', 'obs_confirmacoes_dia');
update config set valor = 1 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');
update config set valor = 90 where chave = 'dias_reabrir';

create function pg_temp.visto(p_u uuid, p_p uuid) returns int language plpgsql as $$
declare n int;
begin
  perform tests.como(p_u);
  n := public.eu_tambem_vi(p_p);
  perform tests.como_admin_db();
  return n;
end $$;

create function pg_temp.vc(p_u uuid, p_p uuid) returns int language plpgsql as $$
declare n int;
begin
  if p_u is null then perform tests.como_anon(); else perform tests.como(p_u); end if;
  n := (public.detalhe_problema(p_p)->>'vistos_ciclo')::int;
  perform tests.como_admin_db();
  return n;
end $$;

select tests.em('2026-03-01 12:00-03');
select tests.criar_usuario('a') as a \gset
select tests.criar_usuario('b') as b \gset
select tests.criar_usuario('c') as c \gset
select tests.criar_usuario('d') as d \gset
select tests.criar_usuario('e') as e \gset
select tests.criar_usuario('f') as f \gset
select tests.criar_usuario('o') as o \gset
select tests.criar_usuario('x') as x \gset

-- ===== mesmo autor, dois dias =====
select tests.relatar_em(:'a', 'buraco', 0) as p1 \gset
select pg_temp.visto(:'a', :'p1');
select tests.em('2026-03-02 12:00-03');
select pg_temp.visto(:'a', :'p1');
select is(pg_temp.vc(null, :'p1'), 1, 'mesmo autor em dois dias: 1 visto no ciclo');
select tests.como_anon();
select is((detalhe_problema(:'p1')->>'relatores_ciclo')::int, 1, 'um relator no ciclo');
select tests.como_admin_db();

-- ===== duas outras contas =====
select pg_temp.visto(:'b', :'p1');
select pg_temp.visto(:'c', :'p1');
select is(pg_temp.vc(null, :'p1'), 3, 'a, b e c: 3 vistos distintos');
-- (a já contava; b e c somam 2 de outras contas)
select tests.como_anon();
select is(detalhe_problema(:'p1')->>'reaberto_em', null, 'ciclo 1: reaberto_em nulo');
select tests.como_admin_db();

-- ===== reabertura zera =====
select tests.em('2026-04-01 12:00-03');
select tests.relatar_em(:'a', 'buraco', 2000) as p2 \gset
select pg_temp.visto(:'b', :'p2');
select tests.em('2026-04-02 09:00-03');
select pg_temp.visto(:'c', :'p2');            -- mesmo dia da reabertura, antes dela
select tests.em('2026-04-02 10:00-03');
select tests.confirmar_em(:'x', :'p2');
select is((select status::text from problemas where id = :'p2'), 'resolvido', 'p2 resolvido');
select tests.em('2026-04-02 11:00-03');
select tests.relatar_em(:'a', 'buraco', 2000);
select is((select ciclo_atual from problemas where id = :'p2'), 2, 'p2 reaberto no ciclo 2');
select inicio as ini2 from ciclos where problema_id = :'p2' and numero = 2 \gset
select tests.como_anon();
select is((detalhe_problema(:'p2')->>'ciclo_atual')::int, 2, 'ciclo_atual no detalhe');
select is((detalhe_problema(:'p2')->>'reaberto_em')::timestamptz,
          :'ini2'::timestamptz, 'reaberto_em = inicio do ciclo 2');
select is((detalhe_problema(:'p2')->>'vistos_total')::int, 2, 'vistos_total ainda conta o ciclo antigo');
select is((detalhe_problema(:'p2')->>'vistos_ciclo')::int, 0, 'reabertura zera vistos_ciclo');
select tests.como_admin_db();
select tests.em('2026-04-02 12:00-03');
select pg_temp.visto(:'d', :'p2');
select is(pg_temp.vc(null, :'p2'), 1, 'visto do mesmo dia antes da reabertura não conta; o novo conta');

-- ===== banida =====
select tests.relatar_em(:'a', 'buraco', 4000) as p3 \gset
select pg_temp.visto(:'e', :'p3');
select pg_temp.visto(:'f', :'p3');
update perfis set banido = true where id = :'e';
select is(pg_temp.vc(null, :'p3'), 1, 'visto de conta banida não conta');

-- ===== observação =====
select tests.relatar_em(:'a', 'buraco', 6000) as p4 \gset
select pg_temp.visto(:'o', :'p4');
select app.colocar_em_observacao(:'o', 'rajada', '{}');
select is(pg_temp.vc(:'o', :'p4'), 1, 'em observação: vê o próprio visto');
select is(pg_temp.vc(:'b', :'p4'), 0, 'outra conta: 0');
select is(pg_temp.vc(null, :'p4'), 0, 'anônimo: 0');

-- ===== campos antigos =====
select tests.como_anon();
select ok((select array_agg(k order by k) from jsonb_object_keys(detalhe_problema(:'p1') - 'ciclo_atual' - 'reaberto_em' - 'vistos_ciclo' - 'ciclo_inicio') k)
          = array['aproximado','bairro','categoria','confirmacoes_pendentes','criado_em','descricoes','dias_aberto',
                  'em_verificacao','fotos','id','ja_confirmei','ja_relatei_ciclo','lat','limiar_publicacao','limiar_resolucao',
                  'limiar_sorteado','linha_do_tempo','lng','pode_contestar_hoje','publicado_em','raio_m',
                  'relatores_ciclo','relatores_total','resolvido_em','sorteadas_sim','status','visto_ultimo','vistos_total'],
          'as chaves antigas continuam, sem sobra');
select tests.como_admin_db();

select * from finish();
rollback;
