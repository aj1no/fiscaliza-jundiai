begin;
\ir _helpers.psql
select plan(172);

-- Fila de moderação (lote 05): os quatro tipos, contagens, filtros, ordem, histórico vindo da auditoria, selo,
-- detalhe do sinal, "Sinalizadas" na lista, bloco moderacao da ficha, conta excluída (D9) e negativas.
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
create function tests.prob(p_criado timestamptz, p_cat public.categoria, p_status public.status_problema, p_bairro int, p_motivo text default null)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em, em_analise, analise_motivo)
  values (p_cat, app.ponto_de(tests.lat(0), tests.lng()), p_bairro, p_status, p_criado, case when p_status <> 'pendente' then p_criado end, p_motivo is not null, p_motivo)
  returning id into v_id;
  insert into public.ciclos (problema_id, numero, inicio) values (v_id, 1, p_criado);
  return v_id;
end; $$;
create function tests.relato(p_problema uuid, p_uid uuid, p_texto text default null, p_foto text default null) returns uuid language sql as $$
  insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, foto_path, criado_em)
  select pr.id, 1, p_uid, pr.categoria, pr.ponto, p_texto, p_foto, pr.criado_em from public.problemas pr where pr.id = p_problema returning id
$$;
create function tests.sinal(p_uid uuid, p_regra text, p_detalhe jsonb, p_em timestamptz) returns uuid language sql as $$
  insert into public.sinais_suspeita (usuario_id, regra, detalhe, criado_em) values (p_uid, p_regra, p_detalhe, p_em) returning id
$$;
create function tests.fila(p_extra jsonb default '{}', p_aba text default 'pendentes', p_tipo text default null, p_ordem text default 'recentes', p_pagina int default 1)
returns jsonb language sql as $$ select admin_fila_listar('{"de":"2026-12-01"}'::jsonb || p_extra, p_aba, p_tipo, p_ordem, p_pagina) $$;
create function tests.itens(p jsonb) returns text[] language sql as $$
  select coalesce(array_agg(x->>'item' order by o), '{}') from jsonb_array_elements(p->'itens') with ordinality t(x, o)
$$;
create function tests.lista(p_extra jsonb default '{}') returns jsonb language sql as $$
  select admin_ocorrencias_listar('{"de":"2026-12-01"}'::jsonb || p_extra, 'registro', -1, 1, 50)
$$;

select tests.criar_usuario('f51_mod', true, '2026-01-01') as u_mod \gset
select tests.criar_usuario('f51_ler', true, '2026-01-01') as u_ler \gset
select tests.criar_usuario('f51_lista', true, '2026-01-01') as u_lis \gset
select tests.criar_usuario('f51_a', true, '2026-01-01') as u_a \gset
select tests.criar_usuario('f51_b', true, '2026-01-01') as u_b \gset
select tests.criar_usuario('f51_obs', true, '2026-01-01') as u_obs \gset
select tests.criar_usuario('f51_g1', true, '2026-01-01') as u_g1 \gset
select tests.criar_usuario('f51_exc', true, '2026-01-01') as u_exc \gset
select tests.criar_usuario('f51_ban', true, '2026-01-01') as u_ban \gset
select tests.membro(:'u_mod', 'Moderadora', '{"lista":"RWX","moderacao":"RW"}') as m_mod \gset
select tests.membro(:'u_ler', 'Só lê', '{"lista":"R","moderacao":"R"}') as m_ler \gset
select tests.membro(:'u_lis', 'Só lista', '{"lista":"RX","mapa":"R"}') as m_lis \gset
insert into bairros (id, nome) values (9101, 'Jardim Ângela'), (9102, 'Vila Rami');

select tests.prob('2026-12-10 10:00-03', 'buraco', 'pendente', 9101, 'publicacao') as p_pub \gset
select tests.prob('2026-12-11 10:00-03', 'buraco', 'aberto', 9102, 'resolucao') as p_res \gset
select tests.prob('2026-12-12 10:00-03', 'calcada', 'aberto', 9102, 'verificacao') as p_ver \gset
select tests.prob('2026-12-13 10:00-03', 'iluminacao', 'aberto', 9101) as p_den \gset
select tests.prob('2026-12-14 10:00-03', 'arvore', 'aberto', 9102) as p_obs \gset
select tests.prob('2026-12-02 10:00-03', 'outros', 'aberto', 9101) as p_fra \gset
select tests.prob('2026-12-03 10:00-03', 'outros', 'aberto', 9101) as p_x1 \gset
select tests.prob('2026-12-03 11:00-03', 'outros', 'aberto', 9101) as p_x2 \gset
select tests.prob('2026-12-04 10:00-03', 'outros', 'aberto', 9101) as p_comum \gset
select tests.prob('2026-06-01 10:00-03', 'buraco', 'aberto', 9101, 'verificacao') as p_antigo \gset
select tests.relato(:'p_pub', :'u_a', 'Cratera', 'f51-pub.jpg');
select tests.relato(:'p_den', :'u_exc', 'Poste', 'f51-exc.jpg') as r_den \gset
select tests.relato(:'p_den', :'u_a', 'Outro texto', 'f51-den.jpg') as r_outro \gset
select tests.relato(:'p_obs', :'u_obs', 'Galho', 'f51-obs.jpg');
select tests.relato(:'p_fra', :'u_g1', 'Tampa', null);
select tests.relato(:'p_x1', :'u_exc', 'x'), tests.relato(:'p_x2', :'u_exc', 'y');
insert into denuncias (relato_id, usuario_id, motivo, criado_em) values
  (:'r_den', :'u_b', 'Texto não corresponde', '2026-12-13 12:00-03'), (:'r_den', :'u_a', 'Ofensivo', '2026-12-14 12:00-03');
