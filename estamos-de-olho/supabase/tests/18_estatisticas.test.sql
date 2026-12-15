begin;
\ir _helpers.psql
select plan(44);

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

-- 3. publicado há 40 dias, consertado há 5 (ciclo de 34 dias)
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

-- 8. consertado duas vezes e reaberto (ciclo 3 aberto), sem bairro, consertos fora de 30d
select tests.mk('sinalizacao', 'Alto', 'aberto', '2026-11-20 15:00+00') as p3 \gset
insert into ciclos (problema_id, numero, inicio, fim) values
  (:'p3', 1, '2026-11-20 15:00+00', '2026-11-30 15:00+00'),
  (:'p3', 2, '2026-12-01 15:00+00', '2026-12-05 15:00+00');
insert into ciclos (problema_id, numero, inicio) values (:'p3', 3, '2026-12-06 15:00+00');
select tests.mk('outros', 'Nenhum', 'aberto', '2026-12-09 15:00+00');
select tests.mk('buraco', 'Alto', 'resolvido', '2026-03-01 15:00+00') as p4 \gset
insert into ciclos (problema_id, numero, inicio, fim) values (:'p4', 1, '2026-03-01 15:00+00', '2026-03-10 15:00+00');
select tests.mk('buraco', 'Alto', 'resolvido', '2025-06-01 15:00+00') as p5 \gset
insert into ciclos (problema_id, numero, inicio, fim) values (:'p5', 1, '2025-06-01 15:00+00', '2025-06-05 15:00+00');
select tests.como_anon();
select is((estatisticas('30d')->>'consertados')::int, 4, 'reaberto: 2 ciclos fechados contam, o aberto não');
select is((estatisticas('30d')->>'tempo_medio_dias')::numeric, 14.0, 'tempo médio sobre os 4 ciclos fechados (8, 34, 10, 4)');
select is((estatisticas('30d')->>'abertos')::int, 5, 'reaberto conta uma vez nos abertos');
select is((select (e->>'consertados')::int from jsonb_array_elements(estatisticas('30d')->'por_categoria') e where e->>'categoria' = 'sinalizacao'), 2, 'categoria: consertados do reaberto');
select is((select (e->>'abertos')::int from jsonb_array_elements(estatisticas('30d')->'por_categoria') e where e->>'categoria' = 'sinalizacao'), 1, 'categoria: abertos');
select is((select (e->>'tempo_medio_dias')::numeric from jsonb_array_elements(estatisticas('30d')->'por_categoria') e where e->>'categoria' = 'sinalizacao'), 7.0, 'categoria: tempo médio (10 e 4)');
select is((estatisticas('12m')->>'consertados')::int, 5, '12m: inclui conserto de março, não o de 2025');
select is((estatisticas('tudo')->>'consertados')::int, 6, 'tudo: inclui todos');
select is((select (e->>'abertos')::int from jsonb_array_elements(estatisticas('30d')->'bairros') e where e->>'bairro' = 'Sem bairro'), 1, 'sem bairro aparece como Sem bairro');
select tests.como_admin_db();

-- 9. seis bairros: só os 5 primeiros, por abertos desc e nome
insert into bairros (nome) select 'Z' || g from generate_series(1, 6) g;
select tests.mk('outros', 'Z' || g, 'aberto', '2026-12-09 15:00+00') from generate_series(1, 6) g, generate_series(1, 3) h;
select tests.mk('outros', 'Z6', 'aberto', '2026-12-09 15:00+00');
select tests.como_anon();
select is(jsonb_array_length(estatisticas('30d')->'bairros'), 5, 'bairros: no máximo 5');
select is((select array_agg(e->>'bairro') from jsonb_array_elements(estatisticas('30d')->'bairros') e), array['Z6','Z1','Z2','Z3','Z4'], 'bairros: abertos desc, depois nome');
select tests.como_admin_db();

-- 10. moradores: contas ativas com saldo de pontos > 0 no período
select tests.como_admin_db();
delete from pontos_lancamentos;
select tests.como_anon();
select is((estatisticas('30d')->>'moradores')::int, 0, 'moradores: banco vazio é 0');
select tests.como_admin_db();
select tests.criar_usuario('mor_a') as ma \gset
select tests.criar_usuario('mor_b') as mb \gset
select tests.criar_usuario('mor_c') as mc \gset
select tests.criar_usuario('mor_d') as md \gset
select tests.criar_usuario('mor_e') as me \gset
select tests.criar_usuario('mor_f') as mf \gset
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
values (:'ma', :'p1', 1, 'relato', 10, '2026-12-05 15:00+00');
select tests.como_anon();
select is((estatisticas('30d')->>'moradores')::int, 1, 'moradores: conta com +10 há 5 dias entra');
select tests.como_admin_db();
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
values (:'ma', :'p2', 1, 'confirmacao', 3, '2026-12-06 15:00+00'),
       (:'ma', :'p3', 1, 'confirmacao', 3, '2026-12-07 15:00+00');
select tests.como_anon();
select is((estatisticas('30d')->>'moradores')::int, 1, 'moradores: duas contribuições da mesma conta contam 1');
select tests.como_admin_db();
-- mb: 31 dias atrás (2026-11-09); mc: 29 dias atrás (2026-11-11)
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
values (:'mb', :'p1', 1, 'relato', 10, '2026-11-09 15:00+00'),
       (:'mc', :'p1', 1, 'relato', 10, '2026-11-11 15:00+00');
select tests.como_anon();
select is((estatisticas('30d')->>'moradores')::int, 2, 'moradores: lançamento de 31 dias atrás fica fora de 30d (29 dias entra)');
select is((estatisticas('12m')->>'moradores')::int, 3, 'moradores: lançamento de 31 dias atrás entra em 12m');
select tests.como_admin_db();
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
values (:'md', :'p1', 1, 'confirmacao', 5, '2026-12-05 15:00+00'),
       (:'md', :'p1', 1, 'estorno_confirmacao', -5, '2026-12-06 15:00+00');
select tests.como_anon();
select is((estatisticas('30d')->>'moradores')::int, 2, 'moradores: +5 e estorno -5 no período não conta');
select tests.como_admin_db();
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
values (:'me', :'p1', 1, 'relato', 10, '2026-12-05 15:00+00'),
       (:'mf', :'p1', 1, 'relato', 10, '2026-12-05 15:00+00');
update perfis set banido = true where id = :'me';
update perfis set excluido = true where id = :'mf';
select tests.como_anon();
select is((estatisticas('30d')->>'moradores')::int, 2, 'moradores: banido e excluído não contam');
select is((estatisticas('tudo')->>'moradores')::int, 3, 'moradores: tudo conta quem tem saldo > 0, sem banidos');
select is(jsonb_typeof(estatisticas('30d')->'moradores'), 'number', 'moradores: anon também lê');
select tests.como_admin_db();

select * from finish();
rollback;
