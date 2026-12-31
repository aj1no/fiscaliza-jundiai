begin;
\ir _helpers.psql
select plan(414);

-- Relatórios (lote 08): os dados do editor e a lista de ocorrências do arquivo. Tudo sai das funções das Estatísticas e da Visão geral; aqui se
-- prova que os mesmos filtros dão os mesmos números, que cada soma fecha com o total e que cada letra mostra só o que pode.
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
-- sessão da pessoa com o papel do banco (para ler também as funções internas)
create function tests.ator(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function tests.todas() returns text[] language sql immutable as $$ select array['overview', 'map', 'trend', 'categories', 'districts', 'compare', 'hours'] $$;
create function tests.rel(p_f jsonb default '{}', p_s text[] default tests.todas()) returns jsonb language sql as $$ select admin_relatorio_dados(p_f, p_s) $$;
create function tests.soma(p jsonb, p_caminho text[]) returns int language sql as $$ select coalesce(sum((x #>> p_caminho)::int), 0)::int from jsonb_array_elements(p) x $$;
create function tests.exp(p_f jsonb, p_pag int default 1, p_tam int default 1000, p_area text default 'relatorios', p_tipo text default 'ocorrencias') returns jsonb language plpgsql as $$
declare v_op uuid := gen_random_uuid();
begin
  perform admin_exportacao_registrar(v_op, p_area, p_tipo, 'xlsx', p_f, 'solicitada', null);
  return admin_exportar(v_op, p_area, p_tipo, p_pag, p_tam);
end; $$;

select tests.criar_usuario('a68_tudo', true, '2025-01-01') as u_tudo \gset
select tests.criar_usuario('a68_ler', true, '2025-01-01') as u_ler \gset
select tests.criar_usuario('a68_sem', true, '2025-01-01') as u_sem \gset
select tests.criar_usuario('a68_semlista', true, '2025-01-01') as u_semlista \gset
select tests.criar_usuario('a68_semmapa', true, '2025-01-01') as u_semmapa \gset
select tests.criar_usuario('a68_saiu', true, '2025-01-01') as u_saiu \gset
select tests.criar_usuario('a68_1', true, '2025-01-01') as c1 \gset
select tests.criar_usuario('a68_2', true, '2025-01-01') as c2 \gset
select tests.criar_usuario('a68_exc', true, '2025-01-01') as c_exc \gset
update perfis set excluido = true, apelido = null where id = :'c_exc';
select tests.membro(:'u_tudo', 'Tudo', '{"geral":"RX","mapa":"RX","lista":"RX","estatisticas":"RX","relatorios":"RX"}') as m_tudo \gset
select tests.membro(:'u_ler', 'Lê', '{"relatorios":"R"}') as m_ler \gset
select tests.membro(:'u_sem', 'Sem', '{"geral":"RX","mapa":"RX","lista":"RWX","moderacao":"RWX","penalidades":"RWX","comunidade":"RX","estatisticas":"RX","configuracoes":"RW"}') as m_sem \gset
select tests.membro(:'u_semlista', 'Sem lista', '{"relatorios":"RX","mapa":"R"}') as m_semlista \gset
select tests.membro(:'u_semmapa', 'Sem mapa', '{"relatorios":"RX","lista":"R"}') as m_semmapa \gset
select tests.membro(:'u_saiu', 'Saiu', '{"relatorios":"RX","lista":"R","mapa":"R"}') as m_saiu \gset
update app.admin_equipe set ativo = false where id = :'m_saiu';
select tests.ator(:'u_tudo');

-- ===== banco vazio =====
select tests.rel() as v \gset
select is(:'v'::jsonb->'total', '0'::jsonb, 'vazio: total zero');
select is(:'v'::jsonb->'atual', '{"recebidos":0,"taxa":null,"mediana_dias":null,"media_dias":null,"abertos":0,"validacao":0,"resolvidos":0,"expirados":0}'::jsonb, 'vazio: taxa e tempos nulos, não zero');
select is((:'v'::jsonb->'anterior', :'v'::jsonb->'comparavel', :'v'::jsonb->'motivo_sem_comparacao')::text, '(null,false,"""antes_do_inicio""")', 'vazio: anterior nulo, com o motivo');
select is((:'v'::jsonb->'por_bairro', :'v'::jsonb->'por_categoria', :'v'::jsonb->'mapa', :'v'::jsonb->'inicio_dados')::text, '([],[],"{""pontos"": [], ""bairros"": [], ""com_pontos"": true}",null)', 'vazio: grupos, mapa e início');
select is((jsonb_array_length(:'v'::jsonb->'tendencia'), jsonb_array_length(:'v'::jsonb->'horarios'))::text, '(30,56)', 'vazio: a série e a grade vêm inteiras');

-- ===== a massa: a mesma receita do teste 66, com ocorrência sem bairro, recusada, expirada e autor excluído =====
insert into problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em, resolvido_em, analise_recusada_em)
select (enum_range(null::categoria))[1 + i % 9], app.ponto_de(tests.lat(i % 50), tests.lng()), case when i % 11 <> 0 then 1 + i % 37 end,
       (array['aberto','pendente','resolvido','expirado']::status_problema[])[1 + i % 4],
       q.c, case when i % 4 in (0, 2) or i % 20 = 3 then q.c end, case when i % 4 = 2 then q.c + interval '1 hour' * (i % 97) end, case when i % 20 = 1 then q.c end
  from generate_series(1, 1230) i, lateral (select timestamptz '2026-12-22 12:00-03' - interval '1 hour' * (i % 1300) as c) q;
insert into ciclos (problema_id, numero, inicio, fim, limiar_resolucao)
select id, 1, criado_em, coalesce(resolvido_em, case when status = 'expirado' and publicado_em is not null then criado_em end), case when status = 'resolvido' then 3 end from problemas;
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em, descricao)
select pr.id, 1, (array[:'c1', :'c2', :'c_exc']::uuid[])[1 + pr.protocolo % 3], pr.categoria, pr.ponto, pr.criado_em, 'Rua Secreta 68' from problemas pr;
analyze problemas; analyze ciclos; analyze relatos;

-- f: os filtros do relatório; g: os mesmos nas outras telas, que só têm um bairro e uma categoria
create temp table fs (nome text, f jsonb, g jsonb);
insert into fs values
  ('todo o período', '{"de":"2026-10-25"}', '{"de":"2026-10-25"}'), ('padrão', '{}', '{}'), ('listas vazias', '{"bairros":[],"categorias":[],"situacao":""}', '{}'),
  ('com anterior', '{"de":"2026-12-01"}', '{"de":"2026-12-01"}'), ('um dia', '{"de":"2026-12-10","ate":"2026-12-10"}', '{"de":"2026-12-10","ate":"2026-12-10"}'),
  ('bairro', '{"de":"2026-11-25","bairros":[3]}', '{"de":"2026-11-25","bairro":3}'), ('categoria', '{"de":"2026-11-25","categorias":["arvore"]}', '{"de":"2026-11-25","categoria":"arvore"}'),
  ('situação', '{"de":"2026-11-25","situacao":"resolvido"}', '{"de":"2026-11-25","situacao":"resolvido"}'),
  ('tudo junto', '{"de":"2026-11-25","ate":"2026-12-15","bairros":[5],"categorias":["iluminacao"],"situacao":"aberto"}', '{"de":"2026-11-25","ate":"2026-12-15","bairro":5,"categoria":"iluminacao","situacao":"aberto"}'),
  ('vazio', '{"de":"2026-10-25","ate":"2026-10-26"}', '{"de":"2026-10-25","ate":"2026-10-26"}');
create temp table lado as select fs.nome, fs.f, fs.g, tests.rel(fs.f) as r, admin_painel_geral(fs.g) as v from fs;
alter table lado add column e jsonb;
update lado set e = admin_estatisticas(g, null, (r->>'passo')::int) where r->>'passo' in ('1', '7');
select is((select count(*)::int from lado where e is null), 0, 'a comparação cobre todos os filtros');

-- iguais às Estatísticas
select is(r->'atual', (e->'atual') - 'participantes', 'Estatísticas, atual: ' || nome) from lado;
select is(r->'anterior', case when e->'anterior' = 'null' then 'null'::jsonb else (e->'anterior') - 'participantes' end, 'Estatísticas, anterior: ' || nome) from lado;
select is((r->'referencia', r->'comparavel', r->'motivo_sem_comparacao', r->'variacao', r->'motivos')::text,
          (e->'referencia', e->'comparavel', e->'motivo_sem_comparacao', (e->'variacao') - 'participantes', (e->'motivos') - 'participantes')::text, 'Estatísticas, comparação: ' || nome) from lado;
select is(r->'por_bairro', (select coalesce(jsonb_agg(jsonb_build_object('bairro_id', x->'bairro_id', 'nome', x->'nome', 'atual', (x->'atual') - 'participantes') order by o), '[]')
                              from jsonb_array_elements(e->'por_bairro') with ordinality t(x, o) where x->'atual'->'recebidos' <> '0'), 'Estatísticas, bairros na mesma ordem: ' || nome) from lado;
select is(r->'por_categoria', (select coalesce(jsonb_agg(jsonb_build_object('categoria', x->'categoria', 'atual', (x->'atual') - 'participantes') order by o), '[]')
                                 from jsonb_array_elements(e->'por_categoria') with ordinality t(x, o) where x->'atual'->'recebidos' <> '0'), 'Estatísticas, categorias na mesma ordem: ' || nome) from lado;
select is(r->'tendencia', (select jsonb_agg(jsonb_build_object('de', x->'de', 'ate', x->'ate', 'parcial', x->'parcial', 'atual', (x->'atual') - 'participantes') order by o)
                             from jsonb_array_elements(e->'serie') with ordinality t(x, o)), 'Estatísticas, série: ' || nome) from lado;
select is(r->'horarios', (select jsonb_agg(jsonb_build_object('dia', x->'dia', 'faixa', x->'faixa', 'atual', x->'atual') order by o)
                            from jsonb_array_elements(admin_estatisticas_horarios(g, null)->'celulas') with ordinality t(x, o)), 'Estatísticas, horários: ' || nome) from lado;
-- iguais à Visão geral e ao Mapa
select is((r->'atual'->'recebidos', r->'atual'->'abertos', r->'atual'->'validacao', r->'atual'->'resolvidos', r->'atual'->'expirados', r->'atual'->'media_dias', r->'atual'->'mediana_dias')::text,
          (v->'atual'->'recebidos', v->'atual'->'abertos', v->'atual'->'validacao', v->'atual'->'resolvidos', v->'atual'->'expirados', v->'atual'->'tempo_medio', v->'atual'->'tempo_mediano')::text, 'Visão geral, atual: ' || nome) from lado;
select is((r->'referencia'->'de', r->'comparavel', r->'motivo_sem_comparacao')::text, (coalesce(v->'periodo_anterior'->'de', 'null'), v->'comparavel', v->'motivo_sem_comparacao')::text, 'Visão geral, comparação: ' || nome) from lado;
select is((r->'total')::int, (admin_mapa_pontos(g)->>'total')::int, 'Mapa, total: ' || nome) from lado;
select is((select coalesce(jsonb_agg(p order by p::text), '[]') from jsonb_array_elements(r->'mapa'->'pontos') p),
          (select coalesce(jsonb_agg(jsonb_build_array(p->'lng', p->'lat') order by jsonb_build_array(p->'lng', p->'lat')::text), '[]') from jsonb_array_elements(admin_mapa_pontos(g)->'pontos') p), 'Mapa, os mesmos pontos: ' || nome) from lado;

-- as somas fecham com o total
select is(tests.soma(r->'por_bairro', '{atual,recebidos}'), (r->>'total')::int, 'soma por bairro = total: ' || nome) from lado;
select is(tests.soma(r->'por_categoria', '{atual,recebidos}'), (r->>'total')::int, 'soma por categoria = total: ' || nome) from lado;
select is(tests.soma(r->'tendencia', '{atual,recebidos}'), (r->>'total')::int, 'soma da tendência = total: ' || nome) from lado;
select is(tests.soma(r->'horarios', '{atual}'), (r->>'total')::int, 'soma dos horários = total: ' || nome) from lado;
select is(tests.soma(r->'mapa'->'bairros', '{recebidos}'), (r->>'total')::int, 'soma dos bairros do mapa = total: ' || nome) from lado;
select is(jsonb_array_length(r->'mapa'->'pontos'), (r->>'total')::int, 'um ponto por ocorrência: ' || nome) from lado;
select is((r->'atual'->>'abertos')::int + (r->'atual'->>'validacao')::int + (r->'atual'->>'resolvidos')::int + (r->'atual'->>'expirados')::int, (r->>'total')::int, 'as quatro situações = total: ' || nome) from lado;
select is((tests.soma(r->'por_bairro', array['atual', k]), tests.soma(r->'por_categoria', array['atual', k]), tests.soma(r->'tendencia', array['atual', k])),
          ((r->'atual'->>k)::int, (r->'atual'->>k)::int, (r->'atual'->>k)::int), format('cada situação também soma (%s): %s', k, nome)) from lado cross join unnest(array['abertos', 'validacao', 'resolvidos', 'expirados']) k;
select ok((r->>'total')::int > 0, 'não passa por estar vazio: ' || nome) from lado where nome <> 'vazio';
select is((select count(*)::int from lado, jsonb_array_elements(r->'por_bairro') x where nome = 'todo o período' and x->'bairro_id' = 'null' and x->'nome' = 'null' and (x->'atual'->>'recebidos')::int > 0), 1, 'sem bairro: uma linha própria');
select is(r->'por_bairro', (select jsonb_agg(jsonb_build_object('bairro_id', b->'bairro_id', 'nome', b->'nome', 'atual', x->'atual') order by o)
   from jsonb_array_elements(r->'mapa'->'bairros') with ordinality t(b, o) join jsonb_array_elements(r->'por_bairro') x on x->'bairro_id' = b->'bairro_id' and x->'atual'->'recebidos' = b->'recebidos' and x->'atual'->'taxa' = b->'taxa'), 'mapa: os bairros, o volume e a taxa da tabela') from lado where nome = 'com anterior';
select ok((select count(*) from problemas pr where app.situacao_painel(pr) = 'recusado') > 0 and (select r->>'total' from lado where nome = 'todo o período')::int = (select count(*) from problemas pr where app.situacao_painel(pr) <> 'recusado'), 'recusadas fora');
select is((select r->'atual'->'taxa' from lado where nome = 'situação'), 'null'::jsonb, 'com filtro de situação não há taxa');

-- o dia da semana e a faixa, fixos: 21/12/2026 é uma segunda-feira
savepoint semana;
delete from problemas;
insert into problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em)
select 'buraco', app.ponto_de(tests.lat(1), tests.lng()), 3, 'aberto', c, c from unnest(array['2026-12-21 00:10-03', '2026-12-21 02:59-03', '2026-12-20 23:30-03']::timestamptz[]) c;
select is((select jsonb_agg(h order by h->'dia') from jsonb_array_elements(tests.rel('{}', '{hours}')->'horarios') h where h->'atual' <> '0'),
  '[{"dia":0,"faixa":0,"atual":2},{"dia":6,"faixa":7,"atual":1}]'::jsonb, 'horários: 0 é segunda e 6 é domingo; a faixa 0 vai de 0h a 3h, na hora de Jundiaí');
rollback to savepoint semana;

-- ===== vários bairros e várias categorias =====
create function tests.total(p_g jsonb) returns int language sql as $$ select (admin_painel_geral('{"de":"2026-11-25"}'::jsonb || p_g)->'atual'->>'recebidos')::int $$;
select is((tests.rel('{"de":"2026-11-25","bairros":[3,5]}')->>'total')::int, tests.total('{"bairro":3}') + tests.total('{"bairro":5}'), 'dois bairros: a soma de cada um na Visão geral');
select is((tests.rel('{"de":"2026-11-25","categorias":["arvore","buraco"]}')->>'total')::int, tests.total('{"categoria":"arvore"}') + tests.total('{"categoria":"buraco"}'), 'duas categorias: a soma de cada uma na Visão geral');
select is((tests.rel('{"de":"2026-11-25","bairros":[3,5],"categorias":["arvore","buraco","iluminacao"]}')->>'total')::int,
  (select sum(tests.total(jsonb_build_object('bairro', b, 'categoria', c)))::int from unnest(array[3, 5]) b, unnest(array['arvore', 'buraco', 'iluminacao']) c), 'bairros e categorias juntos: só o cruzamento');
select is((select jsonb_agg(x->'bairro_id' order by x->'bairro_id') from jsonb_array_elements(tests.rel('{"de":"2026-11-25","bairros":[5,3]}')->'por_bairro') x), '[3,5]'::jsonb, 'dois bairros: só os escolhidos, sem a linha sem bairro');
select is((tests.rel('{"de":"2026-12-01","bairros":[3,5]}')->'anterior'->>'recebidos')::int, (select sum((admin_painel_geral(jsonb_build_object('de', '2026-12-01', 'bairro', b))->'anterior'->>'recebidos')::int)::int from unnest(array[3, 5]) b), 'dois bairros: o anterior segue o filtro');
select is((select jsonb_build_object('bairros', b, 'categorias', c)), '{"bairros":[3,5],"categorias":["buraco","arvore"]}'::jsonb, 'filtros: sem repetição, em ordem (a do catálogo)')
  from (select f->'bairros' as b, f->'categorias' as c from (select tests.rel('{"bairros":[5,3,5],"categorias":["arvore","buraco","arvore"]}')->'filtros' as f) x) y;
select is(tests.rel()->'filtros', '{"de":"2026-11-23","ate":"2026-12-22","bairros":null,"categorias":null,"situacao":null}'::jsonb, 'filtros: os últimos 30 dias, tudo');
select is((select count(*)::int from app.admin_recorte(app.admin_filtros('{"de":"2026-11-25","bairro":3,"bairros":[5]}'))), tests.total('{"bairro":3}'), 'as outras telas não ganham o filtro novo');
create function tests.tela(p_n text, p_f jsonb) returns jsonb language plpgsql as $$ declare v jsonb; begin execute format('select to_jsonb(%s)', replace(p_n, '$1', quote_literal(p_f) || '::jsonb')) into v; return v; end; $$;
select is(tests.tela(n, '{"de":"2026-11-25","bairros":[5],"categorias":["arvore"]}'), tests.tela(n, '{"de":"2026-11-25"}'), 'as outras telas ignoram as listas: ' || n) from unnest(array['admin_painel_geral($1)', 'admin_painel_serie($1, 7)', 'admin_mapa_pontos($1)',
  $q$admin_mapa_bairros($1, 'geral')$q$, 'admin_matriz_bairro_categoria($1)', $q$admin_ocorrencias_listar($1, 'registro', -1, 1, 10)$q$, 'admin_estatisticas($1, null, 7)', 'admin_estatisticas_horarios($1, null)']) n;

-- ===== intervalos: 1 dia até 45, 7 até 180, 14 depois =====
select is(tests.rel(jsonb_build_object('de', date '2026-12-22' - (d - 1)), '{trend}')->'passo', to_jsonb(p), format('%s dias: de %s em %s', d, p, p)) from (values (1, 1), (45, 1), (46, 7), (180, 7), (181, 14), (365, 14)) v(d, p);
select tests.rel('{"de":"2025-12-23"}', '{trend}') as v \gset
select is((jsonb_array_length(:'v'::jsonb->'tendencia'), :'v'::jsonb->'tendencia'->0->'de', :'v'::jsonb->'tendencia'->0->'ate', :'v'::jsonb->'tendencia'->0->'parcial', :'v'::jsonb->'tendencia'->26->'ate')::text,
  '(27,"""2025-12-23""","""2025-12-23""",true,"""2026-12-22""")', '365 dias: 26 caixas de 14 e a mais antiga, de um dia, marcada parcial');
select is(tests.soma(:'v'::jsonb->'tendencia', '{atual,recebidos}'), (:'v'::jsonb->>'total')::int, 'caixas de 14: a soma é o total');
select is((select sum((x->'recebidos')::int)::int from jsonb_array_elements(admin_painel_serie('{"de":"2025-12-23"}', 7)) with ordinality t(x, o) where o >= 52), (:'v'::jsonb->'tendencia'->26->'atual'->>'recebidos')::int, 'caixas de 14: a última é a soma das duas últimas de 7 da Visão geral');

-- ===== o período anterior =====
select is((r->'referencia', r->'anterior', r->'motivos')::text, '("{""de"": null, ""ate"": null, ""modo"": ""auto"", ""motivo"": ""antes_do_inicio"", ""valida"": false}",null,{})', 'anterior que não vale: nulo, com o motivo') from lado where nome = 'todo o período';
select is((select count(*)::int from lado, jsonb_each(r->'variacao') x where nome = 'todo o período' and x.value <> 'null'), 0, 'anterior que não vale: nenhuma variação, nem 0%');
select ok(r->'anterior'->'recebidos' <> 'null' and r->'comparavel' = 'true' and r->'referencia'->>'de' = '2026-11-09' and r->'referencia'->>'ate' = '2026-11-30', 'anterior que vale: a mesma duração, logo antes') from lado where nome = 'com anterior';
select is((x->'anterior'->'recebidos', x->'comparavel', x->'motivo_sem_comparacao', x->'variacao'->'recebidos', x->'motivos'->'recebidos')::text, '(0,false,"""base_zero""",null,"""base_zero""")', 'anterior sem nenhuma ocorrência: base zero, sem percentual')
  from (select tests.rel('{"de":"2026-12-10","ate":"2026-12-10","bairros":[3,4]}', '{compare}') as x) t;

-- ===== as seções =====
select is((select array_agg(k order by k collate "C") from jsonb_object_keys(tests.rel('{}', '{}')) k), array['atual', 'filtros', 'gerado_em', 'inicio_dados', 'secoes', 'total'], 'nenhuma seção: só o que todo relatório diz');
select is((select array_agg(k order by k collate "C") from jsonb_object_keys(tests.rel('{}', array[s]) - array['atual', 'filtros', 'gerado_em', 'inicio_dados', 'secoes', 'total']) k), ch, 'seção ' || s)
  from (values ('overview', null::text[]), ('map', array['mapa']), ('trend', array['passo', 'tendencia']), ('categories', array['por_categoria']), ('districts', array['por_bairro']),
               ('compare', array['anterior', 'comparavel', 'motivo_sem_comparacao', 'motivos', 'referencia', 'variacao']), ('hours', array['horarios'])) v(s, ch);
select is(tests.rel('{}', array[s]) - 'secoes', (select jsonb_object_agg(k, tests.rel()->k) from jsonb_object_keys(tests.rel('{}', array[s]) - 'secoes') k), 'a seção sozinha diz o mesmo que junto das outras: ' || s) from unnest(tests.todas()) s;
select is(tests.rel('{}', '{hours,overview,hours}')->'secoes', '["overview","hours"]'::jsonb, 'seções: sem repetição, na ordem do relatório');
select is((tests.rel()->>'gerado_em')::timestamptz, '2026-12-22 15:30-03'::timestamptz, 'gerado em: a hora do servidor');
select throws_ok(format('select admin_relatorio_dados(%L, %L)', f, s), 'P0001', erro, 'recusa: ' || f || ' ' || coalesce(s, 'nulo')) from (values
  ('{}', null, 'parametros_invalidos'), ('{}', '{outra}', 'parametros_invalidos'), ('{}', '{map,NULL}', 'parametros_invalidos'), ('[]', '{map}', 'parametros_invalidos'), ('"x"', '{map}', 'parametros_invalidos'),
  ('{"bairros":3}', '{map}', 'parametros_invalidos'), ('{"bairros":["3"]}', '{map}', 'parametros_invalidos'), ('{"bairros":[3.5]}', '{map}', 'parametros_invalidos'), ('{"bairros":[999999]}', '{map}', 'parametros_invalidos'), ('{"bairros":[null]}', '{map}', 'parametros_invalidos'),
  ('{"bairros":[99999999999]}', '{map}', 'parametros_invalidos'), ('{"bairros":[[3]]}', '{map}', 'parametros_invalidos'),
  ('{"categorias":"arvore"}', '{map}', 'parametros_invalidos'), ('{"categorias":["x"]}', '{map}', 'parametros_invalidos'), ('{"categorias":[1]}', '{map}', 'parametros_invalidos'), ('{"categorias":[null]}', '{map}', 'parametros_invalidos'),
  -- os nomes das outras telas: aceitar em silêncio daria um relatório da cidade inteira
  ('{"bairro":3}', '{map}', 'parametros_invalidos'), ('{"categoria":"arvore"}', '{map}', 'parametros_invalidos'),
  ('{"situacao":"recusado"}', '{map}', 'parametros_invalidos'), ('{"de":"2025-12-22"}', '{map}', 'periodo_invalido'), ('{"ate":"2026-12-23"}', '{map}', 'periodo_invalido'), ('{"de":"2026-12-10","ate":"2026-12-09"}', '{map}', 'periodo_invalido'), ('{"de":"2026-02-30"}', '{map}', 'periodo_invalido')) v(f, s, erro);

-- ===== a lista de ocorrências do arquivo =====
create function tests.cols(p jsonb) returns text[] language sql as $$ select array_agg(x->>'chave' order by o) from jsonb_array_elements(p->'colunas') with ordinality t(x, o) $$;
select tests.exp('{"de":"2026-10-25"}', 1, 500) as x \gset
select is((select jsonb_agg(c->'rotulo') from jsonb_array_elements(:'x'::jsonb->'colunas') c), '["Protocolo","Data","Horário","Bairro","Categoria","Situação","Dias até conserto","Latitude","Longitude"]'::jsonb, 'ocorrências: as colunas do kit');
select is((select array_agg(k order by k) from jsonb_object_keys(:'x'::jsonb->'linhas'->0) k), (select array_agg(k order by k) from unnest(tests.cols(:'x')) k), 'ocorrências: as linhas só têm as colunas anunciadas');
create temp table ocs as select f.nome, f.f, l from fs f, lateral generate_series(1, 4) p, lateral jsonb_array_elements(tests.exp(f.f, p, 400)->'linhas') l;
select is((select count(distinct l->>'protocolo')::int from ocs where ocs.nome = lado.nome), (r->>'total')::int, 'ocorrências: em páginas, tantas linhas quanto o total: ' || nome) from lado;
select is((select coalesce(jsonb_object_agg(coalesce(b, '-'), n), '{}') from (select l->>'bairro' as b, count(*) as n from ocs where ocs.nome = lado.nome group by 1) t),
          (select coalesce(jsonb_object_agg(coalesce(x->>'nome', '-'), x->'atual'->'recebidos'), '{}') from jsonb_array_elements(r->'por_bairro') x), 'ocorrências: por bairro, os números do relatório: ' || nome) from lado;
select is((select coalesce(jsonb_object_agg(s, n), '{}') from (select l->>'situacao' as s, count(*) as n from ocs where ocs.nome = lado.nome group by 1) t),
          (select coalesce(jsonb_object_agg(k, r->'atual'->v) filter (where r->'atual'->v <> '0'), '{}') from (values ('aberto', 'abertos'), ('validacao', 'validacao'), ('resolvido', 'resolvidos'), ('expirado', 'expirados')) s(k, v)), 'ocorrências: por situação, os números do relatório: ' || nome) from lado;
select is((select jsonb_agg(jsonb_build_array(l->'protocolo', l->'categoria', l->'bairro', l->'situacao', l->'dias_conserto', l->'latitude', l->'longitude') order by l->>'protocolo') from ocs where nome = 'com anterior'),
          (select jsonb_agg(jsonb_build_array(l->'protocolo', l->'categoria', l->'bairro', l->'situacao', l->'dias_conserto', l->'latitude', l->'longitude') order by l->>'protocolo') from jsonb_array_elements(tests.exp('{"de":"2026-12-01"}', 1, 1000, 'geral', 'all')->'linhas') l), 'ocorrências: os mesmos valores do detalhe da Visão geral');
select is((select array_agg(l->>'protocolo' order by o) from jsonb_array_elements(:'x'::jsonb->'linhas') with ordinality t(l, o)), (select array_agg(l->>'protocolo' order by l->>'protocolo') from jsonb_array_elements(:'x'::jsonb->'linhas') l), 'ocorrências: por protocolo');
select is(tests.exp('{}', 9)->'linhas', '[]'::jsonb, 'ocorrências: além do fim, vazia');
select is((x->'paginas', jsonb_array_length(x->'linhas'))::text, format('(1,%s)', x->>'total'), 'ocorrências: até 10.000 linhas numa página') from (select tests.exp('{"de":"2026-10-25"}', 1, 10000) as x) t where (x->>'total')::int > 1000;
select throws_ok($$ select tests.exp('{}', 1, 10001) $$, 'P0001', 'parametros_invalidos', 'ocorrências: 10.001 não');
select throws_ok(format('select tests.exp(%L, 1, 1001, %L, %L)', '{}', a, t), 'P0001', 'parametros_invalidos', format('%s, %s: continua em 1.000', a, t)) from (values ('geral', 'all'), ('lista', 'all'), ('estatisticas', 'all')) v(a, t);
-- o dia e a hora são os de Jundiaí
savepoint horas;
insert into problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em) values ('buraco', app.ponto_de(tests.lat(1), tests.lng()), null, 'aberto', '2026-12-20 23:59:59-03', '2026-12-20 23:59:59-03');
select is((select array_agg((l->'data', l->'horario', l->'bairro', l->'dias_conserto')::text) from jsonb_array_elements(tests.exp('{"de":"2026-12-20","ate":"2026-12-20","categorias":["buraco"]}')->'linhas') l
             where l->>'protocolo' = (select app.protocolo_texto(max(protocolo)) from problemas)), array['("""2026-12-20""","""23:59""",null,null)'], 'ocorrências: 23h59 em Jundiaí já é outro dia em UTC');
