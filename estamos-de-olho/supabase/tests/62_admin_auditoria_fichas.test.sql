begin;
\ir _helpers.psql
select plan(87);

-- A ficha por cima do histórico (lote 10, telas K / 33 e 34): admin_auditoria_decisoes, a sequência das aprovações e
-- recusas que têm ficha, e admin_auditoria_ficha, a decisão gravada com a ficha da ocorrência dela. Só o dono.
select tests.em('2026-12-20 10:00-03');
update config set valor = 1 where chave = 'admin_exige_mfa';
update config set valor = 3 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');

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
create function tests.ultima() returns bigint language sql as $$ select max(id) from app.admin_auditoria $$;
create function tests.prot(p uuid) returns bigint language sql as $$ select protocolo from problemas where id = p $$;
-- uma ocorrência aberta que espera a análise do conserto
create function tests.em_analise(p_cat public.categoria) returns uuid language plpgsql as $$
declare v uuid := tests.problema_aberto(p_cat);
begin
  update problemas set em_analise = true, analise_motivo = 'resolucao' where id = v;
  return v;
end; $$;
-- decide pela função do painel, como a pessoa, e devolve a linha da auditoria
create function tests.decidir(p_uid uuid, p uuid, p_decisao text, p_motivo text) returns bigint language plpgsql as $$
begin
  perform tests.ator(p_uid);
  perform admin_decidir_problema(p, 'resolucao', p_decisao, p_motivo, (select app.problema_estado(pr) from problemas pr where pr.id = p), gen_random_uuid());
  return tests.ultima();
end; $$;
-- uma linha solta, com o que a auditoria guardaria
create function tests.linha(p_acao text, p_tipo text, p_objeto text, p_protocolo bigint, p_motivo text default null) returns bigint language sql as $$
  select app.auditar(gen_random_uuid(), p_acao, 'moderacao', p_tipo, p_objeto, p_protocolo, null, null, p_motivo, '{"rotulo":"Linha de prova"}')
$$;
create function tests.ids(p jsonb) returns bigint[] language sql as $$
  select coalesce(array_agg((i->>'auditoria_id')::bigint order by o), '{}') from jsonb_array_elements(p) with ordinality x(i, o)
$$;
-- o que a sequência tem de dar, tirado das páginas da listagem
create function tests.pela_lista(p_filtros jsonb) returns bigint[] language plpgsql as $$
declare v bigint[] := '{}'; v_pagina jsonb; n int := 1;
begin
  loop
    v_pagina := admin_auditoria_listar(p_filtros, n, 3)->'itens';
    exit when v_pagina = '[]';
    v := v || (select coalesce(array_agg((i->>'id')::bigint order by o), '{}') from jsonb_array_elements(v_pagina) with ordinality x(i, o)
                where i->>'acao' in ('aprovacao', 'recusa') and i->>'objeto_tipo' = 'problema'
                  and exists (select 1 from problemas pr where pr.id::text = i->>'objeto_id'));
    n := n + 1;
  end loop;
  return v;
end; $$;
-- todas as chaves de um JSON, em qualquer nível
create function tests.chaves(p jsonb) returns text[] language sql as $$
  with recursive n(v) as (
    select p
    union all
    select f.v from n cross join lateral (
      select value as v from jsonb_each(case when jsonb_typeof(n.v) = 'object' then n.v else '{}' end)
      union all select value from jsonb_array_elements(case when jsonb_typeof(n.v) = 'array' then n.v else '[]' end)) f)
  select coalesce(array_agg(distinct k order by k), '{}') from n cross join lateral jsonb_object_keys(case when jsonb_typeof(n.v) = 'object' then n.v else '{}' end) k
$$;

select tests.criar_usuario('a62_dono') as u_dono \gset
select tests.criar_usuario('a62_mod') as u_mod \gset
select tests.criar_usuario('a62_cid') as u_cid \gset
select app.definir_proprietario('a62_dono@teste.local') as m_dono \gset
select tests.membro(:'u_mod', 'Moderadora Ana', '{"lista":"RW","moderacao":"RW","penalidades":"RW"}') as m_mod \gset

-- ===== decisões de verdade, em dias diferentes =====
select tests.em_analise('buraco') as p1 \gset
select tests.em_analise('mato_alto') as p2 \gset
select tests.em_analise('arvore') as p3 \gset
select tests.em('2026-12-20 12:00-03');
select tests.decidir(:'u_mod', :'p1', 'recusar', 'O conserto não aparece na foto') as d1 \gset
select tests.em('2026-12-21 12:00-03');
select tests.decidir(:'u_dono', :'p2', 'aprovar', 'Conserto visto pela equipe') as d2 \gset
-- uma função antiga: sem motivo e com outros campos
select tests.em('2026-12-22 09:00-03');
select tests.ator(:'u_mod');
select admin_decidir_analise(:'p3', false);
select tests.ultima() as d3 \gset

