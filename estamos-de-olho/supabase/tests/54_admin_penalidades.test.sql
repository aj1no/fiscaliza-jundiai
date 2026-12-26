begin;
\ir _helpers.psql
select plan(120);

-- Penalidades (lote 05, D6): limites, recusas, término do servidor, substituição, expiração, reversão, idempotência,
-- auditoria, leitura e função antiga. Os efeitos no aplicativo do cidadão estão no 55.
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
create function tests.aplicar(p_uid uuid, p_tipo text, p_dias int default null, p_op uuid default gen_random_uuid(), p_motivo text default 'Motivo de teste') returns jsonb language sql as $$
  select admin_penalidade_aplicar(p_uid, p_tipo, p_dias, p_motivo, p_op)
$$;
create function tests.erro_aplicar(p_uid uuid, p_tipo text, p_dias int default null, p_motivo text default 'x') returns text language sql as $$
  select tests.erro(format('select admin_penalidade_aplicar(%L, %L, %L, %L, gen_random_uuid())', p_uid, p_tipo, p_dias, p_motivo))
$$;
create function tests.ativa(p_uid uuid) returns app.penalidades language sql as $$ select app.penalidade_ativa(p_uid) $$;
create function tests.reverter(p_id bigint, p_versao int, p_op uuid default gen_random_uuid(), p_motivo text default 'Engano da equipe') returns jsonb language sql as $$
  select admin_penalidade_reverter(p_id, p_motivo, p_versao, p_op)
$$;
create function tests.auditorias(p_uid uuid) returns text language sql as $$
  select coalesce(string_agg(a.acao, ',' order by a.id), '') from app.admin_auditoria a
   where a.objeto_tipo = 'conta' and a.objeto_id = p_uid::text and a.area = 'penalidades' and a.acao <> 'consulta'
$$;
create function tests.ultima() returns app.admin_auditoria language sql as $$ select * from app.admin_auditoria order by id desc limit 1 $$;
create function tests.lista(p jsonb default '{}', p_pagina int default 1) returns jsonb language sql as $$ select admin_penalidades_listar(p, p_pagina) $$;

select tests.criar_usuario(x, true, '2026-01-01') from unnest(array['dono54', 'pen54', 'pen54b', 'ler54', 'mod54', 'cid54', 'a54', 'b54', 'c54', 'd54', 'e54', 'f54', 'g54', 'h54', 'i54', 'ex54']) x;
select id as dono from perfis where apelido = 'dono54' \gset
select id as u_pen from perfis where apelido = 'pen54' \gset
select id as u_pen2 from perfis where apelido = 'pen54b' \gset
select id as u_ler from perfis where apelido = 'ler54' \gset
select id as u_mod from perfis where apelido = 'mod54' \gset
select id as u_cid from perfis where apelido = 'cid54' \gset
select id as a from perfis where apelido = 'a54' \gset
select id as b from perfis where apelido = 'b54' \gset
select id as c from perfis where apelido = 'c54' \gset
select id as d from perfis where apelido = 'd54' \gset
select id as e from perfis where apelido = 'e54' \gset
select id as f from perfis where apelido = 'f54' \gset
select id as g from perfis where apelido = 'g54' \gset
select id as h from perfis where apelido = 'h54' \gset
select id as i from perfis where apelido = 'i54' \gset
select id as ex from perfis where apelido = 'ex54' \gset
select tests.membro(:'dono', 'Dona', '{}') as m_dono \gset
select app.definir_proprietario('dono54@teste.local');
select tests.membro(:'u_pen', 'Penaliza', '{"lista":"R","moderacao":"R","penalidades":"RW"}') as m_pen \gset
select tests.membro(:'u_pen2', 'Penaliza dois', '{"lista":"R","moderacao":"R","penalidades":"RW"}') as m_pen2 \gset
select tests.membro(:'u_ler', 'Lê penalidades', '{"lista":"R","moderacao":"R","penalidades":"R"}') as m_ler \gset
select tests.membro(:'u_mod', 'Modera', '{"lista":"R","moderacao":"RW"}') as m_mod \gset

