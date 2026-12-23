begin;
\ir _helpers.psql
select plan(64);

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

create function tests.linhas(p_area text, p_tipo text, p_f jsonb, p_tam int default 1000) returns setof jsonb language plpgsql as $$
declare
  v jsonb;
  v_pag int := 1;
begin
  loop
    v := admin_exportar(p_area, p_tipo, p_f, v_pag, p_tam);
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
    (admin_exportar('geral', 'all', p_f, 1)->>'total')::int,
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
create temp table pg as select admin_exportar('geral', 'all', :'f', 1) as p1, admin_exportar('geral', 'all', :'f', 2) as p2, admin_exportar('geral', 'all', :'f', 3) as p3;
select is((select jsonb_array_length(p1->'linhas') from pg), 1000, 'páginas: 1.000 por padrão');
select is((select jsonb_array_length(p1->'linhas') + jsonb_array_length(p2->'linhas') from pg), (select (p1->>'total')::int from pg), 'páginas: a soma é o total');
select is((select (p1->>'paginas', p2->>'pagina')::text from pg), '(2,2)', 'páginas: contagem');
select is((select p3->'linhas' from pg), '[]'::jsonb, 'páginas: além da última, vazia');
select is((select count(distinct x->>'protocolo')::int from tests.linhas('geral', 'all', :'f', 100) x), (select (p1->>'total')::int from pg), 'páginas: sem repetir nem faltar');
select results_eq(format($$ select x->>'protocolo' from tests.linhas('geral', 'all', %L, 77) x $$, :'f'),
  format($$ select app.protocolo_texto(protocolo) from app.admin_recorte(app.admin_filtros(%L)) order by protocolo $$, :'f'), 'páginas: ordem por protocolo');
-- um registro novo entre a página 1 e a 2 não empurra ninguém: entra no fim
create temp table antes as select x->>'protocolo' p from jsonb_array_elements(admin_exportar('geral', 'all', :'f', 2)->'linhas') x;
select tests.prob('2026-11-05 09:00-03', 'buraco', 'aberto', 1);
select is((select count(*)::int from antes where p not in (select x->>'protocolo' from jsonb_array_elements(admin_exportar('geral', 'all', :'f', 2)->'linhas') x)), 0,
  'páginas: registro novo entra no fim');
select is(admin_exportar('geral', 'all', '{"de":"2026-10-25","ate":"2026-10-26"}', 1) - 'colunas', '{"linhas":[],"total":0,"pagina":1,"paginas":0}'::jsonb, 'páginas: vazio');
select throws_ok($$ select admin_exportar('geral', 'all', '{}', 1, 1001) $$, 'P0001', 'parametros_invalidos', 'páginas: tamanho máximo 1.000');
select throws_ok($$ select admin_exportar('geral', 'all', '{}', 1, 0) $$, 'P0001', 'parametros_invalidos', 'páginas: tamanho zero');
select throws_ok($$ select admin_exportar('geral', 'all', '{}', 0) $$, 'P0001', 'parametros_invalidos', 'páginas: página zero');
select throws_ok($$ select admin_exportar('geral', 'all', '{"ate":"2027-01-01"}', 1) $$, 'P0001', 'periodo_invalido', 'filtros valem na exportação');
select throws_ok($$ select admin_exportar('geral', 'diretorio', '{}', 1) $$, 'P0001', 'tipo_invalido', 'tipo fora da área');
select throws_ok($$ select admin_exportar('geral', null, '{}', 1) $$, 'P0001', 'tipo_invalido', 'tipo nulo');

-- ===== colunas =====
create function tests.cols(p jsonb) returns text[] language sql as $$
  select array_agg(x->>'chave' order by o) from jsonb_array_elements(p->'colunas') with ordinality t(x, o)
$$;
select is(tests.cols(admin_exportar('geral', 'all', '{}', 1, 1)),
  array['protocolo','registro','categoria','bairro','situacao','resolvido_em','dias_conserto','em_analise','latitude','longitude'], 'detalhado com mapa R: latitude e longitude');
select is((select array_agg(k order by k) from jsonb_object_keys(admin_exportar('geral', 'all', '{}', 1, 1)->'linhas'->0) k),
  (select array_agg(k order by k) from unnest(tests.cols(admin_exportar('geral', 'all', '{}', 1, 1))) k), 'detalhado: as linhas têm só as colunas anunciadas');
select is(tests.cols(admin_exportar('geral', t, '{}', 1)), c, 'colunas ' || t) from (values
  ('d', array['data','recebidos','abertos','validacao','resolvidos','expirados','consertos']),
  ('c', array['categoria','recebidos','abertos','validacao','resolvidos','expirados','taxa_resolucao','tempo_medio','tempo_mediano','consertos']),
  ('b', array['bairro','recebidos','abertos','validacao','resolvidos','expirados','taxa_resolucao','tempo_medio','tempo_mediano','consertos'])) v(t, c);
select is(admin_exportar('geral', 'c', '{"situacao":"aberto"}', 1)->'linhas'->0->'taxa_resolucao', 'null'::jsonb, 'taxa nula com filtro de situação');
select is(tests.cols(admin_exportar('geral', 'matrix', :'f', 1)),
  (select array['bairro'] || array_agg(x->>'categoria' order by o) || array['total']
     from jsonb_array_elements(admin_matriz_bairro_categoria(:'f')->'categorias') with ordinality t(x, o)), 'matriz: colunas da tela');

-- ===== portão =====
select tests.como(:'u_semmapa');
select is((select count(*)::int from jsonb_array_elements(admin_exportar('geral', 'all', '{}', 1, 1)->'colunas') x
            where x->>'chave' in ('latitude', 'longitude')), 0, 'sem mapa R: sem colunas de ponto');
select ok(not (admin_exportar('geral', 'all', '{}', 1, 1)->'linhas'->0 ?| array['latitude', 'longitude']), 'sem mapa R: linhas sem ponto');
select throws_ok($$ select admin_exportar('mapa', 'b', '{}', 1) $$, 'P0001', 'sem_permissao', 'sem mapa X');
select tests.como(:'u_agreg');
select throws_ok($$ select admin_exportar('geral', 'all', '{}', 1) $$, 'P0001', 'sem_permissao', 'detalhado exige lista R');
select lives_ok($$ select admin_exportar('geral', 'd', '{}', 1) $$, 'agregado não exige lista R');
select tests.como(:'u_ler');
select throws_ok($$ select admin_exportar('geral', 'd', '{}', 1) $$, 'P0001', 'sem_permissao', 'ler não é exportar');
select throws_ok($$ select admin_exportacao_registrar(gen_random_uuid(), 'geral', 'd', 'csv', '{}', 'solicitada', null) $$, 'P0001', 'sem_permissao', 'registrar exige X');
select tests.como(:'u_cid');
select throws_ok($$ select admin_exportar('geral', 'd', '{}', 1) $$, 'P0001', 'sem_permissao', 'cidadão não exporta');
select tests.como_aal1(:'u_tudo');
select throws_ok($$ select admin_exportar('geral', 'd', '{}', 1) $$, 'P0001', 'mfa_necessario', 'aal1 não exporta');
select throws_ok($$ select admin_exportacao_registrar(gen_random_uuid(), 'geral', 'd', 'csv', '{}', 'solicitada', null) $$, 'P0001', 'mfa_necessario', 'aal1 não registra');
select tests.como_anon();
select throws_ok($$ select admin_exportar('geral', 'd', '{}', 1) $$, '42501', null, 'visitante não exporta');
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

select * from finish();
rollback;
