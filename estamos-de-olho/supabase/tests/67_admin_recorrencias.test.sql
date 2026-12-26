begin;
\ir _helpers.psql
select plan(146);

-- Recorrências do painel (lote 07): pares por distância real, sem rua e sem dizer que o defeito é o mesmo.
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
-- sessão da pessoa com o papel do banco (para ler também as funções internas)
create function tests.ator(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;

-- Cada caso fica num lugar próprio, a p_km quilômetros da base; p_m é a distância exata do centro desse lugar.
create table tests.oc (nome text primary key, id uuid, protocolo bigint);
create function tests.oc(p_nome text, p_km int, p_m float8, p_criado timestamptz, p_fim timestamptz default null, p_cat public.categoria default 'buraco',
                         p_bairro int default null, p_status public.status_problema default null) returns uuid language plpgsql as $$
declare
  v_id uuid;
  v_status public.status_problema := coalesce(p_status, case when p_fim is null then 'aberto' else 'resolvido' end::public.status_problema);
begin
  insert into public.problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em, resolvido_em)
  values (p_cat, ST_Project(app.ponto_de(tests.lat(p_km * 1000), tests.lng()), p_m, radians(37)), p_bairro, v_status, p_criado,
          case when v_status in ('aberto', 'resolvido') then p_criado end, p_fim)
  returning id into v_id;
  insert into public.ciclos (problema_id, numero, inicio, fim, limiar_resolucao) values (v_id, 1, p_criado, p_fim, case when p_fim is not null then 3 end);
  insert into tests.oc select p_nome, v_id, pr.protocolo from public.problemas pr where pr.id = v_id;
  return v_id;
end;
$$;
create function tests.id(p_nome text) returns uuid language sql stable as $$ select o.id from tests.oc o where o.nome = p_nome $$;
create function tests.p(p_nome text) returns bigint language sql stable as $$ select o.protocolo from tests.oc o where o.nome = p_nome $$;
-- candidatos de uma ocorrência: nome e metros, na ordem do nome
create function tests.cand(p_nome text) returns text language sql stable as $$
  select string_agg(o.nome || '#' || c.conserto_ciclo || '@' || c.metros, ' ' order by o.nome, c.conserto_ciclo)
    from app.recorrencia_candidatos(tests.id(p_nome)) c join tests.oc o on o.id = c.conserto_problema
$$;
-- o par automático: conserto@metros/dias/dentro
create function tests.par(p_nome text, p_raio int default 25) returns text language sql stable as $$
  select a.nome || '@' || r.metros || '/' || r.dias || '/' || r.dentro
    from app.recorrencia_pares('{"de":"2025-12-23","ate":"2026-12-22"}', p_raio) r join tests.oc a on a.id = r.conserto_problema where r.problema_id = tests.id(p_nome)
$$;
create function tests.rec(p_f jsonb, p_raio int, p_escopo text, p_ordem text, p_pag int default 1, p_tam int default 40, p_ref jsonb default null) returns jsonb language sql stable as $$
  select admin_recorrencias(p_f, p_raio, p_escopo, p_ordem, p_pag, p_tam, p_ref)
$$;
create function tests.nomes(p jsonb) returns text language sql stable as $$
  select string_agg(o.nome, ' ' order by n) from jsonb_array_elements(p->'pares') with ordinality t(x, n) join tests.oc o on o.protocolo = (x->'novo'->>'protocolo')::bigint
$$;

select tests.criar_usuario('a67_tudo', true, '2025-01-01') as u_tudo \gset
select tests.criar_usuario('a67_ler', true, '2025-01-01') as u_ler \gset
select tests.criar_usuario('a67_sem', true, '2025-01-01') as u_sem \gset
select tests.criar_usuario('a67_x', true, '2025-01-01') as u_x \gset
select tests.criar_usuario('a67_cid', true, '2025-01-01') as u_cid \gset
select tests.membro(:'u_tudo', 'Tudo', '{"mapa":"R","lista":"R","estatisticas":"RX"}') as m_tudo \gset
select tests.membro(:'u_ler', 'Consulta', '{"estatisticas":"R"}') as m_ler \gset
select tests.membro(:'u_sem', 'Sem', '{"geral":"RX","mapa":"RX","lista":"RWX","moderacao":"RWX","penalidades":"RWX","comunidade":"RX","relatorios":"RX","configuracoes":"RW"}') as m_sem \gset
select tests.membro(:'u_x', 'Sem lista', '{"estatisticas":"RX","mapa":"R"}') as m_x \gset
select id as b1, nome as n1 from bairros order by id limit 1 \gset
select id as b2, nome as n2 from bairros order by id offset 1 limit 1 \gset
select tests.ator(:'u_tudo');

