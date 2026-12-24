begin;
\ir _helpers.psql
select plan(96);

-- Exportações do painel (lote 03) e a prova de que toda RPC lê o mesmo recorte.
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
-- Um problema gravado direto, com o ciclo 1; p_dias fecha o ciclo (resolvido).
create function tests.prob(p_criado timestamptz, p_cat public.categoria, p_status public.status_problema,
                           p_bairro int, p_dias numeric default null) returns uuid language plpgsql as $$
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
  return v_id;
end;
$$;
select tests.criar_usuario('a47_tudo', true, '2026-01-01') as u_tudo \gset
select tests.criar_usuario('a47_ler', true, '2026-01-01') as u_ler \gset
select tests.criar_usuario('a47_agreg', true, '2026-01-01') as u_agreg \gset
select tests.criar_usuario('a47_semmapa', true, '2026-01-01') as u_semmapa \gset
select tests.criar_usuario('a47_cid', true, '2026-01-01') as u_cid \gset
select tests.membro(:'u_tudo', 'Tudo', '{"geral":"RX","mapa":"RX","lista":"R"}') as m_tudo \gset
select tests.membro(:'u_ler', 'Consulta', '{"geral":"R","mapa":"R","lista":"R"}') as m_ler \gset
select tests.membro(:'u_agreg', 'Agregado', '{"geral":"RX"}') as m_agreg \gset
select tests.membro(:'u_semmapa', 'Sem mapa', '{"geral":"RX","lista":"R"}') as m_semmapa \gset

-- 1.230 ocorrências, com situações, categorias e bairros variados (e sem bairro), recusadas no meio
insert into problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em, resolvido_em, analise_recusada_em)
select (enum_range(null::categoria))[1 + i % 9], app.ponto_de(tests.lat(i % 50), tests.lng()),
       case when i % 11 <> 0 then 1 + i % 37 end,
       (array['aberto','pendente','resolvido','expirado']::status_problema[])[1 + i % 4],
       q.c, case when i % 4 in (0, 2) or i % 20 = 3 then q.c end,
       case when i % 4 = 2 then q.c + interval '1 day' * (i % 6) end,
       case when i % 20 = 1 then q.c end
  from generate_series(1, 1230) i, lateral (select timestamptz '2026-12-22 12:00-03' - interval '1 hour' * (i % 1300) as c) q;
insert into ciclos (problema_id, numero, inicio, fim, limiar_resolucao)
select id, 1, criado_em, coalesce(resolvido_em, case when status = 'expirado' and publicado_em is not null then criado_em end),
       case when status = 'resolvido' then 3 end from problemas;
select tests.ator(:'u_tudo');
select '{"de":"2026-10-25"}' as f \gset

-- Uma página, com um pedido novo registrado para ela.
create function tests.exp(p_area text, p_tipo text, p_f jsonb, p_pag int, p_tam int default 1000) returns jsonb language plpgsql as $$
declare
  v_op uuid := gen_random_uuid();
begin
  perform admin_exportacao_registrar(v_op, p_area, p_tipo, 'csv', p_f, 'solicitada', null);
  return admin_exportar(v_op, p_area, p_tipo, p_pag, p_tam);
end;
$$;
-- Todas as páginas de um pedido.
create function tests.linhas(p_area text, p_tipo text, p_f jsonb, p_tam int default 1000) returns setof jsonb language plpgsql as $$
declare
  v jsonb;
  v_pag int := 1;
  v_op uuid := gen_random_uuid();
begin
  perform admin_exportacao_registrar(v_op, p_area, p_tipo, 'csv', p_f, 'solicitada', null);
  loop
    v := admin_exportar(v_op, p_area, p_tipo, v_pag, p_tam);
    return query select x from jsonb_array_elements(v->'linhas') x;
    exit when v_pag >= (v->>'paginas')::int;
    v_pag := v_pag + 1;
  end loop;
end;
$$;

