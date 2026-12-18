begin;
\ir _helpers.psql
select plan(40);

-- estes testes dependem dos limiares: fixamos explicitamente
update config set valor = 3 where chave = 'relatos_para_publicar';
update config set valor = 3 where chave = 'confirmacoes_para_resolver';
select tests.em('2026-12-10 15:00+00');

select tests.criar_usuario('x') as x \gset
select tests.criar_usuario('y') as y \gset
select tests.criar_usuario('z') as z \gset
select tests.criar_usuario('w') as w \gset

-- ===== fluxo principal: confirmar, contestar, reconfirmar, resolver =====
select tests.problema_aberto() as p \gset
select is(tests.confirmar_em(:'x',:'p'), 'aberto'::status_problema, 'x confirma: segue aberto');
select is(tests.confirmar_em(:'y',:'p'), 'aberto'::status_problema, 'y confirma: segue aberto');
select throws_ok(format($$select tests.confirmar_em(%L,%L)$$, :'x', :'p'), 'ja_confirmou', 'x não confirma duas vezes');
select is(app.confirmacoes_validas(:'p',1), 2, 'duas confirmações válidas');
select lives_ok(format($$select tests.contestar_em(%L,%L)$$, :'z', :'p'), 'z contesta');
select is(app.confirmacoes_validas(:'p',1), 0, 'contestação zera');
select is((select count(*) from confirmacoes_resolucao where problema_id=:'p' and zerada_em is not null), 2::bigint, 'as duas ficam marcadas como zeradas');
select is((select count(*) from eventos where problema_id=:'p' and tipo='contestado'), 1::bigint, 'evento contestado');
select is((select count(*) from contestacoes where problema_id=:'p' and usuario_id=:'z' and dia='2026-12-10'), 1::bigint, 'contestação do dia gravada');
select throws_ok(format($$select tests.contestar_em(%L,%L)$$, :'z', :'p'), 'sem_confirmacoes_pendentes', 'sem confirmações válidas não há o que contestar');
select is((select count(*) from pontos_lancamentos where tipo='confirmacao' and problema_id=:'p'), 0::bigint, 'contestar e confirmar sem resolver não dá pontos');

select is(tests.confirmar_em(:'x',:'p'), 'aberto'::status_problema, 'x pode confirmar de novo depois de zerado');
select is(tests.confirmar_em(:'y',:'p'), 'aberto'::status_problema, 'y idem');
select is(tests.confirmar_em(:'w',:'p'), 'resolvido'::status_problema, 'w completa o limiar: resolvido');
select is((select status::text from problemas where id=:'p'), 'resolvido', 'status resolvido');
select is((select resolvido_em from problemas where id=:'p'), '2026-12-10 15:00+00'::timestamptz, 'resolvido_em');
select ok((select fim is not null from ciclos where problema_id=:'p' and numero=1), 'ciclo 1 fechado');
select is((select limiar_resolucao from ciclos where problema_id=:'p' and numero=1), 3, 'guarda o limiar em vigor');
select is((select count(*) from eventos where problema_id=:'p' and tipo='resolvido'), 1::bigint, 'evento resolvido');
select is((select count(*) from pontos_lancamentos where tipo='confirmacao' and problema_id=:'p'), 3::bigint, 'só as 3 válidas ganham +5');
select is((select sum(pontos)::int from pontos_lancamentos where tipo='confirmacao' and problema_id=:'p' and ciclo=1), 15, '+5 cada');
select is((select count(*) from pontos_lancamentos where tipo='confirmacao' and problema_id=:'p' and usuario_id=:'z'), 0::bigint, 'quem contestou não pontua');
select throws_ok(format($$select tests.confirmar_em(%L,%L)$$, :'z', :'p'), 'status_invalido', 'resolvido não aceita confirmação');
select throws_ok(format($$select tests.contestar_em(%L,%L)$$, :'z', :'p'), 'status_invalido', 'resolvido não aceita contestação');

-- ===== validações =====
select tests.criar_usuario('r1') as r1 \gset
select tests.criar_usuario('r2') as r2 \gset
select tests.criar_usuario('r3') as r3 \gset
select tests.relatar_em(:'r1','lixo_entulho',500) as q \gset
select throws_ok(format($$select tests.confirmar_em(%L,%L)$$, :'x', :'q'), 'status_invalido', 'pendente não aceita confirmação');
select tests.relatar_em(:'r2','lixo_entulho',500);
select tests.relatar_em(:'r3','lixo_entulho',500);
select is((select status::text from problemas where id=:'q'), 'aberto', 'q aberto');
select throws_ok(format($$select tests.confirmar_em(%L,%L,151)$$, :'x', :'q'), 'fora_do_raio', 'a 151 m não confirma');
select throws_ok(format($$select tests.contestar_em(%L,%L,151)$$, :'x', :'q'), 'fora_do_raio', 'a 151 m não contesta');
select lives_ok(format($$select tests.confirmar_em(%L,%L,150)$$, :'x', :'q'), '150 m exatos confirma');
select lives_ok(format($$select tests.confirmar_em(%L,%L)$$, :'r1', :'q'), 'quem relatou pode confirmar a resolução');
select throws_ok(format($$select tests.confirmar_em(%L,%L)$$, :'x', gen_random_uuid()), 'nao_encontrado', 'problema inexistente');
select throws_ok(format($$select tests.contestar_em(%L,%L)$$, :'x', gen_random_uuid()), 'nao_encontrado', 'problema inexistente (contestar)');
select tests.como_anon();
select throws_ok(format($$select public.confirmar_resolucao(%L, 0, 0, p_precisao_m => 12)$$, :'q'), 'nao_autenticado', 'anon recebe nao_autenticado');
select tests.como_admin_db();

-- conta banida não conta para o limiar
update perfis set banido = true where id = :'r1';
select is(app.confirmacoes_validas(:'q',1), 1, 'confirmação de banido não conta');
select is(tests.confirmar_em(:'y',:'q'), 'aberto'::status_problema, 'com o banido fora, 2 válidas ainda não resolvem');

-- limite de contestação por dia
select lives_ok(format($$select tests.contestar_em(%L,%L)$$, :'z', :'q'), 'z contesta q');
select tests.confirmar_em(:'x',:'q');
select throws_ok(format($$select tests.contestar_em(%L,%L)$$, :'z', :'q'), 'ja_contestou_hoje', 'segunda contestação no mesmo dia');
select tests.em('2026-12-11 15:00+00');
select lives_ok(format($$select tests.contestar_em(%L,%L)$$, :'z', :'q'), 'no dia seguinte pode');

-- limiar lido da config, não fixo
update config set valor = 2 where chave = 'confirmacoes_para_resolver';
select tests.confirmar_em(:'x',:'q');
select is(tests.confirmar_em(:'y',:'q'), 'resolvido'::status_problema, 'limiar 2 resolve com 2');
select is((select limiar_resolucao from ciclos where problema_id=:'q' and numero=1), 2, 'guarda o limiar 2');

select * from finish();
rollback;
