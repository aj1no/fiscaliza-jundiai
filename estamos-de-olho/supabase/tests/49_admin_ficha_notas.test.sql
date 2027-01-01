begin;
\ir _helpers.psql
select plan(82);

-- Ficha da ocorrência, notas, acompanhamento e vizinhas (lote 04, D9, D17 e D22).
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave = 'admin_exige_mfa';

create function tests.membro(p_uid uuid, p_nome text, p_matriz jsonb) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  select p_uid, u.email, p_nome, 'personalizado', 'vinculado' from auth.users u where u.id = p_uid
  returning id into v_id;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select v_id, e.key, true, e.value ~ 'W', e.value ~ 'X' from jsonb_each_text(p_matriz) e;
  return v_id;
end;
$$;
-- sessão da pessoa com o papel do banco (para ler também as tabelas)
create function tests.ator(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function tests.prob(p_criado timestamptz, p_cat public.categoria, p_status public.status_problema, p_norte_m float8 default 0)
returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em)
  values (p_cat, app.ponto_de(tests.lat(p_norte_m), tests.lng()), 9101, p_status, p_criado, case when p_status = 'aberto' then p_criado end)
  returning id into v_id;
  insert into public.ciclos (problema_id, numero, inicio) values (v_id, 1, p_criado);
  return v_id;
end;
$$;
create function tests.relato(p_problema uuid, p_uid uuid, p_texto text, p_foto text, p_oculto boolean, p_em timestamptz)
returns uuid language sql as $$
  insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, foto_path, oculto, criado_em)
  select pr.id, 1, p_uid, pr.categoria, pr.ponto, p_texto, p_foto, p_oculto, p_em from public.problemas pr where pr.id = p_problema
  returning id
$$;

select tests.criar_usuario('a49_dono', true, '2026-01-01') as u_dono \gset
select tests.criar_usuario('a49_rw', true, '2026-01-01') as u_rw \gset
select tests.criar_usuario('a49_rw2', true, '2026-01-01') as u_rw2 \gset
select tests.criar_usuario('a49_r', true, '2026-01-01') as u_r \gset
select tests.criar_usuario('a49_mod', true, '2026-01-01') as u_mod \gset
select tests.criar_usuario('a49_sem', true, '2026-01-01') as u_sem \gset
select tests.criar_usuario('a49_a', true, '2026-01-01') as u_a \gset
select tests.criar_usuario('a49_b', true, '2026-01-01') as u_b \gset
select tests.criar_usuario('a49_exc', true, '2026-01-01') as u_exc \gset
select app.definir_proprietario('a49_dono@teste.local') as m_dono \gset
select tests.membro(:'u_rw', 'Ana', '{"lista":"RW"}') as m_rw \gset
select tests.membro(:'u_rw2', 'Bruno', '{"lista":"RW"}') as m_rw2 \gset
select tests.membro(:'u_r', 'Consulta', '{"lista":"R"}') as m_r \gset
select tests.membro(:'u_mod', 'Moderação', '{"lista":"RW","moderacao":"RW"}') as m_mod \gset
select tests.membro(:'u_sem', 'Sem lista', '{"geral":"R","mapa":"R"}') as m_sem \gset
insert into bairros (id, nome) values (9101, 'Jardim Ângela');

select tests.prob('2026-12-10 10:00-03', 'buraco', 'aberto') as p \gset
select protocolo as proto from problemas where id = :'p' \gset
insert into eventos (problema_id, ciclo, tipo, criado_em) values (:'p', 1, 'relatado', '2026-12-10 10:00-03'), (:'p', 1, 'publicado', '2026-12-10 12:00-03');
select tests.relato(:'p', :'u_a', 'Buraco fundo', 'a49-a.jpg', false, '2026-12-10 10:00-03') as r_a \gset
select tests.relato(:'p', :'u_exc', 'Continua aqui', 'a49-exc.jpg', false, '2026-12-10 11:00-03') as r_exc \gset
select tests.relato(:'p', :'u_b', 'Texto ofensivo', 'a49-b.jpg', false, '2026-12-10 12:00-03') as r_b \gset
insert into vistos (problema_id, usuario_id, dia, criado_em) values (:'p', :'u_b', '2026-12-11', '2026-12-11 10:00-03'), (:'p', :'u_b', '2026-12-12', '2026-12-12 10:00-03');
select tests.como(:'u_exc');
select excluir_minha_conta();
select tests.como_admin_db();