insert into denuncias (relato_id, usuario_id, motivo, criado_em, decisao) values (:'r_outro', :'u_b', 'já vista', '2026-12-13 12:00-03', 'dispensado');

update perfis set em_observacao = true, observacao_desde = '2026-12-15 09:00-03' where id = :'u_obs';
select tests.sinal(:'u_obs', 'rajada', '{"acoes":6,"minutos":3}', '2026-12-15 09:00-03') as s_obs1 \gset
select tests.sinal(:'u_obs', 'confirmacao_em_massa', '{"confirmacoes":7}', '2026-12-16 09:00-03') as s_obs2 \gset
-- grupinho com conta que depois é excluída: não pode ligar p_x1 e p_x2 a ninguém
select tests.sinal(:'u_g1', 'grupinho', jsonb_build_object('com', :'u_exc', 'problemas', jsonb_build_array(:'p_x1', :'p_x2')), '2026-12-05 09:00-03') as s_gexc \gset
select tests.sinal(:'u_g1', 'problema_falso', jsonb_build_object('problema', :'p_fra'), '2026-12-06 09:00-03') as s_falso \gset
select tests.sinal(:'u_exc', 'problema_falso', jsonb_build_object('problema', :'p_fra'), '2026-12-06 09:00-03');
select tests.sinal(:'u_b', 'contas_em_sequencia', jsonb_build_object('problema', :'p_fra', 'contas', jsonb_build_array(:'u_b', :'u_exc', :'u_g1')), '2026-12-07 09:00-03') as s_seq \gset
select tests.sinal(:'u_ban', 'problema_falso', jsonb_build_object('problema', :'p_comum'), '2026-12-06 09:00-03');
update perfis set banido = true where id = :'u_ban';
-- a conta excluída estava em observação
update perfis set em_observacao = true, observacao_desde = '2026-12-05 09:00-03' where id = :'u_exc';
select tests.sinal(:'u_exc', 'rajada', '{"acoes":9,"minutos":3}', '2026-12-05 09:00-03');
update perfis set excluido = true where id = :'u_exc';

-- ===== portão =====
create function tests.erro(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $$
declare v text := 'ok';
begin
  perform tests.como(p_uid, p_aal);
  begin execute p_sql; exception when others then v := sqlerrm; end;
  perform tests.como_admin_db();
  return v;
end; $$;
create table tests.rpcs (sql text);
insert into tests.rpcs values ('select admin_fila_listar(''{}'', ''pendentes'', null, ''recentes'', 1)'), ('select admin_fila_contagem(''{}'')'),
  (format('select admin_sinal_detalhe(%L)', 'conta:' || :'u_obs')), ('select admin_contas_em_observacao(1)');
select is(tests.erro(:'u_lis', sql), 'sem_permissao', 'só lista R: negado · ' || sql) from tests.rpcs;
select is(tests.erro(:'u_a', sql), 'sem_permissao', 'cidadão: negado · ' || sql) from tests.rpcs;
select is(tests.erro(:'u_mod', sql, 'aal1'), 'mfa_necessario', 'aal1: negado · ' || sql) from tests.rpcs;
select is(tests.erro(:'u_ler', sql), 'ok', 'moderação R: lê · ' || sql) from tests.rpcs;
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), 'grants: ' || f)
  from unnest(array['public.admin_fila_listar(jsonb,text,text,text,int)', 'public.admin_fila_contagem(jsonb)', 'public.admin_sinal_detalhe(text)', 'public.admin_contas_em_observacao(int)']) f;
select ok((select bool_and(p.prosecdef and 'search_path=public, app, extensions, pg_temp' = any(p.proconfig)) from pg_proc p
            where p.proname in ('admin_fila_listar', 'admin_fila_contagem', 'admin_sinal_detalhe', 'admin_contas_em_observacao')), 'security definer com search_path fixo');
select ok((select c.relrowsecurity and not has_table_privilege('authenticated', c.oid, 'select, insert, update, delete')
             and not has_table_privilege('anon', c.oid, 'select, insert, update, delete') from pg_class c where c.oid = 'app.sinais_revisao'::regclass), 'sinais_revisao fechada');

-- ===== os quatro tipos =====
select tests.ator(:'u_ler');
select is(tests.itens(tests.fila()), array['conta:' || :'u_obs', 'relato:' || :'r_den', 'problema:' || :'p_ver' || ':verificacao',
  'problema:' || :'p_res' || ':resolucao', 'problema:' || :'p_pub' || ':publicacao', 'fraude:' || :'p_fra', 'problema:' || :'p_antigo' || ':verificacao'], 'fila: itens, da data mais recente');