-- ===== todas as RPCs sobre o mesmo recorte =====
create function tests.totais(p_f jsonb) returns int[] language sql as $$
  select array[
    (admin_painel_geral(p_f)->'atual'->>'recebidos')::int,
    (select (a->>'abertos')::int + (a->>'validacao')::int + (a->>'resolvidos')::int + (a->>'expirados')::int from (select admin_painel_geral(p_f)->'atual' a) x),
    (select coalesce(sum((x->>'total')::int), 0)::int from jsonb_array_elements(admin_painel_geral(p_f)->'por_categoria') x),
    (select coalesce(sum((x->>'total')::int), 0)::int from jsonb_array_elements(admin_painel_geral(p_f)->'por_bairro') x),
    (select sum((x->>'recebidos')::int)::int from jsonb_array_elements(admin_painel_serie(p_f, 1)) x),
    (select sum((x->>'recebidos')::int)::int from jsonb_array_elements(admin_painel_serie(p_f, 7)) x),
    (select sum((x->>'recebidos')::int)::int from jsonb_array_elements(admin_painel_serie(p_f, 30)) x),
    (admin_mapa_pontos(p_f)->>'total')::int,
    jsonb_array_length(admin_mapa_pontos(p_f)->'pontos'),
    (select sum((x->>'total')::int)::int from jsonb_array_elements(admin_mapa_bairros(p_f)) x),
    (admin_matriz_bairro_categoria(p_f)->>'total')::int,
    (select coalesce(sum(v::int), 0)::int from jsonb_array_elements(admin_matriz_bairro_categoria(p_f)->'linhas') l, jsonb_each_text(l->'celulas') c(k, v)),
    (tests.exp('geral', 'all', p_f, 1)->>'total')::int,
    (select count(*)::int from tests.linhas('mapa', 'all', p_f, 100)),
    (select coalesce(sum((x->>'total')::int), 0)::int from tests.linhas('mapa', 'matrix', p_f) x),
    (select sum((x->>'recebidos')::int)::int from tests.linhas('geral', 'd', p_f) x),
    (select coalesce(sum((x->>'recebidos')::int), 0)::int from tests.linhas('geral', 'c', p_f) x),
    (select coalesce(sum((x->>'recebidos')::int), 0)::int from tests.linhas('geral', 'b', p_f, 10) x)]
$$;
create temp table fs (nome text, f jsonb);
insert into fs values ('todo o período', :'f'), ('padrão', '{}'), ('um dia', '{"de":"2026-12-10","ate":"2026-12-10"}'),
  ('bairro', '{"de":"2026-10-25","bairro":3}'), ('categoria', '{"de":"2026-10-25","categoria":"arvore"}'),
  ('situação', '{"de":"2026-10-25","situacao":"resolvido"}'), ('expirado', '{"de":"2026-10-25","situacao":"expirado"}'),
  ('tudo junto', '{"de":"2026-11-01","ate":"2026-12-15","bairro":5,"categoria":"mato_alto","situacao":"validacao"}'),
  ('vazio', '{"de":"2026-10-25","ate":"2026-10-26"}');
select is(tests.totais(f), array_fill((select count(*)::int from app.admin_recorte(app.admin_filtros(f))), array[18]),
          'mesmos totais em todas as RPCs: ' || nome) from fs;
select ok((select count(*) from app.admin_recorte(app.admin_filtros(:'f'))) between 1001 and 1229, 'a massa passa de uma página e perde os recusados');
select is((select sum((x->>'consertos')::int)::int from tests.linhas('geral', t, :'f') x), (admin_painel_geral(:'f')->>'consertos_no_periodo')::int,
          'consertos do período na exportação ' || t) from unnest(array['d', 'c', 'b']) t;

-- ===== páginas =====
create temp table pg as select tests.exp('geral', 'all', :'f', 1) as p1, tests.exp('geral', 'all', :'f', 2) as p2, tests.exp('geral', 'all', :'f', 3) as p3;
select is((select jsonb_array_length(p1->'linhas') from pg), 1000, 'páginas: 1.000 por padrão');
select is((select jsonb_array_length(p1->'linhas') + jsonb_array_length(p2->'linhas') from pg), (select (p1->>'total')::int from pg), 'páginas: a soma é o total');
select is((select (p1->>'paginas', p2->>'pagina')::text from pg), '(2,2)', 'páginas: contagem');
select is((select p3->'linhas' from pg), '[]'::jsonb, 'páginas: além da última, vazia');
select is((select count(distinct x->>'protocolo')::int from tests.linhas('geral', 'all', :'f', 100) x), (select (p1->>'total')::int from pg), 'páginas: sem repetir nem faltar');
select results_eq(format($$ select x->>'protocolo' from tests.linhas('geral', 'all', %L, 77) x $$, :'f'),
  format($$ select app.protocolo_texto(protocolo) from app.admin_recorte(app.admin_filtros(%L)) order by protocolo $$, :'f'), 'páginas: ordem por protocolo');
