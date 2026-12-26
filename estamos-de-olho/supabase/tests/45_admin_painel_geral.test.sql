begin;
\ir _helpers.psql
select plan(111);

-- Recorte comum, visão geral, série e últimas (lote 03, D11 e D13).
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
create function tests.sit(p_id uuid) returns text language sql as $$
  select app.situacao_painel(p) from public.problemas p where p.id = p_id
$$;

select tests.criar_usuario('a45_geral', true, '2026-01-01') as u_geral \gset
select tests.criar_usuario('a45_sem', true, '2026-01-01') as u_sem \gset
select tests.criar_usuario('a45_mod', true, '2026-01-01') as u_mod \gset
select tests.criar_usuario('a45_cid', true, '2026-01-01') as u_cid \gset
select tests.membro(:'u_geral', 'Geral', '{"geral":"R"}') as m_geral \gset
select tests.membro(:'u_sem', 'Sem geral', '{"mapa":"R","lista":"R"}') as m_sem \gset
select tests.membro(:'u_mod', 'Moderação', '{"lista":"RW","moderacao":"RW"}') as m_mod \gset
select id as b1 from bairros order by id limit 1 \gset
select id as b2 from bairros order by id offset 1 limit 1 \gset

-- ===== banco vazio =====
select tests.ator(:'u_geral');
select is(app.inicio_dados(), null::date, 'início dos dados: nulo sem problemas');
select is((admin_painel_geral('{}')->'atual'->>'recebidos')::int, 0, 'vazio: zero recebidos');
select is(admin_painel_geral('{}')->'anterior', 'null'::jsonb, 'vazio: sem período anterior');
select is(admin_painel_geral('{}')->>'motivo_sem_comparacao', 'antes_do_inicio', 'vazio: motivo');
select is(admin_painel_geral('{}')->'atual'->'tempo_medio', 'null'::jsonb, 'vazio: tempo médio nulo, não zero');

-- ===== filtros =====
select is(app.admin_filtros('{}'),
  '{"de":"2026-11-23","ate":"2026-12-22","bairro":null,"categoria":null,"situacao":null}'::jsonb, 'filtros: 30 dias por padrão');
select is(app.admin_filtros(null)->>'ate', '2026-12-22', 'filtros: nulo é o padrão');
select is(app.admin_filtros(format('{"de":"2026-12-01","ate":"2026-12-10","bairro":"%s","categoria":"buraco","situacao":"validacao","agrupamento":"S"}', :b1)::jsonb),
  jsonb_build_object('de', '2026-12-01', 'ate', '2026-12-10', 'bairro', :b1, 'categoria', 'buraco', 'situacao', 'validacao'),
  'filtros: normaliza e ignora chave de tela');
select lives_ok($$ select app.admin_filtros('{"de":"2025-12-23","ate":"2026-12-22"}') $$, 'filtros: hoje - 364 vale (365 dias)');
select throws_ok($$ select app.admin_filtros('{"de":"2025-12-22","ate":"2026-12-22"}') $$, 'P0001', 'periodo_invalido', 'filtros: 366 dias');
select throws_ok($$ select app.admin_filtros('{"de":"2025-12-22","ate":"2025-12-30"}') $$, 'P0001', 'periodo_invalido', 'filtros: antes de hoje - 364');
select throws_ok($$ select app.admin_filtros('{"de":"2026-12-11","ate":"2026-12-10"}') $$, 'P0001', 'periodo_invalido', 'filtros: de > ate');
select throws_ok($$ select app.admin_filtros('{"ate":"2026-12-23"}') $$, 'P0001', 'periodo_invalido', 'filtros: data futura');
select throws_ok($$ select app.admin_filtros('{"de":"2026-02-30"}') $$, 'P0001', 'periodo_invalido', 'filtros: data que não existe');
select throws_ok($$ select app.admin_filtros('{"de":"yesterday"}') $$, 'P0001', 'periodo_invalido', 'filtros: só AAAA-MM-DD');
select throws_ok($$ select app.admin_filtros('{"bairro":999999}') $$, 'P0001', 'parametros_invalidos', 'filtros: bairro inexistente');
select throws_ok($$ select app.admin_filtros('{"bairro":"1 or 1=1"}') $$, 'P0001', 'parametros_invalidos', 'filtros: bairro não numérico');
select throws_ok($$ select app.admin_filtros('{"categoria":"x"}') $$, 'P0001', 'parametros_invalidos', 'filtros: categoria');
select throws_ok($$ select app.admin_filtros('{"situacao":"recusado"}') $$, 'P0001', 'parametros_invalidos', 'filtros: recusado não é filtro do recorte');
select throws_ok($$ select app.admin_filtros('[]') $$, 'P0001', 'parametros_invalidos', 'filtros: não é objeto');
-- 23h30 de 22/12 em Jundiaí já é 23/12 em UTC: 23/12 continua futuro
select tests.em('2026-12-22 23:30-03');
select throws_ok($$ select app.admin_filtros('{"ate":"2026-12-23"}') $$, 'P0001', 'periodo_invalido', 'filtros: hoje é o de Jundiaí, não o de UTC');
select tests.em('2026-12-22 15:30-03');

