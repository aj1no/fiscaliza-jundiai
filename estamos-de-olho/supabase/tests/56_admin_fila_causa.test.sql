begin;
\ir _helpers.psql
select plan(88);

-- Lote 05, parte C2A: por que a publicação foi para análise (gravado na entrada, esquecido no fim, invisível para o
-- cidadão) e o deslocamento na linha da fila. As análises nascem das funções do aplicativo, nunca de um insert.
select tests.em('2026-12-10 12:00-03');
update config set valor = 0 where chave = 'admin_exige_mfa';
update config set valor = 3 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');
update config set valor = 100000 where chave in ('obs_rajada_acoes', 'obs_confirmacoes_dia', 'obs_seq_contas', 'obs_grupo_problemas', 'limite_relatos_dia');

create function tests.ator(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function tests.erro(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return case when sqlstate = 'P0001' then sqlerrm else sqlstate end;
end; $$;
create function tests.id(p_apelido text) returns uuid language sql stable security definer as $$ select id from public.perfis where apelido = p_apelido $$;
create function tests.equipe() returns void language sql as $$ select tests.ator(tests.id('mod56')) $$;
create function tests.causa(p uuid) returns text language sql stable as $$ select causa from app.analise_causa where problema_id = p $$;
create function tests.analise(p uuid) returns text language sql stable as $$
  select status || ' ' || em_analise || ' ' || coalesce(analise_motivo, '-') || ' ' || coalesce(tests.causa(id), '-') from public.problemas where id = p
$$;
create function tests.relatam(p_quem text[], p_norte float8, p_cat public.categoria default 'buraco') returns uuid language plpgsql as $$
declare v uuid; q text;
begin
  foreach q in array p_quem loop v := tests.relatar_em(tests.id(q), p_cat, p_norte); end loop;
  return v;
end; $$;
-- as perguntas nascem prontas; quem as avalia é a função de sempre
create function tests.respondem(p uuid, p_sim text[], p_nao text[]) returns void language plpgsql as $$
begin
  insert into sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, criado_em, expira_em, resposta, respondida_em)
  select tests.id(x), p, 1, 'publicar', true, app.agora(), app.agora() + interval '1 hour', r, app.agora()
    from (select unnest(p_sim), 'sim' union all select unnest(p_nao), 'nao') t(x, r);
  perform app.avaliar_pendente(p);
end; $$;
create function tests.item(p_item text, p_filtros jsonb default '{}') returns jsonb language sql as $$
  select x from jsonb_array_elements(admin_fila_listar(p_filtros, 'pendentes', null, 'recentes', 1)->'itens') x where x->>'item' = p_item
$$;
create function tests.no_historico(p_conta uuid, p_problema uuid default null) returns jsonb language sql as $$
  select x from jsonb_array_elements(admin_fila_listar('{}', 'historico', null, 'recentes', 1)->'itens') with ordinality t(x, o)
   where x->>'objeto_id' in (p_conta::text, p_problema::text) order by o limit 1
$$;
create function tests.pub(p uuid) returns text language sql as $$ select 'problema:' || p || ':publicacao' $$;

select tests.criar_usuario('velha' || i, true, '2026-01-01') from generate_series(1, 32) i \g /dev/null
select tests.criar_usuario('nova' || i, true, '2026-12-08') from generate_series(1, 12) i \g /dev/null
select tests.criar_usuario('mod56', true, '2026-01-01') as u_mod \gset
insert into app.admin_equipe (usuario_id, email, nome, perfil, convite) values (:'u_mod', 'mod56@teste.local', 'Modera', 'personalizado', 'vinculado') returning id as m \gset
insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar) select :'m', a, true, true, false from unnest(array['lista', 'moderacao', 'penalidades']) a;

-- ===== entrada: só contas novas =====
select tests.relatam(array['nova1', 'nova2'], 0) as p1 \gset
select is(tests.analise(:'p1'), 'pendente false - -', 'antes do mínimo: sem análise e sem causa');
select tests.relatam(array['nova3'], 0) \g /dev/null
select is(tests.analise(:'p1'), 'pendente true publicacao contas_novas', 'só contas novas: a causa entra com a análise, e o motivo continua publicacao');
select criado_em as em1 from app.analise_causa where problema_id = :'p1' \gset
select tests.em('2026-12-10 13:00-03');
select tests.relatam(array['nova4'], 0) \g /dev/null
select is((select criado_em from app.analise_causa where problema_id = :'p1'), :'em1'::timestamptz, 'outro relato com a análise aberta: a causa é a da entrada');
savepoint aberta;
select tests.relatam(array['velha1'], 0) \g /dev/null
select is(tests.analise(:'p1'), 'aberto false - -', 'conta antiga publica: a causa sai');
rollback to aberta;

