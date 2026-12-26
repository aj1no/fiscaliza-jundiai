begin;
\ir _helpers.psql
select plan(43);

select tests.em('2026-12-10 15:00+00');
update config set valor = 3 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');

select tests.criar_usuario('adm') as adm \gset
update perfis set admin = true where id = :'adm';
select tests.criar_usuario('a') as ua \gset
select tests.criar_usuario('b') as ub \gset
select tests.criar_usuario('c') as uc \gset
select tests.criar_usuario('d') as ud \gset

-- ===== entrar =====
select tests.relatar_em(:'ua', 'buraco', 0) as p \gset
select tests.relatar_em(:'ub', 'buraco', 0);
select tests.relatar_em(:'uc', 'buraco', 0);
select is((select status::text from problemas where id = :'p'), 'aberto', 'três relatores publicam');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p' and tipo = 'relato'), 3, 'três pontos de relato');

select is(app.colocar_em_observacao(:'ua', 'rajada', '{"n":5}'), true, 'primeira vez muda o estado da conta');
select is((select status::text from problemas where id = :'p'), 'pendente', 'problema volta a pendente');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p' and tipo in ('relato', 'pioneiro')), 0,
          'pontos de relato e pioneiro somem');
select is((select count(*)::int from sinais_suspeita where usuario_id = :'ua'), 1, 'um sinal gravado');
select is((select em_observacao from perfis where id = :'ua'), true, 'conta marcada');
select isnt((select observacao_desde from perfis where id = :'ua'), null, 'observacao_desde preenchida');

select count(*)::int as ev_antes from eventos where problema_id = :'p' \gset
select is(app.colocar_em_observacao(:'ua', 'grupinho', '{}'), false, 'segunda vez não muda o estado');
select is((select count(*)::int from sinais_suspeita where usuario_id = :'ua'), 2, 'nova linha de sinal');
select is((select count(*)::int from eventos where problema_id = :'p'), :ev_antes, 'eventos inalterados');

-- a pessoa observada continua agindo sem erro
select lives_ok(format($$select tests.relatar_em(%L, 'iluminacao', 9000)$$, :'ua'), 'conta em observação ainda relata');

-- ===== liberar =====
select tests.como(:'ua');
select throws_ok(format($$select admin_liberar(%L)$$, :'ua'), 'sem_permissao', 'não-admin não libera');
select tests.como_admin_db();
select tests.como(:'adm');
select is(admin_liberar(:'ua'), 1, 'liberar devolve 1 problema mudado');
select throws_ok(format($$select admin_liberar(%L)$$, :'ua'), 'nao_em_observacao', 'liberar duas vezes falha');
select throws_ok(format($$select admin_liberar(%L)$$, gen_random_uuid()), 'nao_encontrado', 'conta inexistente');
select tests.como_admin_db();
select is((select status::text from problemas where id = :'p'), 'aberto', 'problema volta a aberto');
select is((select count(*)::int from eventos where problema_id = :'p' and tipo = 'publicado'), 1, 'um único evento publicado');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p' and tipo = 'relato'), 3,
          'um ponto de relato por relator');
select isnt((select liberada_em from perfis where id = :'ua'), null, 'liberada_em gravada');

-- liberar depois que uma 4ª conta já publicou: nada muda
select tests.criar_usuario('e') as ue \gset
select tests.criar_usuario('f') as uf \gset
select tests.criar_usuario('g') as ug \gset
select tests.criar_usuario('h') as uh \gset
select tests.relatar_em(:'ue', 'buraco', 3000) as q \gset
select tests.relatar_em(:'uf', 'buraco', 3000);
select tests.relatar_em(:'ug', 'buraco', 3000);
select app.colocar_em_observacao(:'ue', 'rajada', '{}');
select tests.relatar_em(:'uh', 'buraco', 3000);
select is((select status::text from problemas where id = :'q'), 'aberto', 'quarta conta publica durante a observação');
select tests.como(:'adm');
select is(admin_liberar(:'ue'), 0, 'liberar depois de publicado por outra devolve 0');
select tests.como_admin_db();
select is((select count(*)::int from pontos_lancamentos where problema_id = :'q' and tipo = 'relato'), 3,
          'sem pontos duplicados');
select is((select count(*)::int from eventos where problema_id = :'q' and tipo = 'publicado'), 1, 'um evento publicado');

