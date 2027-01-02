begin;
\ir _helpers.psql
select plan(356);

-- Estatísticas do painel (lote 07): referência, medidas, série, grupos, horários e exportação, sempre iguais à Visão geral e ao Mapa.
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
-- Um problema gravado direto, com o ciclo 1 (p_dias o fecha) e um relato de cada conta de p_autores.
create function tests.prob(p_criado timestamptz, p_cat public.categoria, p_status public.status_problema, p_bairro int,
                           p_dias numeric default null, p_autores uuid[] default '{}') returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em, resolvido_em)
  values (p_cat, app.ponto_de(tests.lat(0), tests.lng()), p_bairro, p_status, p_criado,
          case when p_status in ('aberto', 'resolvido') then p_criado end,
          p_criado + make_interval(secs => (p_dias * 86400)::float8))
  returning id into v_id;
  insert into public.ciclos (problema_id, numero, inicio, fim, limiar_resolucao)
  values (v_id, 1, p_criado, p_criado + make_interval(secs => (p_dias * 86400)::float8), case when p_dias is not null then 3 end);
  insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em)
  select v_id, 1, u, p_cat, app.ponto_de(tests.lat(0), tests.lng()), p_criado from unnest(p_autores) u;
  return v_id;
end;
$$;
create function tests.ref(p_f jsonb, p_ref jsonb) returns jsonb language sql as $$
  select app.referencia_valida(app.admin_filtros(p_f), p_ref)
$$;

select tests.criar_usuario('a66_tudo', true, '2025-01-01') as u_tudo \gset
select tests.criar_usuario('a66_ler', true, '2025-01-01') as u_ler \gset
select tests.criar_usuario('a66_sem', true, '2025-01-01') as u_sem \gset
select tests.criar_usuario('a66_semlista', true, '2025-01-01') as u_semlista \gset
select tests.criar_usuario('a66_1', true, '2025-01-01') as c1 \gset
select tests.criar_usuario('a66_2', true, '2025-01-01') as c2 \gset
select tests.criar_usuario('a66_3', true, '2025-01-01') as c3 \gset
select tests.criar_usuario('a66_4', true, '2025-01-01') as c4 \gset
select tests.criar_usuario('a66_5', true, '2025-01-01') as c5 \gset
select tests.criar_usuario('a66_exc', true, '2025-01-01') as c_exc \gset
select tests.criar_usuario('a66_ban', true, '2025-01-01') as c_ban \gset
update perfis set excluido = true, apelido = null where id = :'c_exc';
update perfis set banido = true where id = :'c_ban';
select tests.membro(:'u_tudo', 'Tudo', '{"geral":"RX","mapa":"RX","lista":"R","estatisticas":"RX"}') as m_tudo \gset
select tests.membro(:'u_ler', 'Consulta', '{"estatisticas":"R"}') as m_ler \gset
-- todas as áreas menos Estatísticas
select tests.membro(:'u_sem', 'Sem', '{"geral":"RX","mapa":"RX","lista":"RWX","moderacao":"RWX","penalidades":"RWX","comunidade":"RX","relatorios":"RX","configuracoes":"RW"}') as m_sem \gset
select tests.membro(:'u_semlista', 'Sem lista', '{"estatisticas":"RX"}') as m_semlista \gset
select id as b1, nome as n1 from bairros order by id limit 1 \gset
select id as b2, nome as n2 from bairros order by id offset 1 limit 1 \gset
select tests.ator(:'u_tudo');

-- ===== banco vazio =====
select admin_estatisticas('{}', null, 1) as v \gset
select is(:'v'::jsonb->'atual', '{"recebidos":0,"taxa":null,"mediana_dias":null,"participantes":0,"media_dias":null,"abertos":0,"validacao":0,"resolvidos":0,"expirados":0}'::jsonb,
  'vazio: contagens zero; taxa e tempos nulos, não zero');
select is(:'v'::jsonb->'anterior', 'null'::jsonb, 'vazio: sem anterior');
select is(:'v'::jsonb->>'motivo_sem_comparacao', 'antes_do_inicio', 'vazio: motivo');
select is(:'v'::jsonb->'comparavel', 'false'::jsonb, 'vazio: não compara');
select is((select count(*)::int from jsonb_each(:'v'::jsonb->'variacao') x where x.value <> 'null'), 0, 'vazio: nenhuma variação');
select is(jsonb_array_length(:'v'::jsonb->'serie'), 30, 'vazio: a série tem os 30 dias');
select is((:'v'::jsonb->'por_bairro', :'v'::jsonb->'por_categoria')::text, '([],[])', 'vazio: sem grupos');
select is(:'v'::jsonb->'situacoes'->0, '{"situacao":"resolvido","total":0,"pct":null}'::jsonb, 'vazio: fatia sem percentual');
select is(jsonb_array_length(admin_estatisticas_horarios('{}', null)->'celulas'), 56, 'vazio: 56 células');
select is(admin_estatisticas_grupos('{}', null, 'bairro')->'grupos', '[]'::jsonb, 'vazio: tabela sem linhas');