-- ===== banco vazio =====
select tests.rec('{}', 25, 'dentro', 'recentes') as v \gset
select is((:'v'::jsonb->'pares', :'v'::jsonb->'total')::text, '([],0)', 'vazio: sem pares');
select is(:'v'::jsonb->'contagens', '{"dentro":0,"fora":0,"todos":0}'::jsonb, 'vazio: contagens zero');
select is(:'v'::jsonb->'referencia', '{"modo":"auto","valida":false,"de":null,"ate":null,"motivo":"antes_do_inicio","contagens":null}'::jsonb, 'vazio: referência nula com o motivo');

-- ===== quem é candidato =====
-- 1: distância real, e não o endereço
select tests.oc('a0', 1, 0, '2026-10-01 09:00-03', '2026-10-05 09:00-03');
select tests.oc('a150', 1, 150, '2026-12-01 09:00-03');
select tests.oc('a20', 1, 20, '2026-12-01 09:00-03');
select is(tests.cand('a150'), null, 'mesmo lugar com o ponto a 150 m não é candidato');
select is(tests.par('a150'), null, 'sem candidato, sem par');
select is(tests.cand('a20'), 'a0#1@20.00', 'outro ponto dentro do raio é');
select is(tests.par('a20'), 'a0@20.00/57/true', 'par: metros, dias de calendário e dentro');
-- 2: categoria
select tests.oc('b0', 2, 0, '2026-10-01 09:00-03', '2026-10-05 09:00-03', 'mato_alto');
select tests.oc('b5', 2, 5, '2026-12-01 09:00-03');
select is(tests.cand('b5'), null, 'outra categoria fica fora');
-- 3: o dia do conserto tem de ser anterior, em Jundiaí
select tests.oc('c0', 3, 0, '2026-11-01 09:00-03', '2026-12-01 00:10-03');
select tests.oc('c1', 3, 1, '2026-12-01 23:50-03');
select tests.oc('c2', 3, 2, '2026-12-02 00:05-03');
select is(tests.cand('c1'), null, 'conserto no mesmo dia não conta, mesmo horas antes');
select is(tests.par('c2'), 'c0@2.00/1/true', 'dia seguinte em Jundiaí conta');
select tests.oc('d0', 4, 0, '2026-11-01 09:00-03', '2026-12-01 22:30-03');  -- já é 02/12 em UTC
select tests.oc('d1', 4, 1, '2026-12-02 08:00-03');
select is(tests.par('d1'), 'd0@1.00/1/true', 'o dia é o de Jundiaí, não o de UTC');
select tests.oc('d2', 4, 2, '2026-11-30 08:00-03');
select is(tests.cand('d2'), null, 'conserto depois do registro não conta');
-- 4: reabertura
select tests.oc('e0', 5, 0, '2026-10-01 09:00-03', '2026-10-05 09:00-03');
insert into ciclos (problema_id, numero, inicio) values (tests.id('e0'), 2, '2026-12-05 09:00-03');
update problemas set ciclo_atual = 2, status = 'aberto', resolvido_em = null where id = tests.id('e0');
select is(tests.cand('e0'), null, 'reabertura: a ocorrência nunca é par dela mesma');
select tests.oc('e3', 5, 3, '2026-12-06 09:00-03');
select is(tests.cand('e3'), 'e0#1@3.00', 'o conserto de uma reaberta ainda é um conserto anterior para outra');
update ciclos set fim = '2026-12-05 12:00-03' where problema_id = tests.id('e0') and numero = 2;
select is(tests.par('e3'), 'e0@3.00/1/true', 'dois consertos da mesma ocorrência: o mais recente');
select is(tests.cand('e3'), 'e0#1@3.00 e0#2@3.00', 'os dois ficam selecionáveis');
-- 5: recusadas
select tests.oc('f0', 6, 0, '2026-10-01 09:00-03', '2026-10-05 09:00-03');
select tests.oc('f1', 6, 1, '2026-12-01 09:00-03', null, 'buraco', null, 'pendente');
select is(tests.cand('f1'), 'f0#1@1.00', 'nova em validação entra, como no recorte');
update problemas set analise_recusada_em = '2026-12-02 09:00-03' where id = tests.id('f1');
select is(tests.par('f1'), null, 'nova recusada fica fora');
select throws_ok($$ select admin_recorrencia_candidatos(tests.id('f1')) $$, 'P0001', 'nao_encontrado', 'candidatos de uma recusada: nao_encontrado');
select tests.oc('f2', 6, 2, '2026-12-03 09:00-03');
select is(tests.cand('f2'), 'f0#1@2.00', 'antes de marcar como falsa');
update problemas set status = 'expirado', resolvido_em = null where id = tests.id('f0');
select is(tests.cand('f2'), null, 'ciclo fechado por falso não é conserto');
select is(tests.par('f2'), null, 'nem forma par');
-- 6: o limite dos 100 m e o do raio
select tests.oc('g0', 7, 0, '2026-10-01 09:00-03', '2026-10-05 09:00-03');
select tests.oc('g100', 7, 100, '2026-12-01 09:00-03');
select is(tests.par('g100', 100), 'g0@100.00/57/true', 'exatamente 100 m: candidato e dentro do raio de 100');
select is(tests.cand('g100'), 'g0#1@100.00', 'exatamente 100 m: na lista de candidatos');
select is(tests.par('g100', 50), 'g0@100.00/57/false', 'exatamente 100 m: fora do raio de 50');
select tests.oc('h0', 8, 0, '2026-10-01 09:00-03', '2026-10-05 09:00-03');
select tests.oc('h101', 8, 100.02, '2026-12-01 09:00-03');
select is(tests.cand('h101'), null, '100,02 m não é candidato');
select tests.oc('i' || r, 10 + r / 5, r, '2026-12-01 09:00-03') from unnest(array[10, 25, 50]) r;
select tests.oc('i' || r || 'c', 10 + r / 5, 0, '2026-10-01 09:00-03', '2026-10-05 09:00-03') from unnest(array[10, 25, 50]) r;
select is(tests.par('i' || r, r), format('i%sc@%s.00/57/true', r, r), format('exatamente no raio de %s m: dentro', r)) from unnest(array[10, 25, 50]) r;
select tests.oc('j25', 22, 25.02, '2026-12-01 09:00-03');
select tests.oc('j0', 22, 0, '2026-10-01 09:00-03', '2026-10-05 09:00-03');
select is(tests.par('j25', 25), 'j0@25.02/57/false', '25,02 m: fora do raio de 25');