-- decisões: uma pela função antiga, uma com motivo e uma do sistema
select tests.em('2026-12-11 09:00-03');
select tests.ator(:'u_mod');
select admin_ocultar_relato(:'r_b');
select tests.em('2026-12-12 09:00-03');
select app.auditar(gen_random_uuid(), 'aprovacao', 'moderacao', 'problema', :'p', :proto, '{"status":"pendente"}', '{"status":"aberto"}',
                   'Foto confirma o local', '{"rotulo":"Relato aprovado","interno":"nao sai"}');
select tests.em('2026-12-13 09:00-03');
select tests.ator(null);
select app.auditar(null, 'decisao', 'moderacao', 'problema', :'p', :proto, null, '{"decisao":"continua"}', null, '{}');
select app.auditar(null, 'recusa', 'moderacao', 'problema', :'p', :proto, null, null, 'tentativa que falhou', '{}', 'falhou');
select tests.em('2026-12-22 15:30-03');

-- vizinhança (D17)
select tests.prob('2026-12-01 10:00-03', 'buraco', 'aberto', 60) as d_60 \gset
select tests.prob('2026-12-02 10:00-03', 'buraco', 'pendente', -90) as d_90 \gset
select tests.prob('2026-12-02 11:00-03', 'buraco', 'aberto', 110) as d_longe \gset
select tests.prob('2026-12-02 12:00-03', 'calcada', 'aberto', 10) as d_outra \gset
select tests.prob('2026-12-02 13:00-03', 'buraco', 'resolvido', 20) as d_resolvido \gset

-- ===== ficha =====
-- o pior caso: o apelido continua no perfil da conta excluída (excluir_minha_conta o apaga)
update perfis set apelido = 'a49_exc' where id = :'u_exc';
select max(id) as a0 from app.admin_auditoria \gset
select tests.como(:'u_r');
create temp table f as select admin_ocorrencia_ficha(:'p') as j;
select tests.como_admin_db();
select is((select array_agg(k order by k) from f, jsonb_object_keys(j) k),
  array['acompanhando','apoios','bairro','categoria','em_analise','linha_do_tempo','moderacao','notas','ponto','possiveis_duplicatas','protocolo','registrado_em','relatos','situacao'],
  'ficha: só estas chaves');
select is((select j - array['relatos','linha_do_tempo','possiveis_duplicatas','ponto'] from f),
  jsonb_build_object('protocolo', :proto, 'categoria', 'buraco', 'bairro', 'Jardim Ângela', 'situacao', 'aberto', 'em_analise', false,
                     'registrado_em', '2026-12-10T13:00:00+00:00', 'apoios', 1, 'notas', '[]'::jsonb, 'acompanhando', false, 'moderacao', null),
  'ficha: cabeçalho');
select is((select array[round((j->'ponto'->>'lat')::numeric, 6), round((j->'ponto'->>'lng')::numeric, 6)] from f),
  array[round(tests.lat(0)::numeric, 6), round(tests.lng()::numeric, 6)], 'ficha: ponto real');
select is((select j->'relatos'->0 from f), jsonb_build_object('relato_id', :'r_a', 'autor', jsonb_build_object('conta_id', :'u_a', 'apelido', 'a49_a'),
  'descricao', 'Buraco fundo', 'foto_path', 'a49-a.jpg', 'oculto', false, 'criado_em', '2026-12-10T13:00:00+00:00'), 'ficha: autor por apelido e número interno');
