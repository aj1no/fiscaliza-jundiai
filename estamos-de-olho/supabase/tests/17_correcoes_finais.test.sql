begin;
\ir _helpers.psql
select plan(43);

select tests.em('2026-12-10 15:00+00');
update config set valor = 3 where chave = 'relatos_para_publicar';
update config set valor = 4 where chave = 'confirmacoes_para_resolver';
-- rajada e confirmação em massa não interessam aqui
update config set valor = 1000 where chave in ('obs_rajada_acoes', 'obs_confirmacoes_dia');

select tests.criar_usuario('adm') as adm \gset
update perfis set admin = true where id = :'adm';
select tests.criar_usuario('ob') as ob \gset
select tests.criar_usuario('c1') as c1 \gset
select tests.criar_usuario('c2') as c2 \gset
select tests.criar_usuario('c3') as c3 \gset
select tests.criar_usuario('c4') as c4 \gset
select tests.criar_usuario('t') as t \gset
select app.colocar_em_observacao(:'ob', 'rajada', '{}');

-- linha do tempo do detalhe: quantos eventos de um tipo
create function pg_temp.n_eventos(p_det jsonb, p_tipo text) returns int language sql as $$
  select count(*)::int from jsonb_array_elements(p_det->'linha_do_tempo') e where e->>'tipo' = p_tipo
$$;

-- ===== I1: contestação de conta em observação =====
select tests.problema_aberto('buraco') as p1 \gset
select tests.confirmar_em(:'c1', :'p1');
select tests.confirmar_em(:'c2', :'p1');
select tests.confirmar_em(:'ob', :'p1');

select tests.em('2026-12-10 15:10+00');
select lives_ok(format($$select tests.contestar_em(%L, %L)$$, :'ob', :'p1'), 'conta em observação contesta normalmente');
select is((select count(*)::int from confirmacoes_resolucao
            where problema_id = :'p1' and usuario_id in (:'c1', :'c2') and zerada_em is null), 2,
          'contestação observada não zera as confirmações dos outros');
select ok((select zerada_em is not null from confirmacoes_resolucao where problema_id = :'p1' and usuario_id = :'ob'),
          'a confirmação dela mesma é zerada');
select is((select count(*)::int from eventos where problema_id = :'p1' and tipo = 'contestado'), 0,
          'contestação observada não cria evento');
select is((select count(*)::int from contestacoes where problema_id = :'p1' and usuario_id = :'ob'), 1,
          'contestação observada fica registrada');

-- o que ela vê: como se a contestação tivesse valido
select tests.como(:'ob');
select detalhe_problema(:'p1') as d_ob \gset
select tests.como_admin_db();
select is((:'d_ob'::jsonb->>'confirmacoes_pendentes')::int, 0, 'ela vê as confirmações zeradas');
select is(pg_temp.n_eventos(:'d_ob'::jsonb, 'contestado'), 1, 'ela vê a contestação na linha do tempo');
select is((:'d_ob'::jsonb->>'pode_contestar_hoje')::boolean, false, 'ela não pode contestar de novo hoje');
select is((:'d_ob'::jsonb->>'ja_confirmei')::boolean, false, 'ela pode confirmar de novo');

-- o que os outros veem: nada mudou
select tests.como(:'t');
select detalhe_problema(:'p1') as d_t \gset
select tests.como_admin_db();
select is((:'d_t'::jsonb->>'confirmacoes_pendentes')::int, 2, 'terceiro vê as 2 confirmações');
select is(pg_temp.n_eventos(:'d_t'::jsonb, 'contestado'), 0, 'terceiro não vê contestação');
select is((:'d_t'::jsonb->>'pode_contestar_hoje')::boolean, true, 'terceiro pode contestar');
select tests.como_anon();
select is(pg_temp.n_eventos(detalhe_problema(:'p1'), 'contestado'), 0, 'anon não vê contestação');
select tests.como_admin_db();

-- no dia seguinte, sem confirmação nova: para ela não há o que contestar
select tests.em('2026-12-11 15:00+00');
select throws_ok(format($$select tests.contestar_em(%L, %L)$$, :'ob', :'p1'), 'sem_confirmacoes_pendentes',
                 'ela não contesta o que vê zerado');

-- confirmação nova depois da contestação: ela vê só essa
select tests.em('2026-12-11 15:05+00');
select tests.confirmar_em(:'c3', :'p1');
select is((select status::text from problemas where id = :'p1'), 'aberto', 'três confirmações válidas: segue aberto');
select tests.como(:'ob');
select is((detalhe_problema(:'p1')->>'confirmacoes_pendentes')::int, 1, 'ela vê só a confirmação posterior');
select is((detalhe_problema(:'p1')->>'pode_contestar_hoje')::boolean, true, 'e pode contestar no outro dia');
select tests.como_admin_db();
select tests.em('2026-12-11 15:06+00');
select tests.confirmar_em(:'ob', :'p1');
select tests.como(:'ob');
select is((detalhe_problema(:'p1')->>'confirmacoes_pendentes')::int, 2, 'confirmação dela depois da contestação soma 1');
select tests.como_admin_db();
select tests.como(:'t');
select is((detalhe_problema(:'p1')->>'confirmacoes_pendentes')::int, 3, 'terceiro vê as 3 confirmações válidas');
select tests.como_admin_db();

-- contestação válida zera tudo, cria o evento e tira a marca de análise de resolução
select tests.problema_aberto('mato_alto') as p2 \gset
select tests.confirmar_em(:'c1', :'p2');
update problemas set em_analise = true, analise_motivo = 'resolucao' where id = :'p2';
select tests.contestar_em(:'t', :'p2');
select is((select count(*)::int from confirmacoes_resolucao where problema_id = :'p2' and zerada_em is null), 0,
          'contestação válida zera as confirmações');
