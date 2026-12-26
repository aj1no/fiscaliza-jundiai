begin;
\ir _helpers.psql
select plan(67);

-- Exportação da lista de ocorrências, nomes dos bairros para o filtro dela e "em análise" na ficha (lote 04).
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
create function tests.ator(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
select tests.criar_usuario('a64_tudo', true, '2026-01-01') as u_tudo \gset
select tests.criar_usuario('a64_x', true, '2026-01-01') as u_x \gset
select tests.criar_usuario('a64_r', true, '2026-01-01') as u_r \gset
select tests.criar_usuario('a64_geral', true, '2026-01-01') as u_geral \gset
select tests.criar_usuario('a64_cid', true, '2026-01-01') as u_cid \gset
select tests.membro(:'u_tudo', 'Tudo', '{"lista":"RWX","geral":"RX","mapa":"RX"}') as m_tudo \gset
select tests.membro(:'u_x', 'Só lista', '{"lista":"RX"}') as m_x \gset
select tests.membro(:'u_r', 'Consulta', '{"lista":"R"}') as m_r \gset
select tests.membro(:'u_geral', 'Geral', '{"geral":"RX","lista":"R"}') as m_geral \gset

-- 240 ocorrências em 60 dias: abertas, pendentes (parte em análise), resolvidas, expiradas e recusadas
insert into problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em, resolvido_em, analise_recusada_em, em_analise, analise_motivo)
select (enum_range(null::categoria))[1 + i % 9], app.ponto_de(tests.lat(i % 50), tests.lng()), case when i % 11 <> 0 then 1 + i % 7 end,
       (array['aberto','pendente','resolvido','expirado','pendente']::status_problema[])[1 + i % 5], q.c,
       case when i % 5 in (0, 2) then q.c end, case when i % 5 = 2 then q.c + interval '30 hours' end,
       case when i % 5 = 4 and i % 2 = 0 then q.c end, i % 5 = 1 and i % 3 = 0, case when i % 5 = 1 and i % 3 = 0 then 'publicacao' end
  from generate_series(1, 240) i, lateral (select timestamptz '2026-12-22 12:00-03' - interval '6 hours' * i as c) q;
insert into ciclos (problema_id, numero, inicio, fim, limiar_resolucao)
select id, 1, criado_em, coalesce(resolvido_em, case when status = 'expirado' then criado_em end), case when status = 'resolvido' then 3 end from problemas;
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, foto_path, criado_em)
select id, 1, :'u_cid', categoria, ponto, case when protocolo % 4 = 0 then 'Perto da Praça' else 'Sem referência' end,
       case when protocolo % 3 = 0 then 'a64-' || protocolo || '.jpg' end, criado_em from problemas;
insert into vistos (problema_id, usuario_id, dia, criado_em)
select id, :'u_geral', '2026-12-21', '2026-12-21 10:00-03' from problemas where protocolo % 6 = 0;
insert into app.admin_acompanhamentos (membro_id, problema_id) select :'m_tudo', id from problemas where protocolo % 10 = 0;
insert into app.admin_notas (problema_id, autor, texto) select id, :'m_tudo', 'Recado-secreto-64' from problemas limit 3;
select min(protocolo) as pmin from problemas \gset
select count(*) as nbairros from bairros \gset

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
create function tests.exp(p_tipo text, p_f jsonb, p_pag int default 1, p_tam int default 1000) returns jsonb language plpgsql as $$
declare
  v_op uuid := gen_random_uuid();
begin
  perform admin_exportacao_registrar(v_op, 'lista', p_tipo, 'csv', p_f, 'solicitada', null);
  return admin_exportar(v_op, 'lista', p_tipo, p_pag, p_tam);
end;
$$;
create function tests.total(p_f jsonb) returns int language sql as $$
  select (admin_ocorrencias_listar(p_f, 'registro', -1, 1, 10)->>'total')::int
$$;

