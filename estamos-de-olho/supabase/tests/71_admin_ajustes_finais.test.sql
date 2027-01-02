begin;
\ir _helpers.psql
select plan(15);

-- Lote 11B: consertos pequenos do servidor. As corridas (dois donos, mesmo e-mail) estão em scripts/admin-v1/equipe-concorrencia.mjs.
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave = 'admin_exige_mfa';

create temp table g as select tests.criar_usuario('dono_71') as dono, tests.criar_usuario('outro_71') as outro;
insert into app.admin_equipe (usuario_id, email, nome, perfil, proprietario, convite)
select u.id, u.email, initcap(split_part(u.email, '_', 1)) || ' 71', 'gestao', true, 'vinculado' from auth.users u, g where u.id in (g.dono, g.outro);
select app.permissoes_gravar(e.id, app.permissoes_perfil('gestao')) from app.admin_equipe e, g where e.usuario_id in (g.dono, g.outro);

-- ===== A6: a exportação da lista em páginas de 10 mil =====
select tests.como(dono) from g;
select admin_exportacao_registrar('71000000-0000-4000-8000-000000000001', 'lista', 'all', 'csv', '{}', 'solicitada', null);
select admin_exportacao_registrar('71000000-0000-4000-8000-000000000002', 'lista', 'matrix', 'csv', '{}', 'solicitada', null);
select lives_ok($$ select admin_exportar('71000000-0000-4000-8000-000000000001', 'lista', 'all', 1, 10000) $$, 'lista, detalhadas: página de 10.000');
select throws_ok($$ select admin_exportar('71000000-0000-4000-8000-000000000001', 'lista', 'all', 1, 10001) $$, 'P0001', 'parametros_invalidos', 'lista, detalhadas: 10.001 não');
select throws_ok($$ select admin_exportar('71000000-0000-4000-8000-000000000002', 'lista', 'matrix', 1, 1001) $$, 'P0001', 'parametros_invalidos', 'lista, agregadas: continuam em 1.000');

-- ===== A5: o pedido que nunca termina vence =====
select tests.como_admin_db();
update app.admin_operacoes set criado_em = app.agora() - interval '6 days' where operacao_id = '71000000-0000-4000-8000-000000000001';
update app.admin_operacoes set criado_em = app.agora() - interval '8 days' where operacao_id = '71000000-0000-4000-8000-000000000002';
select app.limpar_exportacoes();
select is((select resultado->>'fim' from app.admin_operacoes where operacao_id = '71000000-0000-4000-8000-000000000001'), null, 'limpeza: sem texto de busca, seis dias ainda valem');
select is((select resultado->>'fim' from app.admin_operacoes where operacao_id = '71000000-0000-4000-8000-000000000002'), 'abandonada', 'limpeza: com mais de sete, vence');

-- ===== A3: "#fada" é apelido e é número de conta =====
create temp table c as select tests.criar_usuario('fada') as apelido, 'fada0000-0000-4000-8000-000000000071'::uuid as numero, tests.criar_usuario('bruxa_71') as fora;
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
select numero, 'authenticated', 'authenticated', 'numero_71@teste.local', app.agora(), app.agora(), app.agora() from c;
update public.perfis set apelido = 'numero_71' where id = (select numero from c);
select is((select array_agg(x.apelido order by x.apelido) from app.comunidade_contas(app.comunidade_filtros('{"busca":"#fada"}')) x), array['fada', 'numero_71'], 'Comunidade: traz o apelido e o número');
select is((select array_agg(x.apelido) from app.comunidade_contas(app.comunidade_filtros('{"busca":"#fada0000"}')) x), array['numero_71'], 'Comunidade: o número continua funcionando');
select app.auditar(gen_random_uuid(), 'decisao', 'moderacao', 'conta', i::text, null, '{}', '{}', 'motivo', '{}') from c, unnest(array[c.apelido, c.numero, c.fora]) i;
select is((select array_agg(h.apelido order by h.apelido) from app.fila_historico(app.fila_filtros('{"busca":"#fada"}', true)) h), array['fada', 'numero_71'], 'Moderação, histórico: os dois');
insert into public.sinais_suspeita (usuario_id, regra, detalhe) select i, 'deslocamento', '{}' from c, unnest(array[c.apelido, c.numero, c.fora]) i;
select is((select array_agg(p.apelido::text order by p.apelido) from app.fila_filtrada(app.fila_filtros('{"busca":"#fada"}', false)) f join public.perfis p on p.id = f.usuario_id), array['fada', 'numero_71'], 'Moderação, fila: os dois');
select is(app.exportacao_filtros_guardados(a, app.exportacao_filtros(a, '{"busca":"#fada"}'))::jsonb - array['aba', 'tipo', 'ordem', 'bairro', 'categoria', 'situacao', 'de', 'ate', 'protocolo'],
  '{"conta":"","com_busca":true}'::jsonb, 'auditoria, ' || a || ': "#fada" não fica guardado') from unnest(array['comunidade', 'moderacao']) a;
select is(app.exportacao_filtros_guardados('comunidade', app.exportacao_filtros('comunidade', '{"busca":"#fada0000"}'))->>'conta', 'fada0000', 'auditoria: o número inteiro da tela fica');

-- ===== A4 e A2 =====
select is((select prosrc ~ 'unique_violation' from pg_proc where oid = 'public.admin_equipe_salvar(uuid, text, text, text, jsonb, int, uuid)'::regprocedure), true, 'equipe: o 23505 vira email_em_uso');
select tests.como(dono) from g;
select lives_ok('select excluir_minha_conta()', 'um de dois donos exclui a própria conta');
select tests.como_admin_db();
select is((select jsonb_build_array(a.antes, a.depois, a.contexto->>'rotulo', a.ator_nome) from app.admin_auditoria a join app.admin_equipe e on e.id::text = a.objeto_id where e.email = 'dono_71@teste.local' and a.acao = 'equipe'),
  '[{"proprietario":true},{"proprietario":false},"Cadastro atualizado","Dono 71"]'::jsonb, 'a saída do dono fica no histórico');
select * from finish();
rollback;