-- ===== coorte: 01/12 a 10/12, com a referência de 21/11 a 30/11 =====
select tests.prob('2026-12-01 00:00-03', 'buraco', 'aberto', :b1, null, array[:'c1']::uuid[]) as p_a \gset
select tests.prob('2026-12-10 23:59-03', 'mato_alto', 'resolvido', :b2, 2, array[:'c1']::uuid[]) as p_c \gset
select tests.prob('2026-12-05 09:00-03', 'buraco', 'resolvido', :b1, 1, array[:'c2', :'c3']::uuid[]) as p_e \gset
select tests.prob('2026-12-05 10:00-03', 'buraco', 'resolvido', :b2, 6, array[:'c_exc']::uuid[]) as p_f \gset
select tests.prob('2026-12-06 09:00-03', 'buraco', 'pendente', :b1, null, array[:'c_ban']::uuid[]) as p_g \gset
select tests.prob('2026-12-06 10:00-03', 'buraco', 'expirado', :b1, null, array[:'c2']::uuid[]) as p_h \gset
update relatos set oculto = true where problema_id = :'p_h';
select tests.prob('2026-12-07 09:00-03', 'buraco', 'pendente', :b1, null, array[:'c4']::uuid[]) as p_i \gset
update problemas set analise_recusada_em = '2026-12-07 12:00-03' where id = :'p_i';
-- reaberta: ciclo 1 consertado em 09/12, ciclo 2 aberto, com um relato no segundo
select tests.prob('2026-12-08 09:00-03', 'iluminacao', 'aberto', :b2, null, array[:'c1']::uuid[]) as p_l \gset
update ciclos set fim = '2026-12-09 09:00-03', limiar_resolucao = 3 where problema_id = :'p_l';
insert into ciclos (problema_id, numero, inicio) values (:'p_l', 2, '2026-12-10 09:00-03');
update problemas set ciclo_atual = 2 where id = :'p_l';
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em)
values (:'p_l', 2, :'c5', 'iluminacao', app.ponto_de(tests.lat(0), tests.lng()), '2026-12-15 09:00-03');
select tests.prob('2026-12-04 09:00-03', 'iluminacao', 'aberto', null, null, array[:'c3']::uuid[]) as p_n \gset
-- fora do período, logo depois
select tests.prob('2026-12-11 00:00-03', 'buraco', 'aberto', :b1, null, array[:'c4']::uuid[]) as p_d \gset
-- referência
select tests.prob('2026-11-21 00:00-03', 'buraco', 'aberto', :b1, null, array[:'c1']::uuid[]) as p_z \gset
select tests.prob('2026-11-25 09:00-03', 'buraco', 'resolvido', :b1, 4, array[:'c1']::uuid[]) as p_o \gset
select tests.prob('2026-11-30 23:59:59.999-03', 'buraco', 'aberto', :b1, null, array[:'c2']::uuid[]) as p_p \gset
select tests.prob('2026-11-26 09:00-03', 'arvore', 'resolvido', :b1, 5, array[:'c1']::uuid[]) as p_q \gset
select '{"de":"2026-12-01","ate":"2026-12-10"}' as f \gset
select admin_estatisticas(:'f', '{"modo":"auto"}', 7) as v \gset

select is(:'v'::jsonb->'atual', '{"recebidos":8,"taxa":37.5,"mediana_dias":2.0,"participantes":5,"media_dias":3.0,"abertos":3,"validacao":1,"resolvidos":3,"expirados":1}'::jsonb,
  'medidas: reaberta uma vez, recusada fora; participantes com a banida e o relato oculto, sem a excluída e sem quem só relatou a recusada');
select is(:'v'::jsonb->'anterior', '{"recebidos":4,"taxa":50.0,"mediana_dias":4.5,"participantes":2,"media_dias":4.5,"abertos":2,"validacao":0,"resolvidos":2,"expirados":0}'::jsonb,
  'medidas da referência');
select is(:'v'::jsonb->'variacao', '{"recebidos":100.0,"taxa":-12.5,"mediana_dias":-2.5,"participantes":150.0,"media_dias":-1.5,"abertos":50.0,"validacao":null,"resolvidos":50.0,"expirados":null}'::jsonb,
  'variação: % nas contagens, pontos na taxa, dias nos tempos; nula com base zero');
select is(:'v'::jsonb->'motivos', '{"validacao":"base_zero","expirados":"base_zero"}'::jsonb, 'variação: cada nula com o motivo');
select is(:'v'::jsonb->'referencia', '{"modo":"auto","valida":true,"de":"2026-11-21","ate":"2026-11-30","motivo":null}'::jsonb, 'referência: logo antes, começando no primeiro dia dos dados');
select is(:'v'::jsonb->'situacoes', '[{"situacao":"resolvido","total":3,"pct":37.5},{"situacao":"aberto","total":3,"pct":37.5},{"situacao":"validacao","total":1,"pct":12.5},{"situacao":"expirado","total":1,"pct":12.5}]'::jsonb,
  'situações: a soma é o total');
select is((select jsonb_agg(x - 'atual' - 'anterior' || jsonb_build_object('n', x->'atual'->'recebidos', 'a', x->'anterior'->'recebidos', 'med', x->'atual'->'mediana_dias', 'part', x->'atual'->'participantes')) from jsonb_array_elements(:'v'::jsonb->'serie') x),
  '[{"de":"2026-12-01","ate":"2026-12-03","parcial":true,"anterior_de":"2026-11-21","anterior_ate":"2026-11-23","n":1,"a":1,"med":null,"part":1},
    {"de":"2026-12-04","ate":"2026-12-10","parcial":false,"anterior_de":"2026-11-24","anterior_ate":"2026-11-30","n":7,"a":3,"med":2.0,"part":5}]'::jsonb,
  'série: as caixas da Visão geral, com as duas datas lado a lado; mediana e participantes são da caixa');
select is((select jsonb_agg(jsonb_build_array(x->'bairro_id', x->'nome', x->'atual'->'recebidos', x->'anterior'->'recebidos', x->'variacao'->'recebidos')) from jsonb_array_elements(:'v'::jsonb->'por_bairro') x),
  jsonb_build_array(jsonb_build_array(:b1, :'n1', 4, 4, 0.0), jsonb_build_array(:b2, :'n2', 3, 0, null), jsonb_build_array(null, null, 1, 0, null)),
  'bairros: a ocorrência sem bairro tem a sua linha; base zero sem variação');
select is(:'v'::jsonb->'por_bairro'->0->'atual', '{"recebidos":4,"taxa":25.0,"mediana_dias":1.0,"participantes":4,"media_dias":1.0,"abertos":1,"validacao":1,"resolvidos":1,"expirados":1}'::jsonb,
  'bairros: as medidas são do bairro');