-- análise de antes desta migração: sem causa, e continua assim
delete from app.analise_causa where problema_id = :'p1';
select tests.relatam(array['nova5'], 0) \g /dev/null
select is(tests.analise(:'p1'), 'pendente true publicacao -', 'análise já aberta sem causa: relato novo não inventa uma');
select tests.equipe();
select is(tests.item(tests.pub(:'p1'))->>'causa_rotulo' || ' ' || (tests.item(tests.pub(:'p1')) ? 'causa_detalhe'), 'Publicação em análise false', 'fila: sem causa, o texto geral e nenhuma chave');
select is(admin_sinal_detalhe(tests.pub(:'p1'))->>'explicacao', 'As contribuições vieram só de contas novas ou as respostas se dividiram. A equipe decide se a ocorrência é publicada.', 'detalhe: sem causa, as duas possibilidades');
select admin_decidir_problema(:'p1', 'publicacao', 'recusar', 'Teste', admin_sinal_detalhe(tests.pub(:'p1'))->'estado_esperado', gen_random_uuid()) \g /dev/null
select is((select (x->>'causa_rotulo') || ' ' || (x ? 'causa_detalhe') from tests.no_historico(null, :'p1') x), 'Publicação em análise false', 'histórico: sem causa, o texto geral');
rollback to aberta;

-- ===== o que a equipe vê =====
select tests.equipe();
select is((select concat_ws('|', x->>'causa', x->>'causa_rotulo', x->>'causa_detalhe') from tests.item(tests.pub(:'p1')) x), 'publicacao|Só contas novas|contas_novas', 'fila: a causa específica');
select is((select concat_ws('|', x->>'causa', x->>'motivo_fila', x->>'causa_rotulo', x->>'causa_detalhe', x->>'explicacao') from admin_sinal_detalhe(tests.pub(:'p1')) x),
  'publicacao|publicacao|Só contas novas|contas_novas|Os relatos que contam vieram só de contas novas. A equipe decide se a ocorrência é publicada.', 'detalhe: a causa específica, com o mesmo motivo_fila');
select is(admin_ocorrencia_ficha(:'p1')->'moderacao'->'itens'->0->>'causa_detalhe', 'contas_novas', 'ficha: no bloco moderacao');
select ok(tests.item(tests.pub(:'p1'), jsonb_build_object('busca', b)) is not null, 'busca acha por: ' || b) from unnest(array['so contas novas', 'publicacao em analise']) b;
select ok(tests.item(tests.pub(:'p1'), '{"busca":"respostas divididas"}') is null, 'e não acha por outra causa');
select ok(admin_sinal_detalhe(tests.pub(:'p1'))->'estado_esperado' = (select app.problema_estado(pr) from problemas pr where id = :'p1')
          and admin_sinal_detalhe(tests.pub(:'p1'))->'estado_esperado' ->> 'analise_motivo' = 'publicacao', 'estado esperado: o de sempre, sem a causa');