select is(tests.fila()->'contagens', '{"validacao":4,"conta":1,"denuncia":1,"fraude":1}'::jsonb, 'fila: contagens');
select is((tests.fila()->>'total')::int, 7, 'fila: total = soma');
select is(tests.itens(tests.fila(p_ordem => 'antigas')), (select array_agg(x order by o desc) from unnest(tests.itens(tests.fila())) with ordinality t(x, o)), 'fila: antigas é a ordem inversa');
select ok((select bool_and((tests.fila(p_tipo => k)->>'total')::int = v::int and tests.fila(p_tipo => k)->'contagens' = tests.fila()->'contagens')
             from jsonb_each_text(tests.fila()->'contagens') e(k, v)), 'fila: cada cartão é o total do tipo, e o tipo não muda os cartões');
select is(tests.fila()->'itens'->0, jsonb_build_object('item', 'conta:' || :'u_obs', 'tipo', 'conta', 'objeto_tipo', 'conta', 'objeto_id', :'u_obs',
  'causa', 'confirmacao_em_massa', 'causa_rotulo', 'Confirmações em massa', 'data_fila', '2026-12-16T12:00:00+00:00', 'prioridade', 4,
  'conta', jsonb_build_object('conta_id', :'u_obs', 'apelido', 'f51_obs'),
  'problema', jsonb_build_object('problema_id', :'p_obs', 'protocolo', (select protocolo from problemas where id = :'p_obs'), 'categoria', 'arvore', 'bairro', 'Vila Rami', 'situacao', 'aberto')),
  'fila: linha da conta, com a data do último sinal e a última ocorrência dela');
select is(tests.fila(p_tipo => 'denuncia')->'itens'->0->'conta', 'null'::jsonb, 'fila: denúncia não traz conta');
select is(tests.fila(p_tipo => 'denuncia')->'itens'->0->>'causa_rotulo', 'Denúncia da comunidade', 'fila: motivo da denúncia');

-- ===== filtros e selo =====
select is(admin_fila_contagem(f::jsonb), 7, 'selo: todas as pendências, sem período nem outros filtros · ' || f)
  from unnest(array['{}', '{"de":"2026-12-12"}', '{"de":"2020-01-01"}', '{"de":"2026-12-01","bairro":9101,"categoria":"buraco","busca":"x"}']) f;
select is(admin_fila_listar(f::jsonb, 'pendentes', null, 'recentes', 1), tests.fila(), 'pendentes: o período não vale · ' || f)
  from unnest(array['{}', '{"de":"2026-12-22"}', '{"de":"2020-01-01","ate":"2020-01-02"}']) f;
select is((tests.fila('{"de":"2026-12-22"}', 'historico')->>'total')::int, 0, 'histórico: o período continua valendo');
select is(tests.fila('{"bairro":9101}')->'contagens', '{"validacao":2,"conta":0,"denuncia":1,"fraude":1}'::jsonb, 'filtro: bairro');
select is(tests.fila('{"categoria":"buraco"}')->'contagens', '{"validacao":3,"conta":0,"denuncia":0,"fraude":0}'::jsonb, 'filtro: categoria');
select is(tests.fila('{"situacao":"resolvido"}'), tests.fila(), 'filtro: a situação do recorte não vale na fila');
select is(tests.itens(tests.fila(jsonb_build_object('busca', app.protocolo_texto((select protocolo from problemas where id = :'p_den'))))), array['relato:' || :'r_den'], 'busca: protocolo');
select is(tests.itens(tests.fila(jsonb_build_object('busca', '#' || left(:'u_obs', 8)))), array['conta:' || :'u_obs'], 'busca: #conta');
select is(tests.itens(tests.fila('{"busca":"confirmacoes em massa"}')), array['conta:' || :'u_obs'], 'busca: motivo sem acento');
select is(tests.itens(tests.fila('{"busca":"nao corresponde"}')), array['relato:' || :'r_den'], 'busca: texto da denúncia');
select is((tests.fila('{"busca":"%"}')->>'total')::int, 0, 'busca: % é texto');
select is((tests.fila(jsonb_build_object('busca', '#' || :'u_exc'))->>'total')::int, 0, 'busca: #conta excluída não acha nada');
select throws_ok(format('select admin_fila_listar(%L, %L, %L, %L, %s)', f, a, t, o, p), 'P0001', e, 'inválido: ' || n)
  from (values ('{}', 'x', null, 'recentes', 1, 'parametros_invalidos', 'aba'), ('{}', 'pendentes', 'x', 'recentes', 1, 'parametros_invalidos', 'tipo'),
               ('{}', 'pendentes', null, 'x', 1, 'parametros_invalidos', 'ordem'), ('{}', 'pendentes', null, 'recentes', 0, 'parametros_invalidos', 'página'),
               ('{"de":"2020-01-01"}', 'historico', null, 'recentes', 1, 'periodo_invalido', 'período do histórico'),
               (jsonb_build_object('busca', repeat('a', 101))::text, 'pendentes', null, 'recentes', 1, 'parametros_invalidos', 'busca longa')) v(f, a, t, o, p, e, n);

