begin;
\ir _helpers.psql
select plan(36);

-- A busca por protocolo exato acha a ocorrência de qualquer data; o resto da lista segue o período (lote 05, parte C3).
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave = 'admin_exige_mfa';

create function tests.ator(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function tests.prob(p_criado timestamptz, p_cat public.categoria, p_status public.status_problema, p_bairro int) returns uuid language sql as $$
  with p as (insert into public.problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em)
             values (p_cat, app.ponto_de(tests.lat(0), tests.lng()), p_bairro, p_status, p_criado, case when p_status = 'aberto' then p_criado end) returning id),
       c as (insert into public.ciclos (problema_id, numero, inicio) select p.id, 1, p_criado from p)
  select p.id from p
$$;
select tests.criar_usuario('a57_ler', true, '2025-01-01') as u_ler \gset
select tests.criar_usuario('a57_x', true, '2025-01-01') as u_x \gset
select tests.criar_usuario('a57_sem', true, '2025-01-01') as u_sem \gset
select tests.criar_usuario('a57_cid', true, '2025-01-01') as u_cid \gset
create temp table novos as
  with e as (insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
             select u.id, u.email, u.email, 'personalizado', 'vinculado' from auth.users u where u.id in (:'u_ler', :'u_x', :'u_sem') returning id, usuario_id)
  select * from e;
insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
select id, case when usuario_id = :'u_sem' then 'geral' else 'lista' end, true, false, usuario_id = :'u_x' from novos;
insert into bairros (id, nome) values (9101, 'Jardim Ângela'), (9102, 'Vila Nova');

-- velha: mais de um ano; virada: 23h30 de 10/11 em Jundiaí, já dia 11 em UTC; nova: no período
select tests.prob('2025-03-05 10:00-03', 'buraco', 'aberto', 9101) as velha \gset
select tests.prob('2025-11-10 23:30-03', 'arvore', 'pendente', null) as virada \gset
select tests.prob('2026-12-10 10:00-03', 'buraco', 'aberto', 9101) as nova \gset
select tests.prob('2026-12-11 10:00-03', 'calcada', 'aberto', 9102) as outra \gset
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, criado_em)
select id, 1, :'u_cid', categoria, ponto, 'Cratera antiga', criado_em from problemas where id in (:'velha', :'nova');
select protocolo as nvelha, app.protocolo_texto(protocolo) as jvelha from problemas where id = :'velha' \gset
select app.protocolo_texto(protocolo) as jvirada from problemas where id = :'virada' \gset
select app.protocolo_texto(protocolo) as jnova from problemas where id = :'nova' \gset

create function tests.lst(p jsonb, p_ordem text default 'registro') returns jsonb language sql as $$ select admin_ocorrencias_listar(p, p_ordem, -1, 1, 10) $$;
create function tests.ids(p jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((x->>'problema_id')::uuid order by o), '{}') from jsonb_array_elements(p->'itens') with ordinality t(x, o)
$$;
create function tests.b(p_busca text, p_mais jsonb default '{}') returns uuid[] language sql as $$ select tests.ids(tests.lst(jsonb_build_object('busca', p_busca) || p_mais)) $$;
select tests.ator(:'u_ler');

-- ===== acha qualquer data =====
select is(tests.b(t), array[:'velha']::uuid[], 'mais de um ano, sem período: ' || f)
  from (values ('JO-00000', :'jvelha'), ('jo 0', 'jo ' || :nvelha), ('só o número', :nvelha::text), ('zeros na frente', '000' || :nvelha), ('espaços em volta', '  ' || :'jvelha' || ' ')) v(f, t);
select is(tests.b(:'jvelha', '{"de":"2026-12-01","ate":"2026-12-05"}'), array[:'velha']::uuid[], 'com período escolhido: também');
select is(tests.b(:'jvirada'), array[:'virada']::uuid[], 'perto da meia-noite, no dia de Jundiaí');
select is(tests.b(:'jnova'), array[:'nova']::uuid[], 'dentro do período: como antes');
select is(tests.b(:'jnova', '{"de":"2026-12-01","ate":"2026-12-05"}'), array[:'nova']::uuid[], 'no último ano, fora do período escolhido');
select is(tests.b('JO-999999999'), '{}'::uuid[], 'protocolo que não existe: vazio');
select is(tests.b('999999999999999999'), '{}'::uuid[], 'o maior número aceito: vazio, sem erro');
select is((tests.lst(jsonb_build_object('busca', :'jvelha'))->'itens'->0->>'registrado_em')::timestamptz, '2025-03-05 10:00-03'::timestamptz, 'a data de registro verdadeira vem na linha');