-- ===== decidir e recomeçar =====
savepoint decidir;
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p1', 'publicacao', 'recusar', 'Teste', admin_sinal_detalhe(tests.pub(:'p1'))->'estado_esperado')), 'ok', 'recusar com o estado do detalhe');
select is(tests.analise(:'p1'), 'pendente false - -', 'recusar tira a causa');
select is((select concat_ws('|', x->>'causa', x->>'causa_rotulo', x->>'causa_detalhe', x->>'causa_detalhe_rotulo') from tests.no_historico(null, :'p1') x), 'publicacao|Publicação em análise|contas_novas|Só contas novas', 'histórico: o motivo que a pessoa viu ao decidir');
select is(jsonb_array_length(admin_fila_listar('{"busca":"publicacao em analise"}', 'historico', null, 'recentes', 1)->'itens'), 1, 'o motivo geral também acha');
select ok(jsonb_array_length(admin_fila_listar('{"busca":"so contas novas"}', 'historico', null, 'recentes', 1)->'itens') = 1 and jsonb_array_length(admin_fila_listar('{"busca":"divididas"}', 'historico', null, 'recentes', 1)->'itens') = 0, 'e a busca do histórico acha por ele');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p1', 'publicacao', 'recusar', 'Teste', (select app.problema_estado(pr) from problemas pr where id = :'p1'))), 'nao_elegivel', 'e não há mais o que decidir');
select tests.em('2026-12-10 14:00-03');
select tests.relatam(array['nova6'], 0) \g /dev/null
select is(tests.analise(:'p1'), 'pendente true publicacao contas_novas', 'relato novo recomeça a análise, com a causa da nova entrada');
rollback to decidir;
select tests.equipe();
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p1', 'publicacao', 'aprovar', 'Teste', admin_sinal_detalhe(tests.pub(:'p1'))->'estado_esperado')), 'ok', 'aprovar com o estado do detalhe');
select is(tests.analise(:'p1'), 'aberto false - -', 'aprovar tira a causa');
rollback to decidir;
select tests.em('2027-03-10 12:00-03');
select app.expirar_pendentes() \g /dev/null
select is(tests.analise(:'p1'), 'expirado false - -', 'vencer tira a causa');
rollback to decidir;
-- a mesma ocorrência troca de motivo: a causa é só da publicação
update problemas set analise_motivo = 'resolucao' where id = :'p1';
select is(tests.causa(:'p1'), null, 'outro motivo de análise não herda a causa');
rollback to decidir;

-- ===== entrada: respostas divididas =====
update config set valor = 1 where chave = 'validacao_sorteio';
select tests.relatam(array['velha1'], 3000) as p2 \gset
select tests.respondem(:'p2', array['velha2', 'velha3'], array['velha4', 'velha5']);
select is(tests.analise(:'p2'), 'pendente true publicacao respostas_divididas', 'empate no sorteio: a outra causa, com o mesmo motivo');
select tests.equipe();
select is((select concat_ws('|', x->>'causa_rotulo', x->>'causa_detalhe', x->>'explicacao') from admin_sinal_detalhe(tests.pub(:'p2')) x),
  'Respostas divididas|respostas_divididas|As respostas dos moradores sorteados se dividiram entre Sim e Não. A equipe decide se a ocorrência é publicada.', 'detalhe: respostas divididas');
select is(tests.item(tests.pub(:'p2'))->>'causa_rotulo', 'Respostas divididas', 'fila: respostas divididas');
select app.recalcular_problema(:'p2') \g /dev/null
select is(tests.analise(:'p2'), 'pendente true publicacao respostas_divididas', 'o recálculo que mantém a análise mantém a causa');
-- recusada, volta com relato novo por outro caminho
savepoint troca;
select admin_decidir_problema(:'p2', 'publicacao', 'recusar', 'Teste', admin_sinal_detalhe(tests.pub(:'p2'))->'estado_esperado', gen_random_uuid()) \g /dev/null
select is(tests.causa(:'p2'), null, 'recusada: sem causa');
update config set valor = 0 where chave = 'validacao_sorteio';
update perfis set criado_em = '2026-12-08' where id = tests.id('velha1');
select tests.em('2026-12-10 14:00-03');
select tests.relatam(array['nova8', 'nova9'], 3000) \g /dev/null
select is(tests.causa(:'p2'), 'contas_novas', 'recomeçou por outro motivo: vale o de agora');
rollback to troca;
-- sorteio com relato só de conta nova: a maioria de Sim também para em contas novas
select tests.relatam(array['nova7'], 6000) as p3 \gset
select tests.respondem(:'p3', array['velha6', 'velha7'], '{}');
select is(tests.analise(:'p3'), 'pendente true publicacao contas_novas', 'com o sorteio: relato só de conta nova');