-- ===== vários candidatos =====
select tests.oc('k0', 30, 0, '2026-12-10 09:00-03');
select tests.oc('k_velho', 30, 2, '2026-06-01 09:00-03', '2026-06-10 09:00-03');
select tests.oc('k_novo', 30, 18, '2026-09-01 09:00-03', '2026-09-10 09:00-03');
select tests.oc('k_longe', 30, 60, '2026-11-01 09:00-03', '2026-11-30 09:00-03');
select is(tests.par('k0', 25), 'k_novo@18.00/91/true', 'dois consertos no raio: o mais recente, não o mais perto');
select is(tests.par('k0', 10), 'k_velho@2.00/183/true', 'raio menor: só o que cabe nele');
select is(tests.par('k0', 100), 'k_longe@60.00/10/true', 'raio maior: o mais recente de todos');
select is((select jsonb_agg(jsonb_build_array(x->'conserto'->'protocolo', x->'metros', x->'dias') order by o) from jsonb_array_elements(admin_recorrencia_candidatos(tests.id('k0'))->'candidatos') with ordinality t(x, o)),
  jsonb_build_array(jsonb_build_array(tests.p('k_longe'), 60.00, 10), jsonb_build_array(tests.p('k_novo'), 18.00, 91), jsonb_build_array(tests.p('k_velho'), 2.00, 183)), 'candidatos: todos, do dia mais recente ao mais antigo');
select tests.oc('l0', 31, 0, '2026-12-10 09:00-03');
select tests.oc('l_40', 31, 40, '2026-06-01 09:00-03', '2026-06-10 09:00-03');
select tests.oc('l_70', 31, 70, '2026-11-01 09:00-03', '2026-11-30 09:00-03');
select is(tests.par('l0', 25), 'l_40@40.00/183/false', 'nenhum no raio: o mais perto, não o mais recente');
select tests.oc('m0', 32, 0, '2026-12-10 09:00-03');
select tests.oc('m_9', 32, 9, '2026-06-01 09:00-03', '2026-11-30 18:00-03');
select tests.oc('m_4', 32, 4, '2026-06-01 09:00-03', '2026-11-30 08:00-03');
select is(tests.par('m0', 25), 'm_4@4.00/10/true', 'consertos no mesmo dia: o mais perto, ainda que mais cedo');
select tests.oc('m_4b', 32, 4, '2026-06-01 09:00-03', '2026-11-30 12:00-03');
select is(tests.par('m0', 25), 'm_4b@4.00/10/true', 'mesmo dia e mesma distância: a hora mais recente');

