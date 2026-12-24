begin;
\ir _helpers.psql
select plan(87);

-- Lista de ocorrências (lote 04, D5, D7, D9 e D13): abas, filtros, busca, ordem, páginas e portão.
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
-- Um problema gravado direto, com o ciclo 1 (p_fim fecha o ciclo).
create function tests.prob(p_criado timestamptz, p_cat public.categoria, p_status public.status_problema,
                           p_bairro int, p_fim timestamptz default null) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em, resolvido_em)
  values (p_cat, app.ponto_de(tests.lat(0), tests.lng()), p_bairro, p_status, p_criado,
          case when p_status in ('aberto', 'resolvido') then p_criado end, case when p_status = 'resolvido' then p_fim end)
  returning id into v_id;
  insert into public.ciclos (problema_id, numero, inicio, fim) values (v_id, 1, p_criado, p_fim);
  return v_id;
end;
$$;
create function tests.relato(p_problema uuid, p_uid uuid, p_texto text, p_foto text default null, p_oculto boolean default false)
returns uuid language sql as $$
  insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, foto_path, oculto, criado_em)
  select pr.id, 1, p_uid, pr.categoria, pr.ponto, p_texto, p_foto, p_oculto, pr.criado_em from public.problemas pr where pr.id = p_problema
  returning id
$$;

select tests.criar_usuario('a48_ler', true, '2026-01-01') as u_ler \gset
select tests.criar_usuario('a48_outro', true, '2026-01-01') as u_outro \gset
select tests.criar_usuario('a48_sem', true, '2026-01-01') as u_sem \gset
select tests.criar_usuario('a48_a', true, '2026-01-01') as u_a \gset
select tests.criar_usuario('a48_b', true, '2026-01-01') as u_b \gset
select tests.criar_usuario('a48_ban', true, '2026-01-01') as u_ban \gset
select tests.criar_usuario('a48_exc', true, '2026-01-01') as u_exc \gset
update perfis set banido = true where id = :'u_ban';
update perfis set excluido = true, apelido = null where id = :'u_exc';
select tests.membro(:'u_ler', 'Consulta', '{"lista":"R"}') as m_ler \gset
select tests.membro(:'u_outro', 'Outra', '{"lista":"R"}') as m_outro \gset
select tests.membro(:'u_sem', 'Sem lista', '{"geral":"RX","mapa":"RX","estatisticas":"RX"}') as m_sem \gset
insert into bairros (id, nome) values (9101, 'Jardim Ângela'), (9102, '10% da_Serra'), (9103, 'Ágape');

-- o protocolo cresce na ordem de criação: p1 < p2 < … < p8
select tests.prob('2026-12-01 10:00-03', 'buraco', 'aberto', 9101) as p1 \gset
select tests.prob('2026-12-10 10:00-03', 'mato_alto', 'pendente', 9102) as p2 \gset
select tests.prob('2026-12-05 10:00-03', 'iluminacao', 'resolvido', 9101, '2026-12-07 10:00-03') as p3 \gset
select tests.prob('2026-12-07 09:00-03', 'buraco', 'pendente', 9103) as p4 \gset
update problemas set analise_recusada_em = '2026-12-07 12:00-03' where id = :'p4';
select tests.prob('2026-12-08 09:00-03', 'lixo_entulho', 'expirado', 9103, '2026-12-09 09:00-03') as p5 \gset
update problemas set publicado_em = criado_em where id = :'p5';
select tests.prob('2026-12-03 10:00-03', 'calcada', 'expirado', 9101) as p6 \gset
insert into eventos (problema_id, ciclo, tipo, criado_em) values (:'p6', 1, 'expirado', '2026-12-04 10:00-03');
select tests.prob('2026-12-21 15:30-03', 'arvore', 'aberto', null) as p7 \gset
-- reaberto: o ciclo 2 começou em 12/12
select tests.prob('2026-12-02 09:00-03', 'vazamento_esgoto', 'aberto', 9102, '2026-12-06 09:00-03') as p8 \gset
insert into ciclos (problema_id, numero, inicio) values (:'p8', 2, '2026-12-12 15:30-03');
update problemas set ciclo_atual = 2 where id = :'p8';