-- ===== portão =====
create temp table portoes(nome text, comando text, letra text);
grant select on portoes to authenticated;
insert into portoes values
  ('aplicar', format('select admin_penalidade_aplicar(%L, %L, 1, %L, gen_random_uuid())', gen_random_uuid(), 'suspensao', 'x'), 'w'),
  ('reverter', format('select admin_penalidade_reverter(0, %L, 1, gen_random_uuid())', 'x'), 'w'),
  ('listar', 'select admin_penalidades_listar(''{}'', 1)', 'r'),
  ('detalhe', 'select admin_penalidade_detalhe(0)', 'r');
select is(tests.erro_como(:'u_cid', comando), 'sem_permissao', nome || ': cidadão') from portoes order by nome;
select is(tests.erro_como(:'u_mod', comando), 'sem_permissao', nome || ': moderação sem penalidades') from portoes order by nome;
select is(tests.erro_como(:'u_pen', comando, 'aal1'), 'mfa_necessario', nome || ': sem a segunda etapa') from portoes order by nome;
select is(tests.erro_como(:'u_ler', comando), case when letra = 'w' then 'sem_permissao' when nome = 'listar' then 'ok' else 'nao_encontrado' end, nome || ': só leitura') from portoes order by nome;
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname ~ '^admin_penalidade' and p.prosecdef
              and not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute')
              and p.proconfig @> array['search_path=public, app, extensions, pg_temp']), 4, 'as quatro: security definer, search_path fixo, sem visitante');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('penalidade_ativa', 'exigir_sem_sancao', 'conta_pode_agir', 'encerrar_penalidades', 'encerrar_penalidade', 'aplicar_penalidade',
                                                      'penalidade_json', 'recalcular_problema', 'recalcular_problema_regra', 'reavaliar_problemas', 'devolver_pontos', 'penalidade_origem')
              and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
              and p.proname <> 'recalcular_problema_regra'), 0, 'funções internas: nenhum cliente executa');
select is((select count(*)::int from pg_class where oid in ('app.penalidades'::regclass, 'app.penalidade_pontos'::regclass) and relrowsecurity), 2, 'tabelas com RLS');
select ok(not has_table_privilege(r, t, 'select,insert,update,delete'), r || ' não toca ' || t)
  from unnest(array['anon', 'authenticated']) r, unnest(array['app.penalidades', 'app.penalidade_pontos']) t;

select tests.ator(:'u_pen');
-- ===== limites =====
select is(tests.erro_aplicar(:'a', 'suspensao', x), 'dias_invalidos', 'dias ' || coalesce(x::text, 'nulo') || ': recusado') from unnest(array[0, 366, -1, null]) x;
-- como o PostgREST: o corpo JSON é lido com os tipos da assinatura de verdade. Se p_dias virasse numeric, isto passaria a aceitar
select is(tests.erro((select format('select admin_penalidade_aplicar(%s) from jsonb_to_record(%L) as x(%s)', string_agg('x.' || a.nome, ', ' order by a.o),
                                    jsonb_build_object('p_usuario', :'a', 'p_tipo', 'suspensao', 'p_dias', 1.5, 'p_motivo', 'x', 'p_operacao', gen_random_uuid()),
                                    string_agg(a.nome || ' ' || format_type(p.proargtypes[a.o - 1], null), ', ' order by a.o))
                        from pg_proc p cross join lateral unnest(p.proargnames) with ordinality a(nome, o) where p.proname = 'admin_penalidade_aplicar')), '22P02', '1,5 dia: recusado pela assinatura da função');
select is(tests.erro_aplicar(:'a', 'banimento', 3), 'dias_invalidos', 'banimento não tem prazo');
select is(tests.erro_aplicar(:'a', 'castigo', 3), 'parametros_invalidos', 'tipo desconhecido');
select is(tests.erro_aplicar(:'a', 'suspensao', 3, m), 'motivo_obrigatorio', 'motivo vazio ou longo demais') from unnest(array[null, '  ', repeat('x', 501)]) m;
select is(tests.erro(format('select admin_penalidade_aplicar(%L, %L, 1, %L, null)', :'a', 'suspensao', 'x')), 'operacao_obrigatoria', 'sem operação');
select is(tests.erro_aplicar(gen_random_uuid(), 'banimento'), 'nao_encontrado', 'conta que não existe');
select is((select count(*)::int from app.penalidades where usuario_id = :'a'), 0, 'nenhuma recusa grava penalidade');
select is((select count(*)::int from app.admin_auditoria where area = 'penalidades' and objeto_id = :'a'), 0, 'nem auditoria');