-- ===== a lista =====
delete from problemas;
delete from tests.oc;
select tests.oc('c' || i, i, 0, '2026-05-01 09:00-03', timestamptz '2026-10-01 09:00-03' + interval '1 day' * i, 'buraco', :b1) from generate_series(1, 7) i;
select tests.oc('n1', 1, 5, '2026-12-22 14:00-03', null, 'buraco', :b1);   -- último dia da janela
select tests.oc('n2', 2, 5, '2026-12-22 09:00-03', null, 'buraco', :b2);   -- outro bairro que o do conserto
select tests.oc('n3', 3, 20, '2026-11-23 00:00-03');                       -- primeiro instante da janela, sem bairro
select tests.oc('n4', 4, 60, '2026-12-01 09:00-03', null, 'buraco', :b1);
select tests.oc('n5', 5, 80, '2026-12-22 09:00-03', null, 'buraco', :b1);
select tests.oc('r6', 6, 10, '2026-11-22 23:59:59-03', null, 'buraco', :b1); -- referência
select tests.oc('r7', 7, 50, '2026-11-01 09:00-03', null, 'buraco', :b1);
select tests.oc('c1b', 1, 30, '2026-05-01 09:00-03', '2026-06-01 09:00-03', 'buraco', :b1);
select tests.rec('{}', 25, 'dentro', 'recentes') as v \gset
select is(:'v'::jsonb->'contagens', '{"dentro":3,"fora":2,"todos":5}'::jsonb, 'contagens: cada nova uma vez, também com dois candidatos; o último dia da janela entra');
select is(:'v'::jsonb->'referencia', '{"modo":"auto","valida":true,"de":"2026-10-24","ate":"2026-11-22","motivo":null,"contagens":{"dentro":1,"fora":1,"todos":2}}'::jsonb, 'referência: as contagens dela');
select is(tests.nomes(:'v'), 'n2 n1 n3', 'recentes: por dia do registro; no mesmo dia e na mesma distância, o protocolo mais novo');
select is((:'v'::jsonb->>'total')::int, 3, 'total do escopo');
select is(tests.nomes(tests.rec('{}', 25, 'fora', 'recentes')), 'n5 n4', 'escopo fora');
select is(tests.nomes(tests.rec('{}', 25, 'todos', 'recentes')), 'n2 n1 n5 n4 n3', 'escopo todos: no mesmo dia, o mais perto');
select is(tests.nomes(tests.rec('{}', 25, 'todos', 'perto')), 'n2 n1 n3 n4 n5', 'ordem: menor distância');
select is(tests.nomes(tests.rec('{}', 25, 'todos', 'curtos')), 'n3 n4 n5 n2 n1', 'ordem: menor intervalo');
select is(tests.rec('{}', 10, 'dentro', 'recentes')->'contagens', '{"dentro":2,"fora":3,"todos":5}'::jsonb, 'raio menor: os mesmos pares, outra divisão');
select is(tests.rec('{}', 100, 'fora', 'recentes') - 'referencia' - 'filtros' - 'com_pontos', '{"raio":100,"escopo":"fora","ordem":"recentes","pagina":1,"tamanho":40,"pares":[],"contagens":{"dentro":5,"fora":0,"todos":5},"total":0}'::jsonb,
  'escopo sem par: vazio, com as contagens certas');
select is(tests.nomes(tests.rec('{}', 25, 'todos', 'recentes', 1, 2)) || ' | ' || tests.nomes(tests.rec('{}', 25, 'todos', 'recentes', 2, 2)) || ' | ' || tests.nomes(tests.rec('{}', 25, 'todos', 'recentes', 3, 2)), 'n2 n1 | n5 n4 | n3', 'páginas: sem repetir nem faltar');
select is((tests.rec('{}', 25, 'todos', 'recentes', 9)->'pares', tests.rec('{}', 25, 'todos', 'recentes', 9)->'total', tests.rec('{}', 25, 'todos', 'recentes', 9)->'contagens'->'todos')::text, '([],5,5)', 'página além do fim: vazia, com os totais');
select is(tests.nomes(tests.rec(format('{"bairro":%s}', :b2)::jsonb, 25, 'todos', 'recentes')), 'n2', 'filtro de bairro: vale para a nova; o conserto pode ser de outro');
select is(tests.rec('{"categoria":"arvore"}', 25, 'todos', 'recentes')->'contagens'->'todos', '0'::jsonb, 'filtro de categoria');
select is(tests.nomes(tests.rec('{"de":"2026-12-22","ate":"2026-12-22"}', 25, 'todos', 'recentes')), 'n2 n1 n5', 'um dia só');
select is(tests.rec('{"de":"2026-12-02","ate":"2026-12-10"}', 25, 'todos', 'recentes')->'contagens', '{"dentro":0,"fora":0,"todos":0}'::jsonb, 'período sem ocorrência');
select is(tests.rec('{}', 25, 'todos', 'recentes', 1, 40, '{"modo":"nenhum"}')->'referencia', '{"modo":"nenhum","valida":false,"de":null,"ate":null,"motivo":"desligada","contagens":null}'::jsonb, 'referência desligada');
select is(tests.rec('{}', 25, 'todos', 'recentes', 1, 40, '{"modo":"manual","de":"2026-10-20"}')->'referencia'->'contagens', '{"dentro":0,"fora":1,"todos":1}'::jsonb, 'referência manual');
select is(tests.rec('{}', 25, 'todos', 'recentes', 1, 40, '{"modo":"manual","de":"2026-11-20"}')->'referencia'->>'motivo', 'sobreposta', 'referência manual inválida: nula com o motivo');
-- a mesma coorte da Visão geral, com todos os pares menos os que não têm candidato
select ok(not exists (select 1 from app.recorrencia_pares(app.admin_filtros('{}'), 25) p where p.problema_id not in (select r.problema_id from app.admin_recorte(app.admin_filtros('{}')) r)), 'toda nova é do recorte');
select ok(not exists (select 1 from app.recorrencia_pares(app.admin_filtros('{}'), 25) p
                       where not exists (select 1 from app.admin_consertos('{"de":"2025-01-01","ate":"2026-12-22"}') k where k.problema_id = p.conserto_problema and k.fim = p.conserto_em)), 'todo conserto é um dos da Visão geral');