-- ===== os outros filtros continuam valendo =====
select is(tests.b(:'jvelha', '{"bairro":9101,"categoria":"buraco","aba":"aberto"}'), array[:'velha']::uuid[], 'bairro, categoria e aba dela: aparece');
select is(tests.b(:'jvelha', '{"bairro":9102}'), '{}'::uuid[], 'outro bairro: não aparece');
select is(tests.b(:'jvelha', '{"categoria":"arvore"}'), '{}'::uuid[], 'outra categoria: não aparece');
select is(tests.b(:'jvelha', '{"situacao":"validacao"}'), '{}'::uuid[], 'outra situação: não aparece');
select is(tests.b(:'jvelha', '{"exibir":"acompanhadas"}'), '{}'::uuid[], 'só as que acompanho: não aparece');
select is(tests.b(:'jvelha', '{"dias_sem_resolucao":30}'), array[:'velha']::uuid[], 'sem resolução há 30 dias: aparece');
select is(tests.lst(jsonb_build_object('busca', :'jvelha', 'aba', 'validacao')) - 'itens',
  '{"total":0,"abas":{"todas":1,"aberto":1,"validacao":0,"resolvido":0,"recusado":0,"expirado":0}}'::jsonb, 'em outra aba: as contagens dizem onde ela está');

-- ===== o resto segue o período =====
select is(tests.ids(tests.lst('{}')), array[:'outra', :'nova']::uuid[], 'lista sem busca: só o período');
select is(tests.b('cratera'), array[:'nova']::uuid[], 'busca por texto: só o período');
select is(tests.b('jardim angela'), array[:'nova']::uuid[], 'busca por bairro: só o período');
select is(tests.b(:'jvelha' || 'a'), '{}'::uuid[], 'protocolo com letra a mais é texto, e segue o período');
select is(tests.lst('{}')->'abas'->>'todas', '2', 'contagens sem busca: só o período');
select throws_ok($$ select tests.lst('{"de":"2025-01-01","busca":"JO-1"}') $$, 'periodo_invalido', 'o limite de um ano do período não muda');
select is(app.admin_lista_filtros('{"busca":"cratera"}'),
  '{"de":"2026-11-23","ate":"2026-12-22","bairro":null,"categoria":null,"situacao":null,"aba":"todas","dias":0,"exibir":null,"busca":"cratera","protocolo":null}'::jsonb, 'filtros sem protocolo: as mesmas chaves de antes');
select is(app.admin_lista_filtros(jsonb_build_object('busca', :'jvelha'))->'periodo_escolhido', '{"de":"2026-11-23","ate":"2026-12-22"}'::jsonb, 'fora do período: o escolhido fica guardado nos filtros');
select ok(not app.admin_lista_filtros(jsonb_build_object('busca', :'jnova')) ? 'periodo_escolhido', 'dentro do período: nada a mais');

-- ===== Anterior e Próxima =====
select is(admin_ocorrencia_vizinhas(jsonb_build_object('busca', :'jvelha'), 'registro', -1, :'velha'),
  '{"anterior":null,"proxima":null,"posicao":1,"total":1,"fora_do_filtro":false}'::jsonb, 'vizinhas: ela é a única, 1 de 1');
select is((admin_ocorrencia_vizinhas('{}', 'registro', -1, :'velha')->>'fora_do_filtro')::boolean, true, 'vizinhas: sem a busca, fora do filtro, como antes');
select is(admin_ocorrencia_ficha(:'velha')->>'protocolo', :nvelha::text, 'ficha: abre');

-- ===== exportação =====
create function tests.exp(p_tipo text, p_f jsonb) returns jsonb language plpgsql as $$
declare
  v_op uuid := gen_random_uuid();
begin
  perform admin_exportacao_registrar(v_op, 'lista', p_tipo, 'csv', p_f, 'solicitada', null);
  return admin_exportar(v_op, 'lista', p_tipo, 1, 1000)->'linhas';
end;
$$;
select tests.ator(:'u_x');
select is(tests.exp('all', jsonb_build_object('busca', :'jvelha'))->0->>'protocolo', :'jvelha', 'exportar: a mesma ocorrência da tela');
select is((select jsonb_agg(x->'data' || (x->'recebidos')) from jsonb_array_elements(tests.exp('d', jsonb_build_object('busca', :'jvelha'))) x), '[["2025-03-05",1]]'::jsonb,
  'exportar por dia: só o dia dela');
select is(jsonb_array_length(tests.exp('all', '{}')), 2, 'exportar sem protocolo: só o período');
select is((select a.contexto->'filtros'->'periodo_escolhido' from app.admin_auditoria a where a.acao = 'exportacao' order by a.id limit 1), '{"de":"2026-11-23","ate":"2026-12-22"}'::jsonb,
  'a auditoria da exportação guarda o período que a pessoa tinha escolhido');

-- ===== portão =====
select tests.ator(:'u_sem');
select throws_ok(format($$ select tests.lst('{"busca":"%s"}') $$, :'jvelha'), 'sem_permissao', 'sem Ocorrências: nada');

select * from finish();
rollback;