-- ===== páginas estáveis com datas empatadas =====
savepoint paginas;
select tests.prob('2026-12-20 10:00-03', 'buraco', 'pendente', 9101, 'publicacao') from generate_series(1, 23);
create temp table pg as select i as pagina, o, x from generate_series(1, 4) i, unnest(tests.itens(tests.fila(p_pagina => i))) with ordinality t(x, o);
select is((select array_agg(n order by pagina) from (select pagina, count(*)::int n from pg group by 1) z), array[10, 10, 10], 'páginas: 10, 10 e 10');
select is((select count(distinct x)::int from pg), 30, 'páginas: nenhuma repetida ou perdida com data igual');
select is((tests.fila(p_pagina => 9)->>'total')::int || ' ' || jsonb_array_length(tests.fila(p_pagina => 9)->'itens'), '30 0', 'páginas: depois da última');
select tests.em('2026-12-22 23:00-03');
select is(tests.itens(tests.fila(p_pagina => 2)), (select array_agg(x order by o) from pg where pagina = 2), 'páginas: o relógio não muda a ordem');
rollback to paginas;

-- ===== conta excluída (D9) =====
select ok(strpos((tests.fila())::text, :'u_exc') = 0 and tests.fila()::text !~ 'f51_exc', 'excluída: fora da fila');
select ok(not exists (select 1 from app.fila_itens() where problema_id in (:'p_x1', :'p_x2')), 'excluída: o par do grupinho não agrupa ocorrências dela');
select ok(not exists (select 1 from app.fila_itens() where problema_id = :'p_comum'), 'banida: sinal não abre item');
create temp table det as select admin_sinal_detalhe(item) as j, tipo from app.fila_itens();
select ok(bool_and(strpos(j::text, :'u_exc') = 0 and j::text !~ 'f51[-_]exc'), 'excluída: nenhum detalhe a identifica, nem pela foto') from det;
select is(j->'relato'->'autor', '{"excluida":true}'::jsonb, 'excluída: o relato denunciado aparece sem a conta') from det where tipo = 'denuncia';
select is(jsonb_array_length(j->'contas'), 2, 'fraude: só as contas visíveis') from det where tipo = 'fraude';
select is((select s->'evidencia' from det, jsonb_array_elements(j->'contas') c, jsonb_array_elements(c->'sinais') s where tipo = 'fraude' and s->>'regra' = 'contas_em_sequencia'),
  '{"contas":2}'::jsonb, 'fraude: a evidência não conta a excluída');
select is((select count(*)::int from admin_listar_observacao()), 1, 'função antiga: não lista a conta excluída');
savepoint antiga;
update perfis set em_observacao = true, observacao_desde = app.agora() where id in (:'u_g1', :'u_b');
select ok(strpos(string_agg(sinais::text, ''), :'u_exc') = 0, 'função antiga: detalhe sem a conta excluída') from admin_listar_observacao();
select ok(strpos(string_agg(sinais::text, ''), :'p_x1') = 0, 'função antiga: nem as ocorrências que a agrupariam') from admin_listar_observacao();
select ok(string_agg(sinais::text, '') ~ :'u_g1' and string_agg(sinais::text, '') ~ :'p_fra', 'função antiga: o resto do detalhe continua') from admin_listar_observacao();
rollback to antiga;

-- ===== detalhe =====
select throws_ok(format('select admin_sinal_detalhe(%L)', x), 'P0001', 'nao_encontrado', 'detalhe: ' || x) from unnest(array['conta:x', 'nada', '', 'problema:' || :'p_comum' || ':publicacao']) x;
select is((select array_agg(k order by k) from jsonb_object_keys(j) k),
  array['causa','causa_rotulo','contas','data_fila','decisoes_permitidas','denuncias','estado_esperado','explicacao','fotos','item','motivo_fila','objeto_id','objeto_tipo','pendente','prioridade','problema','relato','tipo'],
  'detalhe: chaves · ' || tipo) from det;
select is(j->'fotos', '["f51-pub.jpg"]'::jsonb, 'detalhe: fotos da ocorrência') from det where j->>'motivo_fila' = 'publicacao';
select is(j->'fotos', '[]'::jsonb, 'detalhe: a foto da conta excluída não sai') from det where tipo = 'denuncia';
select is((j->'denuncias'->>'quantidade') || ' ' || (j->'denuncias'->'motivos'->0->>'motivo'), '2 Ofensivo', 'detalhe: denúncias abertas, a mais nova primeiro') from det where tipo = 'denuncia';
select ok(j->'denuncias'->'motivos'->0 ?& array['denuncia_id', 'motivo', 'criado_em'] and (select count(*) from jsonb_object_keys(j->'denuncias'->'motivos'->0)) = 3, 'detalhe: quem denunciou não aparece') from det where tipo = 'denuncia';
select is(j->'contas'->0->'sinais'->0->'evidencia', '{"confirmacoes":7}'::jsonb, 'detalhe: evidência da conta') from det where tipo = 'conta';
select ok(j::text !~ '@', 'detalhe: nenhum e-mail · ' || tipo) from det;