select is(:'v'::jsonb->'por_bairro'->1->'motivos', '{"recebidos":"base_zero","taxa":"sem_valor","mediana_dias":"sem_valor","participantes":"base_zero","media_dias":"sem_valor","abertos":"base_zero","validacao":"base_zero","resolvidos":"base_zero","expirados":"base_zero"}'::jsonb,
  'bairros: grupo sem referência tem todos os motivos');
select is((select jsonb_agg(jsonb_build_array(x->'categoria', x->'atual'->'recebidos', x->'anterior'->'recebidos', x->'variacao'->'recebidos')) from jsonb_array_elements(:'v'::jsonb->'por_categoria') x),
  '[["buraco",5,3,66.7],["iluminacao",2,0,null],["mato_alto",1,0,null],["arvore",0,1,-100.0]]'::jsonb, 'categorias: a que só existe na referência entra, com zero');
select is(admin_estatisticas_grupos(:'f', null, 'bairro')->'grupos', :'v'::jsonb->'por_bairro', 'tabela de bairros: as mesmas linhas');
select is(admin_estatisticas_grupos(:'f', null, 'categoria')->'grupos', :'v'::jsonb->'por_categoria', 'tabela de categorias: as mesmas linhas');
select is(admin_estatisticas(:'f', '{"modo":"auto"}', 7)::text ~ 'a66_|teste\.local', false, 'nenhum apelido nem e-mail, em campo nenhum');
select is((select array_agg(k order by k) from jsonb_object_keys(:'v'::jsonb) k),
  array['anterior','atual','comparavel','filtros','inicio_dados','motivo_sem_comparacao','motivos','passo','por_bairro','por_categoria','referencia','serie','situacoes','variacao'], 'só estes campos');
select ok(not :'v' ~ concat_ws('|', :'c1', :'c2', :'c3', :'c_exc', :'c_ban'), 'nenhum número de conta');

-- a conta que se exclui sai da conta de participantes, e nada mais muda
update perfis set excluido = true, apelido = null where id = :'c5';
select is((admin_estatisticas(:'f', null, 7)->'atual'->>'participantes')::int, 4, 'participantes: quem excluiu a conta sai');
select is((admin_estatisticas(:'f', null, 7)->'atual') - 'participantes', (:'v'::jsonb->'atual') - 'participantes', 'participantes: as ocorrências de quem saiu ficam');

-- filtros
select is(admin_estatisticas('{"de":"2026-12-01","ate":"2026-12-10","situacao":"resolvido"}', null, 1)->'atual',
  '{"recebidos":3,"taxa":null,"mediana_dias":2.0,"participantes":3,"media_dias":3.0,"abertos":0,"validacao":0,"resolvidos":3,"expirados":0}'::jsonb, 'com filtro de situação não há taxa');
select is(admin_estatisticas('{"de":"2026-12-01","ate":"2026-12-10","situacao":"resolvido"}', null, 1)->'motivos'->>'taxa', 'sem_valor', 'com filtro de situação: motivo da taxa');
select is(admin_estatisticas(format('{"de":"2026-12-01","ate":"2026-12-10","bairro":%s,"categoria":"buraco","situacao":"aberto"}', :b1)::jsonb, null, 1)->'atual'->'recebidos', '1'::jsonb, 'filtros combinados');
select is(admin_estatisticas('{"de":"2026-12-02","ate":"2026-12-03"}', null, 1)->'atual', '{"recebidos":0,"taxa":null,"mediana_dias":null,"participantes":0,"media_dias":null,"abertos":0,"validacao":0,"resolvidos":0,"expirados":0}'::jsonb,
  'período sem ocorrência: zero, sem taxa');
select is(admin_estatisticas('{"de":"2026-12-02","ate":"2026-12-03"}', null, 1)->'variacao'->'recebidos', '-100.0'::jsonb, 'período sem ocorrência, com referência: -100%');
select is(admin_estatisticas('{"de":"2026-12-03","ate":"2026-12-03"}', null, 1)->>'motivo_sem_comparacao', 'base_zero', 'os dois períodos sem ocorrência: base zero, nunca 0%');
select is(admin_estatisticas('{"de":"2026-12-03","ate":"2026-12-03"}', null, 1)->'variacao'->'recebidos', 'null'::jsonb, 'base zero: variação nula');