rollback to savepoint horas;
savepoint impressao;
select tests.exp('{}')->>'impressao' as antes \gset
select is(tests.exp('{}', 2, 10)->>'impressao', :'antes', 'impressão: igual em toda página');
update problemas set status = 'resolvido', resolvido_em = '2026-12-22 15:00-03' where id = (select id from problemas where status = 'aberto' and bairro_id is not null order by criado_em desc limit 1);
select isnt(tests.exp('{}')->>'impressao', :'antes', 'impressão: outra quando uma ocorrência muda');
rollback to savepoint impressao;

-- ===== auditoria e operação =====
select gen_random_uuid() as op \gset
select admin_exportacao_registrar(:'op', 'relatorios', 'ocorrencias', 'xlsx', '{"bairros":[5,3]}', 'solicitada', null);
select admin_exportacao_registrar(:'op', 'relatorios', 'ocorrencias', 'xlsx', '{"bairros":[5,3]}', 'solicitada', null);
select is((select jsonb_agg(contexto->'filtros') from app.admin_auditoria where operacao_id = :'op'), '[{"de":"2026-11-23","ate":"2026-12-22","bairros":[3,5],"categorias":null,"situacao":null}]'::jsonb, 'auditoria: uma linha, com os filtros usados');
select throws_ok(format('select admin_exportacao_registrar(%L, %L, %L, %L, %L, %L, null)', :'op', 'relatorios', 'ocorrencias', 'xlsx', '{"bairros":[3]}', 'solicitada'), 'P0001', 'operacao_reutilizada', 'operação: outro filtro não reaproveita');
select throws_ok(format('select admin_exportacao_registrar(%L, %L, %L, %L, %L, %L, null)', :'op', 'relatorios', 'relatorio', 'xlsx', '{"bairros":[5,3]}', 'solicitada'), 'P0001', 'operacao_reutilizada', 'operação: outro tipo não reaproveita');
select admin_exportar(:'op', 'relatorios', 'ocorrencias', 1, 1000) as dia1 \gset
select tests.em('2026-12-23 00:01-03');
select is(admin_exportar(:'op', 'relatorios', 'ocorrencias', 1, 1000), :'dia1'::jsonb, 'meia-noite: a exportação aberta continua igual');
select tests.em('2026-12-22 15:30-03');
select admin_exportacao_registrar(:'op', 'relatorios', 'ocorrencias', 'xlsx', '{}', 'concluida', 10) from generate_series(1, 2);
select is((select array_agg(fase order by id) from app.admin_auditoria where operacao_id = :'op'), array['solicitada', 'concluida'], 'operação: repetir a fase não duplica');
select throws_ok(format('select admin_exportar(%L, %L, %L, 1, 10)', :'op', 'relatorios', 'ocorrencias'), 'P0001', 'exportacao_nao_registrada', 'operação: concluída não se lê de novo');
select gen_random_uuid() as op2 \gset
select admin_exportacao_registrar(:'op2', 'relatorios', 'relatorio', 'pdf', '{}', 'solicitada', null), admin_exportacao_registrar(:'op2', 'relatorios', 'relatorio', 'pdf', '{}', 'falhou', null);
select is((select array_agg(fase || ' ' || (contexto->>'alvo') order by id) from app.admin_auditoria where operacao_id = :'op2'), array['solicitada relatorios · relatorio · PDF', 'falhou relatorios · relatorio · PDF'], 'o PDF deixa rastro próprio');
select throws_ok($$ select tests.exp('{}', 1, 10, 'relatorios', 'relatorio') $$, 'P0001', 'tipo_invalido', 'o PDF não tem linhas a ler: os números são os de admin_relatorio_dados');
select throws_ok(format('select tests.exp(%L, 1, 10, %L, %L)', '{}', a, t), 'P0001', 'tipo_invalido', format('%s não tem %s', a, t)) from (values ('relatorios', 'all'), ('relatorios', 'b'), ('geral', 'ocorrencias'), ('estatisticas', 'relatorio')) v(a, t);
select throws_ok($$ select tests.exp('{"bairro":3}') $$, 'P0001', 'parametros_invalidos', 'exportação: os mesmos filtros do relatório');
select is((select count(*)::int from app.admin_auditoria where area = 'relatorios' and acao = 'consulta'), 0, 'a prévia não enche a auditoria');