select is(j->'estado_esperado'->'denuncias', (select jsonb_agg(d.id order by d.id) from denuncias d where d.relato_id = :'r_den'), 'estado esperado da denúncia: as abertas') from det where tipo = 'denuncia';
select ok(j->'estado_esperado'->'denuncias' <@ (select jsonb_agg(m->'denuncia_id') from jsonb_array_elements(j->'denuncias'->'motivos') m), 'denúncia: tudo o que se decide aparece') from det where tipo = 'denuncia';
select ok((j->'pendente')::boolean, 'detalhe: pendente · ' || tipo) from det where tipo = 'conta';

-- ===== decisões por motivo (D14) =====
create function tests.dec(p jsonb) returns text language sql as $$ select string_agg(d->>'decisao', ',' order by o) from jsonb_array_elements(p) with ordinality t(d, o) $$;
select is(tests.dec(j->'decisoes_permitidas'), case j->>'motivo_fila' when 'verificacao' then 'continua,resolvido,falso' else 'aprovar,recusar' end, 'D14: ' || (j->>'motivo_fila'))
  from det where tipo = 'validacao' and j->>'motivo_fila' is not null;
select is(tests.dec(j->'decisoes_permitidas'), 'ocultar,dispensar', 'D14: denúncia') from det where tipo = 'denuncia';
select is(j->'decisoes_permitidas', '[]'::jsonb, 'D14: fraude não tem decisão sobre a ocorrência') from det where tipo = 'fraude';
select is(j->'estado_esperado' #- '{contribuicoes,impressao}', '{"status":"pendente","em_analise":true,"analise_motivo":"publicacao","ciclo_atual":1,"analise_recusada_em":null,"verificacao_zerada_em":null,"marcador":null,
  "contribuicoes":{"relatos":1,"confirmacoes":0,"respostas":0,"validas":1,"ultima":"2026-12-10T13:00:00.000000Z"}}'::jsonb, 'estado esperado da ocorrência, com as contribuições do ciclo') from det where j->>'motivo_fila' = 'publicacao';
select is((select string_agg(d->>'rotulo', ' | ' order by o) from det, jsonb_array_elements(j->'contas'->0->'decisoes_permitidas') with ordinality t(d, o) where tipo = 'conta'),
  'Liberar conta | Manter em observação', 'conta em observação: rótulos');
select is(j->'contas'->0->'estado_esperado', '{"em_observacao":true,"observacao_desde":"2026-12-15T12:00:00.000000Z","sinais":2,"marcador":null}'::jsonb, 'conta: estado esperado') from det where tipo = 'conta';
create temp table cb as select c from det, jsonb_array_elements(j->'contas') c where tipo = 'fraude' and c->>'conta_id' = :'u_g1';
select is((select string_agg(d->>'rotulo', ' | ' order by o) from cb, jsonb_array_elements(c->'decisoes_permitidas') with ordinality t(d, o)),
  'Sinal revisado, sem restrição | Colocar em observação', 'conta fora de observação: rótulos próprios, nunca "Manter"');
select is((select jsonb_agg(d->'sinais' order by o) from cb, jsonb_array_elements(c->'decisoes_permitidas') with ordinality t(d, o)),
  jsonb_build_array(jsonb_build_array(:'s_falso'), jsonb_build_array(:'s_gexc', :'s_falso')), 'conta fora de observação: revisar só os do item, ou todos ao colocar em observação');
select ok((select d->>'efeito' ~ 'deixam de contar até a equipe liberar' from cb, jsonb_array_elements(c->'decisoes_permitidas') d where d->>'decisao' = 'manter'), 'efeito de colocar em observação dito');
select is((select string_agg((x->>'sinal_id') || ' ' || (x->>'do_item'), ',' order by x->>'criado_em') from cb, jsonb_array_elements(c->'sinais') x),
  :'s_gexc' || ' false,' || :'s_falso' || ' true', 'conta: mostra todos os sinais pendentes e marca os do item');
select ok(bool_and(d->'sinais' <@ (select coalesce(jsonb_agg(x->'sinal_id'), '[]') from jsonb_array_elements(c->'sinais') x)), 'conta: nenhuma decisão leva sinal que a tela não mostra · ' || tipo)
  from det, jsonb_array_elements(j->'contas') c, jsonb_array_elements(c->'decisoes_permitidas') d group by tipo;
savepoint equipe;
select tests.membro(:'u_g1', 'Da equipe', '{"lista":"R"}');
select is((select tests.dec(c->'decisoes_permitidas') from jsonb_array_elements(admin_sinal_detalhe('fraude:' || :'p_fra')->'contas') c where c->>'conta_id' = :'u_g1'), 'liberar', 'membro ativo: não se oferece colocar em observação');
rollback to equipe;

