begin;
\ir _helpers.psql
select plan(8);
select tests.criar_usuario('ana') as ana \gset
select ok(exists(select 1 from perfis where id = :'ana'), 'perfil criado pelo trigger');
select is((select apelido::text from perfis where id = :'ana'), 'ana', 'apelido gravado');
select tests.como_anon();
select throws_ok($$select * from problemas$$, '42501', null, 'anon nao le problemas');
select tests.como(:'ana');
select throws_ok($$insert into relatos(problema_id) values (gen_random_uuid())$$, '42501', null, 'authenticated nao escreve em relatos');
select throws_ok($$select * from pontos_lancamentos$$, '42501', null, 'authenticated nao le pontos_lancamentos');
select is((select count(*) from selos), 13::bigint, 'treze selos legiveis (6 antigos + 7 dos emblemas)');
select is((select valor from config where chave = 'raio_agrupamento_m'), 40::numeric, 'config legivel');
select tests.como_admin_db();
select is((select criado_em from perfis where id = :'ana'), (select created_at from auth.users where id = :'ana'), 'criado_em vem de auth.users');
select * from finish();
rollback;
