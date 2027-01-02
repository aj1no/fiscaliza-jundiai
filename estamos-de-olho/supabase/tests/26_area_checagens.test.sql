begin;
\ir _helpers.psql
select plan(16);

-- Fora: Itupeva (-23.1530, -47.0580). Dentro: o centro de Jundiaí (tests.lat(0), tests.lng()).
update config set valor = 1 where chave = 'validacao_sorteio';
update config set valor = 100 where chave = 'sorteio_chance_pct';
select tests.em('2026-12-16 12:00-03');

select tests.criar_usuario('area_u', true, '2026-06-01 12:00-03') as u \gset
select tests.criar_usuario('area_v', true, '2026-06-01 12:00-03') as v \gset
select tests.criar_usuario('area_w', true, '2026-08-01 12:00-03') as w \gset
select tests.criar_usuario('area_x', true, '2026-09-01 12:00-03') as x \gset

-- Divisa (mesma técnica do teste 25): 50 m para dentro e 50 m para fora, a 100 m um do outro
-- (dentro do raio de presença de 150 m).
create temp table divisa as
with b as (
  select ST_PointOnSurface(ST_Boundary(geom))::geography as borda, ST_Centroid(geom)::geography as centro
    from public.areas_atendidas limit 1),
p as (
  select ST_Project(borda, 50, ST_Azimuth(borda, centro))::geometry as dentro,
         ST_Project(borda, 50, ST_Azimuth(borda, centro) + pi())::geometry as fora from b)
select ST_Y(dentro) as dentro_lat, ST_X(dentro) as dentro_lng, ST_Y(fora) as fora_lat, ST_X(fora) as fora_lng from p;
select dentro_lat as dlat, dentro_lng as dlng, fora_lat as flat, fora_lng as flng from divisa \gset
select is(app.dentro_da_area(ST_SetSRID(ST_MakePoint(:dlng, :dlat), 4326)::geography), true,
  'divisa: o ponto de dentro está dentro');
select is(app.dentro_da_area(ST_SetSRID(ST_MakePoint(:flng, :flat), 4326)::geography), false,
  'divisa: o ponto de fora está fora');

-- relatar
select tests.como(:'u'::uuid);
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => 12)', 'buraco', -23.1530, -47.0580, -23.1530, -47.0580),
  'fora_da_area', 'relatar: pino fora de Jundiaí');
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => 12)', 'buraco', tests.lat(0), tests.lng(), -23.1530, -47.0580),
  'fora_da_area', 'relatar: pino dentro, pessoa fora');
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => 12)', 'buraco', :'flat', :'flng', :'dlat', :'dlng'),
  'fora_da_area', 'relatar: pino 50 m fora, pessoa 50 m dentro (só o pino está fora)');
select lives_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => 12)', 'buraco', tests.lat(0), tests.lng(), tests.lat(0), tests.lng()),
  'relatar: tudo dentro funciona');
select tests.como_admin_db();

-- confirmar e contestar num problema aberto, com a pessoa fora
select tests.problema_aberto() as pa \gset
select tests.como(:'u'::uuid);
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_problema_id => %L::uuid, p_precisao_m => 12)', 'buraco', tests.lat(0), tests.lng(), -23.1530, -47.0580, :'pa'),
  'fora_da_area', 'relatar (reabertura de problema existente): pessoa fora');
select tests.como_admin_db();
select tests.como(:'v'::uuid);
select throws_ok(format('select public.confirmar_resolucao(%L, %s, %s, p_precisao_m => 12)', :'pa', -23.1530, -47.0580),
  'fora_da_area', 'confirmar_resolucao: pessoa fora');
select throws_ok(format('select public.contestar_resolucao(%L, %s, %s)', :'pa', -23.1530, -47.0580),
  'fora_da_area', 'contestar_resolucao: pessoa fora');
select tests.como_admin_db();

-- sortear (fora devolve null) e responder (fora recusa)
select tests.como(:'w'::uuid);
select is(public.sortear_pergunta(-23.1530, -47.0580), null, 'sortear_pergunta: pessoa fora devolve null');
select tests.como_admin_db();

-- sortear na divisa: um pendente 50 m dentro; quem está 50 m fora (a 100 m dele) não é sorteado,
-- e a mesma conta, dentro, é.
select tests.como(:'u'::uuid);
select public.relatar('lixo_entulho', :dlat, :dlng, :dlat, :dlng, p_precisao_m => 12);
select tests.como_admin_db();
select tests.como(:'x'::uuid);
select is(public.sortear_pergunta(:flat, :flng), null,
  'sortear_pergunta: pessoa 50 m fora, com pendente a 100 m, devolve null');
select isnt(public.sortear_pergunta(:dlat, :dlng), null,
  'sortear_pergunta: a mesma conta 50 m dentro é sorteada');
select tests.como_admin_db();
select tests.como(:'w'::uuid);
create temp table sorteado as select (public.sortear_pergunta(tests.lat(0), tests.lng()))->>'id' as sid;
grant select on sorteado to authenticated;
select isnt((select sid from sorteado), null, 'há um sorteio válido dentro da área');
select tests.como_admin_db();
select sid from sorteado \gset
select tests.como(:'w'::uuid);
select throws_ok(format('select public.responder_pergunta(%L, %L, %s, %s)', :'sid', 'sim', -23.1530, -47.0580),
  'fora_da_area', 'responder_pergunta: pessoa fora');
select tests.como_admin_db();

-- fora_da_area vem antes de limite_diario
select tests.criar_usuario('area_lim', true, '2026-06-01 12:00-03') as l \gset
update config set valor = 0 where chave = 'limite_relatos_dia';
select tests.como(:'l'::uuid);
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => 12)', 'buraco', -23.1530, -47.0580, -23.1530, -47.0580),
  'fora_da_area', 'fora_da_area vem antes de limite_diario');

-- authenticated também não lê a tabela
select tests.como(:'u'::uuid);
select throws_ok($$select * from areas_atendidas$$, '42501', null, 'authenticated não lê areas_atendidas');
select tests.como_admin_db();

select * from finish();
rollback;