-- ===== linhas sem ficha =====
-- uma ocorrência que existiu e foi apagada
select tests.problema_aberto('calcada') as p_apagada \gset
select tests.prot(:'p_apagada') as prot_apagada \gset
select tests.em('2026-12-22 09:10-03');
select tests.linha('aprovacao', 'problema', :'p_apagada', :prot_apagada) as s_apagada \gset
delete from problemas where id = :'p_apagada';
-- outra, com o protocolo, o lugar e a categoria de uma que existe: nada disso serve para associar
select tests.linha('recusa', 'problema', gen_random_uuid()::text, tests.prot(:'p1'), 'O conserto não aparece na foto') as s_parecida \gset
select tests.linha('aprovacao', 'relato', (select id::text from relatos where problema_id = :'p1' order by ordem limit 1), tests.prot(:'p1')) as s_relato \gset
select tests.linha('recusa', 'problema', null, tests.prot(:'p1')) as s_sem_id \gset
select tests.linha('recusa', 'problema', 'JO-00001', null) as s_texto \gset
select tests.linha('aprovacao', 'conta', :'p1', null) as s_conta \gset
-- não é aprovação nem recusa
select tests.linha('decisao', 'problema', :'p1', tests.prot(:'p1')) as s_decisao \gset
select tests.linha('nota', 'problema', :'p1', tests.prot(:'p1')) as s_nota \gset
-- duas na mesma hora: o desempate é pelo id
select tests.linha('recusa', 'problema', :'p1', tests.prot(:'p1'), 'Empate um') as d4 \gset
select tests.linha('aprovacao', 'problema', :'p1', null, 'Empate dois') as d5 \gset
select tests.ator(null);
select tests.em('2026-12-22 09:20-03');
select tests.linha('aprovacao', 'problema', :'p2', tests.prot(:'p2'), 'Pelo sistema') as d6 \gset
select tests.em('2026-12-22 15:30-03');

-- ===== quem pode =====
select is(tests.erro_como(:'u_mod', $$ select admin_auditoria_decisoes('{}') $$), 'sem_permissao', 'sequência: Moderação não lê a auditoria');
select is(tests.erro_como(:'u_mod', format('select admin_auditoria_ficha(%s)', :d1)), 'sem_permissao', 'ficha: nem quem tem lista R, nem na decisão que é dela');
select is(tests.erro_como(:'u_cid', $$ select admin_auditoria_decisoes('{}') $$), 'sem_permissao', 'sequência: cidadão');
select is(tests.erro_como(:'u_cid', format('select admin_auditoria_ficha(%s)', :d1)), 'sem_permissao', 'ficha: cidadão');
select is(tests.erro_como(:'u_dono', $$ select admin_auditoria_decisoes('{}') $$, 'aal1'), 'mfa_necessario', 'sequência: dono em aal1');
select is(tests.erro_como(:'u_dono', format('select admin_auditoria_ficha(%s)', :d1), 'aal1'), 'mfa_necessario', 'ficha: dono em aal1');
select tests.como_anon();
select is(tests.erro($$ select admin_auditoria_decisoes('{}') $$), '42501', 'sequência: visitante não executa');
select is(tests.erro('select admin_auditoria_ficha(1)'), '42501', 'ficha: visitante não executa');
select tests.como(:'u_dono');
select is(tests.erro($$ select * from app.auditoria_recorte('{}') $$), '42501', 'o recorte é interno: nem o dono o chama');
select tests.como_admin_db();
select ok((select bool_and(p.prosecdef and 'search_path=public, app, extensions, pg_temp' = any (p.proconfig)) from pg_proc p
            where p.oid in ('public.admin_auditoria_decisoes(jsonb)'::regprocedure, 'public.admin_auditoria_ficha(bigint)'::regprocedure)),
          'as duas: security definer com search_path fixo');

-- ===== a sequência =====
-- daqui em diante o papel continua postgres (para comparar com a tabela) e a sessão é a do dono
select tests.ator(:'u_dono');
select tests.ultima() as a0 \gset
select is(tests.ids(admin_auditoria_decisoes('{}')), array[:d6, :d5, :d4, :d3, :d2, :d1]::bigint[],
          'só as que têm ficha, da mais nova para a mais antiga, com o empate pelo id');