-- ===== situação (D13): decisões, recálculo e expiração pelas funções do app =====
-- (a entrada em análise é marcada direto, salvo na sequência "de volta à fila")
select tests.em('2026-12-20 10:00-03');
select tests.relatar_em(:'u_cid', 'outros', 0) as s_pub \gset
select is(tests.sit(:'s_pub'), 'validacao', 'situação: pendente é validação');
update problemas set em_analise = true, analise_motivo = 'publicacao' where id = :'s_pub';
select tests.ator(:'u_mod');
select admin_decidir_analise(:'s_pub', false);
select is(tests.sit(:'s_pub'), 'recusado', 'situação: publicação recusada pela função antiga');
select tests.em('2026-12-20 11:00-03');
select tests.criar_usuario('a45_novo', true, '2026-01-01') as u_novo \gset
select tests.relatar_em(:'u_novo', 'outros', 0) as s_pub2 \gset
select is(:'s_pub2'::uuid, :'s_pub'::uuid, 'situação: o relato novo entrou no mesmo problema');
select is(tests.sit(:'s_pub'), 'validacao', 'situação: contribuição posterior devolve à validação');

select tests.problema_aberto('arvore') as s_falso \gset
update problemas set em_analise = true, analise_motivo = 'verificacao' where id = :'s_falso';
select tests.ator(:'u_mod');
select admin_decidir_verificacao(:'s_falso', 'falso');
select is((select status::text from problemas where id = :'s_falso'), 'expirado', 'situação: falso fica expirado no app');
select is(tests.sit(:'s_falso'), 'recusado', 'situação: falso é recusado no painel');

-- recusa da RESOLUÇÃO e, depois, o problema volta a pendente (recalcular_problema)
select tests.problema_aberto('sinalizacao') as s_res \gset
update problemas set em_analise = true, analise_motivo = 'resolucao' where id = :'s_res';
select tests.ator(:'u_mod');
select admin_decidir_analise(:'s_res', false);
select is(tests.sit(:'s_res'), 'aberto', 'situação: resolução recusada segue aberto');
-- um relator vai para observação: app.recalcular_problema tira o problema do mapa
select app.colocar_em_observacao((select usuario_id from relatos where problema_id = :'s_res' order by ordem limit 1), 'rajada', '{}');
select is((select (status, publicado_em is null, analise_recusada_em is not null)::text from problemas where id = :'s_res'), '(pendente,t,t)',
          'situação: o recálculo devolveu a pendente com a data da recusa');
select is(tests.sit(:'s_res'), 'validacao', 'situação: recusa de resolução auditada não é recusa de publicação');

-- expirado por prazo, pela rotina real
select tests.prob('2026-10-01 10:00-03', 'outros', 'pendente', :b1) as s_prazo \gset
select app.expirar_pendentes();
select is(tests.sit(:'s_prazo'), 'expirado', 'situação: expirado por prazo não é recusado');

-- de volta à fila: recusada, relato novo de X, em análise outra vez, X em observação
update config set valor = 0 where chave = 'obs_base_contas_antigas';
select tests.criar_usuario('a45_n' || i, true, timestamptz '2026-12-19 00:00-03' + interval '2 hours' * i) from generate_series(1, 4) i;
select tests.relatar_em((select id from perfis where apelido = 'a45_n1'), 'calcada', 3000) as s_fila \gset
select tests.relatar_em((select id from perfis where apelido = 'a45_n2'), 'calcada', 3000);
select tests.relatar_em((select id from perfis where apelido = 'a45_n3'), 'calcada', 3000);
select is((select (status, em_analise, analise_motivo)::text from problemas where id = :'s_fila'), '(pendente,t,publicacao)', 'fila: contas novas em análise');
select tests.ator(:'u_mod');
select admin_decidir_analise(:'s_fila', false);
select is(tests.sit(:'s_fila'), 'recusado', 'fila: publicação recusada');
select tests.em('2026-12-20 12:00-03');
select tests.relatar_em((select id from perfis where apelido = 'a45_n4'), 'calcada', 3000);
select is((select em_analise from problemas where id = :'s_fila'), true, 'fila: o relato novo devolve à análise');
select app.colocar_em_observacao((select id from perfis where apelido = 'a45_n4'), 'rajada', '{}');
select is((select (em_analise, app.contribuicao_apos_recusa(id, 'publicacao'))::text from problemas where id = :'s_fila'), '(t,f)',
          'fila: X em observação, o problema segue na fila');
