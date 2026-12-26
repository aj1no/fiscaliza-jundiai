begin;
\ir _helpers.psql
select plan(32);

select tests.em('2026-12-10 15:00+00');

create function tests.mk(p_cat public.categoria, p_status public.status_problema, p_pub timestamptz, p_ciclo int default 1)
returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into problemas (id, categoria, ponto, status, criado_em, publicado_em, ciclo_atual)
  values (v_id, p_cat, ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(random() * 100000)), 4326)::geography,
          p_status, coalesce(p_pub, app.agora()), p_pub, p_ciclo);
  return v_id;
end;
$$;

-- vazio: campos novos presentes e zerados
select tests.como_anon();
select is((estatisticas('30d')->>'publicados')::int, 0, 'vazio: publicados 0');
select is((estatisticas('30d')->>'consertos')::int, 0, 'vazio: consertos 0');
select is((estatisticas('30d')->>'publicados_resolvidos')::int, 0, 'vazio: publicados_resolvidos 0');
select is((estatisticas('30d')->>'referencia')::timestamptz, '2026-12-10 15:00+00'::timestamptz, 'referencia é app.agora()');
select is((estatisticas('30d')->>'periodo_inicio')::timestamptz, '2026-11-10 15:00+00'::timestamptz, '30d: periodo_inicio');
select is((estatisticas('12m')->>'periodo_inicio')::timestamptz, '2025-12-10 15:00+00'::timestamptz, '12m: periodo_inicio');
select is(estatisticas('tudo')->'periodo_inicio', 'null'::jsonb, 'tudo: periodo_inicio é null');
select tests.como_admin_db();

-- A: antigo (publicado em 2025-06), fechado agora (ciclo fechado há 2 dias)
select tests.mk('buraco', 'resolvido', '2025-06-01 15:00+00') as pa \gset
insert into ciclos (problema_id, numero, inicio, fim) values (:'pa', 1, '2025-06-01 15:00+00', '2026-12-08 15:00+00');
-- B: novo e aberto
select tests.mk('buraco', 'aberto', '2026-12-05 15:00+00') as pb \gset
insert into ciclos (problema_id, numero, inicio) values (:'pb', 1, '2026-12-05 15:00+00');
-- C: publicado no período, resolvido duas vezes (2 ciclos fechados no período), resolvido hoje
select tests.mk('calcada', 'resolvido', '2026-11-20 15:00+00', 2) as pc \gset
insert into ciclos (problema_id, numero, inicio, fim) values
  (:'pc', 1, '2026-11-20 15:00+00', '2026-11-25 15:00+00'),
  (:'pc', 2, '2026-11-26 15:00+00', '2026-12-02 15:00+00');
-- D: reaberto depois de longa pausa (publicado em 2026-03, fechado em março, reaberto agora)
select tests.mk('arvore', 'aberto', '2026-03-01 15:00+00', 2) as pd \gset
insert into ciclos (problema_id, numero, inicio, fim) values (:'pd', 1, '2026-03-01 15:00+00', '2026-03-10 15:00+00');
insert into ciclos (problema_id, numero, inicio) values (:'pd', 2, '2026-12-06 15:00+00');
-- E: expirado e pendente: não contam em nada
select tests.mk('lixo_entulho', 'expirado', '2026-12-01 15:00+00');
select tests.mk('lixo_entulho', 'pendente', null);

