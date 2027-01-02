begin;
\ir _helpers.psql
select plan(9);

select tests.criar_usuario('adm') as adm \gset
select tests.criar_usuario('comum') as comum \gset
update perfis set admin = true where id = :'adm';

-- admin só com a senha (aal1)
select tests.como_aal1(:'adm');
select throws_ok($$ select * from admin_listar_observacao() $$, 'P0001', 'mfa_necessario', 'aal1: listar observação pede a segunda etapa');
select throws_ok($$ select admin_definir_limiar('relatos_para_publicar', 4) $$, 'P0001', 'mfa_necessario', 'aal1: mudar limiar pede a segunda etapa');
select throws_ok($$ select admin_banir('00000000-0000-0000-0000-000000000000') $$, 'P0001', 'mfa_necessario', 'aal1: banir pede a segunda etapa');
select is(admin_resumo()->>'precisa_mfa', 'true', 'aal1: resumo avisa que falta a segunda etapa');
select is((admin_resumo()->>'observacao')::int, 0, 'aal1: resumo não mostra números');

-- admin com a segunda etapa
select tests.como(:'adm');
select lives_ok($$ select * from admin_listar_observacao() $$, 'aal2: admin lista normalmente');
select is(admin_resumo()->>'precisa_mfa', 'false', 'aal2: resumo sem aviso');

-- usuário comum com aal2 continua sem permissão
select tests.como(:'comum');
select throws_ok($$ select * from admin_listar_observacao() $$, 'P0001', 'sem_permissao', 'comum com aal2: sem permissão');

-- chave de emergência desligada: aal1 volta a funcionar
reset role;
update config set valor = 0 where chave = 'admin_exige_mfa';
select tests.como_aal1(:'adm');
select lives_ok($$ select * from admin_listar_observacao() $$, 'chave desligada: aal1 funciona');

select * from finish();
rollback;