-- o par
select is((:'v'::jsonb->'pares'->1) - 'novo' - 'conserto', '{"metros":5.00,"dias":81,"dentro":true,"outros_candidatos":1}'::jsonb, 'par: medidas e o outro conserto selecionável');
select is((select array_agg(k order by k) from jsonb_object_keys(:'v'::jsonb->'pares'->0->'novo') k),
  array['bairro','bairro_id','categoria','criado_em','dia','lat','lng','problema_id','protocolo','protocolo_texto','situacao'], 'nova: só estes campos (sem rua e sem conta)');
select is((select array_agg(k order by k) from jsonb_object_keys(:'v'::jsonb->'pares'->0->'conserto') k),
  array['bairro','bairro_id','categoria','ciclo','conserto_em','criado_em','dia','lat','lng','problema_id','protocolo','protocolo_texto','situacao'], 'conserto: só estes campos');
select is((:'v'::jsonb->'pares'->0->'novo'->>'bairro', :'v'::jsonb->'pares'->0->'conserto'->>'bairro', :'v'::jsonb->'pares'->0->'conserto'->>'dia', :'v'::jsonb->'pares'->0->'conserto'->>'situacao', :'v'::jsonb->'pares'->0->'novo'->>'dia')::text,
  (:'n2'::text, :'n1'::text, '2026-10-03'::text, 'resolvido'::text, '2026-12-22'::text)::text, 'par: bairros, datas e situação de cada ponta');
select is(:'v'::jsonb->'pares'->2->'novo'->'bairro', 'null'::jsonb, 'nova sem bairro: nulo');
select is(round(ST_Distance(app.ponto_de((x->'novo'->>'lat')::float8, (x->'novo'->>'lng')::float8), app.ponto_de((x->'conserto'->>'lat')::float8, (x->'conserto'->>'lng')::float8))::numeric, 2), (x->>'metros')::numeric, 'os pontos são os reais')
  from jsonb_array_elements(:'v'::jsonb->'pares') x;
select is(admin_recorrencia_candidatos(tests.id('n1'))->'novo', :'v'::jsonb->'pares'->1->'novo', 'candidatos: a mesma nova da lista');
select is(admin_recorrencia_candidatos(tests.id('n1'))->'candidatos'->0->'conserto', :'v'::jsonb->'pares'->1->'conserto', 'candidatos: o primeiro é o automático da lista');
select is(admin_recorrencia_candidatos(tests.id('c1'))->'candidatos', '[]'::jsonb, 'sem conserto anterior: lista vazia');
select throws_ok($$ select admin_recorrencia_candidatos(gen_random_uuid()) $$, 'P0001', 'nao_encontrado', 'candidatos: não existe');
select throws_ok($$ select admin_recorrencia_candidatos(null) $$, 'P0001', 'nao_encontrado', 'candidatos: nulo');
select throws_ok(format('select admin_recorrencias(%s)', a), 'P0001', e, 'parâmetros: ' || a) from (values
  ($$'{}', 30, 'todos', 'perto', 1$$, 'parametros_invalidos'), ($$'{}', null, 'todos', 'perto', 1$$, 'parametros_invalidos'), ($$'{}', 25, 'x', 'perto', 1$$, 'parametros_invalidos'),
  ($$'{}', 25, null, 'perto', 1$$, 'parametros_invalidos'), ($$'{}', 25, 'todos', 'x', 1$$, 'parametros_invalidos'), ($$'{}', 25, 'todos', null, 1$$, 'parametros_invalidos'), ($$'{}', 25, 'todos', 'perto', 0$$, 'parametros_invalidos'),
  ($$'{}', 25, 'todos', 'perto', 1, 101$$, 'parametros_invalidos'), ($$'{}', 25, 'todos', 'perto', 1, 0$$, 'parametros_invalidos'), ($$'{"ate":"2027-01-01"}', 25, 'todos', 'perto', 1$$, 'periodo_invalido')) v(a, e);