select is(tests.ids(admin_auditoria_decisoes(null)), array[:d6, :d5, :d4, :d3, :d2, :d1]::bigint[], 'sem filtros: o mesmo');
select is(admin_auditoria_decisoes('{}')->5, jsonb_build_object('auditoria_id', :d1, 'protocolo', tests.prot(:'p1'), 'problema_id', :'p1'), 'o que cada item traz');
select is((admin_auditoria_decisoes('{}')->1->>'protocolo')::bigint, tests.prot(:'p1'), 'o protocolo é o da própria ocorrência, mesmo que a linha não o tenha');
select is(tests.ids(admin_auditoria_decisoes('{"acao":"recusa"}')), array[:d4, :d3, :d1]::bigint[], 'filtro: recusas');
select is(tests.ids(admin_auditoria_decisoes('{"acao":["aprovacao","nota"]}')), array[:d6, :d5, :d2]::bigint[], 'filtro com outra ação junto: só as decisões');
select is(admin_auditoria_decisoes('{"acao":"nota"}'), '[]', 'filtro sem aprovação nem recusa: vazio');
select is(admin_auditoria_decisoes('{"acao":["decisao","equipe"]}'), '[]', 'o mesmo com uma lista');
select is(tests.ids(admin_auditoria_decisoes('{"acao":[]}')), array[:d6, :d5, :d4, :d3, :d2, :d1]::bigint[], 'lista de ações vazia é todas, como na listagem');
select is(tests.ids(admin_auditoria_decisoes('{"periodo":"hoje"}')), array[:d6, :d5, :d4, :d3]::bigint[], 'filtro: hoje');
select is(tests.ids(admin_auditoria_decisoes('{"ator":"sistema"}')), array[:d6]::bigint[], 'filtro: sistema');

-- os mesmos filtros da listagem: a sequência é o que se tira das páginas dela
create table tests.filtros (f jsonb);
insert into tests.filtros values ('{}'), ('{"periodo":"hoje"}'), ('{"periodo":"7"}'), ('{"periodo":"30","acao":"aprovacao"}'),
  ('{"periodo":"livre","de":"2026-12-20","ate":"2026-12-21"}'), ('{"periodo":"livre","de":"2026-12-22"}'), ('{"ator":"sistema"}'),
  (jsonb_build_object('ator', :'m_mod')), (jsonb_build_object('ator', :'u_mod')), (jsonb_build_object('ator', :'m_dono', 'acao', jsonb_build_array('aprovacao', 'recusa'))),
  (jsonb_build_object('busca', app.protocolo_texto(tests.prot(:'p1')))), (jsonb_build_object('busca', 'jo' || tests.prot(:'p2'))),
  ('{"busca":"CONSERTO NAO"}'), ('{"busca":"linha de prova"}'), ('{"busca":"#abc"}'), ('{"busca":"100%"}'), ('{"acao":"nota"}'), ('{"acao":["recusa"],"busca":"foto"}');
select is(tests.ids(admin_auditoria_decisoes(f)), tests.pela_lista(f), 'igual à listagem: ' || regexp_replace(f::text, '[0-9a-f]{8}-[0-9a-f-]{27}', '<id>')) from tests.filtros;
select ok((select count(*) > 8 from tests.filtros where tests.pela_lista(f) <> '{}'), 'e a comparação não é entre listas vazias');

-- os mesmos erros
create table tests.errados (f jsonb);
insert into tests.errados values ('[]'), ('"x"'), ('{"periodo":"ano"}'), ('{"periodo":"livre","de":"ontem"}'), ('{"periodo":"livre","de":"2026-02-30"}'),
  ('{"periodo":"livre","de":"2026-12-22","ate":"2026-12-01"}'), ('{"ator":"ana"}'), ('{"acao":7}'), ('{"acao":{"a":1}}');
select is(tests.erro(format('select admin_auditoria_decisoes(%L)', f)) || ' ' || tests.erro(format('select admin_auditoria_listar(%L, 1, 10)', f)),
          'parametros_invalidos parametros_invalidos', 'o mesmo erro da listagem: ' || f::text) from tests.errados;
select is(tests.ultima(), :a0::bigint, 'ler a sequência não registra nada');

-- ===== a ficha =====
select admin_auditoria_ficha(:d1) as f1 \gset
select is(array(select jsonb_object_keys(:'f1'::jsonb) order by 1), '{decisao,ficha}', 'ficha: a decisão e a ficha');
select is(:'f1'::jsonb->'decisao', (select jsonb_build_object('auditoria_id', a.id, 'acao', 'recusa', 'rotulo', 'Conserto recusado', 'ator', :'u_mod', 'ator_nome', 'Moderadora Ana',
                                                              'em', a.criado_em, 'motivo', 'O conserto não aparece na foto', 'antes', a.antes, 'depois', a.depois)
                                     from app.admin_auditoria a where a.id = :d1), 'a decisão, como foi gravada');
