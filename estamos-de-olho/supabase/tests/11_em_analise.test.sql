begin;
\ir _helpers.psql
select plan(35);

select tests.em('2026-12-10 15:00+00');
update config set valor = 3 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');

-- 29 contas antigas (base insuficiente) e 12 contas novas
select tests.criar_usuario('o' || i, true, app.agora() - interval '30 days') from generate_series(1, 29) i;
select tests.criar_usuario('n' || i) from generate_series(1, 12) i;
select id as o1 from perfis where apelido = 'o1' \gset
select id as n1 from perfis where apelido = 'n1' \gset
select id as n2 from perfis where apelido = 'n2' \gset
select id as n3 from perfis where apelido = 'n3' \gset
select id as n4 from perfis where apelido = 'n4' \gset
select id as n5 from perfis where apelido = 'n5' \gset
select id as n6 from perfis where apelido = 'n6' \gset
select id as n7 from perfis where apelido = 'n7' \gset
select id as n8 from perfis where apelido = 'n8' \gset
select id as n9 from perfis where apelido = 'n9' \gset
select id as n10 from perfis where apelido = 'n10' \gset
select id as n11 from perfis where apelido = 'n11' \gset
select id as n12 from perfis where apelido = 'n12' \gset
select tests.criar_usuario('adm') as adm \gset
update perfis set admin = true where id = :'adm';

select is(app.regra_conta_nova_ativa(), false, 'com 29 contas antigas a regra está inativa');

-- ===== base insuficiente =====
select tests.relatar_em(:'n1', 'buraco', 0) as pa \gset
select tests.relatar_em(:'n2', 'buraco', 0);
select tests.relatar_em(:'n3', 'buraco', 0);
select is((select status::text from problemas where id = :'pa'), 'aberto', 'base insuficiente: 3 contas novas publicam');
select is((select em_analise from problemas where id = :'pa'), false, 'base insuficiente: não fica em análise');

-- ===== base suficiente =====
select tests.criar_usuario('o30', true, app.agora() - interval '30 days');
select is(app.regra_conta_nova_ativa(), true, 'com 30 contas antigas a regra está ativa');

select tests.relatar_em(:'n1', 'buraco', 5000) as pb \gset
select tests.relatar_em(:'n2', 'buraco', 5000);
select tests.relatar_em(:'n3', 'buraco', 5000);
select is((select status::text from problemas where id = :'pb'), 'pendente', 'só contas novas: continua pendente');
select is((select em_analise from problemas where id = :'pb'), true, 'só contas novas: em análise');
select is((select analise_motivo from problemas where id = :'pb'), 'publicacao', 'motivo publicacao');

select tests.como(:'n4');
select is(public.detalhe_problema(:'pb')::text like '%analise%', false, 'detalhe para terceiro não expõe análise');
select tests.como_admin_db();

-- conta antiga relata: publica
select tests.relatar_em(:'o1', 'buraco', 5000);
select is((select status::text from problemas where id = :'pb'), 'aberto', 'conta antiga relata: publica');
select is((select em_analise from problemas where id = :'pb'), false, 'marca limpa ao publicar');
select is((select count(*)::int from eventos where problema_id = :'pb' and tipo = 'publicado'), 1, 'evento publicado uma vez');

-- ===== resolução =====
select tests.confirmar_em(:'n1', :'pb');
select tests.confirmar_em(:'n2', :'pb');
select is(tests.confirmar_em(:'n3', :'pb')::text, 'aberto', 'confirmações só de contas novas: não resolve');
select is((select em_analise from problemas where id = :'pb'), true, 'resolução em análise');
select is((select analise_motivo from problemas where id = :'pb'), 'resolucao', 'motivo resolucao');
select tests.como_anon();
select is(public.detalhe_problema(:'pb') ? 'em_analise' or public.detalhe_problema(:'pb')::text like '%analise%', false,
          'detalhe para anon não expõe análise');
select tests.como_admin_db();
select is(tests.confirmar_em(:'o1', :'pb')::text, 'resolvido', 'conta antiga confirma: resolve');
select is((select em_analise from problemas where id = :'pb'), false, 'marca limpa ao resolver');

