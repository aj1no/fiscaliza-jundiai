begin;
\ir _helpers.psql
select plan(51);

-- Mapa do painel: pontos, bairros, contornos (D4) e matriz (lote 03).
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave = 'admin_exige_mfa';

create function tests.membro(p_uid uuid, p_nome text, p_matriz jsonb) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  select p_uid, u.email, p_nome, 'personalizado', 'vinculado' from auth.users u where u.id = p_uid
  returning id into v_id;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select v_id, e.key, true, e.value ~ 'W', e.value ~ 'X' from jsonb_each_text(p_matriz) e;
  return v_id;
end;
$$;
-- sessão da pessoa com o papel do banco (para ler também as funções internas)
create function tests.ator(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
-- Um problema gravado direto, com o ciclo 1; p_dias fecha o ciclo (resolvido).
create function tests.prob(p_criado timestamptz, p_cat public.categoria, p_status public.status_problema,
                           p_bairro int, p_dias numeric default null) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em, resolvido_em)
  values (p_cat, app.ponto_de(tests.lat(0), tests.lng()), p_bairro, p_status, p_criado,
          case when p_status in ('aberto', 'resolvido') then p_criado end,
          p_criado + make_interval(secs => (p_dias * 86400)::float8))
  returning id into v_id;
  insert into public.ciclos (problema_id, numero, inicio, fim, limiar_resolucao)
  values (v_id, 1, p_criado, p_criado + make_interval(secs => (p_dias * 86400)::float8), case when p_dias is not null then 3 end);
  return v_id;
end;
$$;
select tests.criar_usuario('a46_mapa', true, '2026-01-01') as u_mapa \gset
select tests.criar_usuario('a46_geral', true, '2026-01-01') as u_geral \gset
select tests.criar_usuario('a46_cid', true, '2026-01-01') as u_cid \gset
select tests.membro(:'u_mapa', 'Mapa', '{"mapa":"R"}') as m_mapa \gset
select tests.membro(:'u_geral', 'Geral', '{"geral":"RX","lista":"R"}') as m_geral \gset
select id as bc from bairros where geom is not null \gset
select id as bs from bairros where geom is null order by id limit 1 \gset

select tests.prob('2026-12-02 09:00-03', 'buraco', 'aberto', :bc) as p1 \gset
select tests.prob('2026-12-03 09:00-03', 'buraco', 'resolvido', :bs, 2) as p2 \gset
select tests.prob('2026-12-04 09:00-03', 'arvore', 'expirado', :bs) as p3 \gset
select tests.prob('2026-12-05 09:00-03', 'arvore', 'pendente', null) as p4 \gset
select tests.prob('2026-12-06 09:00-03', 'arvore', 'pendente', :bc) as p5 \gset
update problemas set analise_recusada_em = '2026-12-07 09:00-03' where id = :'p5';
update problemas set ponto = app.ponto_de(-23.19123456, -46.88765432) where id = :'p1';
select tests.ator(:'u_mapa');
create temp table m as select admin_mapa_pontos('{}') as pontos, admin_mapa_bairros('{}') as bairros,
  admin_bairros_contornos() as contornos, admin_matriz_bairro_categoria('{}') as matriz;

-- ===== pontos =====
select is((select (pontos->>'total')::int from m), 4, 'pontos: total sem o recusado');
select is((select jsonb_array_length(pontos->'pontos') from m), 4, 'pontos: um por ocorrência');
select is((select array_agg((x->>'protocolo')::bigint order by o) from m, jsonb_array_elements(pontos->'pontos') with ordinality t(x, o)),
  (select array_agg((x->>'protocolo')::bigint order by (x->>'protocolo')::bigint desc) from m, jsonb_array_elements(pontos->'pontos') x),
  'pontos: a mais nova primeiro (o agrupamento do mapa depende da ordem)');
select is((select pontos->'pontos'->3 from m), (select jsonb_build_object('protocolo', p.protocolo, 'lat', -23.19123456, 'lng', -46.88765432,
  'categoria', 'buraco', 'situacao', 'aberto', 'bairro_id', :bc::int, 'bairro', b.nome) from problemas p join bairros b on b.id = p.bairro_id where p.id = :'p1'),
  'pontos: o ponto real do problema e nenhum campo de conta');
select is((select pontos->'pontos'->0->'bairro' from m), 'null'::jsonb, 'pontos: sem bairro continua no mapa');
select is((select array_agg((x->>'bairro_id')::int order by (x->>'protocolo')::bigint) from m, jsonb_array_elements(pontos->'pontos') x), array[:bc, :bs, :bs, null]::int[],
  'pontos: cada um com o id do seu bairro, nulo sem bairro');