select is(tests.sit(:'s_fila'), 'validacao', 'fila: item que a equipe ainda vai decidir não é recusado');
update config set valor = 30 where chave = 'obs_base_contas_antigas';

-- recusas de antes da auditoria (só a coluna), com o problema de volta a pendente
create function tests.volta(p_cat public.categoria, p_zerar boolean) returns uuid language plpgsql as $$
declare
  v_id uuid := tests.problema_aberto(p_cat);
begin
  perform tests.confirmar_em(tests.criar_usuario('a45_c_' || p_cat, true, '2026-01-01'), v_id);
  if p_zerar then
    perform tests.contestar_em(tests.criar_usuario('a45_z_' || p_cat, true, '2026-01-01'), v_id);
  end if;
  perform tests.em(app.agora() + interval '1 hour');
  update public.problemas set analise_recusada_em = app.agora() where id = v_id;
  perform app.colocar_em_observacao((select usuario_id from public.relatos where problema_id = v_id order by ordem limit 1), 'rajada', '{}');
  return v_id;
end;
$$;
select tests.volta('iluminacao', false) as s_velha \gset
select tests.volta('vazamento_esgoto', true) as s_zerada \gset
select is((select status::text from problemas where id = :'s_velha'), 'pendente', 'antes da auditoria: voltou a pendente');
select is(tests.sit(:'s_velha'), 'validacao', 'antes da auditoria: havia confirmação valendo, a recusa foi da resolução');
select is(tests.sit(:'s_zerada'), 'recusado', 'antes da auditoria: confirmação já zerada não é indício de resolução');

-- recusada e depois expirada por prazo: o total do período passado não muda
delete from problemas;
select tests.em('2026-11-01 10:00-03');
select tests.relatar_em(:'u_cid', 'outros', 0) as x_rec \gset
select tests.relatar_em(:'u_cid', 'buraco', 0) as x_nunca \gset
select tests.relatar_em(:'u_cid', 'arvore', 0) as x_volta \gset
update problemas set em_analise = true, analise_motivo = 'publicacao' where id in (:'x_rec', :'x_volta');
select tests.ator(:'u_mod');
select admin_decidir_analise(:'x_rec', false);
select admin_decidir_analise(:'x_volta', false);
select tests.em('2026-11-02 10:00-03');
select tests.relatar_em(:'u_novo', 'arvore', 0);
select tests.em('2026-12-22 15:30-03');
select tests.ator(:'u_geral');
select admin_painel_geral('{"de":"2026-11-01","ate":"2026-11-30"}')->'atual' as x_antes \gset
select is(:'x_antes'::jsonb->>'recebidos', '2', 'expiração: a recusada está fora do total');
select tests.em('2027-01-05 06:20-03');
select is(app.expirar_pendentes(), 3, 'expiração: as três expiram por prazo');
select is(tests.sit(:'x_rec'), 'recusado', 'expiração: recusada sem novidade continua recusada');
select is(tests.sit(:'x_nunca'), 'expirado', 'expiração: nunca recusada é expirada');
select is(tests.sit(:'x_volta'), 'expirado', 'expiração: recusada com contribuição válida depois é expirada');
select is(admin_painel_geral('{"de":"2026-11-01","ate":"2026-11-30"}')->'atual'->'recebidos', :'x_antes'::jsonb->'recebidos',
          'expiração: o total do período passado não muda');
delete from problemas;
select tests.em('2026-12-22 15:30-03');