-- ===== referência =====
select is(tests.ref('{"de":"2026-11-30","ate":"2026-12-10"}', null), '{"modo":"auto","valida":false,"de":null,"ate":null,"motivo":"antes_do_inicio"}'::jsonb, 'auto: começa antes do primeiro dado');
select is(admin_estatisticas('{"de":"2026-11-30","ate":"2026-12-10"}', null, 1)->'anterior', 'null'::jsonb, 'auto antes do início: sem anterior, não zero');
select is(admin_estatisticas('{"de":"2026-11-30","ate":"2026-12-10"}', null, 1)->'serie'->0->'anterior', 'null'::jsonb, 'auto antes do início: série sem anterior');
select is(admin_estatisticas('{"de":"2026-11-30","ate":"2026-12-10"}', null, 1)->'serie'->0->'anterior_de', 'null'::jsonb, 'auto antes do início: sem as datas');
select is(admin_estatisticas('{"de":"2026-11-30","ate":"2026-12-10"}', null, 1)->'motivos', '{}'::jsonb, 'auto antes do início: o motivo é um só, o da referência');
select is(admin_estatisticas_grupos('{"de":"2026-11-30","ate":"2026-12-10"}', null, 'bairro')->'grupos'->0->'variacao'->'recebidos', 'null'::jsonb, 'auto antes do início: grupos sem variação');
select is(tests.ref(:'f', '{"modo":"manual","de":"2026-11-21"}'), '{"modo":"manual","valida":true,"de":"2026-11-21","ate":"2026-11-30","motivo":null}'::jsonb, 'manual: a mesma duração, encostada no principal');
select is(tests.ref('{"de":"2026-12-10","ate":"2026-12-10"}', '{"modo":"manual","de":"2026-12-05","ate":"2026-12-05"}')->'valida', 'true'::jsonb, 'manual: com o fim certo');
select is(tests.ref(:'f', '{"modo":"manual","de":"2026-11-22"}')->>'motivo', 'sobreposta', 'manual: um dia por cima do principal');
select is(tests.ref(:'f', '{"modo":"manual","de":"2026-12-12"}')->>'motivo', 'sobreposta', 'manual: depois do principal');
select is(tests.ref(:'f', '{"modo":"manual","de":"2026-11-21","ate":"2026-11-29"}')->>'motivo', 'duracao_diferente', 'manual: outra duração');
select is(tests.ref(:'f', '{"modo":"manual","de":"2026-11-20"}')->>'motivo', 'antes_do_inicio', 'manual: um dia antes do primeiro dado');
select is(tests.ref(:'f', '{"modo":"manual","de":"2025-12-22"}')->>'motivo', 'fora_dos_365_dias', 'manual: 366 dias atrás');
select is(tests.ref(:'f', '{"modo":"manual","de":"2025-12-23"}')->>'motivo', 'antes_do_inicio', 'manual: 365 dias atrás cabe, mas não há dado');
select is(tests.ref(:'f', '{"modo":"nenhum"}'), '{"modo":"nenhum","valida":false,"de":null,"ate":null,"motivo":"desligada"}'::jsonb, 'nenhum: desligada');
select is(admin_estatisticas(:'f', '{"modo":"nenhum"}', 1)->'anterior', 'null'::jsonb, 'nenhum: sem anterior');
select is(admin_estatisticas(:'f', '{"modo":"manual","de":"2026-11-22"}', 1)->>'motivo_sem_comparacao', 'sobreposta', 'manual inválida: nulo com o motivo, não erro');
select is(admin_estatisticas('{"de":"2026-12-05","ate":"2026-12-05"}', '{"modo":"manual","de":"2026-11-25"}', 1)->'anterior'->'recebidos', '1'::jsonb, 'manual: lê o período pedido');
select throws_ok(format('select tests.ref(%L, %L)', :'f', x), 'P0001', e, 'referência malfeita: ' || x)
  from (values ('{"modo":"outro"}', 'parametros_invalidos'), ('[]', 'parametros_invalidos'), ('{"modo":"manual"}', 'parametros_invalidos'),
               ('{"modo":"manual","de":"2026-02-30"}', 'periodo_invalido'), ('{"modo":"manual","de":"ontem"}', 'periodo_invalido')) v(x, e);
-- o principal não herda o limite: a referência automática é a da Visão geral, mesmo passando de 365 dias
insert into problemas (categoria, ponto, status, criado_em) values ('outros', app.ponto_de(tests.lat(0), tests.lng()), 'pendente', '2025-01-10 09:00-03');
select is(tests.ref('{"de":"2026-03-01"}', null)->>'de', admin_painel_geral('{"de":"2026-03-01"}')->'periodo_anterior'->>'de', 'auto: o mesmo período anterior da Visão geral');
select is(tests.ref('{"de":"2026-12-20"}', '{"modo":"manual","de":"2025-12-23"}')->'valida', 'true'::jsonb, 'manual: hoje - 364 vale quando há dado');
delete from problemas where criado_em < '2025-02-01';

-- parâmetros
select throws_ok($$ select admin_estatisticas('{}', null, 5) $$, 'P0001', 'parametros_invalidos', 'passo');
select throws_ok($$ select admin_estatisticas('{}', null, null) $$, 'P0001', 'parametros_invalidos', 'passo nulo');
select throws_ok($$ select admin_estatisticas('{"ate":"2027-01-01"}', null, 1) $$, 'P0001', 'periodo_invalido', 'data futura');
select throws_ok($$ select admin_estatisticas_grupos('{}', null, 'rua') $$, 'P0001', 'parametros_invalidos', 'dimensão');
select throws_ok($$ select admin_estatisticas_grupos('{}', null, null) $$, 'P0001', 'parametros_invalidos', 'dimensão nula');

-- ===== dias e horários, na hora de Jundiaí =====
delete from problemas;
select tests.prob('2026-12-14 02:59:59-03', 'buraco', 'aberto', :b1);  -- segunda, 0h a 3h
select tests.prob('2026-12-14 03:00-03', 'buraco', 'aberto', :b1);     -- segunda, 3h a 6h
select tests.prob('2026-12-14 23:30-03', 'buraco', 'aberto', :b1);     -- segunda, 21h a 24h (terça em UTC)
select tests.prob('2026-12-13 23:59:59-03', 'buraco', 'aberto', :b1);  -- domingo, 21h a 24h
select tests.prob('2026-12-07 03:10-03', 'buraco', 'aberto', :b1);     -- referência: segunda, 3h a 6h
select tests.prob('2026-12-07 05:59-03', 'buraco', 'aberto', :b1);
select tests.prob('2026-12-01 09:00-03', 'buraco', 'aberto', :b1);     -- só o início dos dados
select admin_estatisticas_horarios('{"de":"2026-12-13","ate":"2026-12-19"}', null) as h \gset
select is((select jsonb_agg(x order by x->'dia', x->'faixa') from jsonb_array_elements(:'h'::jsonb->'celulas') x where (x->>'atual')::int + (x->>'anterior')::int > 0),
  '[{"dia":0,"faixa":0,"atual":1,"anterior":0,"variacao":null},{"dia":0,"faixa":1,"atual":1,"anterior":2,"variacao":-50.0},
    {"dia":0,"faixa":7,"atual":1,"anterior":0,"variacao":null},{"dia":6,"faixa":7,"atual":1,"anterior":0,"variacao":null}]'::jsonb, 'horários: 02h59 e 03h00 em faixas diferentes; 23h30 é do dia em Jundiaí');