-- ===== banir e reverter (0520) =====
savepoint banir;
update config set valor = 0 where chave = 'validacao_sorteio';
select tests.equipe();
select (admin_penalidade_aplicar(tests.id('nova3'), 'banimento', null, 'Teste', gen_random_uuid())->>'penalidade_id')::bigint as pen \gset
select is(tests.analise(:'p1'), 'pendente true publicacao contas_novas', 'pré: com quatro relatos, banir uma ainda deixa o mínimo');
select (admin_penalidade_aplicar(tests.id('nova4'), 'banimento', null, 'Teste', gen_random_uuid())->>'penalidade_id')::bigint as pen2 \gset
select is(tests.analise(:'p1'), 'pendente false - -', 'o banimento encerra a análise: a causa sai');
select admin_penalidade_reverter(:'pen2', 'Teste', (select versao from app.penalidades where id = :'pen2'), gen_random_uuid()) \g /dev/null
select is(tests.analise(:'p1'), 'pendente true publicacao contas_novas', 'a reversão reabre a análise, com a causa');
rollback to banir;
update config set valor = 0 where chave = 'validacao_sorteio';
select tests.relatam(array['velha10', 'velha11', 'velha12'], 9000) as p4 \gset
select is(tests.analise(:'p4'), 'aberto false - -', 'pré: publicada por relatos');
update config set valor = 1 where chave = 'validacao_sorteio';
select tests.equipe();
select (admin_penalidade_aplicar(tests.id('velha10'), 'banimento', null, 'Teste', gen_random_uuid())->>'penalidade_id')::bigint as pen \gset
select tests.respondem(:'p4', array['velha13', 'velha14'], array['velha15', 'velha16']);
select is(tests.analise(:'p4'), 'pendente true publicacao respostas_divididas', 'caída, foi para análise durante o banimento');
select tests.equipe();
select admin_penalidade_reverter(:'pen', 'Teste', (select versao from app.penalidades where id = :'pen'), gen_random_uuid()) \g /dev/null
select is(tests.analise(:'p4'), 'aberto false - -', 'a reversão que devolve a publicação tira a causa');
rollback to banir;