select is((select j->'relatos'->1 from f), jsonb_build_object('relato_id', :'r_exc', 'autor', '{"excluida":true}'::jsonb,
  'descricao', 'Continua aqui', 'foto_path', null, 'oculto', false, 'criado_em', '2026-12-10T14:00:00+00:00'), 'ficha: conta excluída sem id e sem foto');
select is((select (j->'relatos'->2->'oculto')::text || (j->'relatos'->2->>'foto_path') from f), 'truea49-b.jpg', 'ficha: relato oculto aparece marcado, com foto');
select ok((select j::text !~ '@' from f), 'ficha: nenhum e-mail');
select ok((select strpos(j::text, :'u_exc') = 0 and j::text !~ 'a49[-_]exc' from f), 'ficha: nada identifica a conta excluída');
select is((select j->'linha_do_tempo'->'eventos' from f),
  '[{"tipo":"relatado","ciclo":1,"criado_em":"2026-12-10T13:00:00+00:00"},{"tipo":"publicado","ciclo":1,"criado_em":"2026-12-10T15:00:00+00:00"}]'::jsonb, 'linha do tempo: eventos');
select is((select j->'linha_do_tempo'->'ciclos' from f), '[{"numero":1,"inicio":"2026-12-10T13:00:00+00:00","fim":null}]'::jsonb, 'linha do tempo: ciclos');
select is((select j->'linha_do_tempo'->'decisoes' from f), jsonb_build_array(
  jsonb_build_object('acao', 'decisao', 'rotulo', 'Relato ocultado', 'ator_nome', 'Moderação', 'criado_em', '2026-12-11T12:00:00+00:00', 'motivo', null,
                     'de', null, 'para', null, 'decisao', null, 'relato_id', :'r_b'),
  jsonb_build_object('acao', 'aprovacao', 'rotulo', 'Relato aprovado', 'ator_nome', 'Moderação', 'criado_em', '2026-12-12T12:00:00+00:00', 'motivo', 'Foto confirma o local',
                     'de', 'pendente', 'para', 'aberto', 'decisao', null, 'relato_id', null),
  jsonb_build_object('acao', 'decisao', 'rotulo', null, 'ator_nome', null, 'criado_em', '2026-12-13T12:00:00+00:00', 'motivo', null,
                     'de', null, 'para', null, 'decisao', 'continua', 'relato_id', null)),
  'linha do tempo: decisões concluídas com ator, data e motivo; sistema sem nome; o contexto não sai');
select is((select array_agg((x->>'problema_id')::uuid order by o) from f, jsonb_array_elements(j->'possiveis_duplicatas') with ordinality t(x, o)),
  array[:'d_60', :'d_90']::uuid[], 'duplicatas: mesma categoria até 100 m, abertas ou pendentes, da mais perto para a mais longe');
select is((select j->'possiveis_duplicatas'->0 from f), jsonb_build_object('problema_id', :'d_60', 'protocolo', (select protocolo from problemas where id = :'d_60'),
  'situacao', 'aberto', 'registrado_em', '2026-12-01T13:00:00+00:00', 'distancia_m', 60), 'duplicatas: campos');
select is((select array_agg((acao, area, objeto_tipo, objeto_id, protocolo, ator_nome, contexto->>'rotulo')::text) from app.admin_auditoria where id > :a0),
  array[format('(consulta,lista,ficha,%s,%s,Consulta,"Abriu a ficha da ocorrência")', :'p', :proto)], 'ficha: uma consulta registrada (D22)');
select tests.ator(:'u_r');
select is((select j->'situacao' from (select admin_ocorrencia_ficha(id) as j from problemas where id = :'d_90') x), '"validacao"'::jsonb, 'ficha: pendente em validação');
select throws_ok($$ select admin_ocorrencia_ficha(gen_random_uuid()) $$, 'P0001', 'nao_encontrado', 'ficha: inexistente');

