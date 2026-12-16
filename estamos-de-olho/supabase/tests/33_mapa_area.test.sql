begin;
\ir _helpers.psql
select plan(30);

select tests.em('2026-12-16 12:00-03');
-- começa sem nenhum problema (os dados sintéticos de teste:criar voltam no rollback)
delete from problemas;

create function pg_temp.mk(
  p_norte_m float8, p_status public.status_problema default 'aberto',
  p_cat public.categoria default 'buraco', p_criado timestamptz default null,
  p_leste_m float8 default 0
) returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into problemas (id, categoria, ponto, status, criado_em, publicado_em)
  values (v_id, p_cat,
          app.ponto_de(tests.lat(p_norte_m), tests.lng() + p_leste_m / 102400.0),
          p_status, coalesce(p_criado, app.agora()),
          case when p_status <> 'pendente' then coalesce(p_criado, app.agora()) end);
  return v_id;
end $$;

-- caixa de -100 m a 1100 m ao norte, ~1 km para cada lado
create function pg_temp.na_caixa(
  p_limite int default 500, p_status text default null, p_cats public.categoria[] default null,
  p_user_lat float8 default null, p_user_lng float8 default null
) returns setof uuid language sql as $$
  select id from problemas_na_area(tests.lng() - 0.01, tests.lat(-100), tests.lng() + 0.01, tests.lat(1100),
                                   p_user_lat, p_user_lng, p_cats, p_status, p_limite)
$$;

-- 5 abertos: 3 dentro da caixa, 2 fora. a2 e a3 têm o mesmo criado_em (desempate por id).
select pg_temp.mk(0, 'aberto', 'buraco', '2026-12-10 10:00-03') as a1 \gset
select pg_temp.mk(500, 'aberto', 'calcada', '2026-12-11 10:00-03') as a2 \gset
select pg_temp.mk(1000, 'aberto', 'buraco', '2026-12-11 10:00-03') as a3 \gset
select pg_temp.mk(3000, 'aberto', 'buraco', '2026-12-12 10:00-03') as a4 \gset
select pg_temp.mk(-3000, 'aberto', 'buraco', '2026-12-12 10:00-03') as a5 \gset

select array_agg(id order by criado_em desc, id)::text as ordem
  from problemas where id in (:'a1', :'a2', :'a3') \gset

select tests.como_anon();
select is((select count(*)::int from pg_temp.na_caixa()), 3, 'caixa com 3 de 5: devolve 3');
select set_eq($$ select * from pg_temp.na_caixa() $$, array[:'a1', :'a2', :'a3']::uuid[], 'os 3 de dentro');
select is((select array_agg(x) from pg_temp.na_caixa() x),
          :'ordem'::uuid[],
          'ordem estável: criado_em desc, id');
select is((select array_agg(x) from pg_temp.na_caixa() x), (select array_agg(x) from pg_temp.na_caixa() x),
          'mesma ordem em duas chamadas');
select is((select count(*)::int from pg_temp.na_caixa(2)), 3, 'p_limite 2: devolve 3 (sinal de incompleto)');
select is((select count(*)::int from pg_temp.na_caixa(3)), 3, 'p_limite 3 com 3: sem linha a mais');
select is((select count(*)::int from pg_temp.na_caixa(0)), 2, 'p_limite 0 vira 1 (1 + 1 linhas)');
select is((select count(*)::int from pg_temp.na_caixa(-5)), 2, 'p_limite negativo vira 1');
select tests.como_admin_db();

-- p_limite acima de 500 vira 500: 600 abertos numa caixa a 5 km
insert into problemas (categoria, ponto, status, criado_em, publicado_em)
select 'buraco', app.ponto_de(tests.lat(5000 + g), tests.lng()), 'aberto', app.agora(), app.agora()
  from generate_series(1, 600) g;
select tests.como_anon();
select is((select count(*)::int from problemas_na_area(tests.lng() - 0.01, tests.lat(4990), tests.lng() + 0.01, tests.lat(5700),
                                                         null, null, null, null, 501)),
          501, 'p_limite 501 vira 500 (500 + 1 linhas)');
select is((select count(*)::int from problemas_na_area(tests.lng() - 0.01, tests.lat(4990), tests.lng() + 0.01, tests.lat(5700))),
          501, 'padrão 500 (500 + 1 linhas)');
select is((select count(*)::int from problemas_na_area(tests.lng() - 0.01, tests.lat(4990), tests.lng() + 0.01, tests.lat(5700),
                                                         null, null, null, null, null)),
          501, 'p_limite nulo vira 500');