select is(jsonb_array_length(admin_recorrencias('{}', 25, 'todos', 'perto', 1)->'pares'), 5, 'tamanho e referência têm padrão');

-- muitas no mesmo lugar: blocos de 40 e contagem uma vez por nova
select tests.oc('z' || i, 40, i % 9, '2026-05-01 09:00-03', '2026-10-01 09:00-03', 'arvore') from generate_series(1, 20) i;
select tests.oc('y' || i, 40, i % 9, '2026-12-01 09:00-03', null, 'arvore') from generate_series(1, 90) i;
create temp table pg as select p, tests.rec('{"categoria":"arvore"}', 25, 'dentro', 'recentes', p) as v from generate_series(1, 4) p;
select is((select jsonb_agg(jsonb_build_array(jsonb_array_length(v->'pares'), v->'total', v->'contagens'->'todos') order by p) from pg), '[[40,90,90],[40,90,90],[10,90,90],[0,90,90]]'::jsonb, 'blocos de 40');
select is((select count(distinct x->'novo'->'protocolo')::int from pg, jsonb_array_elements(v->'pares') x), 90, 'blocos: ninguém repete nem falta');
select is((select array_agg(distinct x->>'outros_candidatos') from pg, jsonb_array_elements(v->'pares') x), array['19'], 'vinte consertos no mesmo lugar: um par e dezenove outros');
create temp table antes as select v from pg where p = 1;
update problemas set em_analise = em_analise where protocolo % 2 = 0;
update ciclos set limiar_resolucao = limiar_resolucao where problema_id in (select id from problemas where protocolo % 3 = 0);
select is(tests.rec('{"categoria":"arvore"}', 25, 'dentro', 'recentes'), (select v from antes), 'empates: a ordem e o par não dependem de como as linhas estão no banco');

-- ===== a conta de uma vez só diz o mesmo que a regra, ocorrência por ocorrência =====
savepoint massa;
delete from problemas;
insert into problemas (categoria, ponto, status, criado_em, publicado_em, resolvido_em, analise_recusada_em)
select (array['buraco', 'arvore', 'mato_alto']::categoria[])[1 + i % 3], ST_Project(app.ponto_de(tests.lat(0), tests.lng()), (i * 7919) % 40000 / 100.0, radians((i * 104729) % 360)),
       q.st, q.c, case when q.st <> 'pendente' then q.c end, case when q.st = 'resolvido' then q.c + interval '1 hour' * ((i * 31) % 300) end, case when i % 20 = 1 then q.c end
  from generate_series(1, 1500) i, lateral (select timestamptz '2026-12-10 12:00-03' - interval '1 hour' * ((i * 617) % 2400) as c, (array['aberto', 'pendente', 'resolvido', 'resolvido']::status_problema[])[1 + i % 4] as st) q;
insert into ciclos (problema_id, numero, inicio, fim, limiar_resolucao) select id, 1, criado_em, resolvido_em, case when resolvido_em is not null then 3 end from problemas;
analyze problemas; analyze ciclos; -- sem as contagens certas o planejador cruza a massa inteira consigo mesma
select results_eq(
  format($$ select problema_id, conserto_problema, conserto_ciclo, metros, dentro from app.recorrencia_pares('{"de":"2026-08-01","ate":"2026-12-22"}', %s) order by 1 $$, r),
  format($$ select x.problema_id, k.conserto_problema, k.conserto_ciclo, k.metros, k.metros <= %1$s from app.admin_recorte('{"de":"2026-08-01","ate":"2026-12-22"}') x
     cross join lateral (select c.* from app.recorrencia_candidatos(x.problema_id) c
       order by c.metros <= %1$s desc, case when c.metros <= %1$s then app.dia_local(c.conserto_em) end desc, c.metros, c.conserto_em desc, c.conserto_problema, c.conserto_ciclo desc limit 1) k order by 1 $$, r),
  format('pares iguais à regra, com raio de %s m', r)) from unnest(array[10, 25, 50, 100]) r;
select ok((select count(*) filter (where dentro) > 100 and count(*) filter (where not dentro) > 100 from app.recorrencia_pares('{"de":"2026-08-01","ate":"2026-12-22"}', 25)), 'a massa tem pares dos dois lados');

-- O pior caso da grade: pares a exatamente o raio, para leste e para o norte, com o começo em cem posições ao longo de uma casa. Uma casa só
-- um pouco menor que o raio perderia alguns; o azimute 37° dos casos de cima e a massa não acusariam.
delete from problemas;
create temp table grade as
  select r, eixo, gen_random_uuid() as nova, gen_random_uuid() as velha,
         ST_SetSRID(case eixo when 'leste' then ST_MakePoint(-47 + 0.003 * i + i * r / 1e7, -23.4 + r / 1000.0)
                              else ST_MakePoint(-46.5 + r / 1000.0, -23.4 + 0.003 * i + i * r / 1e7) end, 4326)::geography as base
    from unnest(array[10, 25, 50, 100]) r cross join unnest(array['leste', 'norte']) eixo cross join generate_series(0, 99) i;