-- ===== notas =====
select tests.como_admin_db();
select max(id) as a0 from app.admin_auditoria \gset
select gen_random_uuid() as op1 \gset
select gen_random_uuid() as op2 \gset
select tests.como(:'u_rw');
create temp table n1 as select admin_nota_adicionar(:'p', E'  Recado-secreto-49 da equipe\n', :'op1') as j;
select is((select j from n1), '{"autor_nome":"Ana","criado_em":"2026-12-22T18:30:00+00:00","texto":"Recado-secreto-49 da equipe"}'::jsonb, 'nota: devolve autor, hora e texto');
select is(admin_nota_adicionar(:'p', E'  Recado-secreto-49 da equipe\n', :'op1'), (select j from n1), 'nota: repetir a operação devolve a mesma');
select throws_ok(format('select admin_nota_adicionar(%L, %L, %L)', :'p', 'outro texto', :'op1'), 'P0001', 'operacao_reutilizada', 'nota: mesma operação com outro texto');
select throws_ok(format('select admin_nota_adicionar(%L, %L, %L)', :'d_60', 'Recado-secreto-49 da equipe', :'op1'), 'P0001', 'operacao_reutilizada', 'nota: mesma operação em outra ocorrência');
select tests.como(:'u_rw2');
select throws_ok(format('select admin_nota_adicionar(%L, %L, %L)', :'p', 'Recado-secreto-49 da equipe', :'op1'), 'P0001', 'operacao_reutilizada', 'nota: operação de outra pessoa');
select throws_ok(format('select admin_nota_adicionar(%L, %L, %L)', :'p', E' \n\t ', gen_random_uuid()), 'P0001', 'nota_invalida', 'nota: vazia');
select throws_ok(format('select admin_nota_adicionar(%L, null, %L)', :'p', gen_random_uuid()), 'P0001', 'nota_invalida', 'nota: nula');
select throws_ok(format('select admin_nota_adicionar(%L, %L, %L)', :'p', repeat('é', 601), gen_random_uuid()), 'P0001', 'nota_invalida', 'nota: 601 caracteres');
select throws_ok(format('select admin_nota_adicionar(%L, %L, null)', :'p', 'x'), 'P0001', 'operacao_obrigatoria', 'nota: sem operação');
select throws_ok($$ select admin_nota_adicionar(gen_random_uuid(), 'x', gen_random_uuid()) $$, 'P0001', 'nao_encontrado', 'nota: ocorrência inexistente');
select tests.em('2026-12-22 15:31-03');
select lives_ok(format('select admin_nota_adicionar(%L, %L, %L)', :'p', repeat('é', 600), :'op2'), 'nota: 600 caracteres');
select tests.como(:'u_r');
select throws_ok(format('select admin_nota_adicionar(%L, %L, %L)', :'p', 'x', gen_random_uuid()), 'P0001', 'sem_permissao', 'nota: exige lista W');
select tests.como_admin_db();
select is((select count(*)::int from app.admin_notas), 2, 'nota: só as duas aceitas gravam');
select is((select array_agg((acao, area, objeto_tipo, objeto_id, protocolo, ator_nome, operacao_id)::text order by id) from app.admin_auditoria where id > :a0),
  array[format('(nota,lista,problema,%s,%s,Ana,%s)', :'p', :proto, :'op1'), format('(nota,lista,problema,%s,%s,Bruno,%s)', :'p', :proto, :'op2')],
  'nota: uma linha de auditoria por nota, nenhuma pelas recusadas');
select is((select contexto->>'texto' from app.admin_auditoria where operacao_id = :'op1'), 'Recado-secreto-49 da equipe', 'nota: a auditoria guarda o texto');
select ok(not exists (select 1 from app.admin_operacoes where resultado::text like '%Recado-secreto-49%'), 'nota: a operação guardada não copia o texto');
select throws_ok('update app.admin_notas set texto = ''x''', 'P0001', 'auditoria_imutavel', 'nota: não se altera');
select throws_ok('delete from app.admin_notas', 'P0001', 'auditoria_imutavel', 'nota: não se apaga');
select throws_ok('truncate app.admin_notas', 'P0001', 'auditoria_imutavel', 'nota: não se esvazia');
select throws_ok(format('insert into app.admin_notas (problema_id, autor, texto) values (%L, %L, %L)', :'p', :'m_rw', '   '), '23514', null, 'nota: a tabela recusa texto vazio');