-- ===== sinal novo da parte B entra sem mudar a fila =====
savepoint desloc;
alter table sinais_suspeita drop constraint sinais_suspeita_regra_check;
select tests.sinal(:'u_a', 'deslocamento', '{"de_evento":"relato:1","ate_evento":"relato:2","metros":9000,"minutos":1}', '2026-12-18 09:00-03');
select tests.sinal(:'u_a', 'deslocamento', '{"de_evento":"relato:2","ate_evento":"relato:3","metros":9000,"minutos":1}', '2026-12-19 09:00-03');
select is((select string_agg(causa, ',') from app.fila_itens() where item = 'conta:' || :'u_a'), 'deslocamento', 'deslocamento: um item por conta, sem observação');
select is(admin_sinal_detalhe('conta:' || :'u_a')->'contas'->0->'estado_esperado'->'em_observacao', 'false'::jsonb, 'deslocamento: conta fora de observação');
rollback to desloc;

-- ===== pendência antiga, de cada tipo: nunca some (decisão do proprietário) =====
savepoint antigas;
select tests.prob('2025-03-01 10:00-03', 'buraco', 'aberto', 9102, 'verificacao') as a_ver \gset
select tests.prob('2025-03-02 10:00-03', 'buraco', 'aberto', 9102) as a_den \gset
select tests.prob('2025-03-03 10:00-03', 'buraco', 'aberto', 9102) as a_fra \gset
select tests.relato(:'a_den', :'u_a', 'velho') as ra \gset
insert into denuncias (relato_id, usuario_id, motivo, criado_em) values (:'ra', :'u_b', 'antiga', '2025-03-05 10:00-03');
select tests.sinal(:'u_a', 'problema_falso', jsonb_build_object('problema', :'a_fra'), '2025-03-06 10:00-03');
select tests.sinal(:'u_ler', 'rajada', '{"acoes":6,"minutos":3}', '2025-03-07 10:00-03');
update perfis set em_observacao = true, observacao_desde = '2025-03-07 10:00-03' where id = :'u_ler';
create temp table velhos as select unnest(array['problema:' || :'a_ver' || ':verificacao', 'relato:' || :'ra', 'fraude:' || :'a_fra', 'conta:' || :'u_ler']) as i, unnest(array['validacao', 'denuncia', 'fraude', 'conta']) as t;
select ok(i = any (tests.itens(admin_fila_listar('{}', 'pendentes', t, 'antigas', 1))), 'mais de 365 dias: na fila · ' || t) from velhos;
select is(admin_sinal_detalhe(i)->>'tipo', t, 'mais de 365 dias: abre · ' || t) from velhos;
select is(admin_fila_contagem('{}'), 11, 'mais de 365 dias: no selo');
select is(admin_fila_listar('{}', 'pendentes', null, 'recentes', 1)->'contagens', '{"validacao":5,"conta":2,"denuncia":2,"fraude":2}'::jsonb, 'mais de 365 dias: nos cartões');
rollback to antigas;

-- ===== data da denúncia: quando o item entrou na fila =====
savepoint datas;
select is((select data_fila from app.fila_itens() where tipo = 'denuncia'), '2026-12-13 12:00-03'::timestamptz, 'denúncia: a data é a da mais antiga aberta, não a do relato');
insert into denuncias (relato_id, usuario_id, motivo, criado_em) values (:'r_den', :'u_g1', 'mais uma', '2026-12-20 12:00-03');
select is((select data_fila from app.fila_itens() where tipo = 'denuncia'), '2026-12-13 12:00-03'::timestamptz, 'denúncia: outra denúncia não muda o lugar');
update denuncias set decisao = 'dispensado' where relato_id = :'r_den' and criado_em < '2026-12-20';
select is((select data_fila from app.fila_itens() where tipo = 'denuncia'), '2026-12-20 12:00-03'::timestamptz, 'denúncia: rodada nova, data nova');
rollback to datas;

-- ===== contas em observação sem sinal pendente =====
savepoint obs;
select is(admin_contas_em_observacao(1), '{"itens":[],"total":0}'::jsonb, 'observação: quem tem sinal pendente está na fila, não aqui');
insert into app.sinais_revisao (sinal_id, decisao, ator, motivo) select id, 'mantida', null, 'Conferido' from sinais_suspeita where usuario_id = :'u_obs';
select app.auditar(null, 'decisao', 'moderacao', 'conta', :'u_obs', null, '{}', '{"decisao":"mantida"}', 'Conferido', '{"rotulo":"Observação mantida"}');
select ok(not exists (select 1 from app.fila_itens() where usuario_id = :'u_obs'), 'observação: mantida sai da fila');
select is(admin_contas_em_observacao(1), jsonb_build_object('total', 1, 'itens', jsonb_build_array(jsonb_build_object('item', 'conta:' || :'u_obs', 'conta_id', :'u_obs', 'apelido', 'f51_obs',
  'observacao_desde', '2026-12-15T12:00:00+00:00', 'causa', 'confirmacao_em_massa', 'causa_rotulo', 'Confirmações em massa',
  'ultima_revisao', jsonb_build_object('decisao', 'mantida', 'rotulo', 'Observação mantida', 'motivo', 'Conferido', 'criado_em', app.agora())))), 'observação: aparece na leitura própria');
