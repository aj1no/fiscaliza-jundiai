begin;
\ir _helpers.psql
select plan(24);

select tests.em('2026-12-10 15:00+00');
update config set valor = 3 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');

-- ===== estrutura =====
select has_column('public', 'perfis', 'em_observacao', 'perfis.em_observacao existe');
select has_column('public', 'perfis', 'observacao_desde', 'perfis.observacao_desde existe');
select has_column('public', 'perfis', 'liberada_em', 'perfis.liberada_em existe');
select has_column('public', 'problemas', 'em_analise', 'problemas.em_analise existe');
select has_column('public', 'problemas', 'analise_motivo', 'problemas.analise_motivo existe');
select has_column('public', 'problemas', 'analise_recusada_em', 'problemas.analise_recusada_em existe');
select has_table('public', 'sinais_suspeita', 'sinais_suspeita existe');
select is((select relrowsecurity from pg_class where oid = 'public.sinais_suspeita'::regclass), true,
          'RLS ligada em sinais_suspeita');
select is(has_table_privilege('anon', 'public.sinais_suspeita', 'select'), false, 'anon sem select em sinais_suspeita');
select is(has_table_privilege('authenticated', 'public.sinais_suspeita', 'select'), false,
          'authenticated sem select em sinais_suspeita');

-- ===== config escondida =====
select is((select count(*)::int from config where (chave, valor) in (
  ('obs_rajada_acoes', 5), ('obs_rajada_minutos', 3), ('obs_confirmacoes_dia', 5),
  ('obs_conta_nova_dias', 7), ('obs_base_contas_antigas', 30), ('obs_grupo_problemas', 3),
  ('obs_grupo_minutos', 10), ('obs_seq_contas', 3), ('obs_seq_minutos', 10), ('obs_janela_dias', 30))),
  10, 'as 10 chaves obs_* existem com os valores exatos');

select tests.criar_usuario('a') as a \gset
select tests.criar_usuario('b') as b \gset
select tests.criar_usuario('c') as c \gset
select tests.criar_usuario('d') as d \gset

select tests.como(:'a');
select is((select count(*)::int from config where chave like 'obs_%'), 0, 'authenticated não lê obs_*');
select is((select count(*)::int from config where chave = 'relatos_para_publicar'), 1,
          'relatos_para_publicar continua visível');
select tests.como_anon();
select is((select count(*)::int from config where chave like 'obs_%'), 0, 'anon não lê obs_*');
select tests.como_admin_db();

-- ===== conta em observação não conta para publicar =====
select tests.relatar_em(:'a', 'arvore', 0) as p \gset
select tests.relatar_em(:'b', 'arvore', 0);
update perfis set em_observacao = true, observacao_desde = app.agora() where id = :'c';
select tests.relatar_em(:'c', 'arvore', 0);
select is((select status::text from problemas where id = :'p'), 'pendente', 'terceiro relato de conta em observação não publica');
select is(app.relatores_validos(:'p', 1), 2, 'relatores_validos ignora conta em observação');
select tests.relatar_em(:'d', 'arvore', 0);
select is((select status::text from problemas where id = :'p'), 'aberto', 'relator válido publica');
select is((select count(*)::int from pontos_lancamentos where usuario_id = :'c'), 0,
          'conta em observação não recebe pontos de publicação');

-- ===== confirmações =====
select tests.problema_aberto('buraco') as q \gset
select tests.criar_usuario('x') as x \gset
select tests.criar_usuario('y') as y \gset
select tests.criar_usuario('z') as z \gset
select tests.confirmar_em(:'x', :'q');
select tests.confirmar_em(:'y', :'q');
update perfis set em_observacao = true where id = :'z';
select tests.confirmar_em(:'z', :'q');
select is((select status::text from problemas where id = :'q'), 'aberto', 'confirmação de conta em observação não resolve');
select is(app.confirmacoes_validas(:'q', 1), 2, 'confirmacoes_validas ignora conta em observação');

-- ===== eu também vi =====
select tests.criar_usuario('o') as o \gset
select tests.criar_usuario('t') as t \gset
update perfis set em_observacao = true where id = :'o';
select tests.como(:'o');
select eu_tambem_vi(:'q');
select tests.como(:'t');
select is((detalhe_problema(:'q')->>'vistos_total')::int, 0, 'visto de conta em observação não aparece para terceiro');
select eu_tambem_vi(:'q');
select is((detalhe_problema(:'q')->>'vistos_total')::int, 1, 'visto de conta válida aparece');
select tests.como_admin_db();

-- ===== guarda de regressão: nenhuma dessas funções filtra por "not x.banido" =====
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname, p.proname) in (('app','relatores_validos'), ('app','confirmacoes_validas'),
                    ('app','publicar'), ('app','resolver'), ('public','problemas_no_mapa'),
                    ('public','detalhe_problema'), ('public','meus_relatos'))
              and p.prosrc ~ 'not\s+\w+\.banido'), 0,
          'funções de contagem/leitura não usam not x.banido');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname, p.proname) in (('app','relatores_validos'), ('app','confirmacoes_validas'),
                    ('app','publicar'), ('app','resolver'), ('public','detalhe_problema'))
              and (p.prosrc like '%app.conta_valida%' or p.prosrc like '%app.visivel_ao_chamador%')), 5,
          'as que filtram contas usam app.conta_valida (detalhe_problema, via app.visivel_ao_chamador)');

select * from finish();
rollback;
