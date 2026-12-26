begin;
\ir _helpers.psql
select plan(10);

create function pg_temp.ponto(p_lat float8, p_lng float8) returns extensions.geography
language sql as $$ select ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography $$;

select is(app.dentro_da_area(pg_temp.ponto(-23.1857, -46.8978)), true, 'centro de Jundiaí está dentro');
select is(app.dentro_da_area(pg_temp.ponto(-23.2300, -46.9500)), true, 'Serra do Japi está dentro');
select is(app.dentro_da_area(pg_temp.ponto(-23.1530, -47.0580)), false, 'Itupeva está fora');
select is(app.dentro_da_area(pg_temp.ponto(-23.2110, -46.8280)), false, 'Várzea Paulista está fora');
select is(app.dentro_da_area(pg_temp.ponto(-23.5505, -46.6340)), false, 'Praça da Sé (São Paulo) está fora');

-- Divisa: ponto da borda, 50 m para dentro passa e 50 m para fora não.
create temp table divisa as
select ST_PointOnSurface(ST_Boundary(geom))::geography as borda,
       ST_Centroid(geom)::geography as centro
from public.areas_atendidas limit 1;
select is(app.dentro_da_area(
  (select ST_Project(borda, 50, ST_Azimuth(borda, centro)) from divisa)), true,
  '50 m para dentro da divisa está dentro');
select is(app.dentro_da_area(
  (select ST_Project(borda, 50, ST_Azimuth(borda, centro) + pi()) from divisa)), false,
  '50 m para fora da divisa está fora');

select is((select count(*) from areas_atendidas), 1::bigint, 'uma área atendida');

select ok((select ST_Area(geom::geography) / 1e6 between 420 and 440 from areas_atendidas limit 1),
  'a área de Jundiaí tem entre 420 e 440 km²');

select tests.como_anon();
select throws_ok($$select * from areas_atendidas$$, '42501', null, 'anon não lê areas_atendidas');

select * from finish();
rollback;
