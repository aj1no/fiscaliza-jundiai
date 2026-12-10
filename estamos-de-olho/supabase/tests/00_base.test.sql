begin;
\ir _helpers.psql
select plan(5);
select has_extension('postgis');
select is(app.cfg('relatos_para_publicar'), 3::numeric);
select throws_ok($$select app.cfg('nao_existe')$$, 'config_ausente');
select tests.em('2026-03-01 02:30+00');
select is(app.hoje(), '2026-02-28'::date, 'dia conta no fuso de São Paulo');
select is(app.agora(), '2026-03-01 02:30+00'::timestamptz);
select * from finish();
rollback;