-- ===== o arquivo tem as linhas da lista, contadas direto nas tabelas =====
select tests.ator(:'u_tudo');
create temp table fs (nome text, f jsonb, onde text);
insert into fs values
  ('tudo', '{}', 'true'),
  ('aba em aberto', '{"aba":"aberto"}', $$ p.status = 'aberto' $$),
  ('aba em validação', '{"aba":"validacao"}', $$ p.status = 'pendente' and p.analise_recusada_em is null $$),
  ('aba resolvidas', '{"aba":"resolvido"}', $$ p.status = 'resolvido' $$),
  ('aba recusadas', '{"aba":"recusado"}', $$ p.status = 'pendente' and p.analise_recusada_em is not null $$),
  ('aba expiradas', '{"aba":"expirado"}', $$ p.status = 'expirado' $$),
  ('busca sem acento', '{"busca":"PRACA"}', 'p.protocolo % 4 = 0'),
  ('protocolo exato', jsonb_build_object('busca', 'JO-' || :pmin), format('p.protocolo = %s', :pmin)),
  ('dias sem resolução', '{"dias_sem_resolucao":15}', $$ p.status in ('aberto', 'pendente') and p.analise_recusada_em is null and p.criado_em <= '2026-12-07 15:30-03' $$),
  ('com foto', '{"exibir":"com_foto"}', 'p.protocolo % 3 = 0'),
  ('acompanhadas', '{"exibir":"acompanhadas"}', 'p.protocolo % 10 = 0'),
  ('bairro, categoria e busca', '{"bairro":3,"categoria":"calcada","busca":"referencia"}', $$ p.bairro_id = 3 and p.categoria = 'calcada' and p.protocolo % 4 <> 0 $$),
  ('sem resultado', '{"busca":"nada disso"}', 'false');
update fs set f = f || '{"de":"2026-10-20"}';
create function tests.esperado(p_onde text) returns text[] language plpgsql as $$
declare
  v text[];
begin
  execute 'select coalesce(array_agg(app.protocolo_texto(p.protocolo) order by p.protocolo), ''{}'') from public.problemas p where ' || p_onde into v;
  return v;
end;
$$;
select is((select coalesce(array_agg(x->>'protocolo'), '{}') from tests.linhas('lista', 'all', f, 17) x), tests.esperado(onde), 'linhas da tabela, em páginas de 17: ' || nome) from fs;
select is(array[tests.total(f)]
          || array(select coalesce(sum((x->>'total')::int), 0)::int from tests.linhas('lista', 'matrix', f) x)
          || array(select coalesce(sum((x->>'recebidos')::int), 0)::int from unnest(array['d', 'c', 'b']) with ordinality t(t, o), tests.linhas('lista', t, f, 9) x group by o order by o)
          || array_fill(0, array[case when cardinality(tests.esperado(onde)) = 0 then 2 else 0 end]),
          array_fill(cardinality(tests.esperado(onde)), array[5]), 'lista, matriz, dia, categoria e bairro somam o mesmo: ' || nome) from fs;
select ok((select count(*) from fs where cardinality(tests.esperado(onde)) > 0) = 12, 'os casos têm ocorrências');
select is((select count(*)::int from tests.linhas('lista', t, '{"de":"2026-10-20"}') x
            where (x->>'recebidos')::int <> (x->>'abertos')::int + (x->>'validacao')::int + (x->>'resolvidos')::int + (x->>'recusados')::int + (x->>'expirados')::int),
          0, 'as situações somam os recebidos: ' || t) from unnest(array['d', 'c', 'b']) t;

-- ===== colunas e valores =====
create function tests.cols(p jsonb) returns text[] language sql as $$
  select array_agg(x->>'chave' order by o) from jsonb_array_elements(p->'colunas') with ordinality t(x, o)
$$;
select is(tests.cols(tests.exp('all', '{}')), array['protocolo','registro','categoria','bairro','situacao','resolvido_em','dias_conserto','em_analise',
  'duracao_dias','apoios','foto','acompanhando','latitude','longitude'], 'detalhado: colunas, com o ponto para quem tem mapa R');
select is((select array_agg(k order by k) from jsonb_object_keys(tests.exp('all', '{}')->'linhas'->0) k),
  (select array_agg(k order by k) from unnest(tests.cols(tests.exp('all', '{}'))) k), 'detalhado: só as colunas anunciadas');