select is((:'h'::jsonb->>'total', :'h'::jsonb->>'total_anterior')::text, '(4,2)', 'horários: totais');
select is((select array_agg((x->>'dia')::int * 8 + (x->>'faixa')::int order by o) from jsonb_array_elements(:'h'::jsonb->'celulas') with ordinality t(x, o)), array(select generate_series(0, 55)), 'horários: 56 células em ordem');
select is(admin_estatisticas_horarios('{"de":"2026-12-13","ate":"2026-12-19"}', '{"modo":"nenhum"}')->'celulas'->0->'anterior', 'null'::jsonb, 'horários: sem referência, nulo');

-- virada do dia, do mês e do ano
delete from problemas;
select tests.em('2027-01-10 12:00-03');
select tests.prob('2026-11-01 12:00-03', 'buraco', 'aberto', :b1);
select tests.prob('2026-11-30 23:59:59.999-03', 'buraco', 'aberto', :b1);
select tests.prob('2026-12-31 23:59:59.999-03', 'buraco', 'aberto', :b1);
select tests.prob('2027-01-01 00:00-03', 'buraco', 'aberto', :b1);
select tests.prob('2027-01-01 02:30-03', 'buraco', 'aberto', :b1);
select admin_estatisticas('{"de":"2027-01-01","ate":"2027-01-01"}', null, 1) as v \gset
select is((:'v'::jsonb->'atual'->>'recebidos', :'v'::jsonb->'anterior'->>'recebidos', :'v'::jsonb->'referencia'->>'de')::text, '(2,1,2026-12-31)', 'virada do ano e do dia');
select is(admin_estatisticas('{"de":"2026-12-01","ate":"2026-12-31"}', null, 30)->'atual'->'recebidos', '1'::jsonb, 'virada do mês: 30/11 às 23h59 não é dezembro');
select is((select jsonb_agg(x->'atual'->'recebidos') from jsonb_array_elements(admin_estatisticas('{"de":"2026-12-30","ate":"2027-01-02"}', null, 1)->'serie') x), '[0,1,2,0]'::jsonb, 'virada do ano na série');
select tests.em('2027-01-01 00:30-03');
select is(admin_estatisticas('{}', null, 1)->'filtros'->>'ate', '2027-01-01', 'o hoje é o de Jundiaí');
select tests.em('2026-12-31 23:30-03');
select throws_ok($$ select admin_estatisticas('{"ate":"2027-01-01"}', null, 1) $$, 'P0001', 'periodo_invalido', '23h30 de 31/12: 01/01 (já é em UTC) ainda é futuro');
select tests.em('2026-12-22 15:30-03');

-- ===== iguais à Visão geral, ao Mapa e às exportações delas =====
delete from problemas;
insert into problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em, resolvido_em, analise_recusada_em)
select (enum_range(null::categoria))[1 + i % 9], app.ponto_de(tests.lat(i % 50), tests.lng()), case when i % 11 <> 0 then 1 + i % 37 end,
       (array['aberto','pendente','resolvido','expirado']::status_problema[])[1 + i % 4],
       q.c, case when i % 4 in (0, 2) or i % 20 = 3 then q.c end, case when i % 4 = 2 then q.c + interval '1 hour' * (i % 97) end, case when i % 20 = 1 then q.c end
  from generate_series(1, 1230) i, lateral (select timestamptz '2026-12-22 12:00-03' - interval '1 hour' * (i % 1300) as c) q;
insert into ciclos (problema_id, numero, inicio, fim, limiar_resolucao)
select id, 1, criado_em, coalesce(resolvido_em, case when status = 'expirado' and publicado_em is not null then criado_em end), case when status = 'resolvido' then 3 end from problemas;
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em)
select pr.id, 1, (array[:'c1', :'c2', :'c3', :'c4', :'c5', :'c_ban']::uuid[])[1 + pr.protocolo % 6], pr.categoria, pr.ponto, pr.criado_em from problemas pr;
analyze problemas; analyze ciclos; analyze relatos; -- sem as contagens certas o planejador cruza a massa inteira consigo mesma
create temp table fs (nome text, f jsonb);
insert into fs values ('todo o período', '{"de":"2026-10-25"}'), ('padrão', '{}'), ('com anterior', '{"de":"2026-12-01"}'), ('um dia', '{"de":"2026-12-10","ate":"2026-12-10"}'),
  ('bairro', '{"de":"2026-11-25","bairro":3}'), ('categoria', '{"de":"2026-11-25","categoria":"arvore"}'), ('situação', '{"de":"2026-11-25","situacao":"resolvido"}'),
  ('expirado', '{"de":"2026-11-25","situacao":"expirado"}'),
  ('tudo junto', '{"de":"2026-11-25","ate":"2026-12-15","bairro":5,"categoria":"iluminacao","situacao":"aberto"}'), ('vazio', '{"de":"2026-10-25","ate":"2026-10-26"}');

-- as contas da Visão geral com os nomes daqui
create function tests.da_geral(p jsonb) returns jsonb language sql as $$
  select case when p <> 'null' then jsonb_build_object('recebidos', p->'recebidos', 'abertos', p->'abertos', 'validacao', p->'validacao', 'resolvidos', p->'resolvidos',
    'expirados', p->'expirados', 'media_dias', p->'tempo_medio', 'mediana_dias', p->'tempo_mediano') end
$$;
create temp table lado as select fs.nome, fs.f, admin_estatisticas(fs.f, null, 1) as e, admin_painel_geral(fs.f) as g from fs;
select is((e->'atual') - 'taxa' - 'participantes', tests.da_geral(g->'atual'), 'Visão geral, atual: ' || nome) from lado;
select is(nullif(e->'anterior', 'null') - 'taxa' - 'participantes', tests.da_geral(g->'anterior'), 'Visão geral, anterior: ' || nome) from lado;
select is((e->'variacao') - 'taxa' - 'participantes' - 'media_dias' - 'mediana_dias', g->'variacao', 'Visão geral, variação: ' || nome) from lado;
select is((e->'comparavel', e->'motivo_sem_comparacao', e->'referencia'->'de')::text, (g->'comparavel', g->'motivo_sem_comparacao', coalesce(g->'periodo_anterior'->'de', 'null'))::text, 'Visão geral, comparação: ' || nome) from lado;
select is((select coalesce(jsonb_agg(jsonb_build_array(x->'bairro_id', x->'atual'->'recebidos') order by o) filter (where x->'atual'->'recebidos' <> '0'), '[]') from jsonb_array_elements(e->'por_bairro') with ordinality t(x, o)),
          (select coalesce(jsonb_agg(jsonb_build_array(x->'bairro_id', x->'total') order by o), '[]') from jsonb_array_elements(g->'por_bairro') with ordinality t(x, o)), 'Visão geral, bairros na mesma ordem: ' || nome) from lado;