select tests.relato(:'p1', :'u_a', 'Cratera na frente da ESCOLA São José', 'a48-1.jpg');
select tests.relato(:'p2', :'u_a', 'Mato com 50% da altura \ do muro');
select tests.relato(:'p3', :'u_a', 'Poste apagado');
select tests.relato(:'p3', :'u_b', 'Segredo escondido pela moderação', 'a48-3.jpg', true);
select tests.relato(:'p6', :'u_exc', 'Piso solto', 'a48-6.jpg');
insert into vistos (problema_id, usuario_id, dia, criado_em) values
  (:'p1', :'u_a', '2026-12-02', '2026-12-02 10:00-03'), (:'p1', :'u_a', '2026-12-03', '2026-12-03 10:00-03'),
  (:'p1', :'u_b', '2026-12-02', '2026-12-02 11:00-03'), (:'p1', :'u_ban', '2026-12-02', '2026-12-02 12:00-03'),
  (:'p2', :'u_b', '2026-12-11', '2026-12-11 10:00-03');
insert into app.admin_acompanhamentos (membro_id, problema_id) values (:'m_ler', :'p2'), (:'m_ler', :'p5'), (:'m_outro', :'p1');

create function tests.lst(p_extra jsonb default '{}', p_ordem text default 'registro', p_dir int default -1,
                          p_pagina int default 1, p_tamanho int default 50) returns jsonb language sql as $$
  select admin_ocorrencias_listar('{"de":"2026-12-01"}'::jsonb || p_extra, p_ordem, p_dir, p_pagina, p_tamanho)
$$;
create function tests.ids(p jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((x->>'problema_id')::uuid order by o), '{}') from jsonb_array_elements(p->'itens') with ordinality t(x, o)
$$;
create function tests.item(p_id uuid) returns jsonb language sql as $$
  select x from jsonb_array_elements(tests.lst()->'itens') x where (x->>'problema_id')::uuid = p_id
$$;
select tests.ator(:'u_ler');

-- ===== abas (D13) =====
select is(tests.lst()->'abas', '{"todas":8,"aberto":3,"validacao":1,"resolvido":1,"recusado":2,"expirado":1}'::jsonb, 'abas: contagens');
select is((tests.lst()->>'total')::int, 8, 'abas: sem aba é todas, com recusadas e expiradas');
select is(tests.lst('{"aba":"todas"}'), tests.lst(), 'abas: todas = sem aba');
select is(tests.ids(tests.lst('{"aba":"recusado"}')), array[:'p5', :'p4']::uuid[], 'abas: recusadas = publicação recusada e falso');
select is(tests.ids(tests.lst('{"aba":"expirado"}')), array[:'p6']::uuid[], 'abas: expirada por prazo');
select is((tests.lst('{"aba":"aberto"}')->>'total')::int, 3, 'abas: total é o da aba');
select is(tests.lst('{"aba":"aberto"}')->'abas', tests.lst()->'abas', 'abas: a contagem ignora só a aba');
select is(tests.lst('{"aba":"aberto","categoria":"buraco"}')->'abas',
  '{"todas":2,"aberto":1,"validacao":0,"resolvido":0,"recusado":1,"expirado":0}'::jsonb, 'abas: a contagem segue a categoria');
select is(tests.lst('{"aba":"aberto","bairro":9101}')->'abas',
  '{"todas":3,"aberto":1,"validacao":0,"resolvido":1,"recusado":0,"expirado":1}'::jsonb, 'abas: a contagem segue o bairro');
select is(tests.lst('{"aba":"resolvido","busca":"jardim angela"}')->'abas'->'todas', '3'::jsonb, 'abas: a contagem segue a busca');
select is(tests.lst('{"situacao":"aberto"}')->'abas',
  '{"todas":3,"aberto":3,"validacao":0,"resolvido":0,"recusado":0,"expirado":0}'::jsonb, 'abas: a situação do recorte é um filtro como os outros');
select ok((select bool_and((tests.lst(jsonb_build_object('aba', k))->>'total')::int = v::int)
             from jsonb_each_text(tests.lst()->'abas') e(k, v)), 'abas: cada contagem é o total da aba');
-- a mesma coorte do painel: fora as recusadas, os números são os da Visão geral
select is((tests.lst()->'abas'->>'todas')::int - (tests.lst()->'abas'->>'recusado')::int,
          (select count(*)::int from app.admin_recorte(app.admin_filtros('{"de":"2026-12-01"}'))), 'abas: todas menos recusadas = recebidos');
