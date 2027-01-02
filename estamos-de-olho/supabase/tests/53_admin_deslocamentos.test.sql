begin;
\ir _helpers.psql
select plan(73);

-- Deslocamentos (lote 05, D3 e D16): a conta do contrato (metros × 0,06 / (minutos + 1) > 120), a ordem dos eventos, o
-- sinal que só entra na fila, a fila de avaliação que nunca atrapalha o cidadão e as duas leituras auditadas.
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave = 'admin_exige_mfa';

create function tests.membro(p_uid uuid, p_nome text, p_matriz jsonb) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  select p_uid, u.email, p_nome, 'personalizado', 'vinculado' from auth.users u where u.id = p_uid returning id into v_id;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select v_id, e.key, true, e.value ~ 'W', e.value ~ 'X' from jsonb_each_text(p_matriz) e;
  return v_id;
end; $$;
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
create function tests.erro_como(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $$
declare v text;
begin
  perform tests.como(p_uid, p_aal);
  v := tests.erro(p_sql);
  perform tests.como_admin_db();
  return v;
end; $$;
-- um relato (ou, com p_tipo, uma confirmação) a p_km ao norte, no instante dado
create function tests.evento(p_uid uuid, p_em timestamptz, p_km float8, p_tipo text default 'relato') returns uuid language plpgsql as $$
declare v_pr uuid; v_id uuid;
begin
  insert into problemas (categoria, ponto, status, criado_em) values ('buraco', app.ponto_de(tests.lat(p_km * 1000), tests.lng()), 'aberto', p_em) returning id into v_pr;
  insert into ciclos (problema_id, numero, inicio) values (v_pr, 1, p_em);
  if p_tipo = 'relato' then
    insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em) select v_pr, 1, p_uid, 'buraco', ponto, p_em from problemas where id = v_pr returning id into v_id;
  else
    insert into confirmacoes_resolucao (problema_id, ciclo, usuario_id, criado_em) values (v_pr, 1, p_uid, p_em) returning id into v_id;
  end if;
  return v_id;
end; $$;
create function tests.tre(p_uid uuid) returns text language sql as $$
  select coalesce(string_agg(minutos || ' ' || alerta, ',' order by o), '') from app.trechos(p_uid, '-infinity', 'infinity') with ordinality t(de, ate, metros, minutos, kmh, alerta, o)
$$;
create function tests.sinais(p_uid uuid) returns int language sql as $$ select count(*)::int from sinais_suspeita where usuario_id = p_uid and regra = 'deslocamento' $$;

select tests.criar_usuario(x, true, '2026-01-01') from unnest(array['mod53', 'sem53', 'cid53', 'a53', 'b53', 'c53', 'd53', 'e53', 'f53', 'g53', 'ex53', 'ban53']) x;
select id as u_mod from perfis where apelido = 'mod53' \gset
select id as u_sem from perfis where apelido = 'sem53' \gset
select id as u_cid from perfis where apelido = 'cid53' \gset
select id as a from perfis where apelido = 'a53' \gset
select id as b from perfis where apelido = 'b53' \gset
select id as c from perfis where apelido = 'c53' \gset
select id as d from perfis where apelido = 'd53' \gset
select id as e from perfis where apelido = 'e53' \gset
select id as f from perfis where apelido = 'f53' \gset
select id as g from perfis where apelido = 'g53' \gset
select id as ex from perfis where apelido = 'ex53' \gset
select id as ban from perfis where apelido = 'ban53' \gset
select tests.membro(:'u_mod', 'Modera', '{"lista":"R","moderacao":"R"}') as m_mod \gset
select tests.membro(:'u_sem', 'Só lista', '{"lista":"RW"}') as m_sem \gset

-- ===== a conta =====
select is(app.deslocamento_kmh(2000, 0), 120::numeric, '2.000 m no mesmo minuto: 120 com a margem');
select is(app.deslocamento_atipico(2000, 0), false, 'igual a 120 não alerta');
select is(app.deslocamento_atipico(2000.1, 0), true, 'acima alerta, também no mesmo minuto');
select is(app.deslocamento_atipico(20000, 9), false, '20 km em 9 minutos: igual a 120');
select is(app.deslocamento_atipico(20001, 9), true, 'um metro a mais alerta');
select is(app.deslocamento_atipico(0, 0), false, 'ponto repetido');