-- ===== suspensão =====
select tests.aplicar(:'a', 'suspensao', 1, '54000000-0000-4000-8000-000000000001') as r1 \gset
select is((:'r1'::jsonb->>'termina_em')::timestamptz, '2026-12-23 15:30-03'::timestamptz, '1 dia: o término é o do servidor');
select is(array[(:'r1'::jsonb->>'inicio')::timestamptz, (:'r1'::jsonb->>'agora')::timestamptz], array['2026-12-22 15:30-03', '2026-12-22 15:30-03']::timestamptz[], 'início e agora do servidor');
select is((tests.aplicar(:'b', 'suspensao', 365)->>'termina_em')::timestamptz, '2027-12-22 15:30-03'::timestamptz, '365 dias');
select is(((tests.ativa(:'a')).tipo, (tests.ativa(:'a')).dias, (tests.ativa(:'a')).aplicada_por, (tests.ativa(:'a')).motivo)::text,
          format('(suspensao,1,%s,"Motivo de teste")', :'u_pen'), 'a linha guarda quem, quanto e por quê');
select is(tests.erro_aplicar(:'a', 'suspensao', 5), 'ja_penalizada', 'suspensão sobre suspensão ativa');
-- a mesma operação devolve o mesmo resultado; outro pedido ou outra pessoa, não
select is(tests.aplicar(:'a', 'suspensao', 1, '54000000-0000-4000-8000-000000000001'), :'r1'::jsonb, 'operação repetida: mesma resposta');
select is(tests.auditorias(:'a'), 'suspensao', 'operação repetida: uma linha de auditoria');
select is(tests.erro(format('select tests.aplicar(%L, %L, 2, %L)', :'a', 'suspensao', '54000000-0000-4000-8000-000000000001')), 'operacao_reutilizada', 'outros dias na mesma operação');
select tests.ator(:'u_pen2');
select is(tests.erro(format('select tests.aplicar(%L, %L, 1, %L)', :'a', 'suspensao', '54000000-0000-4000-8000-000000000001')), 'operacao_reutilizada', 'outra pessoa na mesma operação');
select tests.ator(:'u_pen');
select is(((x).acao, (x).area, (x).objeto_tipo, (x).motivo, (x).depois->>'tipo', (x).depois->>'dias', (x).contexto->>'rotulo', (x).ator_nome)::text,
          '(suspensao,penalidades,conta,"Motivo de teste",suspensao,1,"Conta suspensa",Penaliza)', 'auditoria da suspensão')
  from (select a as x from app.admin_auditoria a where objeto_id = :'a' and acao = 'suspensao') t;

-- ===== equipe =====
select is(tests.erro_aplicar(x, t, case t when 'suspensao' then 1 end), 'alvo_da_equipe', 'equipe: ' || t || ' recusado')
  from unnest(array[:'dono', :'u_ler', :'u_pen']::uuid[]) x, unnest(array['suspensao', 'banimento']) t;
select is(tests.erro(format('select admin_banir(%L)', :'u_ler')), 'alvo_da_equipe', 'equipe: a função antiga também recusa');
update app.admin_equipe set ativo = false where id = :'m_mod';
select is(tests.erro_aplicar(:'u_mod', 'suspensao', 2), 'ok', 'ex-membro pode ser suspenso');
-- a conta suspensa entra de novo na equipe: o acesso ao painel volta, a suspensão continua, e ela não reverte a própria
update app.admin_equipe set ativo = true where id = :'m_mod';
insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar) values (:'m_mod', 'penalidades', true, true, false);
select is(tests.erro_como(:'u_mod', 'select admin_penalidades_listar(''{}'', 1)'), 'ok', 'suspensa que virou membro: usa o painel');
select is(tests.erro_como(:'u_mod', 'select eu_tambem_vi(gen_random_uuid())'), 'conta_suspensa', 'suspensa que virou membro: segue sem agir no aplicativo');
select is(tests.erro_como(:'u_mod', format('select admin_penalidade_reverter(%s, %L, 1, gen_random_uuid())', (tests.ativa(:'u_mod')).id, 'x')), 'alvo_da_equipe', 'ninguém reverte a própria penalidade');
select tests.ator(:'u_pen');
select is(tests.reverter((tests.ativa(:'u_mod')).id, 1)->>'tipo', 'suspensao', 'outra pessoa reverte');