select is((select array_agg(x->>'situacao' order by (x->>'protocolo')::bigint) from jsonb_array_elements(tests.lst()->'itens') x),
          (select array_agg(app.situacao_painel(p) order by p.protocolo) from problemas p), 'situação: a de app.situacao_painel');

-- recusada que passa dos 60 dias continua recusada
select tests.prob('2026-10-01 10:00-03', 'outros', 'pendente', 9101) as p_velha \gset
update problemas set analise_recusada_em = '2026-10-02 10:00-03' where id = :'p_velha';
select tests.prob('2026-10-01 11:00-03', 'outros', 'pendente', 9101) as p_prazo \gset
select app.expirar_pendentes();
select is((select array_agg(status::text) from problemas where id in (:'p_velha', :'p_prazo')), array['expirado', 'expirado'], 'recusada antiga: as duas expiraram no app');
select is(tests.ids(admin_ocorrencias_listar('{"de":"2026-10-01","ate":"2026-10-01","aba":"recusado"}', 'registro', -1, 1, 10)),
          array[:'p_velha']::uuid[], 'recusada antiga: segue em Recusadas depois dos 60 dias');
select is(tests.ids(admin_ocorrencias_listar('{"de":"2026-10-01","ate":"2026-10-01","aba":"expirado"}', 'registro', -1, 1, 10)),
          array[:'p_prazo']::uuid[], 'recusada antiga: a que só venceu fica em Expiradas');

-- ===== item =====
select is(tests.item(:'p1'), jsonb_build_object('problema_id', :'p1', 'protocolo', (select protocolo from problemas where id = :'p1'),
  'categoria', 'buraco', 'bairro', 'Jardim Ângela', 'registrado_em', '2026-12-01T13:00:00+00:00', 'situacao', 'aberto',
  'duracao_min', 30570, 'apoios', 2, 'tem_foto', true, 'sinalizada', false, 'motivo_sinal', null, 'acompanhando', false),
  'item: só estes campos, sem rua, ponto nem conta; apoio é por pessoa e sem conta banida');
select is(tests.item(:'p7')->'bairro', 'null'::jsonb, 'item: sem bairro');
select is((tests.item(:'p3')->>'duracao_min')::int, 2880, 'duração: até a resolução');
select is((tests.item(:'p4')->>'duracao_min')::int, 180, 'duração: até a recusa');
select is((tests.item(:'p5')->>'duracao_min')::int, 1440, 'duração: até a decisão de falso');
select is((tests.item(:'p6')->>'duracao_min')::int, 1440, 'duração: até expirar');
select is((tests.item(:'p8')->>'duracao_min')::int, 14400, 'duração: reaberto conta do ciclo atual');
select is(tests.item(:'p3')->'tem_foto', 'false'::jsonb, 'foto: a do relato oculto não conta');
select is(tests.item(:'p6')->'tem_foto', 'false'::jsonb, 'foto: a de conta excluída não conta');
select is(tests.item(:'p2')->'acompanhando', 'true'::jsonb, 'acompanhando: o do membro da sessão');

-- ===== filtros extras =====
select is(tests.ids(tests.lst('{"dias_sem_resolucao":15}')), array[:'p1']::uuid[], 'dias: 15 ou mais, só o que está sem resolução');
select is(tests.ids(tests.lst('{"dias_sem_resolucao":"7"}')), array[:'p2', :'p8', :'p1']::uuid[], 'dias: 7, reaberto pelo ciclo atual');
select is((tests.lst('{"dias_sem_resolucao":30}')->>'total')::int, 0, 'dias: 30');
select is(tests.lst('{"dias_sem_resolucao":0}'), tests.lst(), 'dias: 0 não filtra');
select is(tests.ids(tests.lst('{"exibir":"acompanhadas"}')), array[:'p2', :'p5']::uuid[], 'exibir: só as que a pessoa acompanha');
select is(tests.ids(tests.lst('{"exibir":"com_foto"}')), array[:'p1']::uuid[], 'exibir: com foto');
select is(tests.lst('{"exibir":"sinalizadas"}'),
  '{"itens":[],"total":0,"abas":{"todas":0,"aberto":0,"validacao":0,"resolvido":0,"recusado":0,"expirado":0}}'::jsonb, 'exibir: sinalizadas vazio até o lote 05');
select is(tests.lst('{"exibir":"","busca":"","aba":"","dias_sem_resolucao":""}'), tests.lst(), 'filtros vazios são o mesmo que ausentes');