select is((select count(*)::int from tests.linhas('lista', 'all', '{"de":"2026-10-20"}') x join problemas p on app.protocolo_texto(p.protocolo) = x->>'protocolo'
            where (x->>'apoios')::int is distinct from app.vistos_total(p.id)
               or (x->>'foto')::boolean is distinct from (p.protocolo % 3 = 0)
               or (x->>'acompanhando')::boolean is distinct from (p.protocolo % 10 = 0)
               or (x->>'em_analise')::boolean is distinct from p.em_analise), 0, 'detalhado: apoios, foto, acompanhamento e análise certos em toda linha');
select ok((select bool_or((x->>'apoios')::int > 0) from tests.linhas('lista', 'all', '{"de":"2026-10-20"}') x), 'detalhado: há linhas com apoio');
select is((select array_agg(distinct x->>'duracao_dias') from tests.linhas('lista', 'all', '{"de":"2026-10-20","aba":"resolvido"}') x), array['1.3'], 'detalhado: duração em dias, com uma casa');
select ok((select strpos(string_agg(x::text, ''), 'Recado-secreto-64') = 0 from tests.linhas('lista', 'all', '{"de":"2026-10-20"}') x), 'detalhado: nenhuma nota da equipe');
select is(tests.cols(tests.exp('d', '{}')), array['data','recebidos','abertos','validacao','resolvidos','recusados','expirados'], 'por dia: colunas');
select is(tests.cols(tests.exp('c', '{}')), array['categoria','recebidos','abertos','validacao','resolvidos','recusados','expirados','taxa_resolucao','tempo_medio','tempo_mediano'], 'por categoria: colunas');
select is((tests.cols(tests.exp('b', '{}')))[1], 'bairro', 'por bairro: colunas');
select is((select jsonb_agg(x->'taxa_resolucao' order by x->>'categoria') from tests.linhas('lista', 'c', '{"de":"2026-10-20"}') x),
          (select jsonb_agg(x->'taxa_resolucao' order by x->>'categoria') from tests.linhas('geral', 'c', '{"de":"2026-10-20"}') x), 'taxa: a mesma da Visão geral, sem as recusadas');
select is((select count(x->>'taxa_resolucao')::int from tests.linhas('lista', 'c', f) x), 0, 'taxa: nula com ' || n)
  from (values ('aba', '{"aba":"resolvido"}'::jsonb), ('dias sem resolução', '{"dias_sem_resolucao":7}')) v(n, f);

-- ===== impressão =====
select is(tests.exp('all', '{"de":"2026-10-20"}', 1, 50)->>'impressao', tests.exp('all', '{"de":"2026-10-20"}', 2, 50)->>'impressao', 'impressão: igual entre as páginas');
select tests.exp('all', '{"de":"2026-10-20"}')->>'impressao' as i0 \gset
select tests.em('2026-12-22 18:45-03');
select is(tests.exp('all', '{"de":"2026-10-20"}')->>'impressao', :'i0', 'impressão: só o relógio andar não recomeça a leitura');
select tests.em('2026-12-22 15:30-03');
insert into vistos (problema_id, usuario_id, dia, criado_em) select id, :'u_r', '2026-12-22', '2026-12-22 10:00-03' from problemas where protocolo = :pmin;
select isnt(tests.exp('all', '{"de":"2026-10-20"}')->>'impressao', :'i0', 'impressão: um apoio novo muda');

-- ===== registro =====
select gen_random_uuid() as o1 \gset
select admin_exportacao_registrar(:'o1', 'lista', 'all', 'csv', '{"aba":"aberto","busca":"praça","exibir":"com_foto"}', 'solicitada', null);
select throws_ok(format($$ select admin_exportacao_registrar(%L, 'lista', 'all', 'csv', '{"aba":"aberto","busca":"outra","exibir":"com_foto"}', 'solicitada', null) $$, :'o1'),
  'P0001', 'operacao_reutilizada', 'registro: repetir com outra busca');