-- ===== coorte: 01/12 a 10/12 =====
select tests.prob('2026-12-01 00:00-03', 'buraco', 'aberto', :b1) as p_a \gset
select tests.prob('2026-11-30 23:59:59.999-03', 'buraco', 'aberto', :b1) as p_b \gset
select tests.prob('2026-12-10 23:59-03', 'mato_alto', 'resolvido', :b2, 2) as p_c \gset
select tests.prob('2026-12-11 00:00-03', 'buraco', 'aberto', :b1) as p_d \gset
select tests.prob('2026-12-05 09:00-03', 'buraco', 'resolvido', :b1, 1) as p_e \gset
select tests.prob('2026-12-05 10:00-03', 'buraco', 'resolvido', :b2, 6) as p_f \gset
select tests.prob('2026-12-06 09:00-03', 'buraco', 'pendente', :b1) as p_g \gset
select tests.prob('2026-12-06 10:00-03', 'buraco', 'expirado', :b1) as p_h \gset
-- recusas de antes da auditoria: só as colunas
select tests.prob('2026-12-07 09:00-03', 'buraco', 'pendente', :b1) as p_i \gset
update problemas set analise_recusada_em = '2026-12-07 12:00-03' where id = :'p_i';
select tests.prob('2026-12-07 10:00-03', 'buraco', 'aberto', :b1) as p_j \gset
update problemas set status = 'expirado' where id = :'p_j';
update ciclos set fim = '2026-12-08 12:00-03' where problema_id = :'p_j';
-- reaberto: ciclo 1 consertado em 09/12, ciclo 2 aberto
select tests.prob('2026-12-08 09:00-03', 'iluminacao', 'aberto', :b2) as p_l \gset
update ciclos set fim = '2026-12-09 09:00-03', limiar_resolucao = 3 where problema_id = :'p_l';
insert into ciclos (problema_id, numero, inicio) values (:'p_l', 2, '2026-12-10 09:00-03');
update problemas set ciclo_atual = 2 where id = :'p_l';
select tests.prob('2026-12-04 09:00-03', 'iluminacao', 'aberto', null) as p_n \gset
-- outra coorte: conserto dentro do período
select tests.prob('2026-11-20 00:00-03', 'buraco', 'resolvido', :b1, 12.5) as p_o \gset
select tests.prob('2026-11-25 09:00-03', 'buraco', 'aberto', :b1) as p_p \gset
select '{"de":"2026-12-01","ate":"2026-12-10"}' as f \gset
select tests.ator(:'u_geral');
create temp table g as select admin_painel_geral(:'f') as j;

select is((select tests.sit(id) from problemas where id = :'p_i'), 'recusado', 'recusa sem auditoria conta como recusada');
select is((select tests.sit(id) from problemas where id = :'p_j'), 'recusado', 'falso sem auditoria conta como recusado');
select set_eq(format('select problema_id from app.admin_recorte(%L)', :'f'),
  array[:'p_a', :'p_c', :'p_e', :'p_f', :'p_g', :'p_h', :'p_l', :'p_n']::uuid[],
  'recorte: 00h00 entra, 23h59 da véspera e 00h00 do dia seguinte não; recusados fora; reaberto uma vez');
select is((select problema_id from app.admin_recorte('{"de":"2026-12-10","ate":"2026-12-10"}')), :'p_c'::uuid, 'recorte: 23h59 pertence ao dia');
select is((select count(*)::int from app.admin_recorte('{"de":"2026-11-30","ate":"2026-11-30"}')), 1, 'recorte: 23h59m59 da véspera pertence à véspera');
select is((select dias_conserto from app.admin_recorte(:'f') where problema_id = :'p_l'), null::numeric, 'recorte: reaberto não tem dias de conserto');
select is((select j->'atual' from g),
  '{"recebidos":8,"abertos":3,"validacao":1,"resolvidos":3,"expirados":1,"tempo_medio":3.0,"tempo_mediano":2.0}'::jsonb, 'geral: indicadores');
select is((select j->'anterior' from g),
  '{"recebidos":2,"abertos":2,"validacao":0,"resolvidos":0,"expirados":0,"tempo_medio":null,"tempo_mediano":null}'::jsonb, 'geral: período anterior');
select is((select j->'periodo_anterior' from g), '{"de":"2026-11-21","ate":"2026-11-30"}'::jsonb, 'geral: anterior com a mesma duração, logo antes');
select is((select j->'comparavel' from g), 'true'::jsonb, 'geral: comparável');
select is((select j->'motivo_sem_comparacao' from g), 'null'::jsonb, 'geral: sem motivo quando compara');
select is((select j->'variacao' from g),
  '{"recebidos":300.0,"abertos":50.0,"validacao":null,"resolvidos":null,"expirados":null}'::jsonb, 'geral: variação nula com base zero');