-- ===== busca (D7) =====
select is(tests.ids(tests.lst('{"busca":"Jardim Ângela"}')), array[:'p3', :'p6', :'p1']::uuid[], 'busca: bairro com acento');
select is(tests.ids(tests.lst('{"busca":"  jardim angela "}')), tests.ids(tests.lst('{"busca":"Jardim Ângela"}')), 'busca: bairro sem acento, com espaços em volta');
select is(tests.ids(tests.lst(jsonb_build_object('busca', normalize('Ângela', NFD)))), tests.ids(tests.lst('{"busca":"Ângela"}')), 'busca: acento em forma decomposta');
select is(tests.ids(tests.lst('{"busca":"escola sao jose"}')), array[:'p1']::uuid[], 'busca: descrição sem acento nem maiúsculas');
select tests.relato(:'p7', :'u_b', normalize('Galho caído no portão', NFD));
select is(tests.ids(tests.lst(jsonb_build_object('busca', t))), array[:'p7']::uuid[], 'busca: descrição guardada com acento decomposto, ' || r)
  from (values ('termo composto', normalize('Caído no Portão', NFC)), ('termo decomposto', normalize('caído no portão', NFD)), ('termo sem acento', 'caido no portao')) v(r, t);
select is((tests.lst('{"busca":"segredo escondido"}')->>'total')::int, 0, 'busca: relato oculto não entra');
select is(tests.ids(tests.lst('{"busca":"%"}')), array[:'p2', :'p8']::uuid[], 'busca: % é texto');
select is(tests.ids(tests.lst('{"busca":"a_s"}')), array[:'p2', :'p8']::uuid[], 'busca: _ é texto');
select is((tests.lst('{"busca":"jardim_angela"}')->>'total')::int, 0, 'busca: _ não é curinga');
select is(tests.ids(tests.lst('{"busca":"\\"}')), array[:'p2']::uuid[], 'busca: a barra é texto');
select is((tests.lst('{"busca":"''; drop table x; --"}')->>'total')::int, 0, 'busca: aspas não quebram');
create temp table px as select protocolo as n from problemas where id = :'p4';
select is(tests.ids(tests.lst(jsonb_build_object('busca', t))), array[:'p4']::uuid[], 'busca: protocolo exato ' || r)
  from px, lateral (values ('JO-00000', app.protocolo_texto(n)), ('JO-0', 'JO-' || n), ('jo0', 'jo' || n), ('0', n::text)) v(r, t);
select is((tests.lst(jsonb_build_object('busca', 'JO-' || n || '9999'))->>'total')::int, 0, 'busca: protocolo não casa por pedaço') from px;
select is((tests.lst('{"busca":"50"}')->>'total')::int, 0, 'busca: só números é protocolo, não texto');

-- ===== ordem =====
select is(tests.ids(tests.lst('{}', 'registro', 1)), array[:'p1', :'p8', :'p6', :'p3', :'p4', :'p5', :'p2', :'p7']::uuid[], 'ordem: registro');
select is(tests.ids(tests.lst('{}', 'duracao', -1)), array[:'p1', :'p2', :'p8', :'p3', :'p7', :'p6', :'p5', :'p4']::uuid[], 'ordem: duração, empate por protocolo decrescente');
select is(tests.ids(tests.lst('{}', 'duracao', 1)), array[:'p4', :'p7', :'p6', :'p5', :'p3', :'p8', :'p2', :'p1']::uuid[], 'ordem: duração crescente, mesmo desempate');
select is(tests.ids(tests.lst('{}', 'categoria', 1)), array[:'p7', :'p4', :'p1', :'p6', :'p3', :'p5', :'p2', :'p8']::uuid[], 'ordem: categoria em ordem alfabética, como em Últimas ocorrências');
select is(tests.ids(tests.lst('{}', 'categoria', -1)), array[:'p8', :'p2', :'p5', :'p3', :'p6', :'p4', :'p1', :'p7']::uuid[], 'ordem: categoria decrescente, mesmo desempate');
select is(tests.ids(tests.lst('{}', 'local', 1)), array[:'p8', :'p2', :'p5', :'p4', :'p6', :'p3', :'p1', :'p7']::uuid[], 'ordem: bairro sem acento, sem bairro no fim');
select is(tests.ids(tests.lst('{}', 'local', -1)), array[:'p6', :'p3', :'p1', :'p5', :'p4', :'p8', :'p2', :'p7']::uuid[], 'ordem: bairro decrescente, sem bairro no fim');
-- p2: uma pessoa em três dias; p3: duas pessoas; p6: uma pessoa e uma conta banida. Contar dias repetidos
-- põe p2 na frente de p3; contar a conta banida põe p1 na frente de p3. A ordem e o número saem juntos.
insert into vistos (problema_id, usuario_id, dia, criado_em) values
  (:'p2', :'u_b', '2026-12-12', '2026-12-12 10:00-03'), (:'p2', :'u_b', '2026-12-13', '2026-12-13 10:00-03'),
  (:'p3', :'u_a', '2026-12-06', '2026-12-06 10:00-03'), (:'p3', :'u_b', '2026-12-06', '2026-12-06 11:00-03'),
  (:'p6', :'u_a', '2026-12-04', '2026-12-04 08:00-03'), (:'p6', :'u_ban', '2026-12-04', '2026-12-04 09:00-03');