select is((select coalesce(jsonb_agg(jsonb_build_array(x->'categoria', x->'atual'->'recebidos') order by o) filter (where x->'atual'->'recebidos' <> '0'), '[]') from jsonb_array_elements(e->'por_categoria') with ordinality t(x, o)),
          (select coalesce(jsonb_agg(jsonb_build_array(x->'categoria', x->'total') order by o), '[]') from jsonb_array_elements(g->'por_categoria') with ordinality t(x, o)), 'Visão geral, categorias na mesma ordem: ' || nome) from lado;
select is((select jsonb_agg(jsonb_build_object('de', x->'de', 'ate', x->'ate', 'parcial', x->'parcial', 'recebidos', x->'atual'->'recebidos', 'resolvidos', x->'atual'->'resolvidos', 'anterior', coalesce(x->'anterior'->'recebidos', 'null')) order by o)
             from jsonb_array_elements(admin_estatisticas(fs.f, null, p)->'serie') with ordinality t(x, o)), admin_painel_serie(fs.f, p), format('Visão geral, série de %s: %s', p, fs.nome))
  from fs cross join unnest(array[1, 7, 30]) p;
select is((e->'atual'->>'recebidos')::int, (admin_mapa_pontos(f)->>'total')::int, 'Mapa, pontos: ' || nome) from lado;
select is((e->'atual'->>'recebidos')::int, (admin_matriz_bairro_categoria(f)->>'total')::int, 'Mapa, matriz: ' || nome) from lado;
select is((select coalesce(jsonb_object_agg(x->>'bairro_id', jsonb_build_array(x->'atual'->'recebidos', x->'atual'->'resolvidos')) filter (where x->>'bairro_id' is not null and x->'atual'->'recebidos' <> '0'), '{}') from jsonb_array_elements(e->'por_bairro') x),
          (select coalesce(jsonb_object_agg(x->>'bairro_id', jsonb_build_array(x->'total', x->'resolvidos')) filter (where x->>'bairro_id' is not null and x->'total' <> '0'), '{}') from jsonb_array_elements(admin_mapa_bairros(f)) x), 'Mapa, bairros: ' || nome) from lado;
select is((e->'atual'->>'recebidos')::int, (admin_estatisticas_horarios(f, null)->>'total')::int, 'horários: a soma é o total: ' || nome) from lado;
-- taxa, média e mediana de cada grupo: as do resumo exportado
select is((select jsonb_agg(jsonb_build_array(g.nome, g.atual->'taxa', g.atual->'media_dias', g.atual->'mediana_dias') order by g.ordem) from app.estatisticas_grupos(app.admin_filtros(fs.f), null, d.d, 'recebidos') g),
          (select jsonb_agg(jsonb_build_array(r.linha->>d.d, r.linha->'taxa_resolucao', r.linha->'tempo_medio', r.linha->'tempo_mediano') order by r.ordem)
             from app.admin_resumo_grupos(app.admin_filtros(fs.f), d.t) r where r.linha->>'recebidos' <> '0'), format('resumo por %s: %s', d.d, fs.nome))
  from fs cross join (values ('bairro', 'b'), ('categoria', 'c')) d(d, t);
-- o grupo inteiro diz o mesmo que o filtro dele
select is(g.atual, app.estatisticas_total(app.admin_filtros(jsonb_build_object('categoria', g.chave))), 'grupo e filtro dizem o mesmo: ' || g.chave)
  from app.estatisticas_grupos(app.admin_filtros('{}'), null, 'categoria', 'recebidos') g;
select is((select atual from app.estatisticas_serie(app.admin_filtros('{"de":"2026-11-25"}'), null, 30) where ordem = 1), app.estatisticas_total(app.admin_filtros('{"de":"2026-11-25"}')), 'uma caixa só diz o mesmo que o total');

-- empates: a ordem não depende de como as linhas estão no banco
create temp table antes as select d, app.estatisticas_grupos_json(app.admin_filtros('{}'), null, d) as j from unnest(array['bairro', 'categoria']) d;
select ok((select count(*) > count(distinct x->'atual'->'recebidos') from antes, jsonb_array_elements(j) x where d = 'bairro'), 'há empates na massa');
update problemas set em_analise = em_analise where protocolo % 2 = 0;
select is(app.estatisticas_grupos_json(app.admin_filtros('{}'), null, d), j, 'empate estável: ' || d) from antes;
select is((select array_agg(x->>'nome' order by o) from antes, jsonb_array_elements(j) with ordinality t(x, o) where d = 'bairro'),
  (select array_agg(x->>'nome' order by (x->'atual'->>'recebidos')::int desc, app.sem_acento(x->>'nome')) from antes, jsonb_array_elements(j) x where d = 'bairro'), 'empate: pelo nome');

-- ===== exportação =====
create function tests.exp(p_tipo text, p_f jsonb, p_pag int default 1, p_tam int default 1000, p_area text default 'estatisticas') returns jsonb language plpgsql as $$
declare
  v_op uuid := gen_random_uuid();
begin
  perform admin_exportacao_registrar(v_op, p_area, p_tipo, 'csv', p_f, 'solicitada', null);
  return admin_exportar(v_op, p_area, p_tipo, p_pag, p_tam);