select tests.ator(:'u_r');
select is((select jsonb_path_query_array(admin_ocorrencia_ficha(:'p'), '$.notas[*].autor_nome')), '["Bruno","Ana"]'::jsonb, 'nota: na ficha, a mais nova primeiro');
select is(admin_ocorrencia_ficha(:'p')->'notas'->1, (select j from n1), 'nota: na ficha com os mesmos campos');
select ok(strpos((admin_ocorrencia_ficha(:'p')->'linha_do_tempo')::text, 'Recado-secreto-49') = 0, 'nota: a cópia da auditoria não sai na linha do tempo');
select ok(strpos(admin_ocorrencias_listar('{}', 'registro', -1, 1, 50)::text, 'Recado-secreto-49') = 0, 'nota: não sai na lista');
select throws_ok($$ select admin_auditoria_listar('{}', 1, 100) $$, 'P0001', 'sem_permissao', 'nota: quem tem lista R não lê a auditoria');
select tests.ator(:'u_dono');
select is(admin_auditoria_item((select id from app.admin_auditoria where operacao_id = :'op1'))->'contexto'->>'texto', 'Recado-secreto-49 da equipe', 'nota: o dono lê a cópia na auditoria');

-- ===== notas nunca saem para o cidadão =====
create table tests.cidadas (n int, sql text);
insert into tests.cidadas values
  (1, format('select coalesce(string_agg(x::text, %L), %L) from detalhe_problema(%L, tests.lat(0), tests.lng()) x', '', '', :'p')),
  (2, format('select coalesce(string_agg(x::text, %L), %L) from problemas_no_mapa(tests.lat(0), tests.lng()) x', '', '')),
  (3, format('select coalesce(string_agg(x::text, %L), %L) from problemas_na_area(-46.95, -23.23, -46.85, -23.14, tests.lat(0), tests.lng()) x', '', '')),
  (4, 'select estatisticas(''tudo'')::text');
grant select on tests.cidadas to anon, authenticated;
create function tests.texto(p_sql text) returns text language plpgsql as $$
declare v text; begin execute p_sql into v; return v; end; $$;
grant execute on function tests.texto(text) to anon, authenticated;
select tests.como(:'u_a');
select ok(length(tests.texto(sql)) > 20 and strpos(tests.texto(sql), 'Recado-secreto-49') = 0 and tests.texto(sql) !~ 'acompanhando|"notas"',
          'cidadão: nenhuma nota na RPC ' || n) from tests.cidadas order by n;
select tests.como_anon();
select ok(length(tests.texto(sql)) > 20 and strpos(tests.texto(sql), 'Recado-secreto-49') = 0,
          'visitante: nenhuma nota na RPC ' || n) from tests.cidadas order by n;
select tests.como(:'u_r');
select throws_ok('select * from app.admin_notas', '42501', null, 'nota: a tabela não abre nem para membro');
select tests.como_admin_db();
select ok((select bool_and(c.relrowsecurity and not has_table_privilege(r, c.oid, 'select, insert, update, delete, truncate'))
             from pg_class c, unnest(array['anon', 'authenticated']) r where c.oid in ('app.admin_notas'::regclass, 'app.admin_acompanhamentos'::regclass)),
          'tabelas novas: RLS ligada e sem grant');