-- ===== o cidadão nunca vê =====
select is((select string_agg(n.nspname || '.' || p.proname, ' ' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('app', 'public') and p.prosrc ~ 'analise_causa'),
  'public.admin_decidir_problema public.admin_fila_listar app.avaliar_pendente app.esquecer_analise_causa app.fila_filtrada app.fila_item_json app.gravar_analise_causa app.moderacao_linhas app.tentar_publicar', 'só a fila, a decisão e a exportação leem a causa, e só a entrada e o fim da análise a gravam');
select ok(c.relrowsecurity and not has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate') and not has_table_privilege('authenticated', c.oid, 'select,insert,update,delete,truncate'), 'tabela fechada')
  from pg_class c where c.oid = 'app.analise_causa'::regclass;
select is(has_schema_privilege('anon', 'app', 'usage')::int + has_schema_privilege('authenticated', 'app', 'usage')::int + (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('gravar_analise_causa', 'esquecer_analise_causa', 'fila_deslocamentos', 'causa_da_conta', 'velocidade_exibida', 'fila_itens', 'fila_filtrada', 'fila_item_json')
              and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0, 'funções internas: nenhum cliente executa');
select is((select count(*)::int from information_schema.columns where table_schema = 'public' and column_name ~ 'causa'), 0, 'nenhuma coluna nova em public');
select tests.como(tests.id('nova1'));
select ok(detalhe_problema(:'p1')::text !~ 'contas_novas|contas novas|causa|analise', 'detalhe do cidadão, também o de quem relatou, não diz nada');
select ok((select coalesce(jsonb_agg(to_jsonb(x)), '[]')::text !~ 'contas_novas|causa|analise' from problemas_proximos('buraco', tests.lat(0), tests.lng(), tests.lat(0), tests.lng()) x), 'nem a busca de próximas');
select is(tests.erro('select 1 from app.analise_causa'), '42501', 'nem lendo a tabela');
select tests.como_admin_db();

-- ===== deslocamento na linha =====
create function tests.evento(p_quem text, p_em timestamptz, p_km float8, p_tipo text default 'relato') returns uuid language plpgsql as $$
declare v_pr uuid; v_id uuid;
begin
  insert into problemas (categoria, ponto, status, criado_em) values ('arvore', app.ponto_de(tests.lat(p_km * 1000), tests.lng()), 'aberto', p_em) returning id into v_pr;
  insert into ciclos (problema_id, numero, inicio) values (v_pr, 1, p_em);
  if p_tipo = 'relato' then
    insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em) select v_pr, 1, tests.id(p_quem), 'arvore', ponto, p_em from problemas where id = v_pr returning id into v_id;
  else
    insert into confirmacoes_resolucao (problema_id, ciclo, usuario_id, criado_em) values (v_pr, 1, tests.id(p_quem), p_em) returning id into v_id;
  end if;
  return v_id;
end; $$;
create function tests.conta(p_quem text) returns text language sql as $$ select 'conta:' || tests.id(p_quem) $$;
select tests.em('2026-12-11 12:00-03');
delete from app.deslocamentos_pendentes;
select tests.evento('velha20', '2026-12-10 23:59-03', 0) as e1, tests.evento('velha20', '2026-12-11 00:01-03', 9, 'confirmacao') as e2 \gset
select tests.evento('velha21', '2026-12-11 10:00-03', 0), tests.evento('velha21', '2026-12-11 10:00:40-03', 5) \g /dev/null
select app.varrer_deslocamentos() \g /dev/null
select tests.equipe();
select is((tests.item(tests.conta('velha20'))->'deslocamento') - 'metros'::text, jsonb_build_object('minutos', 2, 'dia', '2026-12-11', 'de_evento', 'relato:' || :'e1', 'ate_evento', 'confirmacao:' || :'e2', 'tambem', '[]'::jsonb),
  'linha: minutos, os dois eventos e o dia de Jundiaí em que o trecho termina');
select ok(abs((tests.item(tests.conta('velha20'))->'deslocamento'->>'metros')::numeric - 9000) < 100, 'e a distância');
select is(tests.item(tests.conta('velha21'))->'deslocamento'->'minutos', '0'::jsonb, 'mesmo minuto: zero, e não nulo');
select ok(tests.item(tests.conta('velha20'))::text !~ '"(lat|lng|ponto)"', 'sem coordenada');
select ok(not (tests.item(tests.pub(:'p1')) ? 'deslocamento'), 'linha sem deslocamento: nenhuma chave');
-- vários trechos: o mais recente; outros sinais: em "Também", sem repetir
select tests.evento('velha20', '2026-12-11 11:00-03', 9), tests.evento('velha20', '2026-12-11 11:01-03', 0) \g /dev/null
select tests.em('2026-12-11 12:05-03');
select app.varrer_deslocamentos() \g /dev/null
insert into sinais_suspeita (usuario_id, regra, detalhe, criado_em) values
  (tests.id('velha20'), 'rajada', '{"acoes":6,"minutos":3}', '2026-12-11 12:30-03'), (tests.id('velha20'), 'rajada', '{"acoes":7,"minutos":3}', '2026-12-11 12:31-03'),
  (tests.id('velha20'), 'confirmacao_em_massa', '{"confirmacoes":7}', '2026-12-11 12:20-03'), (tests.id('velha21'), 'rajada', '{"acoes":6,"minutos":3}', '2026-12-11 12:30-03');
insert into app.sinais_revisao (sinal_id, decisao, motivo) select id, 'sem_restricao', 'visto' from sinais_suspeita where usuario_id = tests.id('velha21') and regra = 'rajada';
update perfis set em_observacao = true, observacao_desde = '2026-12-11 12:20-03' where id = tests.id('velha20');
select tests.equipe();
select is((select concat_ws('|', x->>'causa', x->>'causa_rotulo', x->'deslocamento'->>'minutos', x->'deslocamento'->'tambem') from tests.item(tests.conta('velha20')) x),
  'deslocamento|Deslocamento atípico|1|["Ações em sequência", "Confirmações em massa"]', 'com outros sinais, o deslocamento é o motivo; os outros, do mais recente, sem repetir');
select is((select (x->>'data_fila')::timestamptz from tests.item(tests.conta('velha20')) x), '2026-12-11 12:31-03'::timestamptz, 'a data é a do último alerta');
select is(tests.item(tests.conta('velha21'))->'deslocamento'->'tambem', '[]'::jsonb, 'sinal já revisado não entra em Também');
select ok(tests.item(tests.conta('velha20'), '{"busca":"acoes em sequencia"}') is not null and tests.item(tests.conta('velha21'), '{"busca":"acoes em sequencia"}') is null, 'busca acha pelo outro sinal pendente');
select is(admin_sinal_detalhe(tests.conta('velha20'))->>'causa', 'deslocamento', 'detalhe: o mesmo motivo da linha');
select is(admin_sinal_detalhe(tests.conta('velha20'))->'deslocamento', tests.item(tests.conta('velha20'))->'deslocamento', 'e o mesmo trecho da linha');
select is((select jsonb_agg((s->'evidencia') - 'metros'::text order by s->>'criado_em') from jsonb_array_elements(admin_sinal_detalhe(tests.conta('velha20'))->'contas'->0->'sinais') s where s->>'regra' = 'deslocamento'),
  (select jsonb_agg(jsonb_build_object('minutos', s.detalhe->'minutos', 'de_evento', s.detalhe->'de_evento', 'ate_evento', s.detalhe->'ate_evento') order by s.criado_em) from sinais_suspeita s where s.usuario_id = tests.id('velha20') and s.regra = 'deslocamento'),
  'cada sinal de deslocamento diz os dois eventos dele');
select ok(not exists (select 1 from jsonb_array_elements(admin_sinal_detalhe(tests.conta('velha20'))->'contas'->0->'sinais') s where s->>'regra' <> 'deslocamento' and (s->'evidencia') ?| array['de_evento', 'ate_evento']), 'os outros sinais, não');
-- o histórico diz o mesmo motivo da fila, qualquer que seja o sinal mais novo; a sanção também
savepoint sancao;
select admin_penalidade_aplicar(tests.id('velha20'), 'suspensao', 7, 'Teste', gen_random_uuid()) \g /dev/null
select is((select concat_ws('|', x->>'item', x->>'tipo', x->>'causa_rotulo') from tests.no_historico(tests.id('velha20')) x), tests.conta('velha20') || '|conta|Deslocamento atípico', 'suspender: o histórico diz o motivo da fila');
rollback to sancao;
select tests.equipe();
-- sem observação, com um deslocamento mais antigo que o sinal de grupo: o item da conta é o do deslocamento
insert into sinais_suspeita (usuario_id, regra, detalhe, criado_em) values (tests.id('velha21'), 'problema_falso', jsonb_build_object('problema_id', :'p1'), '2026-12-11 12:40-03');
select is(app.penalidade_origem(tests.id('velha21')), jsonb_build_object('item', tests.conta('velha21'), 'tipo', 'conta', 'causa', 'deslocamento'), 'e aponta o item da conta que está na fila');
rollback to sancao;
select tests.equipe();
select is(app.penalidade_origem(tests.id('velha1')), null, 'conta sem sinal: sem item');
select is(array[app.causa_da_conta(array['rajada', 'deslocamento', 'grupinho']), app.causa_da_conta(array['rajada', 'grupinho']), app.causa_da_conta(null)], array['deslocamento', 'rajada', null], 'uma regra só: deslocamento, ou o mais recente');
select tests.em('2026-12-11 12:40-03');
select gen_random_uuid() as op \gset
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, %L)', tests.id('velha20'), 'manter', 'Teste',
    (select array_agg(s::uuid) from jsonb_array_elements_text((select d->'sinais' from jsonb_array_elements(c->'decisoes_permitidas') d where d->>'decisao' = 'manter')) s), c->'estado_esperado', :'op')), 'ok', 'decidir a conta com o que o detalhe devolve')
  from (select admin_sinal_detalhe(tests.conta('velha20'))->'contas'->0 as c) x;
