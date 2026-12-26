begin;
\ir _helpers.psql
select plan(50);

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
select tests.relatar_em(:'n1', 'arvore', -12500) as pg \gset
select tests.relatar_em(:'n2', 'arvore', -12500);
select tests.relatar_em(:'n3', 'arvore', -12500);
select is((select status::text from problemas where id = :'pg'), 'aberto', 'obs_conta_nova_dias = 0: publica normalmente');
update config set valor = 7 where chave = 'obs_conta_nova_dias';

-- ===== admin aprova =====
select tests.relatar_em(:'n4', 'iluminacao', -11500) as pc \gset
select tests.relatar_em(:'n5', 'iluminacao', -11500);
select tests.relatar_em(:'n6', 'iluminacao', -11500);
select tests.como(:'adm');
select is((select count(*)::int from admin_listar_em_analise() where problema_id = :'pc' and motivo = 'publicacao' and contribuicoes = 3),
          1, 'admin_listar_em_analise lista o problema');
select is(admin_decidir_analise(:'pc', true)::text, 'aberto', 'aprovar publica');
select tests.como_admin_db();
select is((select em_analise from problemas where id = :'pc'), false, 'aprovar limpa a marca');
select is((select count(*)::int from eventos where problema_id = :'pc' and tipo = 'publicado'), 1, 'aprovar registra publicado');

-- aprovar com um relator banido antes: só limpa a marca
select tests.relatar_em(:'n7', 'iluminacao', -10500) as pd \gset
select tests.relatar_em(:'n8', 'iluminacao', -10500);
select tests.relatar_em(:'n9', 'iluminacao', -10500);
update perfis set banido = true where id = :'n9';
select tests.como(:'adm');
select is(admin_decidir_analise(:'pd', true)::text, 'pendente', 'aprovar sem limiar atingido mantém pendente');
select tests.como_admin_db();
select is((select em_analise from problemas where id = :'pd'), false, 'aprovar sem limiar atingido limpa a marca');

-- ===== admin recusa =====
select tests.relatar_em(:'n10', 'arvore', -9500) as pe \gset
select tests.relatar_em(:'n11', 'arvore', -9500);
select tests.relatar_em(:'n12', 'arvore', -9500);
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
select tests.relatar_em(:'n13', 'arvore', -9500);
select is((select em_analise from problemas where id = :'pe'), true, 'nova contribuição após a recusa recoloca em análise');


-- ===== recalcular_problema pelo caminho real (admin_banir) =====
update config set valor = 3 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');
select tests.criar_usuario('p' || i, true, app.agora() - interval '30 days') from generate_series(1, 9) i;
select tests.criar_usuario('m' || i) from generate_series(14, 27) i;
select id as p1 from perfis where apelido = 'p1' \gset
select id as p2 from perfis where apelido = 'p2' \gset
select id as p3 from perfis where apelido = 'p3' \gset
select id as p4 from perfis where apelido = 'p4' \gset
select id as p5 from perfis where apelido = 'p5' \gset
select id as p6 from perfis where apelido = 'p6' \gset
select id as p7 from perfis where apelido = 'p7' \gset
select id as p8 from perfis where apelido = 'p8' \gset
select id as p9 from perfis where apelido = 'p9' \gset
select id as m14 from perfis where apelido = 'm14' \gset
select id as m15 from perfis where apelido = 'm15' \gset
select id as m16 from perfis where apelido = 'm16' \gset
select id as m17 from perfis where apelido = 'm17' \gset
select id as m18 from perfis where apelido = 'm18' \gset
select id as m19 from perfis where apelido = 'm19' \gset
select id as m20 from perfis where apelido = 'm20' \gset
select id as m21 from perfis where apelido = 'm21' \gset
select id as m22 from perfis where apelido = 'm22' \gset
select id as m23 from perfis where apelido = 'm23' \gset
select id as m24 from perfis where apelido = 'm24' \gset
select id as m25 from perfis where apelido = 'm25' \gset
select id as m26 from perfis where apelido = 'm26' \gset
select id as m27 from perfis where apelido = 'm27' \gset