-- ===== privacidade =====
create function tests.limpo(p text) returns boolean language sql security definer as $$
  select strpos(p, '@') = 0 and strpos(p, 'Secreta') = 0 and strpos(p, 'participantes') = 0 and strpos(p, 'relato') = 0
     and not exists (select 1 from public.perfis pf where strpos(p, pf.id::text) > 0 or strpos(p, pf.apelido::text) > 0) and not exists (select 1 from public.problemas pr where strpos(p, pr.id::text) > 0)
$$;
select ok(tests.limpo(r::text), 'nenhuma pessoa, conta, rua ou e-mail: ' || nome) from lado where nome in ('todo o período', 'com anterior');
select ok(tests.limpo(:'x') and tests.limpo(:'dia1'), 'ocorrências: nenhuma pessoa, conta, rua ou e-mail');
select ok(not tests.limpo('a68_1'), 'a conferência acusa um apelido');

-- ===== portão =====
create table tests.rpc (cmd text);
insert into tests.rpc values ($$ select admin_relatorio_dados('{}', '{overview,map,compare}') $$);
create table tests.rpc_x (cmd text);
insert into tests.rpc_x select format('select admin_exportacao_registrar(gen_random_uuid(), %L, %L, %L, %L, %L, null)', 'relatorios', t, 'xlsx', '{}', 'solicitada') from unnest(array['relatorio', 'ocorrencias']) t;
insert into tests.rpc_x values ($$ select admin_exportar(gen_random_uuid(), 'relatorios', 'ocorrencias', 1, 10) $$), ($$ select admin_exportar(gen_random_uuid(), 'relatorios', 'relatorio', 1, 10) $$);
grant select on tests.rpc, tests.rpc_x to anon, authenticated;
select tests.como(:'u_ler');
select lives_ok(cmd, 'portão: só relatorios R ' || cmd) from tests.rpc;
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: ler não é exportar ' || cmd) from tests.rpc_x;
select is((x->'mapa'->'com_pontos', x->'mapa'->'pontos', jsonb_array_length(x->'mapa'->'bairros') > 0)::text, '(false,null,t)', 'sem mapa R: os bairros vêm, os pontos não') from (select tests.rel('{"de":"2026-10-25"}') as x) t;
select ok(tests.rel('{"de":"2026-10-25"}')::text !~ '-(46|23)\.\d', 'sem mapa R: nenhuma coordenada na resposta inteira');
select throws_ok(cmd, '42501', null, 'portão: função interna fechada ' || cmd) from (values ($$ select app.relatorio_filtros('{}') $$), ($$ select app.relatorio_exportar('{}', 1, 1) $$), ($$ select app.exportar_da_area('relatorios', 'ocorrencias', '{}', 1, 1) $$)) v(cmd);
select tests.como(:'u_semlista');
select lives_ok(format('select admin_exportacao_registrar(gen_random_uuid(), %L, %L, %L, %L, %L, null)', 'relatorios', 'relatorio', f, '{}', 'solicitada'), 'portão: sem lista R sai o ' || f || ' só com totais') from unnest(array['pdf', 'xlsx']) f;
select throws_ok($$ select tests.exp('{}') $$, 'P0001', 'sem_permissao', 'portão: ocorrências detalhadas exigem lista R');
select tests.como(:'u_semmapa');
select is(tests.cols(tests.exp('{}')), array['protocolo', 'data', 'horario', 'bairro', 'categoria', 'situacao', 'dias_conserto'], 'sem mapa R: as ocorrências saem sem latitude e longitude');
select ok(tests.exp('{}')->'linhas'->0 ? 'protocolo' and tests.exp('{}')::text !~ 'latitude|longitude|-(46|23)\.\d', 'sem mapa R: nenhuma coordenada nas linhas');
select tests.como(:'u_sem');
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: tudo menos Relatórios ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
select tests.como(:'c1');
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: cidadão ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
select tests.como(:'u_saiu');
select throws_ok(cmd, 'P0001', 'membro_inativo', 'portão: desativado ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
select tests.como_aal1(:'u_tudo');
select throws_ok(cmd, 'P0001', 'mfa_necessario', 'portão: aal1 ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
select tests.como_anon();
select throws_ok(cmd, '42501', null, 'portão: visitante ' || cmd) from (select * from tests.rpc union all select * from tests.rpc_x) r;
-- a permissão que sai com a exportação aberta vale na página seguinte
select gen_random_uuid() as op_x \gset
select tests.como(:'u_tudo');
select admin_exportacao_registrar(:'op_x', 'relatorios', 'ocorrencias', 'xlsx', '{}', 'solicitada', null);
select ok(admin_exportar(:'op_x', 'relatorios', 'ocorrencias', 1, 10)->'linhas'->0 ? 'latitude', 'portão: com mapa R, com coordenada');
select tests.como_admin_db();
update app.admin_permissoes set ler = false, exportar = false where membro_id = :'m_tudo' and area = 'mapa';
select tests.como(:'u_tudo');
select ok(not admin_exportar(:'op_x', 'relatorios', 'ocorrencias', 2, 10)->'linhas'->0 ? 'latitude', 'portão: sem mapa R, a página seguinte já vem sem coordenada');
select tests.como_admin_db();
update app.admin_permissoes set ler = false, exportar = false where membro_id = :'m_tudo' and area = 'lista';
select tests.como(:'u_tudo');
select throws_ok(format('select admin_exportar(%L, %L, %L, 1, 10)', :'op_x', 'relatorios', 'ocorrencias'), 'P0001', 'sem_permissao', 'portão: sem lista R, a exportação aberta para');
select tests.como_admin_db();
select ok((select prosecdef and provolatile = 's' and proconfig @> array['search_path=public, app, extensions, pg_temp'] from pg_proc where oid = 'public.admin_relatorio_dados(jsonb, text[])'::regprocedure), 'security definer, só leitura, com search_path fixo');

select * from finish();
rollback;