end;
$$;
create function tests.cols(p jsonb) returns text[] language sql as $$
  select array_agg(x->>'chave' order by o) from jsonb_array_elements(p->'colunas') with ordinality t(x, o)
$$;
select admin_estatisticas('{"de":"2026-12-01"}', null, 7) as v \gset
select tests.exp('insight', '{"de":"2026-12-01"}') as x \gset
select is(tests.cols(:'x'), array['indicador','de','ate','valor','referencia_de','referencia_ate','valor_referencia','variacao'], 'insight: colunas');
select is((select jsonb_agg(l->'indicador') from jsonb_array_elements(:'x'::jsonb->'linhas') l), '["recebidos","taxa","mediana_dias","participantes","media_dias","abertos","validacao","resolvidos","expirados"]'::jsonb, 'insight: na ordem do kit');
select is((select jsonb_object_agg(l->>'indicador', jsonb_build_array(l->'valor', l->'valor_referencia', l->'variacao')) from jsonb_array_elements(:'x'::jsonb->'linhas') l),
  (select jsonb_object_agg(k, jsonb_build_array(:'v'::jsonb->'atual'->k, :'v'::jsonb->'anterior'->k, :'v'::jsonb->'variacao'->k)) from jsonb_object_keys(:'v'::jsonb->'atual') k), 'insight: os números da tela');
select is((:'x'::jsonb->'linhas'->0) - 'valor' - 'valor_referencia' - 'variacao', '{"indicador":"recebidos","de":"2026-12-01","ate":"2026-12-22","referencia_de":"2026-11-09","referencia_ate":"2026-11-30"}'::jsonb, 'insight: datas');
select is((tests.exp('insight', '{"de":"2026-12-01","referencia":{"modo":"nenhum"}}')->'linhas'->0) - 'valor', '{"indicador":"recebidos","de":"2026-12-01","ate":"2026-12-22","referencia_de":null,"referencia_ate":null,"valor_referencia":null,"variacao":null}'::jsonb,
  'insight: sem referência, nulo');
select is((select jsonb_agg(jsonb_build_array(l->'de', l->'ate', l->'valor', l->'valor_referencia')) from jsonb_array_elements(tests.exp('insight-days', '{"de":"2026-12-01","passo":7,"indicador":"mediana_dias"}')->'linhas') l),
  (select jsonb_agg(jsonb_build_array(s->'de', s->'ate', s->'atual'->'mediana_dias', s->'anterior'->'mediana_dias')) from jsonb_array_elements(:'v'::jsonb->'serie') s), 'insight-days: a série da tela, no indicador pedido');
select tests.exp('insight-groups', '{"de":"2026-12-01","indicador":"taxa"}') as x \gset
select is(tests.cols(:'x'), array['grupo','nome','indicador','de','ate','valor','referencia_de','referencia_ate','valor_referencia','variacao'], 'insight-groups: colunas');
select is((:'x'::jsonb->>'total')::int, 9 * (jsonb_array_length(:'v'::jsonb->'por_bairro') + jsonb_array_length(:'v'::jsonb->'por_categoria')), 'insight-groups: nove linhas por grupo');
select is((select jsonb_agg(l->'nome' order by o) from jsonb_array_elements(:'x'::jsonb->'linhas') with ordinality t(l, o) where l->>'indicador' = 'taxa' and l->>'grupo' = 'Bairro'),
  (select jsonb_agg(b->'nome' order by (b->'atual'->>'taxa')::numeric desc nulls last, o) from jsonb_array_elements(:'v'::jsonb->'por_bairro') with ordinality t(b, o)), 'insight-groups: na ordem do indicador; no empate, recebidos e nome');
select is((select jsonb_agg(l->'grupo' order by o) from jsonb_array_elements(:'x'::jsonb->'linhas') with ordinality t(l, o)),
  (select jsonb_agg(l->'grupo' order by l->>'grupo', o) from jsonb_array_elements(:'x'::jsonb->'linhas') with ordinality t(l, o)), 'insight-groups: bairros e depois categorias');