-- ===== banimento sobre suspensão =====
select is(((r->>'tipo'), r->'termina_em' = 'null'::jsonb)::text, '(banimento,t)', 'banimento não tem término') from (select tests.aplicar(:'a', 'banimento') as r) t;
select is((select string_agg(concat_ws(':', tipo, encerrada_motivo, versao), ' ' order by id) from app.penalidades where usuario_id = :'a'), 'suspensao:substituida:2 banimento:1', 'a suspensão fica como substituída');
select is(tests.auditorias(:'a'), 'suspensao,banimento', 'a substituição está na linha do banimento');
select is((tests.ultima()).antes->>'suspensao_substituida', (select id::text from app.penalidades where usuario_id = :'a' and tipo = 'suspensao'), 'e diz qual suspensão terminou');
select is(tests.erro_aplicar(:'a', t, d), 'ja_penalizada', t || ' sobre banimento') from (values ('banimento', null::int), ('suspensao', 3)) v(t, d);
select is(tests.erro(format('select tests.reverter(%s, 2)', (select id from app.penalidades where usuario_id = :'a' and tipo = 'suspensao'))), 'penalidade_mudou', 'suspensão substituída não se reverte');

-- ===== reversão =====
select (tests.ativa(:'a')).id as p_a \gset
select is(tests.erro(format('select tests.reverter(%s, 9)', :p_a)), 'penalidade_mudou', 'versão antiga');
select is(tests.erro(format('select tests.reverter(%s, null)', :p_a)), 'penalidade_mudou', 'sem versão');
select is(tests.erro(format('select tests.reverter(%s, 1, gen_random_uuid(), %L)', :p_a, ' ')), 'motivo_obrigatorio', 'reversão sem motivo');
select is(tests.erro('select tests.reverter(0, 1)'), 'nao_encontrado', 'penalidade que não existe');
select tests.reverter(:p_a, 1, '54000000-0000-4000-8000-000000000002') as rv \gset
select is(tests.reverter(:p_a, 1, '54000000-0000-4000-8000-000000000002'), :'rv'::jsonb, 'reversão repetida: mesma resposta');
select is(tests.erro(format('select tests.reverter(%s, 2)', :p_a)), 'penalidade_mudou', 'já revertida');
select is((select concat_ws('|', tipo, motivo, motivo_reversao, encerrada_motivo, revertida_por = :'u_pen', versao, banido) from app.penalidades p join perfis pf on pf.id = p.usuario_id where p.id = :p_a),
          'banimento|Motivo de teste|Engano da equipe|revertida|t|2|f', 'a decisão original fica, com a reversão ao lado');
select is(tests.auditorias(:'a'), 'suspensao,banimento,reversao', 'a reversão está na auditoria, uma vez');
select is((tests.ativa(:'a')).id, null, 'a suspensão substituída não volta com a reversão do banimento');