-- caixa inválida
select throws_ok(format($$ select * from problemas_na_area(%s, %s, %s, %s) $$,
                        tests.lng() + 0.01, tests.lat(0), tests.lng() - 0.01, tests.lat(1000)),
                 'P0001', 'area_invalida', 'oeste depois de leste: area_invalida');
select throws_ok(format($$ select * from problemas_na_area(%s, %s, %s, %s) $$,
                        tests.lng() - 0.01, tests.lat(1000), tests.lng() + 0.01, tests.lat(0)),
                 'P0001', 'area_invalida', 'sul acima de norte: area_invalida');
select throws_ok(format($$ select * from problemas_na_area(null, %s, %s, %s) $$,
                        tests.lat(0), tests.lng() + 0.01, tests.lat(1000)),
                 'P0001', 'area_invalida', 'lado nulo: area_invalida');
select throws_ok(format($$ select * from problemas_na_area(%s, %s, %s, %s) $$,
                        tests.lng() - 0.3, tests.lat(0), tests.lng() + 0.3, tests.lat(1000)),
                 'P0001', 'area_invalida', 'largura de 0,6°: area_invalida');
select throws_ok(format($$ select * from problemas_na_area(%s, %s, %s, %s) $$,
                        tests.lng() - 0.01, -23.5, tests.lng() + 0.01, -22.9),
                 'P0001', 'area_invalida', 'altura de 0,6°: area_invalida');
select throws_ok($$ select * from problemas_na_area('NaN', -23.2, -46.8, -23.1) $$,
                 'P0001', 'area_invalida', 'NaN: area_invalida');
select lives_ok(format($$ select * from problemas_na_area(%s, %s, %s, %s) $$,
                       -47.0, -23.5, -46.5, -23.0),
                'lado de 0,5° é aceito');
select tests.como_admin_db();

-- filtros de status e categoria iguais aos de problemas_no_mapa (no recorte da caixa)
select pg_temp.mk(200, 'resolvido', 'buraco', '2026-12-09 10:00-03') as r1 \gset
select pg_temp.mk(300, 'resolvido', 'calcada', '2026-12-09 11:00-03') as r2 \gset
select pg_temp.mk(400, 'expirado', 'buraco', '2026-12-09 12:00-03') as e1 \gset

create function pg_temp.no_mapa_na_caixa(p_status text, p_cats public.categoria[]) returns setof uuid
language sql as $$
  select id from problemas_no_mapa(null, null, p_cats, p_status)
   where lng between tests.lng() - 0.01 and tests.lng() + 0.01 and lat between tests.lat(-100) and tests.lat(1100)
$$;

select u1 from (select tests.criar_usuario('area_u1') as u1) x \gset
select tests.como(:'u1');
select set_eq($$ select * from pg_temp.na_caixa(500, 'abertos') $$,
              $$ select * from pg_temp.no_mapa_na_caixa('abertos', null) $$, 'filtro abertos igual ao do mapa');
select set_eq($$ select * from pg_temp.na_caixa(500, 'resolvidos') $$,
              $$ select * from pg_temp.no_mapa_na_caixa('resolvidos', null) $$, 'filtro resolvidos igual ao do mapa');
select set_eq($$ select * from pg_temp.na_caixa(500, null, array['calcada']::categoria[]) $$,
              $$ select * from pg_temp.no_mapa_na_caixa(null, array['calcada']::categoria[]) $$, 'filtro de categoria igual ao do mapa');
select set_eq($$ select * from pg_temp.na_caixa() $$,
              $$ select * from pg_temp.no_mapa_na_caixa(null, null) $$, 'sem filtro igual ao do mapa');
select throws_ok($$ select * from problemas_na_area(-46.9, -23.19, -46.89, -23.18, null, null, null, 'todos') $$,
                 'P0001', 'status_invalido', 'status desconhecido: status_invalido');
select tests.como_admin_db();

-- pendentes: anon não vê; logado sem posição vê só o centro aproximado.
-- Escolhe um pendente cujo centro aproximado fica a mais de 20 m do ponto real.
create function pg_temp.pendente_longe() returns uuid language plpgsql as $$
declare v_id uuid;
begin
  loop
    v_id := pg_temp.mk(600, 'pendente');
    exit when (select ST_Distance(app.centro_aproximado(id, ponto), ponto) > 20 from problemas where id = v_id);
    delete from problemas where id = v_id;
  end loop;
  return v_id;