select tests.exp('insight-hours', '{"de":"2026-12-01"}') as x \gset
select is(tests.cols(:'x'), array['dia','faixa','total','referencia'], 'insight-hours: colunas');
select is((:'x'::jsonb->'total', :'x'::jsonb->'linhas'->0->>'dia', :'x'::jsonb->'linhas'->0->>'faixa', :'x'::jsonb->'linhas'->55->>'dia', :'x'::jsonb->'linhas'->55->>'faixa')::text, '(56,Seg,"0h – 3h",Dom,"21h – 24h")', 'insight-hours: 56 linhas em ordem');
select is((select sum((l->>'total')::int)::int from jsonb_array_elements(:'x'::jsonb->'linhas') l), (:'v'::jsonb->'atual'->>'recebidos')::int, 'insight-hours: a soma é o total');
select is(tests.exp('all', '{"de":"2026-12-01"}')->'linhas', tests.exp('all', '{"de":"2026-12-01"}', 1, 1000, 'geral')->'linhas', 'detalhadas: as mesmas da Visão geral');
select is(tests.exp('insight-groups', '{"de":"2026-12-01"}', 2, 100)->'linhas', (select jsonb_agg(l order by o) from jsonb_array_elements(tests.exp('insight-groups', '{"de":"2026-12-01"}')->'linhas') with ordinality t(l, o) where o between 101 and 200), 'páginas: a segunda continua a primeira');
select is(tests.exp('insight', '{}', 9)->'linhas', '[]'::jsonb, 'páginas: além do fim, vazia');
select is((tests.exp('insight', '{}', 9)->'total', tests.exp('insight', '{}', 9)->'paginas')::text, '(9,1)', 'páginas: além do fim, o total certo');
select is(tests.exp('insight', '{}')->'impressao', tests.exp('insight', '{}')->'impressao', 'impressão: igual se nada muda');
savepoint impressao;
create temp table imp as select t, tests.exp(t, '{}')->>'impressao' as antes from unnest(array['insight', 'insight-groups', 'insight-days', 'insight-hours', 'all']) t;
select tests.prob('2026-12-21 10:00-03', 'buraco', 'aberto', null);
select isnt(tests.exp(t, '{}')->>'impressao', antes, 'impressão: outra quando os dados mudam, em ' || t) from imp;
rollback to savepoint impressao;
select throws_ok($$ select tests.exp('insight-streets', '{}') $$, 'P0001', 'tipo_invalido', 'sem exportação por rua');
select throws_ok($$ select tests.exp('insight', '{}', 1, 10, 'geral') $$, 'P0001', 'tipo_invalido', 'tipo só das Estatísticas');
select throws_ok($$ select tests.exp('insight', '{"passo":5}') $$, 'P0001', 'parametros_invalidos', 'exportação: passo');
select throws_ok($$ select tests.exp('insight', '{"indicador":"conta"}') $$, 'P0001', 'parametros_invalidos', 'exportação: indicador');
select throws_ok($$ select tests.exp('insight', '{"referencia":{"modo":"x"}}') $$, 'P0001', 'parametros_invalidos', 'exportação: referência');
-- a auditoria guarda a referência já resolvida, e a exportação aberta passa da meia-noite
select gen_random_uuid() as op \gset
select admin_exportacao_registrar(:'op', 'estatisticas', 'insight', 'csv', '{}', 'solicitada', null);
select is((select contexto->'filtros'->'referencia'->>'de' from app.admin_auditoria where operacao_id = :'op'), admin_estatisticas('{}', null, 1)->'referencia'->>'de', 'auditoria: a referência usada');
select admin_exportar(:'op', 'estatisticas', 'insight', 1, 100) as dia1 \gset
select tests.em('2026-12-23 00:01-03');
select is(admin_exportar(:'op', 'estatisticas', 'insight', 1, 100), :'dia1'::jsonb, 'meia-noite: a exportação aberta continua igual');
select admin_exportacao_registrar(:'op', 'estatisticas', 'insight', 'csv', '{}', 'concluida', 9);
select is((select array_agg(fase order by id) from app.admin_auditoria where operacao_id = :'op'), array['solicitada', 'concluida'], 'auditoria: as duas fases');
select tests.em('2026-12-22 15:30-03');

-- ===== portão =====
create table tests.rpc (cmd text);
insert into tests.rpc values ($$ select admin_estatisticas('{}', null, 1) $$), ($$ select admin_estatisticas_grupos('{}', null, 'bairro') $$), ($$ select admin_estatisticas_horarios('{}', null) $$);
create table tests.rpc_x (cmd text);
insert into tests.rpc_x select format('select admin_exportacao_registrar(gen_random_uuid(), %L, %L, %L, %L, %L, null)', 'estatisticas', t, 'csv', '{}', 'solicitada')
  from unnest(array['insight', 'insight-groups', 'insight-days', 'insight-hours', 'all']) t;
-- a página também é negada, não só o registro
insert into tests.rpc_x select format('select admin_exportar(gen_random_uuid(), %L, %L, 1, 10)', 'estatisticas', t) from unnest(array['insight', 'insight-groups', 'insight-days', 'insight-hours', 'all']) t;
grant select on tests.rpc, tests.rpc_x to anon, authenticated;
select tests.como(:'u_ler');
select lives_ok(cmd, 'portão: só estatisticas R ' || cmd) from tests.rpc;
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: ler não é exportar ' || cmd) from tests.rpc_x;
select throws_ok(cmd, '42501', null, 'portão: função interna fechada ' || cmd) from (values ($$ select app.estatisticas_total('{}') $$), ($$ select app.referencia_valida('{}', '{}') $$), ($$ select app.estatisticas_medidas('{}', 'bairro', 1) $$)) v(cmd);
select tests.como(:'u_sem');
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: tudo menos Estatísticas ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
select tests.como(:'u_semlista');
select lives_ok($$ select tests.exp('insight-groups', '{}') $$, 'portão: agregado não exige lista R');
select throws_ok($$ select tests.exp('all', '{}') $$, 'P0001', 'sem_permissao', 'portão: detalhadas exigem lista R');
select tests.como(:'c1');
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: cidadão ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
select tests.como_aal1(:'u_tudo');
select throws_ok(cmd, 'P0001', 'mfa_necessario', 'portão: aal1 ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
select tests.como_anon();
select throws_ok(cmd, '42501', null, 'portão: visitante ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
-- a lista R sai com a exportação já aberta: nem a primeira página sai mais
select gen_random_uuid() as op_x \gset
select tests.como(:'u_tudo');
select admin_exportacao_registrar(:'op_x', 'estatisticas', 'all', 'csv', '{}', 'solicitada', null);
select lives_ok(format('select admin_exportar(%L, %L, %L, 1, 10)', :'op_x', 'estatisticas', 'all'), 'portão: com lista R a página sai');
select tests.como_admin_db();
update app.admin_permissoes set ler = false where membro_id = :'m_tudo' and area = 'lista';
select tests.como(:'u_tudo');
select throws_ok(format('select admin_exportar(%L, %L, %L, 1, 10)', :'op_x', 'estatisticas', 'all'), 'P0001', 'sem_permissao', 'portão: sem lista R, a exportação aberta para');
select tests.como_admin_db();
update app.admin_equipe set ativo = false where id = :'m_tudo';
select tests.como(:'u_tudo');
select throws_ok(cmd, 'P0001', 'membro_inativo', 'portão: desativado ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;

-- ===== métricas das perguntas (D21): configuracoes R, não Estatísticas =====
select tests.como(:'u_ler');
select throws_ok($$ select admin_metricas_perguntas(30) $$, 'P0001', 'sem_permissao', 'métricas das perguntas: Estatísticas não basta');
select tests.como(:'u_sem');
select lives_ok($$ select admin_metricas_perguntas(30) $$, 'métricas das perguntas: configuracoes R basta');
select tests.como_admin_db();

select * from finish();
rollback;