-- ===== expiração pela hora do servidor =====
select tests.aplicar(:'c', 'suspensao', 1) \g /dev/null
select (tests.ativa(:'c')).id as p_c \gset
select tests.em('2026-12-23 15:29:59-03');
select is((tests.ativa(:'c')).id, :p_c::bigint, 'um segundo antes: ativa');
select tests.em('2026-12-23 15:30-03');
select is((tests.ativa(:'c')).id, null, 'na hora do término: já não vale, sem o cron');
select is(tests.erro(format('select tests.reverter(%s, 1)', :p_c)), 'penalidade_mudou', 'reverter depois do término');
select is((admin_penalidade_detalhe(:p_c)->>'situacao'), 'encerrada', 'o detalhe já diz encerrada antes do cron');
-- nova suspensão antes de o cron passar: a vencida é registrada primeiro
select is(tests.erro_aplicar(:'c', 'suspensao', 2), 'ok', 'suspender de novo antes do cron');
select is(tests.auditorias(:'c'), 'suspensao,expiracao,suspensao', 'a que venceu é registrada antes da nova');
select tests.aplicar(:'d', 'suspensao', 1) \g /dev/null
select tests.em('2026-12-24 15:31-03');
select set_config('request.jwt.claims', '', true);
select is(app.encerrar_penalidades(), 1, 'o cron registra a que venceu');
select is(app.encerrar_penalidades(), 0, 'e só uma vez');
select is(((tests.ultima()).acao, (tests.ultima()).ator, (tests.ultima()).objeto_id, (tests.ultima()).area)::text, format('(expiracao,,%s,penalidades)', :'d'), 'expiração na auditoria, sem ator');
select is((select concat_ws(' ', encerrada_motivo, encerrada_em = termina_em, versao) from app.penalidades where usuario_id = :'d'), 'expirou t 2', 'encerrada na hora do término');
select is((select schedule || ' | ' || command from cron.job where jobname = 'encerrar-penalidades'), '* * * * * | select app.encerrar_penalidades()', 'cron de um minuto');
select is(app.conta_marcador(:'d'), (tests.ultima()).id, 'a expiração muda o marcador da conta');

-- ===== leitura =====
select tests.ator(:'u_pen');
select tests.aplicar(:'d', 'suspensao', 1, gen_random_uuid(), 'Fotos repetidas') \g /dev/null
select tests.aplicar(:'e', 'banimento') \g /dev/null
select tests.aplicar(:'ex', 'banimento') \g /dev/null
select tests.aplicar(:'h', 'suspensao', 9) \g /dev/null
select tests.como(:'ex'); select excluir_minha_conta(); select tests.como_admin_db();
select tests.ator(:'u_ler');
-- ativas: b (365), c (2 dias, até 25/12 15h30), d (1 dia), h (9) e e (banida). a excluída não aparece em lugar nenhum
select is(tests.lista()->'contagens', '{"ativas":5,"suspensas":4,"banidas":1,"encerradas":5,"expiram_24h":2,"revertidas":2}'::jsonb, 'contagens de cada aba');
select is((select array_agg((tests.lista(jsonb_build_object('aba', x))->>'total')::int order by o) from unnest(array['ativas', 'suspensas', 'banidas', 'encerradas', 'expiram_24h', 'revertidas']) with ordinality t(x, o)),
          array[5, 4, 1, 5, 2, 2], 'cada aba tem o total do cartão');
select is((select array_agg(i->'conta'->>'apelido' order by o) from jsonb_array_elements(tests.lista('{"ordem":"vencimento"}')->'itens') with ordinality t(i, o)),
          array['c54', 'd54', 'h54', 'b54', 'e54'], 'por vencimento, banimento no fim');
