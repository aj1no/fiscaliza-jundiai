begin;
\ir _helpers.psql
select plan(55);

-- Auditoria do painel (lote 02, D22): admin_registrar_acesso, admin_auditoria_listar e
-- admin_auditoria_item. Só o dono lê; a leitura não se registra; a trilha é só de acréscimo.
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave = 'admin_exige_mfa';

create function tests.membro(p_uid uuid, p_nome text, p_perfil text, p_matriz jsonb) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  select p_uid, u.email, p_nome, p_perfil, 'vinculado' from auth.users u where u.id = p_uid
  returning id into v_id;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select v_id, e.key, true, e.value ~ 'W', e.value ~ 'X' from jsonb_each_text(p_matriz) e;
  return v_id;
end;
$$;
create function tests.ator(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function tests.lista(p_filtros jsonb, p_pagina int default 1, p_tamanho int default 10) returns jsonb language sql as $$
  select admin_auditoria_listar(p_filtros, p_pagina, p_tamanho)
$$;
create function tests.ids(p jsonb) returns bigint[] language sql as $$
  select coalesce(array_agg((i->>'id')::bigint order by o), '{}') from jsonb_array_elements(p->'itens') with ordinality x(i, o)
$$;

select tests.criar_usuario('a43_dono') as u_dono \gset
select tests.criar_usuario('a43_mod') as u_mod \gset
select tests.criar_usuario('a43_cid') as u_cid \gset
select app.definir_proprietario('a43_dono@teste.local') as m_dono \gset
select tests.membro(:'u_mod', 'Moderadora Ana', 'moderacao',
                    '{"geral":"R","mapa":"R","lista":"RW","moderacao":"RW","penalidades":"R","comunidade":"R"}') as m_mod \gset
select tests.problema_aberto() as p1 \gset
select protocolo as proto1 from problemas where id = :'p1' \gset

-- ===== registrar acesso (D22) =====
select max(id) as a0 from app.admin_auditoria \gset
select tests.como(:'u_mod');
select lives_ok($$ select admin_registrar_acesso('moderacao', null, null) $$, 'registrar: área com R');
select lives_ok(format($$ select admin_registrar_acesso('lista', 'problema', %L) $$, :'p1'), 'registrar: ficha aberta');
select throws_ok($$ select admin_registrar_acesso('estatisticas', null, null) $$, 'P0001', 'sem_permissao', 'registrar: área sem R');
select throws_ok($$ select admin_registrar_acesso('equipe', null, null) $$, 'P0001', 'sem_permissao', 'registrar: equipe só o dono');
select throws_ok($$ select admin_registrar_acesso('administradores', null, null) $$, 'P0001', 'parametros_invalidos',
                 'registrar: área desconhecida');
select throws_ok(format($$ select admin_registrar_acesso('lista', 'problema', %L) $$, repeat('x', 101)), 'P0001', 'parametros_invalidos',
                 'registrar: id do objeto longo demais');
select tests.como_aal1(:'u_mod');
select throws_ok($$ select admin_registrar_acesso('moderacao', null, null) $$, 'P0001', 'mfa_necessario', 'registrar: aal1');
select tests.como(:'u_cid');
select throws_ok($$ select admin_registrar_acesso('geral', null, null) $$, 'P0001', 'sem_permissao', 'registrar: cidadão');
select tests.como_anon();
select throws_ok($$ select admin_registrar_acesso('geral', null, null) $$, '42501', null, 'registrar: visitante não executa');
select tests.como(:'u_dono');
select lives_ok($$ select admin_registrar_acesso('equipe', null, null) $$, 'registrar: o dono registra a equipe');
select tests.como_admin_db();
select is((select count(*)::int from app.admin_auditoria where id > :a0), 3, 'registrar: só as chamadas permitidas gravam');
select is((select (acao, area, ator, ator_nome, fase)::text from app.admin_auditoria where id > :a0 order by id limit 1),
          format('(consulta,moderacao,%s,"Moderadora Ana",concluida)', :'u_mod'), 'registrar: consulta com ator e nome');
select is((select (objeto_tipo, objeto_id, protocolo)::text from app.admin_auditoria where id > :a0 and objeto_tipo = 'problema'),
          format('(problema,%s,%s)', :'p1', :proto1), 'registrar: ficha com o protocolo do problema');

-- ===== linhas para listar: datas, atores, ações e textos =====
select tests.ator(:'u_mod');
select tests.em('2026-12-22 09:00-03');
select app.auditar(gen_random_uuid(), 'recusa', 'moderacao', 'problema', :'p1', :proto1, null, null,
                   'Relato duplicado na Avenida São João', '{"rotulo":"Relato recusado"}') as l_hoje1 \gset
select tests.em('2026-12-22 08:00-03');
select app.auditar(gen_random_uuid(), 'aprovacao', 'moderacao', 'problema', :'p1', :proto1, null, null, null,
                   '{"rotulo":"Relato aprovado"}') as l_hoje2 \gset
select tests.em('2026-12-20 12:00-03');
select app.auditar(gen_random_uuid(), 'banimento', 'penalidades', 'conta', 'c0ffee12', null, null, null,
                   'Fotos ofensivas', '{"rotulo":"Conta banida","alvo":"Conta #c0ffee12"}') as l_3d \gset
select tests.em('2026-12-10 12:00-03');
select app.auditar(gen_random_uuid(), 'configuracao', 'configuracoes', 'config', 'relatos_para_publicar', null,
                   '{"valor":3}', '{"valor":4}', null, '{"rotulo":"Limiar alterado"}') as l_12d \gset
select tests.em('2026-11-01 12:00-03');
select app.auditar(gen_random_uuid(), 'decisao', 'moderacao', 'relato', 'r1', null, null, null, null, '{"rotulo":"Relato ocultado"}') as l_antigo \gset
-- 23h30 de ontem em São Paulo já é hoje em UTC (02h30): o dia conta no fuso de São Paulo.
select tests.em('2026-12-21 23:30-03');
select app.auditar(gen_random_uuid(), 'decisao', 'moderacao', 'relato', 'r2', null, null, null, null, '{"rotulo":"Ontem à noite"}') as l_ontem \gset
select tests.ator(null);
select app.auditar(null, 'decisao', null, null, null, null, null, null, null, '{"rotulo":"Sistema"}') as l_sis \gset
select tests.em('2026-12-22 15:30-03');

-- ===== listar: só o dono =====
select tests.como(:'u_mod');
select throws_ok($$ select admin_auditoria_listar('{}', 1, 10) $$, 'P0001', 'sem_permissao', 'listar: Moderação não lê a auditoria');
select tests.como_aal1(:'u_dono');
select throws_ok($$ select admin_auditoria_listar('{}', 1, 10) $$, 'P0001', 'mfa_necessario', 'listar: dono em aal1');
select tests.como_anon();
select throws_ok($$ select admin_auditoria_listar('{}', 1, 10) $$, '42501', null, 'listar: visitante não executa');
-- daqui em diante o papel continua postgres (para comparar com a tabela) e a sessão é a do dono
select tests.como_admin_db();
select tests.ator(:'u_dono');

select is((tests.lista('{}', 1, 100)->>'total')::int, (select count(*)::int from app.admin_auditoria), 'listar: tudo por padrão');
select is(tests.ids(tests.lista('{}', 1, 3)),
          (select array_agg(id order by criado_em desc, id desc) from (select id, criado_em from app.admin_auditoria
            order by criado_em desc, id desc limit 3) x), 'listar: ordem criado_em desc, id desc');
select is(tests.ids(tests.lista('{}', 2, 3)),
          (select array_agg(id order by criado_em desc, id desc) from (select id, criado_em from app.admin_auditoria
            order by criado_em desc, id desc offset 3 limit 3) x), 'listar: página 2');
select is(jsonb_array_length(tests.lista('{}')->'itens'), least(10, (select count(*)::int from app.admin_auditoria)),
          'listar: página de 10 por padrão');
select is(tests.ids(tests.lista('{"periodo":"hoje","acao":["recusa","aprovacao"]}')), array[:l_hoje1, :l_hoje2]::bigint[],
          'listar: hoje no fuso de São Paulo e filtro por ação');
select ok(not (:l_ontem = any(tests.ids(tests.lista('{"periodo":"hoje"}', 1, 100)))),
          'listar: 23h30 de ontem em São Paulo não é de hoje');
select is(tests.ids(tests.lista('{"periodo":"7","acao":"banimento"}')), array[:l_3d]::bigint[], 'listar: 7 dias');
select is(tests.ids(tests.lista('{"periodo":"7","acao":"configuracao"}')), '{}'::bigint[], 'listar: 7 dias não pega 12 dias atrás');
select is(tests.ids(tests.lista('{"periodo":"30","acao":"configuracao"}')), array[:l_12d]::bigint[], 'listar: 30 dias');
select is(tests.ids(tests.lista('{"periodo":"livre","de":"2026-11-01","ate":"2026-11-01"}')), array[:l_antigo]::bigint[],
          'listar: período livre com as duas datas inclusivas');
select ok((select bool_and((i->>'ator')::uuid = :'u_mod'::uuid) from jsonb_array_elements(
             tests.lista(format('{"ator":"%s"}', :'m_mod')::jsonb, 1, 100)->'itens') i)
          and (tests.lista(format('{"ator":"%s"}', :'m_mod')::jsonb, 1, 100)->>'total')::int
              = (select count(*)::int from app.admin_auditoria where ator = :'u_mod'),
          'listar: filtro por pessoa (id do membro)');
select is((tests.lista(format('{"ator":"%s"}', :'u_mod')::jsonb, 1, 100)->>'total')::int,
          (select count(*)::int from app.admin_auditoria where ator = :'u_mod'), 'listar: filtro por pessoa (id da conta)');
select ok(:l_sis = any(tests.ids(tests.lista('{"ator":"sistema"}', 1, 100)))
          and (tests.lista('{"ator":"sistema"}', 1, 100)->>'total')::int = (select count(*)::int from app.admin_auditoria where ator is null),
          'listar: filtro pelo sistema');
select is(tests.ids(tests.lista(format('{"busca":"%s"}', app.protocolo_texto(:proto1))::jsonb, 1, 100)),
          (select array_agg(id order by criado_em desc, id desc) from app.admin_auditoria where protocolo = :proto1),
          'listar: busca pelo protocolo JO-');
select is(tests.ids(tests.lista('{"busca":"#c0ffee"}')), array[:l_3d]::bigint[], 'listar: busca por #conta');
select is(tests.ids(tests.lista('{"busca":"avenida sao joao"}')), array[:l_hoje1]::bigint[], 'listar: busca no motivo sem acento');
select is(tests.ids(tests.lista('{"busca":"OFENSIVAS"}')), array[:l_3d]::bigint[], 'listar: busca sem diferença de maiúsculas');
select is(tests.ids(tests.lista('{"busca":"relatos_para"}')), array[:l_12d]::bigint[], 'listar: busca no alvo');
select is(tests.ids(tests.lista('{"busca":"100%"}')), '{}'::bigint[], 'listar: busca trata % como texto');
select is(tests.lista('{"periodo":"hoje","acao":["recusa","aprovacao"]}')->'dias', '[{"dia": "2026-12-22", "total": 2}]'::jsonb,
          'listar: cabeçalhos por dia com o total');
select is(tests.lista('{"periodo":"hoje","acao":"recusa"}')->'itens'->0->>'rotulo', 'Relato recusado', 'listar: item traz o rótulo');
select is(tests.lista('{"periodo":"hoje","acao":"recusa"}')->'itens'->0->>'protocolo_texto', app.protocolo_texto(:proto1),
          'listar: item traz o protocolo em texto');
select ok(not (tests.lista('{"periodo":"hoje","acao":"recusa"}')->'itens'->0 ?| array['antes','depois','contexto']),
          'listar: a lista não traz antes, depois nem contexto');
select throws_ok($$ select admin_auditoria_listar('{"periodo":"ano"}', 1, 10) $$, 'P0001', 'parametros_invalidos', 'listar: período desconhecido');
select throws_ok($$ select admin_auditoria_listar('{"periodo":"livre","de":"ontem"}', 1, 10) $$, 'P0001', 'parametros_invalidos', 'listar: data inválida');
select throws_ok($$ select admin_auditoria_listar('{}', 0, 10) $$, 'P0001', 'parametros_invalidos', 'listar: página 0');
select throws_ok($$ select admin_auditoria_listar('{}', 1, 101) $$, 'P0001', 'parametros_invalidos', 'listar: página grande demais');
select tests.como_admin_db();
select count(*)::int as n_antes from app.admin_auditoria \gset
select tests.como(:'u_dono');
select tests.lista('{}');
select tests.como_admin_db();
select is((select count(*)::int from app.admin_auditoria), :n_antes, 'listar não registra a própria leitura');

-- ===== item =====
select tests.como(:'u_dono');
select is(admin_auditoria_item(:l_12d)->'antes', '{"valor": 3}'::jsonb, 'item: antes');
select is(admin_auditoria_item(:l_12d)->'depois', '{"valor": 4}'::jsonb, 'item: depois');
select is(admin_auditoria_item(:l_3d)->>'motivo', 'Fotos ofensivas', 'item: motivo');
select is(admin_auditoria_item(:l_3d)->'contexto'->>'alvo', 'Conta #c0ffee12', 'item: contexto');
select throws_ok($$ select admin_auditoria_item(-1) $$, 'P0001', 'nao_encontrado', 'item inexistente');
select tests.como(:'u_mod');
select throws_ok(format($$ select admin_auditoria_item(%s) $$, :l_3d), 'P0001', 'sem_permissao', 'item: só o dono');
select tests.como_admin_db();

-- ===== só acréscimo e nome que sobrevive à desativação =====
select throws_ok(format('update app.admin_auditoria set motivo = %L where id = %s', 'x', :l_3d), 'P0001', 'auditoria_imutavel',
                 'a trilha não muda');
update app.admin_equipe set ativo = false, nome = 'Ana Renomeada' where id = :'m_mod';
select tests.como(:'u_dono');
select is(admin_auditoria_item(:l_hoje1)->>'ator_nome', 'Moderadora Ana', 'o nome do ator sobrevive à desativação e à troca de nome');
select tests.como_admin_db();

-- ===== nenhuma chave proibida no contexto =====
select tests.ator(:'u_dono');
select app.auditar(gen_random_uuid(), 'exportacao', 'relatorios', null, null, null, null, null, null,
                   '{"signedUrl":"s","foto":{"url":"u","token":"t"},"senha":"x","codigo":"1","arquivo":"a.pdf"}');
select tests.ator(null);
select ok(not exists (select 1 from app.admin_auditoria
                       where jsonb_path_exists(contexto, 'strict $.** ? (@.type() == "object").keyvalue() ? (@.key == "token" || @.key == "url" || @.key == "signedUrl" || @.key == "senha" || @.key == "codigo")')),
          'nenhuma linha guarda token, url, signedUrl, senha ou codigo no contexto');

-- ===== grants =====
select ok(not exists (
            select 1 from (values ('public.admin_registrar_acesso(text,text,text)'),
                                  ('public.admin_auditoria_listar(jsonb,integer,integer)'),
                                  ('public.admin_auditoria_item(bigint)')) f(sig)
              cross join (values ('public'), ('anon')) r(papel)
             where has_function_privilege(r.papel, f.sig, 'execute'))
          and has_function_privilege('authenticated', 'public.admin_auditoria_listar(jsonb,integer,integer)', 'execute'),
          'RPCs da auditoria: só authenticated executa');
select ok((select bool_and(prosecdef and 'search_path=public, app, extensions, pg_temp' = any(proconfig)) from pg_proc
            where oid in ('public.admin_registrar_acesso(text,text,text)'::regprocedure,
                          'public.admin_auditoria_listar(jsonb,integer,integer)'::regprocedure,
                          'public.admin_auditoria_item(bigint)'::regprocedure)),
          'RPCs da auditoria: security definer com search_path fixo');

select * from finish();
rollback;