-- ===== obs_conta_nova_dias = 0 desliga =====
update config set valor = 0 where chave = 'obs_conta_nova_dias';
select tests.relatar_em(:'n1', 'arvore', 10000) as pg \gset
select tests.relatar_em(:'n2', 'arvore', 10000);
select tests.relatar_em(:'n3', 'arvore', 10000);
select is((select status::text from problemas where id = :'pg'), 'aberto', 'obs_conta_nova_dias = 0: publica normalmente');
update config set valor = 7 where chave = 'obs_conta_nova_dias';

-- ===== admin aprova =====
select tests.relatar_em(:'n4', 'iluminacao', 15000) as pc \gset
select tests.relatar_em(:'n5', 'iluminacao', 15000);
select tests.relatar_em(:'n6', 'iluminacao', 15000);
select tests.como(:'adm');
select is((select count(*)::int from admin_listar_em_analise() where problema_id = :'pc' and motivo = 'publicacao' and contribuicoes = 3),
          1, 'admin_listar_em_analise lista o problema');
select is(admin_decidir_analise(:'pc', true)::text, 'aberto', 'aprovar publica');
select tests.como_admin_db();
select is((select em_analise from problemas where id = :'pc'), false, 'aprovar limpa a marca');
select is((select count(*)::int from eventos where problema_id = :'pc' and tipo = 'publicado'), 1, 'aprovar registra publicado');

-- aprovar com um relator banido antes: só limpa a marca
select tests.relatar_em(:'n7', 'iluminacao', 20000) as pd \gset
select tests.relatar_em(:'n8', 'iluminacao', 20000);
select tests.relatar_em(:'n9', 'iluminacao', 20000);
update perfis set banido = true where id = :'n9';
select tests.como(:'adm');
select is(admin_decidir_analise(:'pd', true)::text, 'pendente', 'aprovar sem limiar atingido mantém pendente');
select tests.como_admin_db();
select is((select em_analise from problemas where id = :'pd'), false, 'aprovar sem limiar atingido limpa a marca');

-- ===== admin recusa =====
select tests.relatar_em(:'n10', 'arvore', 25000) as pe \gset
select tests.relatar_em(:'n11', 'arvore', 25000);
select tests.relatar_em(:'n12', 'arvore', 25000);
select is((select em_analise from problemas where id = :'pe'), true, 'poda em análise');
select tests.em('2026-12-10 15:10+00');
select tests.como(:'adm');
select is(admin_decidir_analise(:'pe', false)::text, 'pendente', 'recusar mantém pendente');
select tests.como_admin_db();
select is((select analise_recusada_em from problemas where id = :'pe'), app.agora(), 'recusar grava analise_recusada_em');
select is((select em_analise from problemas where id = :'pe'), false, 'recusar limpa a marca');

select tests.como(:'adm');
select admin_definir_limiar('relatos_para_publicar', 2);
select tests.como_admin_db();
select is((select status::text from problemas where id = :'pe'), 'pendente', 'baixar o limiar não publica problema recusado');
select is((select em_analise from problemas where id = :'pe'), false, 'baixar o limiar não recoloca em análise');

-- nova contribuição de conta nova depois da recusa: recoloca em análise
select tests.em('2026-12-10 15:20+00');
select tests.criar_usuario('n13') as n13 \gset
select tests.relatar_em(:'n13', 'arvore', 25000);
select is((select em_analise from problemas where id = :'pe'), true, 'nova contribuição após a recusa recoloca em análise');

-- ===== permissões e erros =====
select tests.como(:'n1');
select throws_ok($$select admin_listar_em_analise()$$, 'sem_permissao', 'não-admin não lista');
select throws_ok(format($$select admin_decidir_analise(%L, true)$$, :'pe'), 'sem_permissao', 'não-admin não decide');
select tests.como(:'adm');
select throws_ok(format($$select admin_decidir_analise(%L, true)$$, gen_random_uuid()), 'nao_encontrado', 'problema inexistente');
select throws_ok(format($$select admin_decidir_analise(%L, true)$$, :'pa'), 'nao_em_analise', 'problema fora de análise');
select tests.como_admin_db();

select * from finish();
rollback;