create function tests.apoios(p_dir int) returns text[] language sql as $$
  select array_agg((x->>'problema_id') || ' ' || (x->>'apoios') order by o)
    from jsonb_array_elements(tests.lst('{}', 'apoios', p_dir)->'itens') with ordinality t(x, o)
$$;
select is(tests.apoios(-1), array[:'p3' || ' 2', :'p1' || ' 2', :'p6' || ' 1', :'p2' || ' 1', :'p8' || ' 0', :'p7' || ' 0', :'p5' || ' 0', :'p4' || ' 0'],
  'ordem: apoios, pelas pessoas com conta válida que a lista mostra');
select is(tests.apoios(1), array[:'p8' || ' 0', :'p7' || ' 0', :'p5' || ' 0', :'p4' || ' 0', :'p6' || ' 1', :'p2' || ' 1', :'p3' || ' 2', :'p1' || ' 2'],
  'ordem: apoios crescente, mesmo desempate');
select is(tests.ids(tests.lst('{}', 'situacao', 1)), array[:'p8', :'p7', :'p1', :'p2', :'p3', :'p5', :'p4', :'p6']::uuid[], 'ordem: situação na ordem das abas');

-- ===== páginas com empates =====
select count(tests.prob('2026-11-10 10:00-03', 'outros', 'aberto', 9101)) from generate_series(1, 23);
create temp table ordens as select o, d from unnest(array['categoria', 'local', 'registro', 'duracao', 'apoios', 'situacao']) o, unnest(array[1, -1]) d;
create function tests.pag(p_ordem text, p_dir int, p_pagina int) returns uuid[] language sql as $$
  select tests.ids(admin_ocorrencias_listar('{"de":"2026-11-10","ate":"2026-11-10"}', p_ordem, p_dir, p_pagina, 10))
$$;
select ok((select bool_and(tests.pag(o, d, 1) || tests.pag(o, d, 2) || tests.pag(o, d, 3)
                           = (select array_agg(id order by protocolo desc) from problemas where criado_em = '2026-11-10 10:00-03')) from ordens),
          'páginas: 23 empatadas saem uma vez só, por protocolo decrescente, em toda ordem e direção');
select is(cardinality(tests.pag('registro', -1, 3)), 3, 'páginas: a última tem o resto');
select is(admin_ocorrencias_listar('{"de":"2026-11-10","ate":"2026-11-10"}', 'registro', -1, 9, 10)->'itens', '[]'::jsonb, 'páginas: depois da última, vazia');
select is((admin_ocorrencias_listar('{"de":"2026-11-10","ate":"2026-11-10"}', 'registro', -1, 9, 10)->>'total')::int, 23, 'páginas: depois da última, o total continua');

-- ===== duração com o relógio andando =====
-- Começos no mesmo minuto: arredondada, a duração empata no segundo 55 e difere no 30. A ordem não pode mudar.
select tests.prob('2026-11-20 10:00:10-03', 'outros', 'aberto', 9101) as q1 \gset
select tests.prob('2026-11-20 10:00:50-03', 'outros', 'aberto', 9101) as q2 \gset
create function tests.relogio(p_em timestamptz) returns jsonb language plpgsql as $$
declare
  f constant jsonb := '{"de":"2026-11-20","ate":"2026-11-20"}';
  j jsonb;