insert into problemas (id, categoria, ponto, status, criado_em, publicado_em, resolvido_em)
  select nova, 'buraco'::categoria, base, 'aberto'::status_problema, timestamptz '2026-12-10 12:00-03', timestamptz '2026-12-10 12:00-03', null::timestamptz from grade
  union all
  select velha, 'buraco', ST_Project(base, r, case eixo when 'leste' then pi() / 2 else 0 end), 'resolvido', '2026-10-01 12:00-03', '2026-10-01 12:00-03', '2026-10-05 12:00-03' from grade;
insert into ciclos (problema_id, numero, inicio, fim, limiar_resolucao) select id, 1, criado_em, resolvido_em, case when resolvido_em is not null then 3 end from problemas;
analyze problemas; analyze ciclos;
select results_eq(
  format($$ select q.problema_id, q.conserto_problema, q.metros, q.dentro from app.recorrencia_pares('{"de":"2026-08-01","ate":"2026-12-22"}', %s) q join grade g on g.nova = q.problema_id where g.r = %1$s and g.eixo = %L order by 1 $$, r, eixo),
  format($$ select g.nova, k.conserto_problema, k.metros, k.metros <= %1$s from grade g cross join lateral app.recorrencia_candidatos(g.nova) k where g.r = %1$s and g.eixo = %L order by 1 $$, r, eixo),
  format('no limite de %s m para o %s: a grade diz o mesmo que a regra', r, eixo)) from unnest(array[10, 25, 50, 100]) r cross join unnest(array['leste', 'norte']) eixo;
select is((select count(*)::int from grade g join app.recorrencia_candidatos(g.nova) k on k.conserto_problema = g.velha and k.metros = g.r), 800, 'no limite: os 800 pares estão exatamente a um raio');
rollback to savepoint massa;

-- ===== exportação =====
create function tests.exp(p_f jsonb, p_pag int default 1, p_tam int default 1000) returns jsonb language plpgsql as $$
declare
  v_op uuid := gen_random_uuid();
begin
  perform admin_exportacao_registrar(v_op, 'estatisticas', 'insight-points', 'csv', p_f, 'solicitada', null);
  return admin_exportar(v_op, 'estatisticas', 'insight-points', p_pag, p_tam);
end;
$$;
select tests.exp('{"categoria":"buraco","escopo":"todos"}') as x \gset
select is((select array_agg(c->>'chave' order by o) from jsonb_array_elements(:'x'::jsonb->'colunas') with ordinality t(c, o)),
  array['periodo','categoria','protocolo_anterior','conserto','bairro_anterior','protocolo_novo','registro','bairro_novo','metros','raio','dias','dentro'], 'exportação: colunas, sem via e sem coordenada');
select is((select array_agg(k order by k) from jsonb_object_keys(:'x'::jsonb->'linhas'->0) k), (select array_agg(c->>'chave' order by c->>'chave') from jsonb_array_elements(:'x'::jsonb->'colunas') c), 'exportação: só as colunas anunciadas');
select is((select string_agg(l->>'periodo' || ':' || o.nome, ' ' order by n) from jsonb_array_elements(:'x'::jsonb->'linhas') with ordinality t(l, n) join tests.oc o on app.protocolo_texto(o.protocolo) = l->>'protocolo_novo'),
  'Atual:n2 Atual:n1 Atual:n5 Atual:n4 Atual:n3 Referência:r6 Referência:r7', 'exportação: a lista da tela e depois a referência');
select is(:'x'::jsonb->'linhas'->0, jsonb_build_object('periodo', 'Atual', 'categoria', 'buraco', 'protocolo_anterior', app.protocolo_texto(tests.p('c2')), 'conserto', '2026-10-03', 'bairro_anterior', :'n1',
  'protocolo_novo', app.protocolo_texto(tests.p('n2')), 'registro', '2026-12-22', 'bairro_novo', :'n2', 'metros', 5.00, 'raio', 25, 'dias', 80, 'dentro', true), 'exportação: uma linha');