-- um registro novo entre a página 1 e a 2 não empurra ninguém: entra no fim
create temp table antes as select x->>'protocolo' p from jsonb_array_elements(tests.exp('geral', 'all', :'f', 2)->'linhas') x;
select tests.prob('2026-11-05 09:00-03', 'buraco', 'aberto', 1);
select is((select count(*)::int from antes where p not in (select x->>'protocolo' from jsonb_array_elements(tests.exp('geral', 'all', :'f', 2)->'linhas') x)), 0,
  'páginas: registro novo entra no fim');
select is(tests.exp('geral', 'all', '{"de":"2026-10-25","ate":"2026-10-26"}', 1) - 'colunas' - 'impressao', '{"linhas":[],"total":0,"pagina":1,"paginas":0}'::jsonb, 'páginas: vazio');
select throws_ok($$ select tests.exp('geral', 'all', '{}', 1, 1001) $$, 'P0001', 'parametros_invalidos', 'páginas: tamanho máximo 1.000');
select throws_ok($$ select tests.exp('geral', 'all', '{}', 1, 0) $$, 'P0001', 'parametros_invalidos', 'páginas: tamanho zero');
select throws_ok($$ select tests.exp('geral', 'all', '{}', 0) $$, 'P0001', 'parametros_invalidos', 'páginas: página zero');
select throws_ok($$ select tests.exp('geral', 'all', '{"ate":"2027-01-01"}', 1) $$, 'P0001', 'periodo_invalido', 'filtros valem na exportação');
select throws_ok($$ select tests.exp('geral', 'diretorio', '{}', 1) $$, 'P0001', 'tipo_invalido', 'tipo fora da área');
select throws_ok($$ select tests.exp('geral', null, '{}', 1) $$, 'P0001', 'tipo_invalido', 'tipo nulo');

-- ===== colunas =====
create function tests.cols(p jsonb) returns text[] language sql as $$
  select array_agg(x->>'chave' order by o) from jsonb_array_elements(p->'colunas') with ordinality t(x, o)
$$;
select is(tests.cols(tests.exp('geral', 'all', '{}', 1, 1)),
  array['protocolo','registro','categoria','bairro','situacao','resolvido_em','dias_conserto','em_analise','latitude','longitude'], 'detalhado com mapa R: latitude e longitude');
select is((select array_agg(k order by k) from jsonb_object_keys(tests.exp('geral', 'all', '{}', 1, 1)->'linhas'->0) k),
  (select array_agg(k order by k) from unnest(tests.cols(tests.exp('geral', 'all', '{}', 1, 1))) k), 'detalhado: as linhas têm só as colunas anunciadas');
select is(tests.cols(tests.exp('geral', t, '{}', 1)), c, 'colunas ' || t) from (values
  ('d', array['data','recebidos','abertos','validacao','resolvidos','expirados','consertos']),
  ('c', array['categoria','recebidos','abertos','validacao','resolvidos','expirados','taxa_resolucao','tempo_medio','tempo_mediano','consertos']),
  ('b', array['bairro','recebidos','abertos','validacao','resolvidos','expirados','taxa_resolucao','tempo_medio','tempo_mediano','consertos'])) v(t, c);
select is(tests.exp('geral', 'c', '{"situacao":"aberto"}', 1)->'linhas'->0->'taxa_resolucao', 'null'::jsonb, 'taxa nula com filtro de situação');
select is(tests.cols(tests.exp('geral', 'matrix', :'f', 1)),
  (select array['bairro'] || array_agg(x->>'categoria' order by o) || array['total']
     from jsonb_array_elements(admin_matriz_bairro_categoria(:'f')->'categorias') with ordinality t(x, o)), 'matriz: colunas da tela');