end $$;
select pg_temp.pendente_longe() as pe \gset

select tests.como_anon();
select ok(not exists (select 1 from pg_temp.na_caixa() x where x = :'pe'), 'anon não vê o pendente');
select tests.como(:'u1');
select is((select aproximado from problemas_na_area(tests.lng() - 0.01, tests.lat(-100), tests.lng() + 0.01, tests.lat(1100)) where id = :'pe'),
          true, 'logado sem posição: pendente aproximado');
select isnt((select lat from problemas_na_area(tests.lng() - 0.01, tests.lat(-100), tests.lng() + 0.01, tests.lat(1100)) where id = :'pe'),
            tests.lat(600), 'logado sem posição: sem a coordenada real');
select tests.como_admin_db();

-- Caixas que separam o ponto real do centro aproximado pelo meio, no eixo de maior distância.
-- p_real: a caixa contém só o ponto real; senão, só o centro aproximado.
create function pg_temp.caixa_separando(p_id uuid, p_real boolean) returns float8[] language plpgsql as $$
declare
  r_lat float8; r_lng float8; a_lat float8; a_lng float8;
  c_lat float8; c_lng float8; o_lat float8; o_lng float8;
begin
  select ST_Y(ponto::geometry), ST_X(ponto::geometry),
         ST_Y(app.centro_aproximado(id, ponto)::geometry), ST_X(app.centro_aproximado(id, ponto)::geometry)
    into r_lat, r_lng, a_lat, a_lng from problemas where id = p_id;
  -- c: o ponto que fica dentro; o: o que fica fora
  if p_real then c_lat := r_lat; c_lng := r_lng; o_lat := a_lat; o_lng := a_lng;
  else c_lat := a_lat; c_lng := a_lng; o_lat := r_lat; o_lng := r_lng; end if;
  if abs(c_lat - o_lat) >= abs(c_lng - o_lng) then
    if c_lat < o_lat then
      return array[c_lng - 0.01, c_lat - 0.01, c_lng + 0.01, (c_lat + o_lat) / 2];
    end if;
    return array[c_lng - 0.01, (c_lat + o_lat) / 2, c_lng + 0.01, c_lat + 0.01];
  end if;
  if c_lng < o_lng then
    return array[c_lng - 0.01, c_lat - 0.01, (c_lng + o_lng) / 2, c_lat + 0.01];
  end if;
  return array[(c_lng + o_lng) / 2, c_lat - 0.01, c_lng + 0.01, c_lat + 0.01];
end $$;

select pg_temp.caixa_separando(:'pe', true) as so_real \gset
select pg_temp.caixa_separando(:'pe', false) as so_aprox \gset
select tests.como(:'u1');
select ok(not exists (select 1 from problemas_na_area((:'so_real'::float8[])[1], (:'so_real'::float8[])[2],
                                                      (:'so_real'::float8[])[3], (:'so_real'::float8[])[4]) where id = :'pe'),
          'ponto real dentro e centro aproximado fora: não aparece');
select is((select aproximado from problemas_na_area((:'so_aprox'::float8[])[1], (:'so_aprox'::float8[])[2],
                                                    (:'so_aprox'::float8[])[3], (:'so_aprox'::float8[])[4]) where id = :'pe'),
          true, 'centro aproximado dentro e ponto real fora: aparece aproximado');
select tests.como_admin_db();
select ST_Y(app.centro_aproximado(id, ponto)::geometry) || ',' || ST_X(app.centro_aproximado(id, ponto)::geometry) as centro
  from problemas where id = :'pe' \gset
select tests.como(:'u1');
select is((select lat || ',' || lng from problemas_na_area((:'so_aprox'::float8[])[1], (:'so_aprox'::float8[])[2],
                                                          (:'so_aprox'::float8[])[3], (:'so_aprox'::float8[])[4]) where id = :'pe'),
          :'centro', 'aproximado: lat e lng são as do centro aproximado');
-- perto do pendente (ponto exato visível): o recorte usa o ponto real
select is((select aproximado from problemas_na_area((:'so_real'::float8[])[1], (:'so_real'::float8[])[2],
                                                    (:'so_real'::float8[])[3], (:'so_real'::float8[])[4],
                                                    tests.lat(600), tests.lng()) where id = :'pe'),
          false, 'perto do pendente: aparece pelo ponto real, exato');
select tests.como_admin_db();

select * from finish();
rollback;