-- ===== pares =====
select tests.evento(:'a', '2026-12-20 10:00:50-03', 0), tests.evento(:'a', '2026-12-20 10:01:05-03', 3) \g /dev/null
select is(tests.tre(:'a'), '1 false', 'os segundos não contam: 10h00m50 e 10h01m05 são um minuto, e 3 km não alertam');
select tests.evento(:'a', '2026-12-20 10:01:59-03', 6) \g /dev/null
select is(tests.tre(:'a'), '1 false,0 true', 'mesmo minuto, 3 km: alerta');
select tests.evento(:'b', '2026-12-20 10:00-03', 0), tests.evento(:'b', '2026-12-20 10:00-03', 0) \g /dev/null
select is((select concat_ws(' ', metros, minutos, alerta) from app.trechos(:'b', '-infinity', 'infinity')), '0 0 f', 'mesmo ponto e mesma hora: 0 m, sem alerta');
-- confirmação usa o ponto do problema
select tests.evento(:'c', '2026-12-20 10:00-03', 0), tests.evento(:'c', '2026-12-20 10:05-03', 13, 'confirmacao') \g /dev/null
select is((select string_agg(tipo, ',') from app.eventos_da_conta(:'c', '-infinity', 'infinity')), 'relato,confirmacao', 'relatos e confirmações, na ordem da hora');
select is(tests.tre(:'c'), '5 true', '13 km em 5 minutos: alerta');
select ok((select abs(metros - 13000) < 100 from app.trechos(:'c', '-infinity', 'infinity')), 'distância em linha reta até o ponto do problema');
-- evento atrasado: a ordem é a da hora, e os pares são refeitos
select tests.evento(:'c', '2026-12-20 10:02-03', 0.5) \g /dev/null
select is(tests.tre(:'c'), '2 false,3 true', 'evento atrasado entre os dois: os pares mudam');
-- vistos e sorteios não entram
insert into vistos (problema_id, usuario_id, dia, criado_em) select id, :'b', '2026-12-20', '2026-12-20 10:01-03' from problemas where ST_Distance(ponto, app.ponto_de(tests.lat(13000), tests.lng())) < 50;
insert into sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, criado_em, expira_em, resposta, respondida_em)
select :'b', id, 1, 'publicar', true, '2026-12-20 10:02-03', '2026-12-20 10:30-03', 'sim', '2026-12-20 10:02-03' from problemas where ST_Distance(ponto, app.ponto_de(tests.lat(13000), tests.lng())) < 50;
select is((select count(*)::int from app.eventos_da_conta(:'b', '-infinity', 'infinity')), 2, 'apoio e pergunta sorteada ficam fora');
select is(tests.tre(:'b'), '0 false', 'e não fazem trecho');
-- virada de dia em Jundiaí (22h de Brasília já é outro dia em UTC)
select tests.evento(:'d', '2026-12-19 21:30-03', 0), tests.evento(:'d', '2026-12-19 23:59-03', 0.1), tests.evento(:'d', '2026-12-20 00:01-03', 9) \g /dev/null
select is(tests.tre(:'d'), '149 false,2 true', 'o par cruza a meia-noite');

-- ===== sinal na fila, sem restrição =====
select is((select count(*)::int from sinais_suspeita), 0, 'relatar e confirmar só enfileiram: nenhum sinal na hora');
select ok((select count(*) from app.deslocamentos_pendentes where usuario_id = :'c') > 0, 'a conta fica na fila de avaliação');
select is(app.varrer_deslocamentos(), 3, 'o cron grava um sinal por trecho: a, c e d');
select is((select count(*)::int from app.deslocamentos_pendentes), 0, 'e esvazia a fila');
select is((select detalhe - 'metros' from sinais_suspeita where usuario_id = :'c'),
          (select jsonb_build_object('de_evento', de_evento, 'ate_evento', ate_evento, 'minutos', 3) from app.trechos(:'c', '-infinity', 'infinity') where alerta), 'o sinal aponta os dois eventos');
