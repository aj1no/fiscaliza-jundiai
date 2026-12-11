begin;
\ir _helpers.psql
select plan(5);

select tests.em('2026-12-10 15:00+00');
select tests.criar_usuario('adm') as adm \gset
select tests.criar_usuario('comum') as uc \gset
select tests.criar_usuario('obs') as uo \gset
update perfis set admin = true where id = :'adm';
select app.colocar_em_observacao(:'uo', 'rajada', '{}');
select tests.problema_aberto() as p1 \gset
update problemas set em_analise = true, analise_motivo = 'resolucao' where id = :'p1';

select tests.como_anon();
select is(admin_resumo(), null, 'anon recebe null');
select tests.como(:'uc');
select is(admin_resumo(), null, 'usuário comum recebe null');
select tests.como(:'uo');
select is(admin_resumo(), null, 'conta em observação (não admin) recebe null');
select tests.como(:'adm');
select is((admin_resumo()->>'observacao')::int, 1, 'admin: 1 em observação');
select is((admin_resumo()->>'em_analise')::int, 1, 'admin: 1 em análise');

select * from finish();
rollback;