select is((tests.lista('{"busca":"FOTOS repetidas"}')->>'total')::int, 1, 'busca pelo motivo');
select is((tests.lista('{"busca":"engano","aba":"encerradas"}')->>'total')::int, 2, 'busca pelo motivo da reversão');
select is(tests.lista(jsonb_build_object('busca', '#' || left(:'e', 8)))->'itens'->0->'conta'->>'conta_id', :'e', 'busca pelo número da conta');
select is((tests.lista(jsonb_build_object('busca', '#' || left(:'e', 7)))->>'total')::int, 0, 'o número é exato');
select is((select count(*)::int from unnest(array['ativas', 'banidas', 'encerradas']) x where tests.lista(jsonb_build_object('aba', x))::text like '%' || :'ex' || '%'), 0, 'conta excluída não aparece');
select is(tests.erro(format('select admin_penalidade_detalhe(%s)', (select id from app.penalidades where usuario_id = :'ex'))), 'nao_encontrado', 'nem no detalhe');
select tests.ator(:'u_pen');
select is(tests.erro(format('select tests.reverter(%s, 1)', (select id from app.penalidades where usuario_id = :'ex'))), 'nao_encontrado', 'nem se reverte');
select is(tests.erro_aplicar(:'ex', 'suspensao', 1), 'nao_encontrado', 'nem recebe outra');
select is(tests.erro(format('select tests.lista(%L)', x)), 'parametros_invalidos', 'filtro inválido: ' || x) from unnest(array['{"aba":"outra"}', '{"ordem":"outra"}', '[]']) x;
select is(tests.lista('{}', 9)->'itens', '[]'::jsonb, 'página depois do fim');
select is((select jsonb_agg(h->>'acao' order by o) from jsonb_array_elements(admin_penalidade_detalhe(:p_a)->'historico') with ordinality t(h, o)), '["banimento", "reversao"]'::jsonb, 'detalhe: a história desta penalidade');
select is((select (d->>'aplicada_por_nome', d->>'revertida_por_nome', d->>'situacao', d->>'pode_reverter')::text from (select admin_penalidade_detalhe(:p_a) as d) t), '(Penaliza,Penaliza,revertida,false)', 'detalhe: quem aplicou e quem reverteu');
select is(tests.lista()::text ~ '@teste.local', false, 'sem e-mail');
-- cada abertura do detalhe fica na auditoria (D22), sem invalidar a tela de ninguém
select app.conta_marcador(:'a') as marca \gset
select count(*) as consultas from app.admin_auditoria where acao = 'consulta' \gset
select admin_penalidade_detalhe(:p_a) \g /dev/null
select is((select count(*)::int from app.admin_auditoria where acao = 'consulta') - :consultas, 1, 'abrir o detalhe registra uma consulta');
select is(((tests.ultima()).objeto_tipo, (tests.ultima()).objeto_id, (tests.ultima()).area, (tests.ultima()).contexto->>'rotulo')::text, format('(conta,%s,penalidades,"Abriu a penalidade da conta")', :'a'), 'da conta, na área Penalidades');
select is(app.conta_marcador(:'a'), :marca::bigint, 'e não muda o marcador da conta');

-- ===== vínculo com a fila =====
insert into sinais_suspeita (usuario_id, regra, detalhe) values (:'f', 'rajada', '{"acoes":20,"minutos":5}');
update perfis set em_observacao = true, observacao_desde = app.agora() where id = :'f';
select tests.aplicar(:'f', 'suspensao', 3) \g /dev/null
select is((select concat_ws('|', contexto->>'item', contexto->>'tipo', contexto->>'causa') from app.admin_auditoria where objeto_id = :'f' and acao = 'suspensao'), 'conta:' || :'f' || '|conta|rajada', 'a sanção cita o item pendente da conta');
select is((select origem_item from app.penalidades where usuario_id = :'f'), 'conta:' || :'f', 'e a linha também');
select is((admin_fila_listar('{}', 'historico', null, 'recentes', 1)->'itens'->0->>'acao'), 'suspensao', 'e entra no histórico da fila');
select ok(exists (select 1 from app.fila_itens() where usuario_id = :'f'), 'suspender não revisa os sinais: a conta segue na fila');
select tests.aplicar(:'f', 'banimento') \g /dev/null
select ok(not exists (select 1 from app.fila_itens() where usuario_id = :'f'), 'banida sai da fila');

-- banida que alguém vincula à equipe: sem painel até outra pessoa reverter
select tests.membro(:'e', 'Banida vinculada', '{"lista":"R","penalidades":"RW"}') as m_e \gset
select is(tests.erro_como(:'e', 'select admin_penalidades_listar(''{}'', 1)'), 'sem_permissao', 'banida vinculada à equipe: não usa o painel');
select tests.ator(:'u_pen');
select tests.reverter((tests.ativa(:'e')).id, 1) \g /dev/null
select is(tests.erro_como(:'e', 'select admin_penalidades_listar(''{}'', 1)'), 'ok', 'depois da reversão, usa');
select tests.ator(:'u_pen');

-- ===== função antiga =====
select is(tests.erro(format('select admin_banir(%L)', :'g')), 'ok', 'admin_banir continua valendo');
select is((select concat_ws('|', tipo, motivo) from app.penalidades where usuario_id = :'g'), 'banimento|Função antiga, sem motivo informado', 'e cria a penalidade');
select is((tests.ultima()).contexto->>'funcao', 'admin_banir', 'a auditoria diz que veio da função antiga');
select is(tests.erro(format('select admin_banir(%L)', :'g')), 'ok', 'banir de novo pela função antiga não falha, como antes');
select is(tests.auditorias(:'g'), 'banimento', 'e não repete o registro');

select * from finish();
rollback;