-- pendente com marca 'publicacao': banir um relator derruba abaixo do limiar e limpa a marca
select tests.relatar_em(:'m14', 'iluminacao', -8500) as ph \gset
select tests.relatar_em(:'m15', 'iluminacao', -8500);
select tests.relatar_em(:'m16', 'iluminacao', -8500);
select is((select em_analise from problemas where id = :'ph'), true, 'pendente em análise antes do ban');
select tests.como(:'adm');
select admin_banir(:'m16');
select tests.como_admin_db();
select is((select em_analise from problemas where id = :'ph'), false, 'admin_banir limpa a marca de publicação ao cair abaixo do limiar');

-- aberto com marca 'resolucao': banir um confirmador limpa a marca
select tests.relatar_em(:'p1', 'iluminacao', -7500) as pi \gset
select tests.relatar_em(:'p2', 'iluminacao', -7500);
select tests.relatar_em(:'p3', 'iluminacao', -7500);
select tests.confirmar_em(:'m17', :'pi');
select tests.confirmar_em(:'m18', :'pi');
select tests.confirmar_em(:'m19', :'pi');
select is((select analise_motivo from problemas where id = :'pi'), 'resolucao', 'aberto em análise de resolução antes do ban');
select tests.como(:'adm');
select admin_banir(:'m19');
select tests.como_admin_db();
select is((select em_analise from problemas where id = :'pi'), false, 'admin_banir limpa a marca de resolução ao cair abaixo do limiar');
select is((select status::text from problemas where id = :'pi'), 'aberto', 'problema segue aberto');

-- ===== resolução: aprovar e recusar =====
select tests.relatar_em(:'p4', 'iluminacao', -5500) as pk \gset
select tests.relatar_em(:'p5', 'iluminacao', -5500);
select tests.relatar_em(:'p6', 'iluminacao', -5500);
select tests.confirmar_em(:'m20', :'pk');
select tests.confirmar_em(:'m21', :'pk');
select tests.confirmar_em(:'m22', :'pk');
select is((select analise_motivo from problemas where id = :'pk'), 'resolucao', 'resolução de pk em análise');
select tests.como(:'adm');
select is(admin_decidir_analise(:'pk', true)::text, 'resolvido', 'aprovar resolução resolve');
select tests.como_admin_db();

select tests.relatar_em(:'p7', 'iluminacao', -6500) as pj \gset
select tests.relatar_em(:'p8', 'iluminacao', -6500);
select tests.relatar_em(:'p9', 'iluminacao', -6500);
select tests.confirmar_em(:'m23', :'pj');
select tests.confirmar_em(:'m24', :'pj');
select tests.confirmar_em(:'m25', :'pj');
select is((select analise_motivo from problemas where id = :'pj'), 'resolucao', 'resolução de pj em análise');
select tests.em('2026-12-10 15:30+00');
select tests.como(:'adm');
select is(admin_decidir_analise(:'pj', false)::text, 'aberto', 'recusar resolução mantém aberto');
select tests.como_admin_db();
select is((select analise_recusada_em from problemas where id = :'pj'), app.agora(), 'recusar resolução grava analise_recusada_em');

-- baixar o limiar de resolução não resolve nem recoloca em análise o recusado sem confirmação nova
select tests.como(:'adm');
select is(admin_definir_limiar('confirmacoes_para_resolver', 2), 0, 'baixar limiar de resolução não muda ninguém');
select tests.como_admin_db();
select is((select status::text || '/' || em_analise::text from problemas where id = :'pj'), 'aberto/false',
          'recusado por resolução segue aberto e fora da análise');

-- baixar o limiar de publicação sobre problema só de contas novas: vai para análise, não conta como mudou
select tests.relatar_em(:'m26', 'iluminacao', -4500) as pm \gset
select tests.relatar_em(:'m27', 'iluminacao', -4500);
select is((select em_analise from problemas where id = :'pm'), false, 'pm abaixo do limiar: sem marca');
select tests.como(:'adm');
select is(admin_definir_limiar('relatos_para_publicar', 2), 0, 'baixar limiar de publicação: contagem não inclui os postos em análise');
select tests.como_admin_db();
select is((select status::text || '/' || em_analise::text from problemas where id = :'pm'), 'pendente/true',
          'baixar limiar põe problema de contas novas em análise');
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