select tests.como_anon();
-- 30d: A publicado fora, B e C dentro, D fora
select is((estatisticas('30d')->>'publicados')::int, 2, '30d: publicados (B e C)');
select is((estatisticas('30d')->>'consertos')::int, 3, '30d: consertos (A, C1, C2)');
select is((estatisticas('30d')->>'publicados_resolvidos')::int, 1, '30d: publicados_resolvidos (C)');
select is((estatisticas('30d')->>'abertos')::int, 2, '30d: abertos agora (B e D)');
-- 12m: A publicado fora (2025-06 < 2025-12-10), D (2026-03), B, C dentro
select is((estatisticas('12m')->>'publicados')::int, 3, '12m: publicados (B, C, D)');
select is((estatisticas('12m')->>'consertos')::int, 4, '12m: consertos (A, C1, C2, D1)');
select is((estatisticas('12m')->>'publicados_resolvidos')::int, 1, '12m: publicados_resolvidos (C)');
-- tudo
select is((estatisticas('tudo')->>'publicados')::int, 4, 'tudo: publicados 4');
select is((estatisticas('tudo')->>'consertos')::int, 4, 'tudo: consertos 4');
select is((estatisticas('tudo')->>'publicados_resolvidos')::int, 2, 'tudo: publicados_resolvidos (A e C)');
-- resolvido duas vezes: 1 publicado, 2 consertos, 1 resolvido (na categoria calcada)
select is((select (e->>'publicados')::int from jsonb_array_elements(estatisticas('tudo')->'por_categoria') e where e->>'categoria' = 'calcada'), 1, 'calcada: publicados 1');
select is((select (e->>'consertos')::int from jsonb_array_elements(estatisticas('tudo')->'por_categoria') e where e->>'categoria' = 'calcada'), 2, 'calcada: consertos 2');
select is((select (e->>'publicados_resolvidos')::int from jsonb_array_elements(estatisticas('tudo')->'por_categoria') e where e->>'categoria' = 'calcada'), 1, 'calcada: publicados_resolvidos 1');
-- expirado e pendente não contam
select is((select (e->>'publicados')::int from jsonb_array_elements(estatisticas('tudo')->'por_categoria') e where e->>'categoria' = 'lixo_entulho'), 0, 'expirado e pendente não contam');
-- categoria vazia
select is((select (e->>'publicados')::int from jsonb_array_elements(estatisticas('tudo')->'por_categoria') e where e->>'categoria' = 'sinalizacao'), 0, 'categoria vazia: publicados 0');
select is((select (e->>'publicados_resolvidos')::int from jsonb_array_elements(estatisticas('tudo')->'por_categoria') e where e->>'categoria' = 'sinalizacao'), 0, 'categoria vazia: publicados_resolvidos 0');
-- reaberto (D) em 30d: publicados 0, consertos 0 (ciclo de março fora)
select is((select (e->>'publicados')::int from jsonb_array_elements(estatisticas('30d')->'por_categoria') e where e->>'categoria' = 'arvore'), 0, 'reaberto: fora do período não é publicado');
select is((select (e->>'consertos')::int from jsonb_array_elements(estatisticas('12m')->'por_categoria') e where e->>'categoria' = 'arvore'), 1, 'reaberto: ciclo de março conta em 12m');
-- campos antigos inalterados
select is((estatisticas('30d')->>'relatados')::int, 2, 'antigo: relatados 30d');
select is((estatisticas('30d')->>'consertados')::int, 3, 'antigo: consertados 30d');
select is((estatisticas('tudo')->>'relatados')::int, 4, 'antigo: relatados tudo');
select is((estatisticas('30d')->'tempo_medio_dias')::numeric, 
          round(((extract(epoch from '2026-12-08 15:00+00'::timestamptz - '2025-06-01 15:00+00'::timestamptz) / 86400)
                 + 5 + 6) / 3, 1), 'antigo: tempo médio 30d');
select is(jsonb_array_length(estatisticas('30d')->'por_categoria'), 9, 'antigo: 9 categorias');

-- detalhe_problema: ciclo_inicio é o início do ciclo atual
select is((detalhe_problema(:'pd')->>'ciclo_inicio')::timestamptz, '2026-12-06 15:00+00'::timestamptz, 'detalhe: ciclo_inicio do reaberto');
select is((detalhe_problema(:'pb')->>'ciclo_inicio')::timestamptz, '2026-12-05 15:00+00'::timestamptz, 'detalhe: ciclo_inicio do primeiro ciclo');

select * from finish();
rollback;
