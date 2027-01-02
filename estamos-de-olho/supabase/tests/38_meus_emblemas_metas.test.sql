begin;
\ir _helpers.psql
select plan(8);

-- meus_emblemas devolve as metas de cada emblema (metas jsonb), lidas de app.metas_especialidades.
select tests.em('2026-12-18 12:00-03');
select tests.criar_usuario('metas') as u \gset

select tests.como(:'u');
select is((select count(*)::int from public.meus_emblemas()), 13, 'meus_emblemas: 13 linhas');
select is((select metas::text from public.meus_emblemas() where codigo = 'cacador_buracos'),
          '[[3, 0], [10, 3], [30, 8]]', 'metas do caçador: [[3,0],[10,3],[30,8]]');
select is((select metas::text from public.meus_emblemas() where codigo = 'primeiro_relato'),
          '[[1, 0]]', 'primeiro_relato tem uma entrada só');
select is((select metas::text from public.meus_emblemas() where codigo = 'fiscal_do_bairro'),
          '[[5, 0], [15, 3], [40, 5]]', 'metas do fiscal do bairro');
select is((select count(*)::int from public.meus_emblemas() where jsonb_array_length(metas) = 3), 12, '12 emblemas com 3 níveis');

-- uma meta alterada pelo admin chega em metas (e em prox_*) na mesma transação
select tests.como_admin_db();
update app.metas_especialidades set quantidade = 4, variedade = 1 where codigo = 'cacador_buracos' and nivel = 2;
select tests.como(:'u');
select is((select metas::text from public.meus_emblemas() where codigo = 'cacador_buracos'),
          '[[3, 0], [4, 1], [30, 8]]', 'metas reflete o update em app.metas_especialidades');

-- permissões
select tests.como_anon();
select throws_ok($$select * from public.meus_emblemas()$$, '42501', null, 'anon não executa meus_emblemas');
select tests.como_admin_db();
select ok(has_function_privilege('authenticated', 'public.meus_emblemas()', 'execute')
          and not has_function_privilege('anon', 'public.meus_emblemas()', 'execute')
          and not has_function_privilege('public', 'public.meus_emblemas()', 'execute'),
          'grants: authenticated executa; anon e public não');

select * from finish();
rollback;