select throws_ok(format($$ select admin_exportar(%L, 'geral', 'all', 1) $$, :'o1'), 'P0001', 'exportacao_nao_registrada', 'registro: não serve em outra área');
select admin_exportacao_registrar(:'o1', 'lista', 'all', 'csv', null, 'concluida', 5);
select is((select array_agg(fase order by id) from app.admin_auditoria where operacao_id = :'o1'), array['solicitada', 'concluida'], 'registro: as duas fases');
select is((select contexto->'filtros' from app.admin_auditoria where operacao_id = :'o1' and fase = 'solicitada'),
  '{"de":"2026-11-23","ate":"2026-12-22","bairro":null,"categoria":null,"situacao":null,"aba":"aberto","dias":0,"exibir":"com_foto","busca":"praca","protocolo":null}'::jsonb,
  'registro: os filtros da lista ficam na auditoria');
select throws_ok(format($$ select admin_exportar(%L, 'lista', 'all', 1) $$, :'o1'), 'P0001', 'exportacao_nao_registrada', 'registro: concluída não se lê de novo');
select throws_ok($$ select tests.exp('all', '{"aba":"tudo"}') $$, 'P0001', 'parametros_invalidos', 'registro: aba inválida');
select throws_ok($$ select tests.exp('diretorio', '{}') $$, 'P0001', 'tipo_invalido', 'registro: tipo inválido');

-- ===== portão =====
create function tests.negada(p_nome text, p_codigo text) returns setof text language plpgsql as $$
begin
  return next throws_ok($q$ select admin_exportacao_registrar(gen_random_uuid(), 'lista', 'd', 'csv', '{}', 'solicitada', null) $q$, p_codigo, null, p_nome || ': registrar');
  return next throws_ok($q$ select admin_exportar(gen_random_uuid(), 'lista', 'd', 1) $q$, p_codigo, null, p_nome || ': ler');
end;
$$;
select tests.como(:'u_x');
select is((select count(*)::int from jsonb_array_elements(tests.exp('all', '{}')->'colunas') x where x->>'chave' in ('latitude', 'longitude')), 0, 'sem mapa R: sem colunas de ponto');
select ok(not (tests.exp('all', '{}')->'linhas'->0 ?| array['latitude', 'longitude']), 'sem mapa R: linhas sem ponto');
select is(jsonb_array_length(tests.exp('all', '{"exibir":"acompanhadas"}')->'linhas'), 0, 'acompanhadas: as de quem pede, não as de outra pessoa');
select is((select count(*)::int from jsonb_array_elements(admin_mapa_bairros('{}', 'lista')) x), :nbairros, 'bairros: todos os nomes com lista R');
select is((select array_agg(distinct k order by k) from jsonb_array_elements(admin_mapa_bairros('{}', 'lista')) x, jsonb_object_keys(x) k), array['bairro_id', 'nome'], 'bairros: na lista, só id e nome');
select throws_ok($$ select admin_mapa_bairros('{}', 'mapa') $$, 'P0001', 'sem_permissao', 'bairros: a lista não abre o mapa');
select tests.como(:'u_r');
select throws_ok($$ select admin_exportar(gen_random_uuid(), 'lista', 'all', 1) $$, 'P0001', 'sem_permissao', 'ler a lista não é exportar');
select throws_ok($$ select admin_exportacao_registrar(gen_random_uuid(), 'lista', 'c', 'csv', '{}', 'solicitada', null) $$, 'P0001', 'sem_permissao', 'registrar exige lista X');
select tests.como(:'u_geral');
select throws_ok($$ select admin_exportar(gen_random_uuid(), 'lista', 'c', 1) $$, 'P0001', 'sem_permissao', 'X em outra área não vale na lista');
select tests.como(:'u_cid');
select tests.negada('cidadão', 'P0001');
select tests.como_anon();
select tests.negada('visitante', '42501');
select tests.como_admin_db();

-- ===== ficha: em análise =====
select tests.ator(:'u_r');
select is((select array_agg(distinct (admin_ocorrencia_ficha(p.id)->>'em_analise')::boolean = p.em_analise) from (select * from problemas order by protocolo limit 20) p), array[true], 'ficha: em_analise é o do banco');
select ok((select bool_or(em_analise) and bool_or(not em_analise) from (select * from problemas order by protocolo limit 20) p), 'ficha: os dois casos aparecem');

select * from finish();
rollback;