select is((select (j->>'consertos_no_periodo')::int from g), 3, 'geral: consertos do período de qualquer coorte, sem o falso');
select is((select j->>'inicio_dados' from g), '2026-11-20', 'geral: início dos dados');
select is((select j->'por_categoria' from g),
  '[{"categoria":"buraco","total":5,"pct":62.5},{"categoria":"iluminacao","total":2,"pct":25.0},{"categoria":"mato_alto","total":1,"pct":12.5}]'::jsonb, 'geral: por categoria');
select is((select j->'por_bairro' from g), (select jsonb_build_array(
    jsonb_build_object('bairro_id', :b1, 'nome', (select nome from bairros where id = :b1), 'total', 4, 'pct', 50.0),
    jsonb_build_object('bairro_id', :b2, 'nome', (select nome from bairros where id = :b2), 'total', 3, 'pct', 37.5),
    jsonb_build_object('bairro_id', null, 'nome', null, 'total', 1, 'pct', 12.5))), 'geral: por bairro, com o sem bairro');

-- comparação: a borda do início dos dados e a base zero
select is(admin_painel_geral('{"de":"2026-11-30","ate":"2026-12-09"}')->'comparavel', 'true'::jsonb, 'comparação: anterior começa no primeiro dia dos dados');
select is(admin_painel_geral('{"de":"2026-11-30","ate":"2026-12-10"}')->'anterior', 'null'::jsonb, 'comparação: anterior começa um dia antes dos dados');
select is(admin_painel_geral('{"de":"2026-11-30","ate":"2026-12-10"}')->'variacao'->'recebidos', 'null'::jsonb, 'comparação: sem variação');
select is(admin_painel_geral('{"de":"2026-11-30","ate":"2026-12-10"}')->>'motivo_sem_comparacao', 'antes_do_inicio', 'comparação: motivo início');
select is(admin_painel_geral('{"de":"2026-12-01","ate":"2026-12-10","categoria":"mato_alto"}')->>'motivo_sem_comparacao', 'base_zero', 'comparação: motivo base zero');
select is(admin_painel_geral('{"de":"2026-12-01","ate":"2026-12-10","categoria":"mato_alto"}')->'comparavel', 'false'::jsonb, 'comparação: base zero não compara');
select is((admin_painel_geral('{"de":"2026-12-01","ate":"2026-12-10","categoria":"mato_alto"}')->>'consertos_no_periodo')::int, 0, 'consertos: seguem a categoria');
select is((admin_painel_geral('{"de":"2026-12-01","ate":"2026-12-10","situacao":"expirado"}')->'atual'->>'recebidos')::int, 1, 'filtro: situação expirado');
select is((admin_painel_geral('{"de":"2026-12-01","ate":"2026-12-10","situacao":"aberto"}')->>'consertos_no_periodo')::int, 3, 'consertos: não seguem a situação');
select is((admin_painel_geral(format('{"de":"2026-12-01","ate":"2026-12-10","bairro":%s}', :b2)::jsonb)->'atual'->>'recebidos')::int, 3, 'filtro: bairro');

-- ===== série =====
select is(jsonb_array_length(admin_painel_serie(:'f', 1)), 10, 'série: um dia por caixa');
select is(admin_painel_serie(:'f', 7),
  '[{"de":"2026-12-01","ate":"2026-12-03","parcial":true,"recebidos":1,"resolvidos":0,"anterior":0},
    {"de":"2026-12-04","ate":"2026-12-10","parcial":false,"recebidos":7,"resolvidos":3,"anterior":2}]'::jsonb, 'série: caixas de 7 a partir de ate para trás');
select is(admin_painel_serie(:'f', 30),
  '[{"de":"2026-12-01","ate":"2026-12-10","parcial":true,"recebidos":8,"resolvidos":3,"anterior":2}]'::jsonb, 'série: uma caixa só');
select is(admin_painel_serie('{"de":"2026-11-30","ate":"2026-12-10"}', 30)->0->'anterior', 'null'::jsonb, 'série: anterior nulo sem comparação');
select is((select sum((x->>'recebidos')::int)::int from jsonb_array_elements(admin_painel_serie(:'f', 1)) x), 8, 'série: soma = recebidos');
select is((select count(*)::int from jsonb_array_elements(admin_painel_serie(:'f', 1)) x where (x->>'parcial')::boolean), 0, 'série: passo 1 nunca é parcial');
select is((select count(*)::int from jsonb_array_elements(admin_painel_serie('{"de":"2026-12-04","ate":"2026-12-17"}', 7)) x where (x->>'parcial')::boolean), 0,
  'série: período múltiplo do passo não tem parcial');