select is(:'f1'::jsonb->'decisao'->'depois'->>'decisao', 'recusar', 'com o depois gravado');
select is(:'f1'::jsonb->'ficha'->>'protocolo', tests.prot(:'p1')::text, 'a ficha é a da ocorrência da decisão');
-- D22: a própria ficha registra a consulta, uma vez
select is((select count(*)::int from app.admin_auditoria where id > :a0), 1, 'abrir registra uma linha só');
select is((select (acao, area, objeto_tipo, objeto_id, protocolo, ator, contexto->>'rotulo')::text from app.admin_auditoria where id > :a0),
          format('(consulta,lista,ficha,%s,%s,%s,"Abriu a ficha da ocorrência")', :'p1', tests.prot(:'p1'), :'u_dono'), 'a mesma consulta de quem abre a ficha pela lista');
select is(:'f1'::jsonb->'ficha', admin_ocorrencia_ficha(:'p1') - 'moderacao', 'a ficha é a de sempre, sem o bloco moderacao');

-- a função antiga: sem motivo, e com os campos dela
select is((admin_auditoria_ficha(:d3)->'decisao') - array['auditoria_id', 'em', 'ator'],
          '{"acao":"recusa","rotulo":"Análise recusada","ator_nome":"Moderadora Ana","motivo":null,
            "antes":{"status":"aberto","em_analise":true,"analise_motivo":"resolucao"},"depois":{"status":"aberto","em_analise":false,"aprovar":false}}', 'função antiga: sem motivo, com os campos gravados');
select is((admin_auditoria_ficha(:d6)->'decisao')->'ator', 'null', 'do sistema: ator nulo');

-- ===== a decisão não muda quando a situação muda =====
select :'f1'::jsonb->'decisao' as gravada \gset
update problemas set status = 'resolvido', resolvido_em = app.agora() where id = :'p1';
update app.admin_equipe set nome = 'Ana Renomeada', ativo = false where id = :'m_mod';
select is(admin_auditoria_ficha(:d1)->'decisao', :'gravada', 'a situação, o nome e o acesso de quem decidiu mudaram: a decisão é a mesma');
select is(admin_auditoria_ficha(:d1)->'ficha'->>'situacao', 'resolvido', 'e a ficha mostra a situação de hoje');
update app.admin_equipe set nome = 'Moderadora Ana', ativo = true where id = :'m_mod';

-- ===== nada que sirva para decidir de novo =====
update problemas set status = 'aberto', resolvido_em = null, em_analise = true, analise_motivo = 'resolucao' where id = :'p1';
select is(jsonb_array_length(admin_ocorrencia_ficha(:'p1')->'moderacao'->'itens'), 1, 'pré: pela lista, a mesma ocorrência está na fila e pode ser decidida');
select is(admin_auditoria_ficha(:d1)->'ficha'->'em_analise', 'true', 'pelo histórico, a ficha diz que ela está em análise');
select ok(not admin_auditoria_ficha(:d1)->'ficha' ? 'moderacao', 'mas não traz o bloco moderacao');
select is(array(select unnest(tests.chaves(admin_auditoria_ficha(:d1))) intersect
                select unnest(array['moderacao', 'itens', 'item', 'estado_esperado', 'decisoes_permitidas', 'pode_decidir', 'elegivel', 'sinais', 'contas', 'denuncias'])),
          '{}', 'nem, em nível nenhum, um campo com que se decide');
select ok(tests.chaves(admin_ocorrencia_ficha(:'p1')) @> array['moderacao', 'itens', 'item', 'estado_esperado', 'decisoes_permitidas', 'pode_decidir', 'elegivel'], 'pré: são os campos da ficha que decide');

-- ===== sem ficha =====
select tests.ultima() as a1 \gset
create table tests.sem_ficha (n int, id bigint, caso text);
insert into tests.sem_ficha values (1, :s_apagada, 'ocorrência apagada'), (2, :s_parecida, 'outra ocorrência tem o mesmo protocolo, o mesmo motivo'), (3, :s_relato, 'decisão sobre um relato'),
  (4, :s_sem_id, 'linha sem o id'), (5, :s_texto, 'id que não é de ocorrência'), (6, :s_conta, 'decisão sobre uma conta, com o id de uma ocorrência');