-- empate no total: a ordem do catálogo (enum), a mesma em todas as leituras por categoria
create temp view ordem_do_catalogo as
  select array_agg(c.categoria::text order by c.n desc, c.categoria) as cats
    from (select r.categoria, count(*) as n from app.admin_recorte(app.admin_filtros('{}')) r group by 1) c;
grant select on ordem_do_catalogo to authenticated;
select is((select array_agg(x->>'categoria' order by o) from jsonb_array_elements(admin_painel_geral('{}')->'por_categoria') with ordinality t(x, o)),
  (select cats from ordem_do_catalogo), 'geral por categoria: empate na ordem do catálogo');
select is((select array_agg(x->>'categoria' order by o) filter (where (x->>'recebidos')::int > 0) from jsonb_array_elements(tests.exp('geral', 'c', '{}', 1)->'linhas') with ordinality t(x, o)),
  (select cats from ordem_do_catalogo), 'exportação por categoria: empate na ordem do catálogo');

-- ===== portão =====
select tests.como(:'u_semmapa');
select is((select count(*)::int from jsonb_array_elements(tests.exp('geral', 'all', '{}', 1, 1)->'colunas') x
            where x->>'chave' in ('latitude', 'longitude')), 0, 'sem mapa R: sem colunas de ponto');
select ok(not (tests.exp('geral', 'all', '{}', 1, 1)->'linhas'->0 ?| array['latitude', 'longitude']), 'sem mapa R: linhas sem ponto');
select throws_ok($$ select admin_exportar(gen_random_uuid(), 'mapa', 'b', 1) $$, 'P0001', 'sem_permissao', 'sem mapa X');
select tests.como(:'u_agreg');
select throws_ok($$ select admin_exportar(gen_random_uuid(), 'geral', 'all', 1) $$, 'P0001', 'sem_permissao', 'detalhado exige lista R');
select lives_ok($$ select tests.exp('geral', 'd', '{}', 1) $$, 'agregado não exige lista R');
select tests.como(:'u_ler');
select throws_ok($$ select admin_exportar(gen_random_uuid(), 'geral', 'd', 1) $$, 'P0001', 'sem_permissao', 'ler não é exportar');
select throws_ok($$ select admin_exportacao_registrar(gen_random_uuid(), 'geral', 'd', 'csv', '{}', 'solicitada', null) $$, 'P0001', 'sem_permissao', 'registrar exige X');
select tests.como(:'u_cid');
select throws_ok($$ select admin_exportar(gen_random_uuid(), 'geral', 'd', 1) $$, 'P0001', 'sem_permissao', 'cidadão não exporta');
select tests.como_aal1(:'u_tudo');
select throws_ok($$ select admin_exportar(gen_random_uuid(), 'geral', 'd', 1) $$, 'P0001', 'mfa_necessario', 'aal1 não exporta');
select throws_ok($$ select admin_exportacao_registrar(gen_random_uuid(), 'geral', 'd', 'csv', '{}', 'solicitada', null) $$, 'P0001', 'mfa_necessario', 'aal1 não registra');
select tests.como_anon();
select throws_ok($$ select admin_exportar(gen_random_uuid(), 'geral', 'd', 1) $$, '42501', null, 'visitante não exporta');
select throws_ok($$ select admin_exportacao_registrar(gen_random_uuid(), 'geral', 'd', 'csv', '{}', 'solicitada', null) $$, '42501', null, 'visitante não registra');
select tests.como_admin_db();

-- ===== registro em três fases =====
select tests.ator(:'u_tudo');
create function tests.reg(p_op uuid, p_fase text, p_linhas int default null, p_tipo text default 'all', p_formato text default 'csv',
                          p_f jsonb default '{"de":"2025-12-23"}') returns void language sql as $$
  select admin_exportacao_registrar(p_op, 'geral', p_tipo, p_formato, p_f, p_fase, p_linhas)
