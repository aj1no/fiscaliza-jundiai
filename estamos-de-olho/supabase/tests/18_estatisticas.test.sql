begin;
\ir _helpers.psql
select plan(24);

select tests.em('2026-12-10 15:00+00');
insert into bairros (nome) values ('Alto'), ('Baixo');

create function tests.mk(p_cat public.categoria, p_bairro text, p_status public.status_problema, p_pub timestamptz)
returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into problemas (id, categoria, ponto, bairro_id, status, criado_em, publicado_em)
  values (v_id, p_cat, ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(random() * 100000)), 4326)::geography,
          (select id from bairros where nome = p_bairro), p_status, coalesce(p_pub, app.agora()), p_pub);
  return v_id;
end;
$$;

-- 1. banco vazio
select tests.como_anon();
select is((estatisticas('30d')->>'relatados')::int, 0, 'vazio: relatados 0');
select is((estatisticas('30d')->>'consertados')::int, 0, 'vazio: consertados 0');
select is((estatisticas('30d')->>'abertos')::int, 0, 'vazio: abertos 0');
select is(estatisticas('30d')->'tempo_medio_dias', 'null'::jsonb, 'vazio: tempo nulo');
select is(jsonb_array_length(estatisticas('30d')->'por_categoria'), 9, 'vazio: 9 categorias');
select is(estatisticas('30d')->'bairros', '[]'::jsonb, 'vazio: sem bairros');
select tests.como_admin_db();

-- 2. publicado há 10 dias, consertado há 2, ciclo de 8 dias
select tests.mk('buraco', 'Alto', 'resolvido', '2026-11-30 15:00+00') as p1 \gset
insert into ciclos (problema_id, numero, inicio, fim) values (:'p1', 1, '2026-11-30 15:00+00', '2026-12-08 15:00+00');
select tests.como_anon();
select is((estatisticas('30d')->>'relatados')::int, 1, 'relatados 1');
select is((estatisticas('30d')->>'consertados')::int, 1, 'consertados 1');
select is((estatisticas('30d')->>'tempo_medio_dias')::numeric, 8.0, 'tempo médio 8.0');
select is((estatisticas('30d')->'por_categoria'->0->>'categoria'), 'buraco', 'categoria com mais relatados primeiro');
select is((estatisticas('30d')->'por_categoria'->0->>'consertados')::int, 1, 'categoria: consertados');
select is((estatisticas('30d')->'por_categoria'->1->>'categoria'), 'arvore', 'zeradas em ordem alfabética');
select tests.como_admin_db();

-- 3. publicado há 40 dias, consertado há 5 (ciclo de 35 dias)
select tests.mk('calcada', 'Baixo', 'resolvido', '2026-11-01 15:00+00') as p2 \gset
insert into ciclos (problema_id, numero, inicio, fim) values (:'p2', 1, '2026-11-01 15:00+00', '2026-12-05 15:00+00');
select tests.como_anon();
select is((estatisticas('30d')->>'relatados')::int, 1, '30d: publicado antigo não conta como relatado');
select is((estatisticas('30d')->>'consertados')::int, 2, '30d: conserto recente conta');
select is((estatisticas('30d')->>'tempo_medio_dias')::numeric, 21.0, '30d: média de 8 e 34');
select is((estatisticas('12m')->>'relatados')::int, 2, '12m: relatados 2');
select is((estatisticas('tudo')->>'relatados')::int, 2, 'tudo: relatados 2');
select tests.como_admin_db();

-- 4. pendente e expirado não contam; 5. abertos ignoram a janela
select tests.mk('arvore', 'Alto', 'pendente', null);
select tests.mk('arvore', 'Alto', 'expirado', '2026-12-01 15:00+00');
select tests.mk('lixo_entulho', 'Alto', 'aberto', '2025-12-20 15:00+00');
select tests.mk('lixo_entulho', 'Baixo', 'aberto', '2026-12-09 15:00+00');
select tests.mk('lixo_entulho', 'Baixo', 'aberto', '2026-12-09 16:00+00');
select tests.como_anon();
select is((estatisticas('30d')->>'relatados')::int, 3, 'pendente e expirado fora; abertos novos entram');
select is((estatisticas('30d')->>'abertos')::int, 3, 'abertos ignoram a janela');
select is((estatisticas('30d')->'bairros'->0->>'bairro'), 'Baixo', 'bairro com mais abertos primeiro');
select is((estatisticas('30d')->'bairros'->1->>'abertos')::int, 1, 'bairro Alto: 1 aberto');
select is(jsonb_array_length(estatisticas('30d')->'bairros'), 2, 'só bairros com abertos');

-- 6. período inválido, 7. anon executa
select throws_ok($$select estatisticas('x')$$, 'periodo_invalido', 'período inválido');
select throws_ok($$select estatisticas(null)$$, 'periodo_invalido', 'período nulo');
select tests.como_admin_db();

select * from finish();
rollback;