select is((select jsonb_typeof(detalhe->'metros') from sinais_suspeita where usuario_id = :'c'), 'number', 'e a distância');
select is((select count(*)::int from sinais_suspeita where detalhe::text ~* '\m(lat|lng|point)\M|23\.1|46\.8'), 0, 'sem ponto exato no sinal');
select is((select count(*)::int from perfis where em_observacao), 0, 'ninguém entra em observação (D16)');
select is((select count(*)::int from app.penalidades), 0, 'nem recebe penalidade');
select is((select string_agg(tipo || ' ' || causa, ',') from app.fila_itens() where usuario_id = :'c'), 'conta deslocamento', 'entra na fila de contas');
select is(app.avaliar_deslocamentos(:'c'), 0, 'avaliar de novo não repete o sinal');
select tests.evento(:'c', '2026-12-20 10:06-03', 0) \g /dev/null
select is(app.varrer_deslocamentos(), 1, 'trecho novo, sinal novo');
select is((select count(*)::int from app.fila_itens() where usuario_id = :'c'), 1, 'e um item só por conta');
-- revisado não volta; o que veio antes de uma liberação também não
insert into app.sinais_revisao (sinal_id, decisao, motivo) select id, 'sem_restricao', 'visto' from sinais_suspeita where usuario_id = :'c';
select is(app.avaliar_deslocamentos(:'c'), 0, 'trecho já revisado não volta');
select is((select count(*)::int from app.fila_itens() where usuario_id = :'c'), 0, 'a conta sai da fila');
select tests.evento(:'e', '2026-12-20 10:00-03', 0), tests.evento(:'e', '2026-12-20 10:01-03', 9) \g /dev/null
update perfis set liberada_em = '2026-12-21 10:00-03' where id = :'e';
select is(app.avaliar_deslocamentos(:'e'), 0, 'trecho anterior à última liberação não alerta');
select tests.evento(:'ban', '2026-12-20 10:00-03', 0), tests.evento(:'ban', '2026-12-20 10:01-03', 9), tests.evento(:'ex', '2026-12-20 10:00-03', 0), tests.evento(:'ex', '2026-12-20 10:01-03', 9) \g /dev/null
update perfis set banido = true where id = :'ban';
update perfis set excluido = true, apelido = null where id = :'ex';
select is(app.varrer_deslocamentos(), 0, 'conta banida ou excluída não é avaliada');
select is((select count(*)::int from sinais_suspeita where usuario_id in (:'ban', :'ex')), 0, 'nem ganha sinal');
select throws_ok(format($$insert into sinais_suspeita (usuario_id, regra, detalhe) select usuario_id, regra, detalhe from sinais_suspeita where id = %L$$, (select id from sinais_suspeita where usuario_id = :'d')), '23505', null, 'o banco não aceita o mesmo trecho duas vezes');
select lives_ok(format($$insert into sinais_suspeita (usuario_id, regra) values (%L, %L)$$, :'g', r), 'a regra continua aceita: ' || r) from unnest(array['decisao_equipe', 'rajada', 'problema_falso']) r;