$$;
create function tests.fases(p_op uuid) returns text[] language sql as $$
  select array_agg(fase order by id) from app.admin_auditoria where operacao_id = p_op
$$;
select gen_random_uuid() as o1, gen_random_uuid() as o2, gen_random_uuid() as o3 \gset
select throws_ok(format('select tests.reg(%L, %L, 5)', :'o1', 'concluida'), 'P0001', 'nao_encontrado', 'registro: concluir sem pedir');
select tests.reg(:'o1', 'solicitada');
select tests.reg(:'o1', 'solicitada');
select is(tests.fases(:'o1'), array['solicitada'], 'registro: repetir o pedido não duplica');
select throws_ok(format('select tests.reg(%L, %L)', :'o1', 'concluida'), 'P0001', 'parametros_invalidos', 'registro: concluir pede as linhas');
select throws_ok(format('select tests.reg(%L, %L, 5, %L)', :'o1', 'concluida', 'd'), 'P0001', 'operacao_reutilizada', 'registro: outro tipo na mesma operação');
-- vira o dia: o recorte pedido às 23h59 já não caberia nos 365 dias, mas a conclusão é a do pedido
select tests.em('2026-12-23 00:01-03');
select tests.reg(:'o1', 'concluida', 1204);
select tests.reg(:'o1', 'concluida', 1204);
select is(tests.fases(:'o1'), array['solicitada', 'concluida'], 'registro: duas fases, a mesma operação');
select throws_ok(format('select tests.reg(%L, %L)', :'o1', 'falhou'), 'P0001', 'operacao_reutilizada', 'registro: concluída não vira falha');
select tests.em('2026-12-22 15:30-03');
select tests.reg(:'o2', 'solicitada');
select tests.reg(:'o2', 'falhou');
select is(tests.fases(:'o2'), array['solicitada', 'falhou'], 'registro: falha com a mesma operação');
select is((select (acao, area, objeto_tipo, objeto_id, ator)::text from app.admin_auditoria where operacao_id = :'o1' and fase = 'concluida'),
  format('(exportacao,geral,exportacao,all,%s)', :'u_tudo'), 'registro: ação, área e ator');
select is((select contexto from app.admin_auditoria where operacao_id = :'o1' and fase = 'concluida'),
  '{"origem":"painel","rotulo":"Exportação concluída","alvo":"geral · all · CSV","tipo":"all","formato":"csv","linhas":1204,
    "filtros":{"de":"2025-12-23","ate":"2026-12-22","bairro":null,"categoria":null,"situacao":null}}'::jsonb, 'registro: contexto com os filtros do pedido');
select throws_ok(format('select tests.reg(%L, %L)', :'o3', 'tentativa'), 'P0001', 'parametros_invalidos', 'registro: fase');
select throws_ok(format('select tests.reg(%L, %L, -1)', :'o3', 'solicitada'), 'P0001', 'parametros_invalidos', 'registro: linhas negativas');
select throws_ok(format('select tests.reg(%L, %L, null, %L, %L)', :'o3', 'solicitada', 'all', 'exe'), 'P0001', 'parametros_invalidos', 'registro: formato');
select throws_ok(format('select tests.reg(%L, %L, null, %L)', :'o3', 'solicitada', 'nada'), 'P0001', 'tipo_invalido', 'registro: tipo');
select throws_ok(format('select tests.reg(%L, %L, null, %L, %L, %L)', :'o3', 'solicitada', 'all', 'csv', '{"de":"2027-01-01"}'), 'P0001', 'periodo_invalido', 'registro: filtros do pedido');
select throws_ok($$ select tests.reg(null, 'solicitada') $$, 'P0001', 'operacao_obrigatoria', 'registro: sem operação');
select tests.ator(:'u_agreg');
select throws_ok(format('select tests.reg(%L, %L, null, %L)', :'o1', 'solicitada', 'd'), 'P0001', 'operacao_reutilizada', 'registro: operação de outra pessoa');
select throws_ok(format('select tests.reg(%L, %L)', :'o3', 'solicitada'), 'P0001', 'sem_permissao', 'registro: detalhado exige lista R');
select is((select count(*)::int from app.admin_auditoria where operacao_id = :'o3'), 0, 'registro: recusas não deixam rastro');