select is((select count(*)::int from eventos where problema_id = :'p2' and tipo = 'contestado'), 1,
          'contestação válida cria o evento');
select ok((select not em_analise and analise_motivo is null from problemas where id = :'p2'),
          'contestação válida tira a marca de análise de resolução');

-- a contestação válida aparece uma vez só para quem depois entra em observação
select app.colocar_em_observacao(:'t', 'rajada', '{}');
select tests.como(:'t');
select is(pg_temp.n_eventos(detalhe_problema(:'p2'), 'contestado'), 1, 'contestação que valeu não aparece duplicada');
select tests.como_admin_db();

-- ===== I2: relato em problema já aberto não dá +10 a quem está em observação =====
select tests.problema_aberto('iluminacao') as p3 \gset
select is(tests.relatar_em(:'ob', 'iluminacao', 0), :'p3'::uuid, 'relato observado entra no problema aberto');
select is((select coalesce(sum(pontos), 0)::int from pontos_lancamentos where usuario_id = :'ob' and problema_id = :'p3'), 0,
          'conta em observação não ganha +10');
select tests.relatar_em(:'c1', 'iluminacao', 0);
select is((select coalesce(sum(pontos), 0)::int from pontos_lancamentos where usuario_id = :'c1' and problema_id = :'p3'), 10,
          'conta válida ganha +10');

-- ===== I3: relato observado não reabre problema resolvido =====
select tests.problema_aberto('calcada') as p4 \gset
select tests.confirmar_em(:'c1', :'p4');
select tests.confirmar_em(:'c2', :'p4');
select tests.confirmar_em(:'c3', :'p4');
select is(tests.confirmar_em(:'c4', :'p4')::text, 'resolvido', 'p4 resolvido');
select is(tests.relatar_em(:'ob', 'calcada', 0), :'p4'::uuid, 'relato observado aceito no resolvido');
select is((select status::text from problemas where id = :'p4'), 'resolvido', 'segue resolvido');
select is((select ciclo_atual from problemas where id = :'p4'), 1, 'sem ciclo novo');
select is((select count(*)::int from eventos where problema_id = :'p4' and tipo = 'reaberto'), 0, 'sem evento reaberto');
select is((select ciclo from relatos where problema_id = :'p4' and usuario_id = :'ob'), 1, 'relato dela no ciclo atual');
select tests.como(:'ob');
select is(detalhe_problema(:'p4')->>'status', 'resolvido', 'resolvido para ela também');
select throws_ok(format($$select public.relatar('calcada', %s, %s, %s, %s, p_precisao_m => 12)$$,
                        tests.lat(0), tests.lng(), tests.lat(0), tests.lng()),
                 'ja_relatou', 'segundo relato dela: ja_relatou (o front trata como sucesso)');
select tests.como_admin_db();
select tests.como(:'adm');
select admin_liberar(:'ob');
select tests.como_admin_db();
select is((select status::text from problemas where id = :'p4'), 'resolvido', 'liberar não reabre');

-- ===== M2: expirados saem da fila de análise =====
select tests.criar_usuario('e1') as e1 \gset
select tests.relatar_em(:'e1', 'arvore', 0) as p5 \gset
update problemas set em_analise = true, analise_motivo = 'publicacao', criado_em = '2026-01-01 00:00+00' where id = :'p5';
select app.expirar_pendentes();
select ok((select status = 'expirado' and not em_analise and analise_motivo is null from problemas where id = :'p5'),
          'expirado sai da análise');
-- marca esquecida em problema fora de pendente/aberto não aparece para o admin
update problemas set em_analise = true, analise_motivo = 'publicacao' where id = :'p5';
select tests.como(:'adm');
select is((select count(*)::int from admin_listar_em_analise() where problema_id = :'p5'), 0, 'fila ignora expirado');
select is((admin_resumo()->>'em_analise')::int, 0, 'contador ignora expirado');
select tests.como_admin_db();

-- ===== M5: candidato velho da varredura =====
select tests.criar_usuario('z') as z \gset
update perfis set liberada_em = '2026-12-11 15:00+00' where id = :'z';
select is(app.aplicar_candidato(jsonb_build_object('conta', :'z', 'regra', 'grupinho',
            'detalhe', jsonb_build_object('com', :'c1', 'problemas', '["x"]'::jsonb)), '2026-12-11 14:00+00'), false,
          'conta liberada depois da coleta é ignorada');
select is((select count(*)::int from sinais_suspeita where usuario_id = :'z'), 0, 'sem sinal para ela');
update perfis set banido = true where id = :'c4';
select is(app.aplicar_candidato(jsonb_build_object('conta', :'c4', 'regra', 'grupinho',
            'detalhe', jsonb_build_object('com', :'c1', 'problemas', '["x"]'::jsonb)), '2026-12-11 16:00+00'), false,
          'conta banida é ignorada');
select is(app.aplicar_candidato(jsonb_build_object('conta', :'z', 'regra', 'grupinho',
            'detalhe', jsonb_build_object('com', :'c1', 'problemas', '["x"]'::jsonb)), '2026-12-11 16:00+00'), true,
          'liberada antes da coleta: entra');

-- ===== M4: rodar_varredura fixa o search_path antes de tudo, sem cláusula SET =====
select ok((select p.proconfig is null and p.prosrc ~ '^\s*declare[^;]*;[^;]*;[^;]*;\s*begin\s*perform pg_catalog\.set_config\(''search_path'''
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = 'rodar_varredura'),
          'rodar_varredura: set_config do search_path é a primeira instrução');

select * from finish();
rollback;