select is(admin_fila_contagem('{}'), 6, 'observação: não conta como pendência');
select is((admin_sinal_detalhe('conta:' || :'u_obs')->'pendente')::text || (admin_sinal_detalhe('conta:' || :'u_obs')->'contas'->0->'sinais')::text, 'false[]', 'observação: o detalhe abre sem sinal pendente');
select is((select string_agg((d->>'decisao') || (d->'sinais')::text, ',') from jsonb_array_elements(admin_sinal_detalhe('conta:' || :'u_obs')->'contas'->0->'decisoes_permitidas') d), 'liberar[]', 'observação: só oferece liberar');
select is(admin_contas_em_observacao(2), '{"itens":[],"total":1}'::jsonb, 'observação: página além do fim');
select throws_ok(format('select admin_contas_em_observacao(%s)', x), 'P0001', 'parametros_invalidos', 'observação: página inválida ' || x) from unnest(array['0', 'null']) x;
update perfis set em_observacao = true where id = :'u_ban';
update perfis set excluido = true where id = :'u_obs';
select is((admin_contas_em_observacao(1)->>'total')::int, 0, 'observação: excluída e banida ficam fora');
select throws_ok(format('select admin_sinal_detalhe(%L)', 'conta:' || x), 'P0001', 'nao_encontrado', 'observação: detalhe de excluída, banida ou comum não abre') from unnest(array[:'u_obs', :'u_ban', :'u_a']) x;
select is((admin_resumo()->>'observacao')::int, (select count(*)::int from admin_listar_observacao()), 'painel antigo: contagem e lista concordam, sem conta excluída');
rollback to obs;

-- ===== conserto em análise de problema que voltou a pendente =====
savepoint voltou;
update problemas set status = 'pendente', publicado_em = null where id = :'p_res';
select ok(exists (select 1 from app.fila_itens() where item = 'problema:' || :'p_res' || ':resolucao'), 'pendente com conserto em análise: na fila');
select ok(admin_sinal_detalhe('problema:' || :'p_res' || ':resolucao')->'decisoes_permitidas'->1->>'efeito' = 'O conserto será recusado. O problema continua aguardando confirmação e só é publicado ou volta à análise com relatos novos.', 'pendente com conserto em análise: efeito certo');
rollback to voltou;

-- ===== o que a liberação já encerrou não volta =====
savepoint liberada;
update perfis set liberada_em = '2026-12-08 09:00-03' where id in (:'u_g1', :'u_b');
select ok(not exists (select 1 from app.fila_itens() where tipo = 'fraude'), 'sinal anterior à liberação da conta não abre item');
rollback to liberada;

-- ===== lista, vizinhas e exportação =====
select is((select array_agg(x->>'problema_id' order by x->>'problema_id') from jsonb_array_elements(tests.lista('{"exibir":"sinalizadas"}')->'itens') x),
  (select array_agg(distinct problema_id::text order by problema_id::text) from app.fila_itens() where problema_id <> :'p_antigo'), 'lista: sinalizadas = ocorrências da fila');
select is((select array_agg(x->>'problema_id' order by x->>'problema_id') from jsonb_array_elements(tests.lista()->'itens') x where (x->>'sinalizada')::boolean),
  (select array_agg(x->>'problema_id' order by x->>'problema_id') from jsonb_array_elements(tests.lista('{"exibir":"sinalizadas"}')->'itens') x), 'lista: a marca e o filtro concordam');
select is((select x->>'motivo_sinal' from jsonb_array_elements(tests.lista()->'itens') x where x->>'problema_id' = :'p_pub'), 'Publicação em análise', 'lista: motivo do sinal');
select is((select (x->'sinalizada')::text || (x->'motivo_sinal')::text from jsonb_array_elements(tests.lista()->'itens') x where x->>'problema_id' = :'p_comum'), 'falsenull', 'lista: ocorrência comum');
select is((admin_ocorrencia_vizinhas('{"de":"2026-12-01","exibir":"sinalizadas"}', 'registro', -1, :'p_ver')->>'total')::int, 6, 'vizinhas: seguem Sinalizadas');
select is(admin_ocorrencia_vizinhas('{"de":"2026-12-01","exibir":"sinalizadas"}', 'registro', -1, :'p_comum')->'fora_do_filtro', 'true'::jsonb, 'vizinhas: a comum fica fora');
select gen_random_uuid() as op_x \gset
select gen_random_uuid() as op_y \gset
select tests.ator(:'u_mod');
select admin_exportacao_registrar(:'op_x', 'lista', 'all', 'csv', '{"de":"2026-12-01","exibir":"sinalizadas"}', 'solicitada', null);
select is((admin_exportar(:'op_x', 'lista', 'all', 1)->>'total')::int, 6, 'exportação: segue Sinalizadas');