-- ===== a exportação exige um pedido aberto =====
select tests.ator(:'u_tudo');
create function tests.pag(p_op uuid, p_tipo text default 'all', p_pag int default 1, p_tam int default 100) returns jsonb language sql as $$
  select admin_exportar(p_op, 'geral', p_tipo, p_pag, p_tam)
$$;
select gen_random_uuid() as e1, gen_random_uuid() as e2, gen_random_uuid() as e3, gen_random_uuid() as e4 \gset
select throws_ok('select tests.pag(null)', 'P0001', 'exportacao_nao_registrada', 'pedido: sem operação');
select throws_ok(format('select tests.pag(%L)', :'e1'), 'P0001', 'exportacao_nao_registrada', 'pedido: operação não registrada');
select tests.reg(:'e1', 'solicitada', null, 'all', 'csv', '{"de":"2025-12-23"}');
select lives_ok(format('select tests.pag(%L)', :'e1'), 'pedido: aberto, exporta');
select throws_ok(format('select tests.pag(%L, %L)', :'e1', 'd'), 'P0001', 'exportacao_nao_registrada', 'pedido: outro tipo');
select throws_ok(format('select admin_exportar(%L, %L, %L, 1)', :'e1', 'mapa', 'all'), 'P0001', 'exportacao_nao_registrada', 'pedido: outra área');
select tests.ator(:'u_semmapa');
select throws_ok(format('select tests.pag(%L)', :'e1'), 'P0001', 'exportacao_nao_registrada', 'pedido: de outra pessoa');
select tests.ator(:'u_tudo');
-- repetir o pedido
select throws_ok(format('select tests.reg(%L, %L, null, %L, %L, %L)', :'e1', 'solicitada', 'all', 'csv', '{"de":"2025-12-23","categoria":"buraco"}'),
  'P0001', 'operacao_reutilizada', 'pedido: repetir com outros filtros');
select lives_ok(format('select tests.reg(%L, %L, null, %L, %L, %L)', :'e1', 'solicitada', 'all', 'csv', '{"de":"2025-12-23","ate":"2026-12-22","bairro":null}'),
  'pedido: repetir com os mesmos filtros escritos de outro jeito');
-- passa da meia-noite: hoje - 364 já é outro dia
select tests.pag(:'e1') as antes_meia_noite \gset
select tests.em('2026-12-23 00:01-03');
select throws_ok($$ select app.admin_filtros('{"de":"2025-12-23"}') $$, 'P0001', 'periodo_invalido', 'meia-noite: o período já não seria aceito');
select is(tests.pag(:'e1'), :'antes_meia_noite'::jsonb, 'meia-noite: a exportação aberta continua com os mesmos dados');
select lives_ok(format('select tests.reg(%L, %L, null, %L, %L, %L)', :'e1', 'solicitada', 'all', 'csv', '{"de":"2025-12-23"}'),
  'meia-noite: repetir o mesmo pedido ainda é o mesmo');
select tests.em('2026-12-22 15:30-03');
-- fechada
select tests.reg(:'e1', 'concluida', 10);
select throws_ok(format('select tests.pag(%L)', :'e1'), 'P0001', 'exportacao_nao_registrada', 'pedido: já concluído');
select tests.reg(:'e2', 'solicitada');
select tests.reg(:'e2', 'falhou');
select throws_ok(format('select tests.pag(%L)', :'e2'), 'P0001', 'exportacao_nao_registrada', 'pedido: já falhou');
-- a operação de outra ação do painel não serve
select app.operacao_concluir(:'e3', 'equipe_salvar', '{"area":"geral","tipo":"all","filtros":{}}');
select throws_ok(format('select tests.pag(%L)', :'e3'), 'P0001', 'exportacao_nao_registrada', 'pedido: operação de outra ação');

