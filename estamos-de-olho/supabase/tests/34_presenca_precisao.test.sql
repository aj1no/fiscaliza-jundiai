begin;
\ir _helpers.psql
select plan(30);

-- Presença com uma fonte de verdade (C1 e C2): a precisão do GPS vai ao servidor e é recusada
-- acima de precisao_max_m; a idade da leitura (idade_max_s) é conferida só no cliente. As duas
-- chaves ficam em public.config e valem já.
select tests.em('2026-12-18 12:00-03');

-- Ponto a p_m metros ao norte de tests.lat(p_base), medido no elipsoide (o mesmo de ST_DWithin):
-- tests.lat usa 111320 m por grau e, em Jundiaí, 150 "metros" dele são 149,2 m de verdade.
-- Coordenadas com todos os dígitos no texto das chamadas: sem isto, o arredondamento da saída
-- tira o ponto de 150 m de cima da borda.
set local extra_float_digits = 3;
create function pg_temp.ao_norte(p_base float8, p_m float8) returns geometry language sql as $$
  select ST_Project(app.ponto_de(tests.lat(p_base), tests.lng()), p_m, 0)::geometry
$$;

-- ===== config =====
select is(app.cfg('precisao_max_m'), 100::numeric, 'config: precisao_max_m = 100');
select is(app.cfg('idade_max_s'), 30::numeric, 'config: idade_max_s = 30');
select is(app.cfg('raio_presenca_m'), 150::numeric, 'config: raio_presenca_m continua 150');
select is(app.cfg('raio_agrupamento_m'), 40::numeric, 'config: raio_agrupamento_m continua 40');
select is(app.cfg('sorteio_chance_pct'), 50::numeric, 'config: sorteio_chance_pct continua 50');

select tests.como_anon();
select is((select count(*)::int from public.config
            where chave in ('precisao_max_m', 'idade_max_s', 'raio_presenca_m')), 3,
          'anon lê precisao_max_m, idade_max_s e raio_presenca_m');
select tests.como_admin_db();

-- ===== relatar =====
select tests.criar_usuario('prec_a', true, '2026-06-01 12:00-03') as a \gset
select tests.criar_usuario('prec_b', true, '2026-06-01 12:00-03') as b \gset
select tests.criar_usuario('prec_c', true, '2026-06-01 12:00-03') as c \gset

select tests.como(:'a'::uuid);
select lives_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => 100)',
  'buraco', tests.lat(0), tests.lng(), tests.lat(0), tests.lng()),
  'relatar: precisão de 100 m passa');
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => 100.1)',
  'calcada', tests.lat(0), tests.lng(), tests.lat(0), tests.lng()),
  'gps_impreciso', 'relatar: precisão de 100,1 m dá gps_impreciso');
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => null)',
  'calcada', tests.lat(0), tests.lng(), tests.lat(0), tests.lng()),
  'gps_impreciso', 'relatar: precisão nula dá gps_impreciso');
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s)',
  'calcada', tests.lat(0), tests.lng(), tests.lat(0), tests.lng()),
  'gps_impreciso', 'relatar: sem p_precisao_m dá gps_impreciso');
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => 0)',
  'calcada', tests.lat(0), tests.lng(), tests.lat(0), tests.lng()),
  'gps_impreciso', 'relatar: precisão 0 dá gps_impreciso');
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => -5)',
  'calcada', tests.lat(0), tests.lng(), tests.lat(0), tests.lng()),
  'gps_impreciso', 'relatar: precisão negativa dá gps_impreciso');
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => %L::float8)',
  'calcada', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), 'NaN'),
  'gps_impreciso', 'relatar: precisão NaN dá gps_impreciso');
select tests.como_admin_db();

-- presença: pessoa a 150 m do pino passa e a 150,1 m dá fora_do_raio
select ST_Y(pg_temp.ao_norte(2000, 150)) as lat150, ST_X(pg_temp.ao_norte(2000, 150)) as lng150,
       ST_Y(pg_temp.ao_norte(2600, 150.1)) as lat1501, ST_X(pg_temp.ao_norte(2600, 150.1)) as lng1501 \gset
select tests.como(:'b'::uuid);
select lives_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => 12)',
  'mato_alto', tests.lat(2000), tests.lng(), :lat150, :lng150),
  'relatar: pessoa a 150 m do pino passa');
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => 12)',
  'iluminacao', tests.lat(2600), tests.lng(), :lat1501, :lng1501),
  'fora_do_raio', 'relatar: pessoa a 150,1 m do pino dá fora_do_raio');