select is(tests.exp('{"categoria":"buraco"}')->'total', '4'::jsonb, 'exportação: sem escopo, dentro de 25 m');
select is(tests.exp('{"categoria":"buraco","escopo":"todos","ordem":"perto","raio":100,"referencia":{"modo":"nenhum"}}')->'linhas'->4->'metros', '80.00'::jsonb, 'exportação: ordem, raio e referência do pedido');
select is(tests.exp('{"categoria":"buraco","escopo":"todos"}', 2, 5)->'linhas', (select jsonb_agg(l order by n) from jsonb_array_elements(:'x'::jsonb->'linhas') with ordinality t(l, n) where n > 5), 'exportação: páginas');
savepoint impressao;
select is(tests.exp('{"categoria":"buraco","escopo":"todos"}')->'impressao', :'x'::jsonb->'impressao', 'impressão: igual se nada muda');
update ciclos set fim = fim - interval '1 day' where problema_id = tests.id('c2');
select isnt(tests.exp('{"categoria":"buraco","escopo":"todos"}')->'impressao', :'x'::jsonb->'impressao', 'impressão: outra quando um conserto muda');
rollback to savepoint impressao;
select is((tests.exp('{}', 9)->'linhas', (tests.exp('{}', 9)->>'total')::int > 0)::text, '([],t)', 'exportação: além do fim');
select throws_ok(format('select tests.exp(%L)', f), 'P0001', 'parametros_invalidos', 'exportação: ' || f) from unnest(array['{"raio":30}', '{"escopo":"x"}', '{"ordem":"x"}']) f;
select is((select contexto->'filtros'->'raio' from app.admin_auditoria where acao = 'exportacao' and objeto_id = 'insight-points' order by id desc limit 1), '25'::jsonb, 'auditoria: o raio do pedido');

-- ===== portão =====
create table tests.rpc (cmd text);
insert into tests.rpc values ($$ select admin_recorrencias('{}', 25, 'todos', 'recentes', 1) $$), (format('select admin_recorrencia_candidatos(%L)', tests.id('n1')));
create table tests.rpc_x (cmd text);
insert into tests.rpc_x values (format('select admin_exportacao_registrar(gen_random_uuid(), %L, %L, %L, %L, %L, null)', 'estatisticas', 'insight-points', 'csv', '{}', 'solicitada'));
insert into tests.rpc_x values (format('select admin_exportar(gen_random_uuid(), %L, %L, 1, 10)', 'estatisticas', 'insight-points')); -- a página também é negada, não só o registro
grant select on tests.rpc, tests.rpc_x to anon, authenticated;
select tests.como(:'u_ler');
select lives_ok(cmd, 'portão: só estatisticas R ' || cmd) from tests.rpc;
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: ler não é exportar') from tests.rpc_x;
select throws_ok($$ select app.recorrencia_candidatos(gen_random_uuid()) $$, '42501', null, 'portão: função interna fechada');
select admin_recorrencias('{}', 25, 'todos', 'recentes', 1) as s \gset
select is((:'s'::jsonb->'com_pontos', :'s'::jsonb->'pares'->0->'novo'->'lat', :'s'::jsonb->'pares'->0->'novo'->'lng', :'s'::jsonb->'pares'->0->'conserto'->'lat', :'s'::jsonb->'pares'->0->'conserto'->'lng')::text, '(false,null,null,null,null)', 'sem mapa R: nenhum ponto exato na lista');
select ok((:'s'::jsonb->'pares'->0->>'metros')::numeric > 0, 'sem mapa R: a distância continua');
select ok(not admin_recorrencia_candidatos((:'s'::jsonb->'pares'->0->'novo'->>'problema_id')::uuid)::text ~ '"(lat|lng)": -', 'sem mapa R: nenhum ponto exato nos candidatos');
select tests.como(:'u_sem');
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: tudo menos Estatísticas ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
select tests.como(:'u_x');
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: uma linha por ocorrência exige lista R') from tests.rpc_x;
select tests.como(:'u_cid');
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: cidadão ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
select tests.como_aal1(:'u_tudo');
select throws_ok(cmd, 'P0001', 'mfa_necessario', 'portão: aal1 ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
select tests.como_anon();
select throws_ok(cmd, '42501', null, 'portão: visitante ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
-- a lista R sai com a exportação já aberta: nem a primeira página sai mais
select gen_random_uuid() as op_x \gset
select tests.como(:'u_tudo');
select admin_exportacao_registrar(:'op_x', 'estatisticas', 'insight-points', 'csv', '{}', 'solicitada', null);
select lives_ok(format('select admin_exportar(%L, %L, %L, 1, 10)', :'op_x', 'estatisticas', 'insight-points'), 'portão: com lista R a página sai');
select tests.como_admin_db();
update app.admin_permissoes set ler = false where membro_id = :'m_tudo' and area = 'lista';
select tests.como(:'u_tudo');
select throws_ok(format('select admin_exportar(%L, %L, %L, 1, 10)', :'op_x', 'estatisticas', 'insight-points'), 'P0001', 'sem_permissao', 'portão: sem lista R, a exportação aberta para');
select tests.como_admin_db();
update app.admin_equipe set ativo = false where id = :'m_tudo';
select tests.como(:'u_tudo');
select throws_ok(cmd, 'P0001', 'membro_inativo', 'portão: desativado ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
select tests.como_admin_db();

select * from finish();
rollback;