select ok(not has_table_privilege('service_role', 'app.admin_notas', 'update, delete, truncate'), 'nota: nem service_role altera');
-- toda função de app e public que chega a cada tabela, direto ou por outra função. As duas em separado: a exportação
-- da lista pode ler os acompanhamentos (só os de quem pede) e nunca as notas.
create temp table alcance as
  with recursive f as (
    select p.oid, p.proname::text as nome, p.pronamespace::regnamespace::text as esquema, p.prosrc as corpo
      from pg_proc p where p.pronamespace in ('app'::regnamespace, 'public'::regnamespace) and p.prokind = 'f'
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  ),
  a as (
    select t.tabela, f.oid, f.nome, f.esquema from f join (values ('admin_notas'), ('admin_acompanhamentos')) t(tabela) on f.corpo ~ ('\m' || t.tabela || '\M')
    union
    select a.tabela, f.oid, f.nome, f.esquema from a join f on f.corpo ~ ('\m' || a.nome || '\s*\(')
  )
  select tabela, esquema, nome from a;
select is((select array_agg(nome order by nome) from alcance where esquema = 'public' and tabela = 'admin_notas'),
          array['admin_auditoria_ficha', 'admin_nota_adicionar', 'admin_ocorrencia_ficha'],
          'notas: só a RPC que as grava e a ficha chegam a elas, mesmo por outra função (a exportação, não)');
select is((select array_agg(nome order by nome) from alcance where esquema = 'public' and tabela = 'admin_acompanhamentos'),
          array['admin_acompanhar', 'admin_auditoria_ficha', 'admin_exportar', 'admin_ocorrencia_ficha', 'admin_ocorrencia_vizinhas', 'admin_ocorrencias_listar'],
          'acompanhamentos: só as RPCs do painel que mostram os de quem pede');

-- ===== acompanhar =====
select max(id) as a0 from app.admin_auditoria \gset
select gen_random_uuid() as op3 \gset
select tests.como(:'u_rw');
select is(admin_acompanhar(:'p', true, :'op3'), '{"acompanhando":true}'::jsonb, 'acompanhar: liga');
select is(admin_acompanhar(:'p', true, :'op3'), '{"acompanhando":true}'::jsonb, 'acompanhar: repetir a operação devolve o mesmo');
select is(admin_acompanhar(:'p', true, gen_random_uuid()), '{"acompanhando":true}'::jsonb, 'acompanhar: já ligado continua ligado');
select throws_ok(format('select admin_acompanhar(%L, false, %L)', :'p', :'op3'), 'P0001', 'operacao_reutilizada', 'acompanhar: mesma operação com outro pedido');
select throws_ok(format('select admin_acompanhar(%L, null, %L)', :'p', gen_random_uuid()), 'P0001', 'parametros_invalidos', 'acompanhar: estado nulo');
select throws_ok($$ select admin_acompanhar(gen_random_uuid(), true, gen_random_uuid()) $$, 'P0001', 'nao_encontrado', 'acompanhar: ocorrência inexistente');
select is(admin_ocorrencia_ficha(:'p')->'acompanhando', 'true'::jsonb, 'acompanhar: a ficha da pessoa mostra');
select tests.como(:'u_rw2');
select is(admin_ocorrencia_ficha(:'p')->'acompanhando', 'false'::jsonb, 'acompanhar: é por membro');
select is(admin_acompanhar(:'p', false, gen_random_uuid()), '{"acompanhando":false}'::jsonb, 'acompanhar: desligar o que não estava ligado');
select tests.como(:'u_r');
select throws_ok(format('select admin_acompanhar(%L, true, %L)', :'p', gen_random_uuid()), 'P0001', 'sem_permissao', 'acompanhar: exige lista W');
select tests.como(:'u_rw');
select admin_acompanhar(:'p', false, gen_random_uuid());
select tests.como_admin_db();
select is((select count(*)::int from app.admin_acompanhamentos), 0, 'acompanhar: desliga');
select is((select array_agg((acao, area, objeto_id, protocolo, antes, depois, contexto->>'rotulo')::text order by id) from app.admin_auditoria where id > :a0 and acao <> 'consulta'),
  array[(select ('acompanhamento', 'lista', :'p', :proto, '{"acompanhando":false}'::jsonb, '{"acompanhando":true}'::jsonb, 'Iniciou o acompanhamento')::text),
        (select ('acompanhamento', 'lista', :'p', :proto, '{"acompanhando":true}'::jsonb, '{"acompanhando":false}'::jsonb, 'Encerrou o acompanhamento')::text)],
  'acompanhar: audita só quando o estado muda');