select ok(tests.item(tests.conta('velha20')) is null, 'e ela sai da fila');
select is((select concat_ws('|', x->>'causa', x->>'causa_rotulo', x->>'rotulo') from tests.no_historico(tests.id('velha20')) x), 'deslocamento|Deslocamento atípico|Observação mantida', 'histórico: o motivo que estava na linha');
select is((select x->>'causa_rotulo' from jsonb_array_elements(admin_contas_em_observacao(1)->'itens') x where x->>'conta_id' = tests.id('velha20')::text), 'Deslocamento atípico', 'em observação sem pendência: o mesmo motivo do histórico');
-- ===== em observação sem pendência: o motivo é o que a última decisão gravou, só desta observação =====
savepoint motivo;
create function tests.decide(p_quem text, p_decisao text) returns text language sql as $$
  select admin_decidir_conta(pf.id, p_decisao, 'Teste', (select array_agg(s.sinal_id) from app.sinais_pendentes() s where s.usuario_id = pf.id), app.conta_estado(pf), gen_random_uuid())->>'caso'
    from perfis pf where pf.id = tests.id(p_quem)
$$;
-- lista, detalhe e última linha do histórico
create function tests.motivos(p_quem text) returns text language sql as $$
  select concat_ws('|', (select x->>'causa' from jsonb_array_elements(admin_contas_em_observacao(1)->'itens') x where x->>'conta_id' = tests.id(p_quem)::text),
                   admin_sinal_detalhe(tests.conta(p_quem))->>'causa', tests.no_historico(tests.id(p_quem))->>'causa')