-- só com lista R: nada revela a fila
select tests.ator(:'u_lis');
select is((tests.lista('{"exibir":"sinalizadas"}')->>'total')::int, 0, 'só lista: Sinalizadas vazio');
select ok((select bool_and(x->'sinalizada' = 'false' and x->'motivo_sinal' = 'null') from jsonb_array_elements(tests.lista()->'itens') x), 'só lista: sem marca nem motivo');
select is((admin_ocorrencia_vizinhas('{"de":"2026-12-01","exibir":"sinalizadas"}', 'registro', -1, :'p_ver')->>'total')::int, 0, 'só lista: vizinhas vazias');
select admin_exportacao_registrar(:'op_y', 'lista', 'all', 'csv', '{"de":"2026-12-01","exibir":"sinalizadas"}', 'solicitada', null);
select is((admin_exportar(:'op_y', 'lista', 'all', 1)->>'total')::int, 0, 'só lista: exportação vazia');
select is(admin_ocorrencia_ficha(:'p_pub')->'moderacao', 'null'::jsonb, 'só lista: ficha sem o bloco de moderação');
select ok((admin_ocorrencia_ficha(:'p_pub')::text || tests.lista()::text) !~ 'marcador|impressao|estado_esperado', 'só lista: nenhum marcador interno');

-- ===== ficha =====
select tests.ator(:'u_mod');
select is(admin_ocorrencia_ficha(:'p_comum')->'moderacao', '{"elegivel":false,"pode_decidir":true,"itens":[]}'::jsonb, 'ficha: caso comum não é elegível');
select is((select string_agg(x->>'item', ',') from jsonb_array_elements(admin_ocorrencia_ficha(:'p_pub')->'moderacao'->'itens') x), 'problema:' || :'p_pub' || ':publicacao', 'ficha: item da fila');
select is(admin_ocorrencia_ficha(:'p_pub')->'moderacao'->'elegivel', 'true'::jsonb, 'ficha: elegível');
select is(admin_ocorrencia_ficha(:'p_pub')->'moderacao'->'itens'->0->'decisoes_permitidas'->1->>'efeito',
  'A publicação será recusada. O problema continua aguardando confirmação e só volta à análise com relatos novos. Sem novidade, expira em 60 dias.', 'ficha: efeito da recusa (D13)');
select is(admin_ocorrencia_ficha(:'p_obs')->'moderacao'->'itens'->0->>'tipo', 'conta', 'ficha: a ocorrência da conta sinalizada traz a decisão sobre a conta');
select tests.ator(:'u_ler');
select is(admin_ocorrencia_ficha(:'p_pub')->'moderacao'->'pode_decidir', 'false'::jsonb, 'ficha: moderação R não decide');

-- ===== histórico =====
select tests.ator(:'u_mod');
select tests.em('2026-12-20 10:00-03');
select admin_decidir_denuncia(:'r_den', 'ocultar');
select tests.em('2026-12-21 10:00-03');
select admin_liberar(:'u_obs');
select app.auditar(null, 'recusa', 'moderacao', 'problema', :'p_pub', (select protocolo from problemas where id = :'p_pub'), '{"status":"pendente"}', '{"status":"pendente"}', 'Foto não mostra o buraco',
  '{"rotulo":"Análise recusada","tipo":"validacao","causa":"publicacao"}');
select app.auditar(null, 'nota', 'lista', 'problema', :'p_pub', 1, null, null, null, '{}');
select tests.ator(:'u_ler');
select is(tests.fila(p_aba => 'historico')->'contagens', '{"validacao":1,"conta":1,"denuncia":1,"fraude":0}'::jsonb, 'histórico: por tipo, só decisões');
select is(tests.fila(p_aba => 'historico')->'itens'->0->>'motivo', 'Foto não mostra o buraco', 'histórico: a mais recente primeiro, com motivo');
select is((select array_agg(k order by k) from jsonb_object_keys(tests.fila(p_aba => 'historico')->'itens'->0) k),
  array['acao','antes','ator_nome','causa','causa_rotulo','conta','criado_em','decisao','depois','id','item','motivo','objeto_id','objeto_tipo','problema','rotulo','tipo'], 'histórico: chaves');
select is((tests.fila('{"busca":"foto nao mostra"}', 'historico')->>'total')::int, 1, 'histórico: busca pelo motivo');
select is((tests.fila(jsonb_build_object('busca', '#' || :'u_obs'), 'historico')->>'total')::int, 1, 'histórico: busca por #conta');
select is((tests.fila('{"de":"2026-12-21"}', 'historico')->>'total')::int, 2, 'histórico: período pela data da decisão');
select is((tests.fila('{"bairro":9101}', 'historico')->>'total')::int, 2, 'histórico: bairro');
select ok(not exists (select 1 from app.fila_itens() where tipo in ('conta', 'denuncia')), 'fila: o que foi decidido saiu');
update perfis set excluido = true where id = :'u_obs';
select is((select x->'conta' || jsonb_build_object('objeto', x->'objeto_id', 'item', x->'item') from jsonb_array_elements(tests.fila(p_aba => 'historico')->'itens') x where x->>'tipo' = 'conta'),
  '{"excluida":true,"objeto":null,"item":null}'::jsonb, 'histórico: conta excluída depois sai sem número');
select is((tests.fila(jsonb_build_object('busca', '#' || :'u_obs'), 'historico')->>'total')::int, 0, 'histórico: #conta excluída não acha');
select ok(strpos(tests.fila(p_aba => 'historico')::text, :'u_obs') = 0 and tests.fila(p_aba => 'historico')::text !~ 'f51_obs', 'histórico: nada a identifica');

select * from finish();
rollback;