select throws_ok($$ select admin_painel_serie('{}', 5) $$, 'P0001', 'parametros_invalidos', 'série: passo');
select throws_ok($$ select admin_painel_serie('{}', null) $$, 'P0001', 'parametros_invalidos', 'série: passo nulo');

-- ===== últimas =====
create function tests.ult(p_ordem text, p_dir int, p_limite int default 20) returns uuid[] language sql as $$
  select array_agg((x->>'problema_id')::uuid order by o)
    from jsonb_array_elements(admin_painel_ultimas('{"de":"2026-12-01","ate":"2026-12-10"}', p_ordem, p_dir, p_limite)) with ordinality t(x, o)
$$;
select is(jsonb_array_length(admin_painel_ultimas(:'f', 'protocolo', -1)), 5, 'últimas: 5 por padrão');
select is(tests.ult('protocolo', -1, 2), array[:'p_n', :'p_l']::uuid[], 'últimas: protocolo');
select is(tests.ult('registro', 1, 2), array[:'p_a', :'p_n']::uuid[], 'últimas: registro crescente');
select is((tests.ult('dias', -1))[1:4], array[:'p_f', :'p_c', :'p_e', :'p_n']::uuid[], 'últimas: dias, sem conserto no fim');
select is((tests.ult('dias', 1))[1:4], array[:'p_e', :'p_c', :'p_f', :'p_n']::uuid[], 'últimas: dias crescente, sem conserto no fim');
select is((tests.ult('categoria', -1))[1:3], array[:'p_c', :'p_n', :'p_l']::uuid[], 'últimas: categoria com desempate por protocolo');
select is((tests.ult('situacao', 1))[1:4], array[:'p_n', :'p_l', :'p_a', :'p_g']::uuid[], 'últimas: situação na ordem do painel');
select is((tests.ult('bairro', 1))[8], :'p_n'::uuid, 'últimas: sem bairro no fim');
select is((select array_agg(k order by k) from jsonb_object_keys(admin_painel_ultimas(:'f', 'protocolo', -1, 1)->0) k),
  array['bairro','bairro_id','categoria','criado_em','dias_conserto','em_analise','problema_id','protocolo','protocolo_texto','resolvido_em','situacao'],
  'últimas: só estes campos (sem ponto nem conta)');
select throws_ok($$ select admin_painel_ultimas('{}', 'protocolo', 1, 21) $$, 'P0001', 'parametros_invalidos', 'últimas: no máximo 20');
select throws_ok($$ select admin_painel_ultimas('{}', 'id; drop', 1, 5) $$, 'P0001', 'parametros_invalidos', 'últimas: ordem');
select throws_ok($$ select admin_painel_ultimas('{}', 'dias', 0, 5) $$, 'P0001', 'parametros_invalidos', 'últimas: direção');

-- ===== portão =====
create table tests.rpc (cmd text);
insert into tests.rpc values ($$ select admin_painel_geral('{}') $$), ($$ select admin_painel_serie('{}', 1) $$),
  ($$ select admin_painel_ultimas('{}', 'protocolo', -1, 5) $$);
grant select on tests.rpc to anon, authenticated;
select tests.como(:'u_geral');
select lives_ok(cmd, 'portão: geral R ' || cmd) from tests.rpc;
select throws_ok($$ select app.admin_recorte('{}') $$, '42501', null, 'portão: o recorte interno não abre para conta logada');
select tests.como(:'u_sem');
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: Personalizado sem geral ' || cmd) from tests.rpc;
select tests.como(:'u_cid');
select throws_ok(cmd, 'P0001', 'sem_permissao', 'portão: cidadão ' || cmd) from tests.rpc;
select tests.como_aal1(:'u_geral');
select throws_ok(cmd, 'P0001', 'mfa_necessario', 'portão: aal1 ' || cmd) from tests.rpc;
select tests.como_anon();
select throws_ok(cmd, '42501', null, 'portão: visitante ' || cmd) from tests.rpc;
select tests.como_admin_db();
update app.admin_equipe set ativo = false where id = :'m_geral';
select tests.como(:'u_geral');
select throws_ok(cmd, 'P0001', 'membro_inativo', 'portão: desativado ' || cmd) from tests.rpc;

select * from finish();
rollback;