-- evento atrasado que desfaz o par: o alerta sem revisão sai da fila; o revisado fica como registro
savepoint atrasado;
select tests.evento(:'g', '2026-12-20 10:00-03', 0), tests.evento(:'g', '2026-12-20 10:10-03', 23) \g /dev/null
select is(app.varrer_deslocamentos(), 1, 'pré: 23 km em 10 minutos entra na fila');
savepoint sem_revisao;
select tests.evento(:'g', '2026-12-20 10:05-03', 11.5) \g /dev/null
select is((select tests.tre(:'g')), '5 false,5 false', 'pré: o evento atrasado desfaz o par');
select is(app.varrer_deslocamentos(), 0, 'nenhum sinal novo');
select is(tests.sinais(:'g') || ' ' || (select count(*) from app.fila_itens() where usuario_id = :'g'), '0 0', 'o alerta que não existe mais sai da fila');
rollback to sem_revisao;
insert into app.sinais_revisao (sinal_id, decisao, motivo) select id, 'sem_restricao', 'visto' from sinais_suspeita where usuario_id = :'g' and regra = 'deslocamento';
select tests.evento(:'g', '2026-12-20 10:05-03', 11.5) \g /dev/null
select app.varrer_deslocamentos() \g /dev/null
select is(tests.sinais(:'g'), 1, 'o que a equipe já revisou continua');
rollback to atrasado;
-- banida antes da varredura: a reversão a devolve à avaliação
update perfis set banido = false where id = :'ban';
select is(app.varrer_deslocamentos(), 1, 'fim do banimento: o deslocamento perdido no meio é avaliado');
rollback to atrasado;
-- uma conta com defeito não some da fila nem segura as outras
select tests.evento(:'f', '2026-12-20 10:00-03', 0), tests.evento(:'f', '2026-12-20 10:01-03', 9), tests.evento(:'g', '2026-12-20 10:00-03', 0), tests.evento(:'g', '2026-12-20 10:01-03', 9) \g /dev/null
alter table sinais_suspeita add constraint quebra check (usuario_id is distinct from current_setting('tests.quebra', true)::uuid) not valid;
select set_config('tests.quebra', :'f', true) \g /dev/null
set local client_min_messages = error;
select is(app.varrer_deslocamentos(), 1, 'com defeito em uma, a outra é avaliada');
select is((select count(*)::int from app.deslocamentos_pendentes where usuario_id = :'f'), 1, 'e a que falhou volta para a fila');
select set_config('tests.quebra', gen_random_uuid()::text, true) \g /dev/null
select is(app.varrer_deslocamentos(), 1, 'na volta seguinte, dá certo');
rollback to atrasado;

-- ===== o cidadão nunca percebe =====
savepoint gatilho;
update config set valor = 0 where chave = 'admin_exige_mfa';
select is((select count(*)::int from pg_trigger where tgname = 'enfileirar_deslocamento' and tgtype & 1 = 0), 2, 'gatilho por comando nas duas tabelas');
alter table app.deslocamentos_pendentes add constraint quebra check (usuario_id is null) not valid;
select tests.relatar_em(:'f', 'arvore', 0) as pf \gset
select is((select count(*)::int from relatos where problema_id = :'pf'), 1, 'a fila com defeito não impede o relato');
rollback to gatilho;
select is((select schedule || ' | ' || command from cron.job where jobname = 'varrer-deslocamentos'), '*/5 * * * * | select app.varrer_deslocamentos()', 'cron de cinco minutos');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('eventos_da_conta', 'trechos', 'avaliar_deslocamentos', 'varrer_deslocamentos', 'enfileirar_deslocamento', 'conta_do_painel')
              and has_function_privilege('authenticated', p.oid, 'execute')), 0, 'funções internas: nenhum cliente executa');
select ok(not has_table_privilege('authenticated', 'app.deslocamentos_pendentes', 'select,insert'), 'nem toca a fila');

-- ===== leituras =====
create temp table leituras as select * from (values
  ('atividade', format('select admin_conta_atividade(%L, %L)', :'c', 'tudo')), ('trechos', format('select admin_conta_trechos(%L, %L)', :'c', '2026-12-20'))) v(nome, comando);