$$;
select tests.em('2026-12-12 10:00-03');
select tests.evento(q, '2026-12-12 09:00-03', 0), tests.evento(q, '2026-12-12 09:01-03', 9) from unnest(array['velha26', 'velha27', 'velha28']) q \g /dev/null
select app.varrer_deslocamentos() \g /dev/null
select tests.equipe();
select is(tests.decide('velha26', 'liberar') || ' ' || tests.decide('velha28', 'liberar') || ' ' || tests.decide('velha27', 'manter'), 'sem_restricao sem_restricao colocada', 'dois deslocamentos descartados, e um que levou à observação');
select is(tests.motivos('velha27'), 'deslocamento|deslocamento|deslocamento', 'colocada: o motivo gravado, e não a própria decisão da equipe');
select tests.em('2026-12-13 10:00-03');
select app.colocar_em_observacao(tests.id('velha26'), 'rajada', '{"acoes":6,"minutos":3}') \g /dev/null
select is(tests.decide('velha26', 'manter'), 'mantida', 'depois do descarte, outro sinal pôs a conta em observação, e a equipe manteve');
select is(tests.motivos('velha26'), 'rajada|rajada|rajada', 'mantida: o deslocamento descartado não volta como motivo; lista, detalhe e histórico iguais');
insert into sinais_suspeita (usuario_id, regra, detalhe, criado_em) values (tests.id('velha28'), 'confirmacao_em_massa', '{"confirmacoes":7}', app.agora());
select is(tests.decide('velha28', 'manter'), 'colocada', 'e outra, a equipe colocou');
select is(tests.motivos('velha28'), 'confirmacao_em_massa|confirmacao_em_massa|confirmacao_em_massa', 'colocada depois de um descarte: também');
-- liberada e, depois, em observação de novo: o que valeu na primeira não vale na segunda
select is(tests.decide('velha26', 'liberar') || ' ' || tests.decide('velha27', 'liberar'), 'liberada liberada', 'as duas são liberadas');
select tests.em('2026-12-14 10:00-03');
select app.colocar_em_observacao(tests.id(q), 'confirmacao_em_massa', '{"confirmacoes":7}') from unnest(array['velha26', 'velha27']) q \g /dev/null
-- revisão das funções antigas, sem motivo na auditoria
insert into app.sinais_revisao (sinal_id, decisao, motivo) select id, 'mantida', 'antiga' from sinais_suspeita where usuario_id = tests.id('velha27') and criado_em = app.agora();
select is(split_part(tests.motivos('velha27'), '|', 1) || ' ' || split_part(tests.motivos('velha27'), '|', 2), 'confirmacao_em_massa confirmacao_em_massa', 'observação nova sem decisão com motivo: o sinal dela, e não o da anterior');
select is(tests.decide('velha26', 'manter'), 'mantida', 'e a outra é mantida outra vez');
select is(tests.motivos('velha26'), 'confirmacao_em_massa|confirmacao_em_massa|confirmacao_em_massa', 'observação nova mantida: o motivo dela');
-- sem decisão com motivo, o sinal mais recente que ninguém descartou
select app.colocar_em_observacao(tests.id('velha29'), 'rajada', '{"acoes":6,"minutos":3}') \g /dev/null
insert into sinais_suspeita (usuario_id, regra, detalhe, criado_em) values (tests.id('velha29'), 'confirmacao_em_massa', '{"confirmacoes":7}', app.agora() + interval '1 minute');
insert into app.sinais_revisao (sinal_id, decisao, motivo) select id, case regra when 'rajada' then 'mantida' else 'sem_restricao' end, 'antiga' from sinais_suspeita where usuario_id = tests.id('velha29');
select is(tests.motivos('velha29'), 'rajada|rajada', 'sem decisão com motivo: o sinal mais recente, menos os descartados');
rollback to motivo;
-- ===== acima do limite nunca aparece igual a ele =====
select is(array[app.velocidade_exibida(162.24), app.velocidade_exibida(120), app.velocidade_exibida(120.04), app.velocidade_exibida(120.06), app.velocidade_exibida(null)], array[162.2, 120, 120.04, 120.1, null], 'uma casa, menos quando ela esconderia o limite');
savepoint limite;
select tests.evento('velha25', '2026-12-11 10:00-03', 0), tests.evento('velha25', '2026-12-11 10:00:30-03', 2.0004 * 111320 / 110746.5) \g /dev/null
select ok(bool_and(v > 120 and v < 120.05), 'atividade e trechos: 120,0x não vira 120') from (
  select (admin_conta_atividade(tests.id('velha25'), 'tudo')->'alertas'->0->>'kmh_margem')::numeric union all select (admin_conta_trechos(tests.id('velha25'), '2026-12-11')->'trechos'->0->>'kmh_margem')::numeric) x(v);