-- ===== vizinhas =====
select count(tests.prob('2026-11-10 10:00-03', 'outros', 'aberto', 5000)) from generate_series(1, 23);
select tests.ator(:'u_r');
create function tests.andar(p_ordem text, p_dir int, f jsonb default '{"de":"2026-11-10","ate":"2026-11-10","aba":"aberto"}') returns uuid[] language plpgsql as $$
declare
  v uuid := (admin_ocorrencias_listar(f, p_ordem, p_dir, 1, 10)->'itens'->0->>'problema_id')::uuid;
  j jsonb;
  r uuid[] := '{}';
begin
  while v is not null and cardinality(r) < 50 loop
    j := admin_ocorrencia_vizinhas(f, p_ordem, p_dir, v);
    if (j->>'posicao')::int <> cardinality(r) + 1 or (j->>'anterior')::uuid is distinct from r[cardinality(r)] then
      return null;
    end if;
    r := r || v;
    v := (j->>'proxima')::uuid;
  end loop;
  return r;
end;
$$;
create function tests.paginas(p_ordem text, p_dir int, f jsonb default '{"de":"2026-11-10","ate":"2026-11-10","aba":"aberto"}') returns uuid[] language sql as $$
  select array_agg((x->>'problema_id')::uuid order by p, o)
    from generate_series(1, 3) p, jsonb_array_elements(admin_ocorrencias_listar(f, p_ordem, p_dir, p, 10)->'itens') with ordinality t(x, o)
$$;
select is(tests.andar('registro', -1), tests.paginas('registro', -1), 'vizinhas: próxima a próxima refaz as três páginas da lista');
select is(tests.andar('situacao', 1), tests.paginas('situacao', 1), 'vizinhas: em outra ordem também');
select is(cardinality(tests.andar('duracao', 1)), 23, 'vizinhas: passa por todas');
-- valores misturados: horários, categorias, situações, apoios e bairros diferentes, dois sem bairro
insert into bairros (id, nome) values (9102, 'Ágape'), (9103, 'Vila Rio Branco');
create temp table mistas as
  select n, tests.prob('2026-11-15 08:00-03'::timestamptz + n * interval '37 minutes',
                       (array['outros', 'buraco', 'arvore', 'mato_alto'])[1 + n % 4]::categoria,
                       (array['aberto', 'pendente', 'resolvido'])[1 + n % 3]::status_problema) as id from generate_series(1, 12) n;
update problemas pr set bairro_id = (array[null, 9101, 9102, 9103, 9102, 9101])[1 + m.n % 6],
       resolvido_em = case when pr.status = 'resolvido' then pr.criado_em + (20 - m.n) * interval '1 day' end from mistas m where m.id = pr.id;
insert into vistos (problema_id, usuario_id, dia, criado_em)
  select m.id, u, '2026-11-16', '2026-11-16 10:00-03' from mistas m, unnest(array[:'u_a', :'u_b', :'u_mod']::uuid[]) with ordinality t(u, k) where k <= m.n % 4;
select is((select count(*)::int from problemas pr join mistas m using (id) where pr.bairro_id is null), 2, 'vizinhas: há duas sem bairro entre as misturadas');
select is((select array_agg(o || ' ' || d order by o, d) from unnest(array['categoria', 'local', 'registro', 'duracao', 'apoios', 'situacao']) o, unnest(array[1, -1]) d
            where tests.andar(o, d, '{"de":"2026-11-15","ate":"2026-11-15"}') is distinct from tests.paginas(o, d, '{"de":"2026-11-15","ate":"2026-11-15"}')
               or cardinality(tests.andar(o, d, '{"de":"2026-11-15","ate":"2026-11-15"}')) is distinct from 12), null,
          'vizinhas: com valores misturados e sem bairro, refazem a lista em toda ordem e direção');