select is(admin_auditoria_ficha(id) - 'decisao', '{"indisponivel":"sem_protocolo"}', 'sem ficha: ' || caso) from tests.sem_ficha order by n;
select is(admin_auditoria_ficha(:s_parecida)->'decisao'->>'motivo', 'O conserto não aparece na foto', 'sem ficha, a decisão gravada continua na resposta');
select is(tests.erro('select admin_auditoria_ficha(-1)') || ' ' || tests.erro('select admin_auditoria_ficha(null)'), 'nao_encontrado nao_encontrado', 'id que não existe, ou nulo');
select is(tests.erro(format('select admin_auditoria_ficha(%s)', :s_decisao)), 'nao_e_decisao', 'outra decisão sobre a ocorrência tem erro próprio');
select is(tests.erro(format('select admin_auditoria_ficha(%s)', :s_nota)), 'nao_e_decisao', 'e uma nota também');
select is(tests.ultima(), :a1::bigint, 'sem ficha ou com erro, nada é registrado');

-- ===== conta excluída depois da decisão =====
-- a dona de um relato de p2, suspensa pela equipe, e a própria conta de quem decidiu d1
select r.usuario_id as u_saiu, pf.apelido as apelido_saiu from relatos r join perfis pf on pf.id = r.usuario_id where r.problema_id = :'p2' order by r.ordem limit 1 \gset
select tests.ator(:'u_mod');
select admin_penalidade_aplicar(:'u_saiu', 'suspensao', 7, 'Texto repetido', gen_random_uuid());
select tests.ultima() as s_suspensao \gset
select tests.como(:'u_saiu');
select excluir_minha_conta();
select tests.como(:'u_mod');
select excluir_minha_conta();
select tests.como_admin_db();
select tests.ator(:'u_dono');
select is((select i - array['criado_em', 'operacao_id', 'protocolo_texto', 'protocolo', 'dia', 'fase', 'area'] from jsonb_array_elements(admin_auditoria_listar('{"acao":"suspensao"}', 1, 10)->'itens') i),
          jsonb_build_object('id', :s_suspensao, 'ator', :'u_mod', 'ator_nome', 'Moderadora Ana', 'acao', 'suspensao', 'objeto_tipo', 'conta', 'objeto_id', :'u_saiu', 'motivo', 'Texto repetido',
                             'rotulo', 'Conta suspensa', 'alvo', null), 'listagem: a linha da conta excluída guarda o id interno, e nenhum nome');
select is(admin_auditoria_item(:s_suspensao)->>'objeto_id', :'u_saiu', 'detalhe: o mesmo id');
select ok(strpos(admin_auditoria_item(:s_suspensao)::text || admin_auditoria_listar('{}', 1, 100)::text || admin_auditoria_ficha(:d2)::text, :'apelido_saiu') = 0,
          'nem a listagem, nem o detalhe, nem a ficha mostram o apelido que a exclusão tirou');
select is((select r->'autor' from jsonb_array_elements(admin_auditoria_ficha(:d2)->'ficha'->'relatos') with ordinality x(r, o) order by o limit 1), '{"excluida":true}', 'ficha: o relato é de conta excluída, sem número');
select ok(strpos(admin_auditoria_ficha(:d2)::text, :'u_saiu') = 0, 'e o id da conta não está em lugar nenhum da resposta');
select is(admin_auditoria_ficha(:d1)->'decisao'->>'ator_nome', 'Moderadora Ana', 'quem decidiu e depois excluiu a conta continua com o nome gravado');

-- ===== sem lista R =====
-- o dono tem todas as letras: o caso só existe se a regra mudar. Aqui ela é trocada, e a transação é desfeita no fim
create or replace function app.membro_pode(p_membro uuid, p_proprietario boolean, p_area text, p_acao text) returns boolean
language sql stable security definer set search_path = public, app, extensions, pg_temp as $$ select p_area <> 'lista' $$;
select tests.ultima() as a2 \gset
select is(admin_auditoria_ficha(:d1), jsonb_build_object('decisao', :'gravada'::jsonb, 'indisponivel', 'sem_permissao'), 'sem lista R: a decisão, e nada da ocorrência');
select is(admin_auditoria_ficha(:s_apagada)->>'indisponivel', 'sem_permissao', 'nem se ela ainda existe');
select is(tests.ids(admin_auditoria_decisoes('{}')), array[:d6, :d5, :d4, :d3, :d2, :d1]::bigint[], 'a sequência não depende de lista R');
select is(tests.ultima(), :a2::bigint, 'e nada é registrado');

select * from finish();
rollback;