-- ===== bairros =====
select is((select jsonb_array_length(bairros) from m), (select count(*)::int + 1 from bairros), 'bairros: todos, mais a linha sem bairro');
select is((select count(*)::int from m, jsonb_array_elements(bairros) x where (x->>'tem_contorno')::boolean), 1, 'bairros: só 1 tem contorno');
select is((select x - 'centro' from m, jsonb_array_elements(bairros) x where (x->>'bairro_id')::int = :bs),
  jsonb_build_object('bairro_id', :bs, 'nome', (select nome from bairros where id = :bs), 'total', 2, 'resolvidos', 1, 'tem_contorno', false),
  'bairros: sem contorno, com os números certos');
select ok((select count(*) > 400 from m, jsonb_array_elements(bairros) x where (x->>'total')::int = 0 and x->>'nome' is not null), 'bairros: zero também aparece');
select is((select sum((x->>'total')::int)::int from m, jsonb_array_elements(bairros) x), 4, 'bairros: soma = total');
select is((select x->'centro' from m, jsonb_array_elements(bairros) x where x->>'bairro_id' is null), 'null'::jsonb, 'bairros: sem bairro não tem centro');
select is((select count(*)::int from bairros b where not app.dentro_da_area(b.centro)), 0, 'bairros: todos ficam na área atendida');
select lives_ok($$ select admin_mapa_bairros('{}', 'mapa') $$, 'bairros: área mapa');
select throws_ok($$ select admin_mapa_bairros('{}', 'geral') $$, 'P0001', 'sem_permissao', 'bairros: área geral exige geral R');
select throws_ok($$ select admin_mapa_bairros('{}', 'lista') $$, 'P0001', 'sem_permissao', 'bairros: área lista exige lista R');
select throws_ok($$ select admin_mapa_bairros('{}', 'moderacao') $$, 'P0001', 'parametros_invalidos', 'bairros: área que existe, mas não tem mapa nem seletor');
select throws_ok($$ select admin_mapa_bairros('{}', 'qualquer') $$, 'P0001', 'parametros_invalidos', 'bairros: área que não existe');
select throws_ok($$ select admin_mapa_bairros('{}', null) $$, 'P0001', 'parametros_invalidos', 'bairros: área nula');

-- ===== contornos (D4) =====
select is((select contornos->>'type' from m), 'FeatureCollection', 'contornos: GeoJSON');
select is((select jsonb_array_length(contornos->'features') from m), (select count(*)::int from bairros where geom is not null), 'contornos: só os que existem');
select is((select contornos->'features'->0->'properties' from m),
  (select jsonb_build_object('bairro_id', id, 'nome', nome) from bairros where id = :bc), 'contornos: id e nome acentuado');
select ok((select extensions.ST_IsValid(extensions.ST_GeomFromGeoJSON((contornos->'features'->0->'geometry')::text)) from m), 'contornos: geometria válida');

-- ===== matriz =====
select is((select (matriz->>'total')::int from m), 4, 'matriz: total do recorte');
select is((select matriz->'categorias' from m), '[{"categoria":"buraco","total":2},{"categoria":"arvore","total":2}]'::jsonb, 'matriz: colunas com total; no empate, a ordem do catálogo');
select is((select matriz->'linhas'->0 from m), jsonb_build_object('bairro_id', :bs, 'nome', (select nome from bairros where id = :bs),
  'total', 2, 'celulas', '{"arvore":1,"buraco":1}'::jsonb), 'matriz: linha com as células');
select is((select sum(v::int)::int from m, jsonb_array_elements(matriz->'linhas') l, jsonb_each_text(l->'celulas') c(k, v)), 4, 'matriz: soma das células = total');
select is((select sum((l->>'total')::int)::int from m, jsonb_array_elements(matriz->'linhas') l), 4, 'matriz: soma das linhas = total');
select is(admin_matriz_bairro_categoria('{"de":"2026-12-20"}'), '{"categorias":[],"linhas":[],"total":0}'::jsonb, 'matriz: vazia');
select is(admin_mapa_pontos('{"de":"2026-12-20"}'), '{"pontos":[],"total":0}'::jsonb, 'pontos: vazio');

-- ===== portão =====
create table tests.rpc (cmd text);
insert into tests.rpc values ($$ select admin_mapa_pontos('{}') $$), ($$ select admin_mapa_bairros('{}') $$),
  ($$ select admin_bairros_contornos() $$), ($$ select admin_matriz_bairro_categoria('{}') $$);
grant select on tests.rpc to anon, authenticated;
select tests.como(:'u_mapa');
select lives_ok(cmd, 'portão: mapa R ' || cmd) from tests.rpc;
select tests.como(:'u_geral');
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: sem mapa R ' || cmd) from tests.rpc;
select lives_ok($$ select admin_mapa_bairros('{}', 'geral') $$, 'portão: minimapa agregado com geral R');
select tests.como(:'u_cid');
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: cidadão ' || cmd) from tests.rpc;
select tests.como_aal1(:'u_mapa');
select throws_ok(cmd, 'P0001', 'mfa_necessario', 'portão: aal1 ' || cmd) from tests.rpc;
select tests.como_anon();
select throws_ok(cmd, '42501', null, 'portão: visitante ' || cmd) from tests.rpc;

select * from finish();
rollback;