select is((select array_agg(m.n order by t.k) from unnest(tests.andar('local', 1, '{"de":"2026-11-15","ate":"2026-11-15"}')) with ordinality t(id, k) join mistas m using (id)),
          array[10, 8, 4, 2, 11, 7, 5, 1, 9, 3, 12, 6], 'vizinhas: por bairro, as sem bairro no fim');
select is(admin_ocorrencia_vizinhas('{"de":"2026-11-10","ate":"2026-11-10"}', 'registro', -1, :'p'),
  '{"anterior":null,"proxima":null,"posicao":null,"total":23,"fora_do_filtro":true}'::jsonb, 'vizinhas: fora do filtro');
select is(admin_ocorrencia_vizinhas('{"de":"2026-12-10","ate":"2026-12-10"}', 'registro', -1, :'p'),
  '{"anterior":null,"proxima":null,"posicao":1,"total":1,"fora_do_filtro":false}'::jsonb, 'vizinhas: única do filtro');
select is(admin_ocorrencia_vizinhas('{"de":"2026-12-10","ate":"2026-12-10","aba":"resolvido"}', 'registro', -1, :'p')->'fora_do_filtro', 'true'::jsonb, 'vizinhas: a aba também filtra');
select throws_ok(format('select admin_ocorrencia_vizinhas(%L, %L, 1, %L)', '{}', 'x', :'p'), 'P0001', 'parametros_invalidos', 'vizinhas: ordem');

-- ===== portão das cinco RPCs =====
create table tests.rpc (n int, cmd text);
insert into tests.rpc values (1, $$ select admin_ocorrencias_listar('{}', 'registro', -1, 1, 10) $$), (2, $$ select admin_ocorrencia_vizinhas('{}', 'registro', -1, gen_random_uuid()) $$),
  (3, format('select admin_ocorrencia_ficha(%L)', :'p')), (4, format('select admin_nota_adicionar(%L, %L, %L)', :'p', 'x', gen_random_uuid())),
  (5, format('select admin_acompanhar(%L, true, %L)', :'p', gen_random_uuid()));
create function tests.erros(p_n int) returns text language plpgsql as $$
begin
  execute (select cmd from tests.rpc where n = p_n);
  return 'ok';
exception when others then
  return case when sqlstate = 'P0001' then sqlerrm else sqlstate end;
end;
$$;
grant select on tests.rpc to anon, authenticated;
grant execute on function tests.erros(int) to anon, authenticated;
create function tests.todas() returns text[] language sql as $$ select array_agg(distinct tests.erros(n)) from generate_series(1, 5) n $$;
grant execute on function tests.todas() to anon, authenticated;
select tests.como(:'u_sem');
select is(tests.todas(), array['sem_permissao'], 'portão: membro sem lista');
select tests.como(:'u_a');
select is(tests.todas(), array['sem_permissao'], 'portão: cidadão');
select tests.como_aal1(:'u_rw');
select is(tests.todas(), array['mfa_necessario'], 'portão: aal1');
select tests.como_anon();
select is(tests.todas(), array['42501'], 'portão: visitante');
select tests.como_admin_db();
select ok((select count(*) = 5 and bool_and(prosecdef and 'search_path=public, app, extensions, pg_temp' = any(proconfig)) from pg_proc
            where pronamespace = 'public'::regnamespace and proname in ('admin_ocorrencias_listar', 'admin_ocorrencia_vizinhas', 'admin_ocorrencia_ficha', 'admin_nota_adicionar', 'admin_acompanhar')),
          'as cinco RPCs: security definer com search_path fixo');

select * from finish();
rollback;