rollback to limite;
-- ===== o item aberto da atividade: situação, descrição e registro da ocorrência =====
savepoint ativ;
create function tests.ativ(p_quem text, p_evento text) returns jsonb language sql as $$
  select x from jsonb_array_elements(admin_conta_atividade(tests.id(p_quem), 'tudo')->'itens') x where x->>'evento' = p_evento
$$;
select problema_id as pr_e1 from relatos where id = :'e1' \gset
select problema_id as pr_e2 from confirmacoes_resolucao where id = :'e2' \gset
update relatos set descricao = 'Do próprio relato' where id = :'e1';
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em, descricao, oculto)
select pr.id, 1, tests.id(q), 'arvore', pr.ponto, h::timestamptz, d, o from problemas pr, (values ('velha22', '2026-12-10 08:00-03', 'Ocultado', true), ('velha23', '2026-12-10 09:00-03', 'Primeiro à vista', false), ('velha24', '2026-12-10 10:00-03', 'Segundo', false)) v(q, h, d, o)
 where pr.id in (:'pr_e1', :'pr_e2');
insert into vistos (problema_id, usuario_id, dia, criado_em) values (:'pr_e1', tests.id('velha23'), '2026-12-11', '2026-12-11 09:00-03') returning id as visto \gset
select is((select x->>'descricao' from tests.ativ('velha20', 'relato:' || :'e1') x), 'Do próprio relato', 'relato: a descrição que a conta escreveu, e não a de outro morador');
update relatos set oculto = true where id = :'e1';
select is((select (x->>'descricao') || ' ' || (x->>'oculto') from tests.ativ('velha20', 'relato:' || :'e1') x), 'Do próprio relato true', 'relato que a moderação ocultou: vem dito');
update relatos set oculto = false where id = :'e1';
select is((select x->>'descricao' from tests.ativ('velha20', 'confirmacao:' || :'e2') x), 'Primeiro à vista', 'conserto: a do primeiro relato que não foi ocultado');
select is((select x - array['criado_em', 'dia', 'protocolo'] from tests.ativ('velha23', 'apoio:' || :'visto') x),
  jsonb_build_object('evento', 'apoio:' || :'visto', 'tipo', 'apoio', 'problema_id', :'pr_e1', 'categoria', 'arvore', 'bairro', (select b.nome from bairros b join problemas pr on pr.bairro_id = b.id where pr.id = :'pr_e1'), 'alerta', false, 'ponto', null,
                     'situacao', 'aberto', 'registrado_em', (select criado_em from problemas where id = :'pr_e1'), 'descricao', 'Primeiro à vista'), 'apoio: os mesmos três campos, sem ponto e sem nada de quem relatou');
select is((select count(*)::int from jsonb_array_elements(admin_conta_atividade(tests.id('velha20'), 'tudo')->'itens') x join problemas pr on pr.id = (x->>'problema_id')::uuid
            where x->>'situacao' is distinct from app.situacao_painel(pr) or (x->>'registrado_em')::timestamptz <> pr.criado_em), 0, 'situação e registro de todos: os do painel');
update problemas set status = 'pendente', analise_recusada_em = app.agora() where id = :'pr_e1';
select is((select x->>'situacao' from tests.ativ('velha20', 'relato:' || :'e1') x), (select app.situacao_painel(pr) from problemas pr where id = :'pr_e1'), 'também a recusada');
delete from relatos where problema_id = :'pr_e2';
select ok((select x ? 'descricao' and x->'descricao' = 'null' from tests.ativ('velha20', 'confirmacao:' || :'e2') x), 'sem relato à vista: nula, e a tela diz que não há');
rollback to ativ;

update perfis set excluido = true, apelido = null where id = (select usuario_id from sinais_suspeita where regra = 'deslocamento' and usuario_id <> tests.id('velha20') limit 1);
select is((select count(*)::int from jsonb_array_elements(admin_fila_listar('{}', 'pendentes', 'conta', 'recentes', 1)->'itens') x where x ? 'deslocamento'), 0, 'conta excluída: nem linha nem trecho');

select * from finish();
rollback;