grant select on leituras to authenticated;
select is(tests.erro_como(:'u_cid', comando) || ' ' || tests.erro_como(:'u_sem', comando) || ' ' || tests.erro_como(:'u_mod', comando, 'aal1'), 'sem_permissao sem_permissao mfa_necessario', nome || ': só com moderação R') from leituras;
select is((select count(*)::int from app.admin_auditoria where acao = 'consulta'), 0, 'negativa não registra consulta');
select tests.ator(:'u_mod');
insert into vistos (problema_id, usuario_id, dia, criado_em) select problema_id, :'c', '2026-12-20', '2026-12-20 11:00-03' from relatos where usuario_id = :'a' limit 1;
select admin_conta_atividade(:'c', 'tudo') as at \gset
select is(:'at'::jsonb->'contagens', '{"relatos":3,"confirmacoes":1,"apoios":1,"alertas":2}'::jsonb, 'atividade: contagens');
select is((select string_agg(i->>'tipo' || case when i->'ponto' = 'null' then '-' else '+' end || case when (i->>'alerta')::boolean then '!' else '' end, ' ' order by o) from jsonb_array_elements(:'at'::jsonb->'itens') with ordinality t(i, o)),
          'apoio- relato+! confirmacao+! relato+! relato+', 'da mais recente para a mais antiga; o apoio tem hora e não tem ponto');
select is((select array_agg((admin_conta_atividade(:'c', x)->>'total')::int order by o) from unnest(array['tudo', 'relatos', 'confirmacoes', 'alerta']) with ordinality t(x, o)), array[5, 3, 1, 3], 'os quatro grupos');
select is(:'at'::jsonb->'alertas'->0->>'dia', '2026-12-20', 'cada alerta diz o dia, para abrir o trecho certo');
select is(((x).objeto_tipo, (x).objeto_id, (x).area, (x).contexto->>'rotulo')::text, format('(conta,%s,moderacao,"Abriu a atividade da conta")', :'c'), 'consulta de conta na auditoria')
  from (select a as x from app.admin_auditoria a where acao = 'consulta' order by id limit 1) t;
select is(tests.erro(format('select admin_conta_atividade(%L, %L, %s)', :'c', g, d)), 'parametros_invalidos', 'atividade: recusa ' || g || ' ' || d) from (values ('outro', 30), ('tudo', 0), ('tudo', 366)) v(g, d);
select admin_conta_trechos(:'d', '2026-12-20') as tr \gset
select is((select string_agg((p->>'do_dia') || ':' || (p->>'tipo'), ' ' order by o) from jsonb_array_elements(:'tr'::jsonb->'pontos') with ordinality t(p, o)), 'false:relato true:relato', 'trechos do dia: o evento da véspera entra para fechar o par da meia-noite');
select is(jsonb_array_length(:'tr'::jsonb->'trechos') || ' ' || (:'tr'::jsonb->'trechos'->0->>'alerta') || ' ' || (:'tr'::jsonb->'trechos'->0->>'minutos'), '1 true 2', 'e o par aparece no dia em que termina');
select is((admin_conta_trechos(:'d', '2026-12-19')->'trechos'->0->>'alerta'), 'false', 'a véspera tem só o par dela');
select is((:'tr'::jsonb->>'incerteza_m')::int, (2 * (app.cfg('raio_presenca_m') + app.cfg('precisao_max_m')))::int, 'incerteza: duas vezes o raio de presença mais o GPS');
select is(((x).objeto_tipo, (x).contexto->>'dia')::text, '(trecho,2026-12-19)', 'consulta de trecho na auditoria') from (select a as x from app.admin_auditoria a order by id desc limit 1) t;
select is((select count(*)::int from app.admin_auditoria where (coalesce(contexto::text, '') || coalesce(antes::text, '') || coalesce(depois::text, '')) ~ '23\.1|46\.8|\m(lat|lng)\M'), 0, 'nenhum ponto exato na auditoria');
select is(tests.erro(format('select admin_conta_trechos(%L, null)', :'c')), 'parametros_invalidos', 'trechos: sem dia');
select is(tests.erro(format('select admin_conta_atividade(%L, %L)', x, 'tudo')) || ' ' || tests.erro(format('select admin_conta_trechos(%L, %L)', x, '2026-12-20')), 'nao_encontrado nao_encontrado', 'conta excluída ou que não existe') from unnest(array[:'ex', gen_random_uuid()]::uuid[]) x;
select is(:'at'::text ~ '@teste.local', false, 'sem e-mail');

select * from finish();
rollback;