select tests.como_admin_db();

-- anon: a conta é conferida antes da precisão
select tests.como_anon();
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s)',
  'buraco', tests.lat(0), tests.lng(), tests.lat(0), tests.lng()),
  'nao_autenticado', 'relatar: anon recebe nao_autenticado antes de gps_impreciso');
select tests.como_admin_db();

-- ===== confirmar_resolucao =====
select tests.problema_aberto('arvore') as pa \gset
select ST_Y(ponto::geometry) as palat, ST_X(ponto::geometry) as palng from problemas where id = :'pa' \gset

select tests.como(:'c'::uuid);
select throws_ok(format('select public.confirmar_resolucao(%L, %s, %s, p_precisao_m => 100.1)', :'pa', :palat, :palng),
  'gps_impreciso', 'confirmar_resolucao: precisão de 100,1 m dá gps_impreciso');
select throws_ok(format('select public.confirmar_resolucao(%L, %s, %s)', :'pa', :palat, :palng),
  'gps_impreciso', 'confirmar_resolucao: sem p_precisao_m dá gps_impreciso');
select lives_ok(format('select public.confirmar_resolucao(%L, %s, %s, p_precisao_m => 100)', :'pa', :palat, :palng),
  'confirmar_resolucao: precisão de 100 m passa');
select tests.como_admin_db();

-- ===== o limite vale já =====
update config set valor = 50 where chave = 'precisao_max_m';
select tests.criar_usuario('prec_d', true, '2026-06-01 12:00-03') as d \gset
select tests.como(:'d'::uuid);
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => 60)',
  'sinalizacao', tests.lat(4000), tests.lng(), tests.lat(4000), tests.lng()),
  'gps_impreciso', 'relatar: com o limite em 50 m, 60 m dá gps_impreciso');
select throws_ok(format('select public.confirmar_resolucao(%L, %s, %s, p_precisao_m => 60)', :'pa', :palat, :palng),
  'gps_impreciso', 'confirmar_resolucao: com o limite em 50 m, 60 m dá gps_impreciso');
select lives_ok(format('select public.relatar(%L, %s, %s, %s, %s, p_precisao_m => 50)',
  'sinalizacao', tests.lat(4000), tests.lng(), tests.lat(4000), tests.lng()),
  'relatar: com o limite em 50 m, 50 m passa');
select tests.como_admin_db();

-- ===== assinaturas e segurança =====
select hasnt_function('public', 'relatar',
  array['categoria', 'double precision', 'double precision', 'double precision', 'double precision',
        'text', 'text', 'uuid', 'uuid[]'],
  'relatar: a assinatura antiga de 9 parâmetros saiu');
select hasnt_function('public', 'confirmar_resolucao', array['uuid', 'double precision', 'double precision'],
  'confirmar_resolucao: a assinatura antiga de 3 parâmetros saiu');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('relatar', 'confirmar_resolucao')), 2,
          'uma assinatura só de relatar e de confirmar_resolucao');

select ok((select bool_and(p.prosecdef
                           and 'search_path=public, app, extensions, pg_temp' = any(p.proconfig))
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('relatar', 'confirmar_resolucao')),
          'relatar e confirmar_resolucao: security definer com o search_path fixo');

select ok(has_function_privilege('anon',
            'public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid, uuid[], float8)', 'execute')
          and has_function_privilege('authenticated',
            'public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid, uuid[], float8)', 'execute')
          and has_function_privilege('anon', 'public.confirmar_resolucao(uuid, float8, float8, float8)', 'execute')
          and has_function_privilege('authenticated', 'public.confirmar_resolucao(uuid, float8, float8, float8)', 'execute'),
          'grants mantidos: anon e authenticated executam as duas');

select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
                  aclexplode(p.proacl) a
            where n.nspname = 'public' and p.proname in ('relatar', 'confirmar_resolucao')
              and a.grantee = 0 and a.privilege_type = 'EXECUTE'), 0,
          'public não executa relatar nem confirmar_resolucao');

select is((select p.provolatile::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = 'exigir_precisao'), 's',
          'app.exigir_precisao é stable');
select ok(not has_function_privilege('anon', 'app.exigir_precisao(float8)', 'execute')
          and not has_function_privilege('authenticated', 'app.exigir_precisao(float8)', 'execute'),
          'app.exigir_precisao não é chamável pelo cliente');

select * from finish();
rollback;
