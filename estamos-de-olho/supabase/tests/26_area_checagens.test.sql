begin;
\ir _helpers.psql
select plan(9);

-- Fora: Itupeva (-23.1530, -47.0580). Dentro: o centro de Jundiaí (tests.lat(0), tests.lng()).
update config set valor = 1 where chave = 'validacao_sorteio';
update config set valor = 100 where chave = 'sorteio_chance_pct';
select tests.em('2026-12-16 12:00-03');

select tests.criar_usuario('area_u', true, '2026-06-01 12:00-03') as u \gset
select tests.criar_usuario('area_v', true, '2026-06-01 12:00-03') as v \gset
select tests.criar_usuario('area_w', true, '2026-08-01 12:00-03') as w \gset

-- relatar
select tests.como(:'u'::uuid);
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s)', 'buraco', -23.1530, -47.0580, -23.1530, -47.0580),
  'fora_da_area', 'relatar: pino fora de Jundiaí');
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s)', 'buraco', tests.lat(0), tests.lng(), -23.1530, -47.0580),
  'fora_da_area', 'relatar: pino dentro, pessoa fora');
select lives_ok(format('select public.relatar(%L, %s, %s, %s, %s)', 'buraco', tests.lat(0), tests.lng(), tests.lat(0), tests.lng()),
  'relatar: tudo dentro funciona');
select tests.como_admin_db();

-- confirmar e contestar num problema aberto, com a pessoa fora
select tests.problema_aberto() as pa \gset
select tests.como(:'v'::uuid);
select throws_ok(format('select public.confirmar_resolucao(%L, %s, %s)', :'pa', -23.1530, -47.0580),
  'fora_da_area', 'confirmar_resolucao: pessoa fora');
select throws_ok(format('select public.contestar_resolucao(%L, %s, %s)', :'pa', -23.1530, -47.0580),
  'fora_da_area', 'contestar_resolucao: pessoa fora');
select tests.como_admin_db();

-- sortear (fora devolve null) e responder (fora recusa)
select tests.como(:'w'::uuid);
select is(public.sortear_pergunta(-23.1530, -47.0580), null, 'sortear_pergunta: pessoa fora devolve null');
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
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s)', 'buraco', -23.1530, -47.0580, -23.1530, -47.0580),
  'fora_da_area', 'fora_da_area vem antes de limite_diario');

select * from finish();
rollback;