-- ===== resolução desfeita e refeita =====
select tests.criar_usuario('x1') as ux1 \gset
select tests.criar_usuario('x2') as ux2 \gset
select tests.criar_usuario('x3') as ux3 \gset
select tests.problema_aberto('iluminacao') as pr \gset
select tests.confirmar_em(:'ux1', :'pr');
select tests.confirmar_em(:'ux2', :'pr');
select tests.confirmar_em(:'ux3', :'pr');
select is((select status::text from problemas where id = :'pr'), 'resolvido', 'três confirmações resolvem');
select app.colocar_em_observacao(:'ux1', 'confirmacao_em_massa', '{}');
select is((select status::text from problemas where id = :'pr'), 'aberto', 'observação desfaz a resolução');
select tests.como(:'adm');
select is(admin_liberar(:'ux1'), 1, 'liberar refaz a resolução (ramo aberto)');
select tests.como_admin_db();
select is((select status::text from problemas where id = :'pr'), 'resolvido', 'problema resolvido de novo');

-- ===== chamador com problema travado: só ele é recalculado =====
select tests.criar_usuario('y') as uy \gset
select tests.criar_usuario('z1') as uz1 \gset
select tests.criar_usuario('z2') as uz2 \gset
select tests.criar_usuario('z3') as uz3 \gset
select tests.criar_usuario('z4') as uz4 \gset
select tests.relatar_em(:'uy', 'iluminacao', -12500) as s1 \gset
select tests.relatar_em(:'uz1', 'iluminacao', -12500);
select tests.relatar_em(:'uz2', 'iluminacao', -12500);
select tests.relatar_em(:'uy', 'iluminacao', -11500) as s2 \gset
select tests.relatar_em(:'uz3', 'iluminacao', -11500);
select tests.relatar_em(:'uz4', 'iluminacao', -11500);
select app.colocar_em_observacao(:'uy', 'rajada', '{}', :'s1');
select is((select status::text from problemas where id = :'s1'), 'pendente', 'problema travado recalculado');
select is((select status::text from problemas where id = :'s2'), 'aberto', 'outro problema ainda não recalculado');
select is((select recalculo_pendente from perfis where id = :'uy'), true, 'conta marcada com recálculo pendente');
select is(app.processar_recalculos_pendentes(), 1, 'processa uma conta pendente');
select is((select status::text from problemas where id = :'s2'), 'pendente', 'pendência recalculada');
select is((select recalculo_pendente from perfis where id = :'uy'), false, 'flag limpa');

-- ===== conta banida não entra em observação =====
select tests.criar_usuario('w') as uw \gset
update perfis set banido = true where id = :'uw';
select is(app.colocar_em_observacao(:'uw', 'rajada', '{}'), false, 'banida: estado não muda');
select is((select em_observacao from perfis where id = :'uw'), false, 'banida não é marcada');

-- ===== só contas novas =====
select tests.criar_usuario('o' || i, true, app.agora() - interval '30 days') from generate_series(1, 30) i;
select tests.criar_usuario('j') as uj \gset
select tests.criar_usuario('k') as uk \gset
select tests.criar_usuario('l') as ul \gset
select tests.relatar_em(:'uj', 'buraco', 6000) as r \gset
select tests.relatar_em(:'uk', 'buraco', 6000);
select tests.relatar_em(:'ul', 'buraco', 6000);
select app.colocar_em_observacao(:'uj', 'rajada', '{}');
select tests.como(:'adm');
select admin_liberar(:'uj');
select tests.como_admin_db();
select is((select status::text || ':' || em_analise::text from problemas where id = :'r'), 'pendente:true',
          'liberar com só contas novas deixa em análise, sem publicar');

-- ===== banir, admin em si mesmo, listar =====
select app.colocar_em_observacao(:'ub', 'rajada', '{}');
select tests.como(:'adm');
select admin_banir(:'ub');
select tests.como_admin_db();
select is((select banido::text || ':' || em_observacao::text from perfis where id = :'ub'), 'true:false', 'banir encerra a observação');

select app.colocar_em_observacao(:'adm', 'rajada', '{}');
select tests.como(:'adm');
select lives_ok(format($$select admin_liberar(%L)$$, :'adm'), 'admin em observação libera a si mesmo');
select tests.como_admin_db();
select is((select em_observacao from perfis where id = :'adm'), false, 'admin liberado');

select app.colocar_em_observacao(:'ud', 'grupinho', '{}');
select tests.em('2026-12-10 15:05+00');
select app.colocar_em_observacao(:'ud', 'rajada', '{}');
select tests.como(:'adm');
select is((select s.sinais->0->>'regra' from admin_listar_observacao() s where s.usuario_id = :'ud'), 'rajada',
          'listar traz sinais, mais recentes primeiro');
select is((select jsonb_array_length(s.sinais) from admin_listar_observacao() s where s.usuario_id = :'ud'), 2, 'dois sinais');
select tests.como_admin_db();
select tests.como(:'uc');
select throws_ok($$select admin_listar_observacao()$$, 'sem_permissao', 'não-admin não lista');

select * from finish();
rollback;