begin
  perform tests.em(p_em);
  j := admin_ocorrencias_listar(f, 'duracao', -1, 1, 10);
  return jsonb_build_object(
    'desc', to_jsonb(tests.ids(j)), 'asc', to_jsonb(tests.ids(admin_ocorrencias_listar(f, 'duracao', 1, 1, 10))),
    'min', jsonb_path_query_array(j, '$.itens[*].duracao_min'),
    'proxima', admin_ocorrencia_vizinhas(f, 'duracao', -1, tests.v('q1'))->'proxima',
    'anterior', admin_ocorrencia_vizinhas(f, 'duracao', -1, tests.v('q2'))->'anterior');
end;
$$;
create function tests.v(p text) returns uuid language sql as $$
  select id from problemas where criado_em = case p when 'q1' then '2026-11-20 10:00:10-03'::timestamptz else '2026-11-20 10:00:50-03' end
$$;
select is(tests.relogio('2026-12-22 15:30:30-03'), jsonb_build_object('desc', array[:'q1', :'q2'], 'asc', array[:'q2', :'q1'],
  'min', '[46410, 46409]'::jsonb, 'proxima', :'q2'::text, 'anterior', :'q1'::text), 'relógio: no segundo 30, minutos diferentes');
select is(tests.relogio('2026-12-22 15:30:55-03'), jsonb_build_object('desc', array[:'q1', :'q2'], 'asc', array[:'q2', :'q1'],
  'min', '[46410, 46410]'::jsonb, 'proxima', :'q2'::text, 'anterior', :'q1'::text), 'relógio: no segundo 55, o mesmo minuto e a mesma ordem');
select tests.em('2026-12-22 15:30-03');

-- ===== parâmetros =====
create table tests.ruim (n int, f jsonb, o text, d int, p int, t int, erro text);
insert into tests.ruim values
  (1, '{}', 'protocolo', 1, 1, 10, 'parametros_invalidos'), (2, '{}', null, 1, 1, 10, 'parametros_invalidos'),
  (3, '{}', 'registro', 0, 1, 10, 'parametros_invalidos'), (4, '{}', 'registro', 1, 0, 10, 'parametros_invalidos'),
  (5, '{}', 'registro', 1, 1, 20, 'parametros_invalidos'), (6, '{"aba":"pendente"}', 'registro', 1, 1, 10, 'parametros_invalidos'),
  (7, '{"exibir":"tudo"}', 'registro', 1, 1, 10, 'parametros_invalidos'), (8, '{"dias_sem_resolucao":8}', 'registro', 1, 1, 10, 'parametros_invalidos'),
  (9, jsonb_build_object('busca', repeat('x', 101)), 'registro', 1, 1, 10, 'parametros_invalidos'),
  (10, '{"de":"2024-01-01"}', 'registro', 1, 1, 10, 'periodo_invalido');
select throws_ok(format('select admin_ocorrencias_listar(%L, %L, %L, %L, %L)', f, o, d, p, t), 'P0001', erro, 'parâmetros: caso ' || n)
  from tests.ruim order by n;

-- ===== portão =====
select tests.como(:'u_ler');
select lives_ok($$ select admin_ocorrencias_listar('{}', 'registro', -1, 1, 10) $$, 'portão: lista R');
select throws_ok($$ select * from app.admin_acompanhamentos $$, '42501', null, 'portão: a tabela não abre para conta logada');
select tests.como(:'u_sem');
select throws_ok($$ select admin_ocorrencias_listar('{}', 'registro', -1, 1, 10) $$, 'P0001', 'sem_permissao', 'portão: membro sem lista');
select tests.como(:'u_a');
select throws_ok($$ select admin_ocorrencias_listar('{}', 'registro', -1, 1, 10) $$, 'P0001', 'sem_permissao', 'portão: cidadão');
select tests.como_aal1(:'u_ler');
select throws_ok($$ select admin_ocorrencias_listar('{}', 'registro', -1, 1, 10) $$, 'P0001', 'mfa_necessario', 'portão: aal1');
select tests.como_anon();
select throws_ok($$ select admin_ocorrencias_listar('{}', 'registro', -1, 1, 10) $$, '42501', null, 'portão: visitante');
select tests.como_admin_db();
update app.admin_equipe set ativo = false where id = :'m_ler';
select tests.como(:'u_ler');
select throws_ok($$ select admin_ocorrencias_listar('{}', 'registro', -1, 1, 10) $$, 'P0001', 'membro_inativo', 'portão: desativado');
select tests.como_admin_db();

select * from finish();
rollback;