-- ===== impressão do recorte =====
select tests.reg(:'e4', 'solicitada');
select tests.pag(:'e4', 'all', 1) as i1 \gset
select tests.pag(:'e4', 'all', 2) as i2 \gset
select is(:'i2'::jsonb->>'impressao', :'i1'::jsonb->>'impressao', 'impressão: igual em todas as páginas se nada muda');
select isnt(tests.exp('geral', 'all', '{"categoria":"buraco"}', 1)->>'impressao', :'i1'::jsonb->>'impressao', 'impressão: outro recorte, outra impressão');
-- a primeira ocorrência da página 1 é recusada e outra entra: o total não muda
update problemas set status = 'pendente', publicado_em = null, resolvido_em = null, analise_recusada_em = app.agora()
 where app.protocolo_texto(protocolo) = :'i1'::jsonb->'linhas'->0->>'protocolo';
select tests.prob('2026-12-01 09:00-03', 'buraco', 'aberto', 1);
select is(tests.pag(:'e4', 'all', 2)->'total', :'i1'::jsonb->'total', 'impressão: uma saiu e outra entrou, o total é igual');
select isnt(tests.pag(:'e4', 'all', 2)->'linhas'->0, :'i2'::jsonb->'linhas'->0, 'impressão: as páginas andaram');
select isnt(tests.pag(:'e4', 'all', 2)->>'impressao', :'i1'::jsonb->>'impressao', 'impressão: mudou, quem exporta recomeça');
-- só um valor muda, com os mesmos protocolos e o mesmo total
select tests.pag(:'e4', 'all', 1) as v1 \gset
update problemas set status = 'resolvido', resolvido_em = app.agora() where protocolo = (select min(protocolo) from problemas where status = 'aberto' and analise_recusada_em is null and publicado_em is not null and criado_em > '2026-12-01');
select tests.pag(:'e4', 'all', 1) as v2 \gset
select is((select jsonb_agg(x->'protocolo') from jsonb_array_elements(:'v2'::jsonb->'linhas') x) || (:'v2'::jsonb->'total'),
  (select jsonb_agg(x->'protocolo') from jsonb_array_elements(:'v1'::jsonb->'linhas') x) || (:'v1'::jsonb->'total'), 'impressão: mudou uma situação, os protocolos são os mesmos');
select isnt(:'v2'::jsonb->>'impressao', :'v1'::jsonb->>'impressao', 'impressão: mudar só uma situação muda a impressão');
update problemas set em_analise = not em_analise where protocolo = (select max(protocolo) from problemas);
select isnt(tests.pag(:'e4', 'all', 1)->>'impressao', :'v2'::jsonb->>'impressao', 'impressão: mudar só "em análise" muda a impressão');
create temp table ag as select t, tests.exp('geral', t, '{}', 1)->>'impressao' as antes from unnest(array['matrix', 'd', 'c', 'b']) t;
update problemas set categoria = case when categoria = 'buraco' then 'arvore'::categoria else 'buraco' end, criado_em = criado_em - interval '1 day', bairro_id = 9
 where protocolo = (select max(protocolo) from problemas);
select isnt(tests.exp('geral', t, '{}', 1)->>'impressao', antes, 'impressão: muda com os valores em ' || t) from ag;

-- ===== permissão conferida em cada página =====
select lives_ok(format('select tests.pag(%L, %L, 2)', :'e4', 'all'), 'página 2 com X');
update app.admin_permissoes set ler = false, exportar = false where membro_id = :'m_tudo' and area = 'mapa';
select is((select count(*)::int from jsonb_array_elements(tests.pag(:'e4', 'all', 2)->'colunas') x where x->>'chave' in ('latitude', 'longitude')), 0,
  'mapa R retirado entre as páginas: o ponto para de sair');
update app.admin_permissoes set exportar = false where membro_id = :'m_tudo' and area = 'geral';
select throws_ok(format('select tests.pag(%L, %L, 2)', :'e4', 'all'), 'P0001', 'sem_permissao', 'X retirado entre as páginas');
update app.admin_permissoes set exportar = true where membro_id = :'m_tudo' and area = 'geral';
delete from app.admin_permissoes where membro_id = :'m_tudo' and area = 'lista';
select throws_ok(format('select tests.pag(%L, %L, 2)', :'e4', 'all'), 'P0001', 'sem_permissao', 'lista R retirado entre as páginas');

select * from finish();
rollback;
