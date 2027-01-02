begin;
\ir _helpers.psql
select plan(195);

-- Exportação da Moderação e de Penalidades (lote 08, aprovada em 25/12/2026): as mesmas linhas da tela, em todas as páginas, só com a letra X, sem
-- e-mail, nome do Google ou conta excluída, e sem guardar o texto da busca.
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave = 'admin_exige_mfa';
update config set valor = 100000 where chave in ('obs_rajada_acoes', 'obs_confirmacoes_dia');

create function tests.membro(p_uid uuid, p_nome text, p_matriz jsonb) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  select p_uid, u.email, p_nome, 'personalizado', 'vinculado' from auth.users u where u.id = p_uid returning id into v_id;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select v_id, e.key, true, e.value ~ 'W', e.value ~ 'X' from jsonb_each_text(p_matriz) e;
  return v_id;
end; $$;
create function tests.id(p_apelido text) returns uuid language sql stable security definer as $$ select id from public.perfis where apelido = p_apelido::extensions.citext $$;
create function tests.ator(p_apelido text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', tests.id(p_apelido), 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function tests.erro(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return case when sqlstate = 'P0001' then sqlerrm else sqlstate end;
end; $$;
create function tests.erro_como(p_apelido text, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $$
declare v text;
begin
  if p_apelido is null then perform tests.como_anon(); else perform tests.como(tests.id(p_apelido), p_aal); end if;
  v := tests.erro(p_sql);
  perform tests.como_admin_db();
  return v;
end; $$;
create function tests.prob(p_criado timestamptz, p_cat public.categoria, p_status public.status_problema, p_bairro int, p_motivo text default null) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em, em_analise, analise_motivo)
  values (p_cat, app.ponto_de(tests.lat(0), tests.lng()), p_bairro, p_status, p_criado, case when p_status <> 'pendente' then p_criado end, p_motivo is not null, p_motivo) returning id into v_id;
  insert into public.ciclos (problema_id, numero, inicio) values (v_id, 1, p_criado);
  return v_id;
end; $$;
create function tests.relato(p_problema uuid, p_quem text) returns uuid language sql as $$
  insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, criado_em)
  select pr.id, 1, tests.id(p_quem), pr.categoria, pr.ponto, 'Rua Secreta 69', pr.criado_em from public.problemas pr where pr.id = p_problema returning id
$$;
create function tests.sinal(p_quem text, p_regra text, p_detalhe jsonb, p_em timestamptz) returns uuid language sql as $$
  insert into public.sinais_suspeita (usuario_id, regra, detalhe, criado_em) values (tests.id(p_quem), p_regra, p_detalhe, p_em) returning id
$$;
create function tests.decidir(p uuid, p_dec text) returns jsonb language sql as $$
  select admin_decidir_problema(pr.id, pr.analise_motivo, p_dec, 'Motivo-da-equipe', app.problema_estado(pr), gen_random_uuid()) from public.problemas pr where pr.id = p
$$;
create function tests.decidir_conta(p_quem text, p_dec text) returns jsonb language sql as $$
  select admin_decidir_conta(pf.id, p_dec, 'Motivo-da-equipe', (select array_agg(s.sinal_id) from app.sinais_pendentes() s where s.usuario_id = pf.id), app.conta_estado(pf), gen_random_uuid()) from public.perfis pf where pf.apelido = p_quem::extensions.citext
$$;
-- uma exportação inteira, em páginas de p_tam
create function tests.exp(p_area text, p_f jsonb default '{}', p_tam int default 1000) returns jsonb language plpgsql as $$
declare v_op uuid := gen_random_uuid(); v_tipo text := case p_area when 'moderacao' then 'fila' else p_area end; v jsonb; r jsonb := '[]'; i int := 1; v_imp text;
begin
  perform admin_exportacao_registrar(v_op, p_area, v_tipo, 'csv', p_f, 'solicitada', null);
  loop
    v := admin_exportar(v_op, p_area, v_tipo, i, p_tam);
    if v_imp is distinct from v->>'impressao' and i > 1 then raise exception 'impressao mudou'; end if;
    v_imp := v->>'impressao';
    r := r || (v->'linhas');
    exit when i >= (v->>'paginas')::int;
    i := i + 1;
  end loop;
  if jsonb_array_length(r) <> (v->>'total')::int then raise exception 'total diferente das páginas'; end if;
  return v || jsonb_build_object('linhas', r);
end; $$;
-- a tela, em todas as páginas, com os nomes do arquivo
create function tests.tela_fila(p_f jsonb) returns jsonb language plpgsql as $$
declare v jsonb; r jsonb := '[]'; i int := 1; v_aba text := coalesce(p_f->>'aba', 'pendentes');
begin
  loop
    v := admin_fila_listar(p_f, v_aba, p_f->>'tipo', coalesce(p_f->>'ordem', 'recentes'), i);
    exit when jsonb_array_length(v->'itens') = 0;
    r := r || (select jsonb_agg(jsonb_build_object(
      'protocolo', app.protocolo_texto((x->'problema'->>'protocolo')::bigint), 'categoria', x->'problema'->>'categoria', 'situacao', x->'problema'->>'situacao',
      'bairro', case when coalesce(x->'problema', 'null') = 'null' then '' else x->'problema'->>'bairro' end,
      'conta', case when x->'conta'->>'excluida' = 'true' then 'Conta excluída' else x->'conta'->>'conta_id' end, 'apelido', x->'conta'->>'apelido',
      'causa', coalesce(x->>'causa_detalhe_rotulo', x->>'causa_rotulo'),
      -- o nome que a tela escreve quando a decisão não gravou o dela (ACOES, em moderacao.js)
      'decisao', case v_aba when 'pendentes' then 'Pendente' else coalesce(x->>'rotulo', '{"aprovacao":"Aprovado","recusa":"Recusado","suspensao":"Conta suspensa","banimento":"Conta banida"}'::jsonb->>(x->>'acao'), 'Decisão da equipe') end, 'decidido_em', case v_aba when 'historico' then x->'criado_em' end)
      || case v_aba when 'pendentes' then jsonb_build_object('data_fila', app.dia_local((x->>'data_fila')::timestamptz)) else '{}' end order by o) from jsonb_array_elements(v->'itens') with ordinality t(x, o));
    i := i + 1;
  end loop;
  return r;
end; $$;
create function tests.tela_pen(p_f jsonb) returns jsonb language plpgsql as $$
declare v jsonb; r jsonb := '[]'; i int := 1;
begin
  loop
    v := admin_penalidades_listar(p_f, i);
    exit when jsonb_array_length(v->'itens') = 0;
    r := r || (select jsonb_agg(jsonb_build_object('conta', x->'conta'->'conta_id', 'apelido', x->'conta'->'apelido', 'penalidade', case x->>'tipo' when 'suspensao' then 'Suspensão' else 'Banimento' end,
      'motivo', x->'motivo', 'inicio', x->'inicio', 'termina_em', x->'termina_em', 'situacao', initcap(x->>'situacao'), 'revertida_em', x->'revertida_em', 'motivo_reversao', x->'motivo_reversao') order by o)
      from jsonb_array_elements(v->'itens') with ordinality t(x, o));
    i := i + 1;
  end loop;
  return r;
end; $$;

select tests.criar_usuario(x, true, '2026-01-01 12:00-03') from unnest(array['tudo69', 'ler69', 'modx69', 'penx69', 'fora69', 'saiu69', 'semlista69', 'Ana_69', 'Bia_69', 'Caio_69', 'Davi_69', 'Edu_69', 'Some_69', 'Sumiu_69']) x;
update auth.users set raw_user_meta_data = '{"full_name":"Nome Google Secreto"}' where id in (select id from perfis);
select tests.membro(tests.id('tudo69'), 'Equipe Secreta', '{"lista":"RX","moderacao":"RWX","penalidades":"RWX"}');
select tests.membro(tests.id('ler69'), 'Lê', '{"lista":"RWX","moderacao":"RW","penalidades":"RW"}');
select tests.membro(tests.id('modx69'), 'Só moderação', '{"lista":"R","moderacao":"RX"}');
select tests.membro(tests.id('penx69'), 'Só penalidades', '{"penalidades":"RX"}');
select tests.membro(tests.id('fora69'), 'Outras', '{"geral":"RX","mapa":"RX","lista":"RWX","comunidade":"RX","estatisticas":"RX","relatorios":"RX","configuracoes":"RW"}');
select tests.membro(tests.id('semlista69'), 'Sem lista', '{"moderacao":"RX"}');
select tests.membro(tests.id('saiu69'), 'Saiu', '{"lista":"R","moderacao":"RX","penalidades":"RX"}') as m_saiu \gset
update app.admin_equipe set ativo = false where id = :'m_saiu';
insert into bairros (id, nome) values (9691, 'Jardim Ângela'), (9692, 'Vila Rami');

-- ===== a fila =====
select tests.prob('2026-06-01 10:00-03', 'buraco', 'pendente', 9691, 'publicacao') as p1 \gset
insert into app.analise_causa (problema_id, causa) values (:'p1', 'contas_novas');
select tests.prob('2026-12-11 23:30-03', 'arvore', 'aberto', null, 'verificacao') as p2 \gset
select tests.prob('2026-12-12 10:00-03', 'iluminacao', 'aberto', 9692) as p3 \gset
insert into denuncias (relato_id, usuario_id, motivo, criado_em) values (tests.relato(:'p3', 'Ana_69'), tests.id('Bia_69'), 'Denuncia-secreta', '2026-12-13 12:00-03');
select tests.prob('2026-12-14 10:00-03', 'calcada', 'aberto', 9691) as p4 \gset
select tests.relato(:'p4', 'Caio_69');
update perfis set em_observacao = true, observacao_desde = '2026-12-15 09:00-03' where apelido in ('Caio_69', 'Davi_69', 'Some_69');
select tests.sinal('Caio_69', 'rajada', '{"acoes":6,"minutos":3}', '2026-12-15 09:00-03'), tests.sinal('Davi_69', 'confirmacao_em_massa', '{"confirmacoes":7}', '2026-12-16 09:00-03'),
       tests.sinal('Edu_69', 'problema_falso', jsonb_build_object('problema', :'p4'), '2026-12-17 09:00-03'), tests.sinal('Some_69', 'rajada', '{"acoes":9,"minutos":3}', '2026-12-18 09:00-03');
select tests.prob('2026-12-01 10:00-03'::timestamptz + interval '1 hour' * (i / 2), 'outros', 'aberto', case when i % 2 = 0 then 9691 else 9692 end, 'verificacao') from generate_series(1, 12) i;

select tests.ator('tudo69');
create temp table ff (nome text, f jsonb);
insert into ff values ('padrão', '{}'), ('antigas', '{"ordem":"antigas"}'), ('contas', '{"tipo":"conta"}'), ('validação', '{"tipo":"validacao","ordem":"antigas"}'), ('denúncia', '{"tipo":"denuncia"}'), ('fraude', '{"tipo":"fraude"}'),
  ('bairro', '{"bairro":9691}'), ('categoria', '{"categoria":"arvore"}'), ('busca por causa', '{"busca":"contas novas"}'), ('busca por apelido', '{"busca":"caio_69"}'), ('período não corta', '{"de":"2026-12-20"}');
select is(tests.exp('moderacao', f)->'linhas', tests.tela_fila(f), 'fila, as linhas da tela na mesma ordem: ' || nome) from ff;
select ok(jsonb_array_length(tests.exp('moderacao', f)->'linhas') > 0, 'fila, não passa por estar vazia: ' || nome) from ff;
select is(tests.exp('moderacao', '{}', 3)->'linhas', tests.exp('moderacao')->'linhas', 'fila: em páginas de 3, o mesmo, com uma impressão só');
select is((tests.exp('moderacao')->>'total')::int, (admin_fila_listar('{}', 'pendentes', null, 'recentes', 1)->>'total')::int, 'fila: o total da tela');
select is((select jsonb_agg(c->'rotulo') from jsonb_array_elements(tests.exp('moderacao')->'colunas') c), '["Protocolo","Conta","Apelido","Data do alerta ou do registro","Categoria","Bairro","Situação","Motivo do alerta","Decisão","Data da decisão"]'::jsonb, 'fila: as colunas do kit, com o apelido');
select is((select l - 'protocolo' from jsonb_array_elements(tests.exp('moderacao')->'linhas') l where l->>'causa' = 'Só contas novas'),
  '{"conta":null,"apelido":null,"data_fila":"2026-06-01","categoria":"buraco","bairro":"Jardim Ângela","situacao":"validacao","causa":"Só contas novas","decisao":"Pendente","decidido_em":null}'::jsonb, 'fila: a causa específica, e a pendência antiga entra');
select is((select (l->'data_fila', l->'bairro')::text from jsonb_array_elements(tests.exp('moderacao')->'linhas') l where l->>'categoria' = 'arvore'), '("""2026-12-11""",null)', 'fila: o dia de Jundiaí; ocorrência sem bairro vem nula');
select is((select (l->'protocolo', l->'bairro', l->'categoria', l->'situacao', l->'conta')::text from jsonb_array_elements(tests.exp('moderacao')->'linhas') l where l->>'apelido' = 'Davi_69'), format('(null,"""""",null,null,"""%s""")', tests.id('Davi_69')), 'fila: conta sem ocorrência ligada, bairro vazio e não "sem bairro"');
select ok((select bool_and(l ? c) from jsonb_array_elements(tests.exp('moderacao')->'linhas') l, (select x->>'chave' as c from jsonb_array_elements(tests.exp('moderacao')->'colunas') x) k)
      and (select bool_and((select count(*) from jsonb_object_keys(l)) = 10) from jsonb_array_elements(tests.exp('moderacao')->'linhas') l), 'fila: as linhas só têm as colunas anunciadas');

-- ===== as decisões =====
select tests.exp('moderacao')->>'impressao' as i0 \gset
select tests.em('2026-12-20 10:00-03');
select tests.decidir(:'p1', 'recusar'), tests.decidir(:'p2', 'continua') \g /dev/null
select tests.em('2026-12-20 23:30-03');
select tests.decidir_conta('Caio_69', 'liberar'), tests.decidir_conta('Some_69', 'liberar') \g /dev/null
select tests.em('2026-12-21 11:00-03');
select tests.decidir(id, 'continua') from problemas where categoria = 'outros' \g /dev/null
select admin_penalidade_aplicar(tests.id('Davi_69'), 'suspensao', 5, 'Motivo-da-sancao', gen_random_uuid()) \g /dev/null
select tests.em('2026-12-22 15:30-03');
select isnt(tests.exp('moderacao')->>'impressao', :'i0', 'fila: outra impressão depois das decisões');
create temp table fh as select nome, f || '{"aba":"historico"}' as f from ff where nome not in ('denúncia', 'fraude', 'período não corta')
  union all values ('um dia', '{"aba":"historico","de":"2026-12-20","ate":"2026-12-20"}'::jsonb), ('busca no motivo', '{"aba":"historico","busca":"motivo-da-equipe"}'), ('número da conta', jsonb_build_object('aba', 'historico', 'busca', '#' || left(tests.id('Caio_69')::text, 8)));
select is(tests.exp('moderacao', f)->'linhas', tests.tela_fila(f), 'histórico, as linhas da tela na mesma ordem: ' || nome) from fh;
select ok(jsonb_array_length(tests.exp('moderacao', f)->'linhas') > 0, 'histórico, não passa por estar vazio: ' || nome) from fh;
select is((tests.exp('moderacao', '{"aba":"historico","de":"2026-12-20","ate":"2026-12-20"}')->>'total')::int, 4, 'histórico: 23h30 ainda é o mesmo dia');
select is(tests.exp('moderacao', '{"aba":"historico","de":"2026-12-22"}')->'linhas', '[]'::jsonb, 'histórico: o período vale');
select is((select jsonb_agg(c->'chave') from jsonb_array_elements(tests.exp('moderacao', '{"aba":"historico"}')->'colunas') c), '["protocolo","conta","apelido","categoria","bairro","situacao","causa","decisao","decidido_em"]'::jsonb, 'histórico: sem a data de entrada na fila, que não é gravada');
select is((select l->>'causa' || ' | ' || (l->>'decisao') from jsonb_array_elements(tests.exp('moderacao', '{"aba":"historico"}')->'linhas') l where l->>'categoria' = 'buraco'), 'Só contas novas | ' || (select contexto->>'rotulo' from app.admin_auditoria where acao = 'recusa'), 'histórico: a causa e a decisão');

savepoint sem_nome;
insert into app.admin_auditoria (acao, area, objeto_tipo, objeto_id, protocolo, contexto, criado_em)
select a, 'moderacao', 'conta', tests.id('Edu_69')::text, null, '{"origem":"painel","item":"conta:x","causa":"rajada"}', '2026-12-19 10:00-03'::timestamptz + interval '1 minute' * o from unnest(array['aprovacao', 'recusa', 'decisao', 'suspensao', 'banimento']) with ordinality t(a, o);
select is((select jsonb_agg(l->'decisao' order by o) from jsonb_array_elements(tests.exp('moderacao', '{"aba":"historico","ordem":"antigas","de":"2026-12-19","ate":"2026-12-19"}')->'linhas') with ordinality t(l, o)),
  '["Aprovado","Recusado","Decisão da equipe","Conta suspensa","Conta banida"]'::jsonb, 'histórico: a decisão sem nome gravado leva o nome que a tela dá');
select is(tests.exp('moderacao', '{"aba":"historico"}')->'linhas', tests.tela_fila('{"aba":"historico"}'), 'histórico: também sem nome gravado, igual à tela');
rollback to savepoint sem_nome;

-- ===== penalidades =====
select tests.em('2026-12-10 10:00-03');
select admin_penalidade_aplicar(tests.id('Ana_69'), 'suspensao', 2, 'Motivo-vencida', gen_random_uuid()) \g /dev/null
select tests.em('2026-12-20 10:00-03');
select admin_penalidade_aplicar(tests.id('Bia_69'), 'suspensao', 30, 'Motivo-antes', gen_random_uuid()) \g /dev/null
select admin_penalidade_aplicar(tests.id('Bia_69'), 'banimento', null, 'Motivo-ban', gen_random_uuid()) \g /dev/null
select admin_penalidade_aplicar(tests.id('Edu_69'), 'suspensao', 3, '=1+1 repetição', gen_random_uuid()) \g /dev/null
select admin_penalidade_aplicar(tests.id('Sumiu_69'), 'suspensao', 30, 'Motivo-sumiu', gen_random_uuid()) \g /dev/null
select admin_penalidade_aplicar(tests.id('Caio_69'), 'suspensao', 9, 'Motivo-engano', gen_random_uuid()) as r \gset
select tests.em('2026-12-21 10:00-03');
select admin_penalidade_reverter((:'r'::jsonb->>'penalidade_id')::bigint, 'Motivo-reversão', (:'r'::jsonb->>'versao')::int, gen_random_uuid()) \g /dev/null
insert into app.penalidades (usuario_id, tipo, dias, inicio, termina_em, motivo, encerrada_em, encerrada_motivo)
select tests.id('Ana_69'), 'suspensao', 1, d, d + interval '1 day', 'Antiga', d + interval '1 day', 'expirou' from generate_series(1, 12) i, lateral (select '2026-02-01 12:00-03'::timestamptz + interval '3 days' * (i / 2) as d) t;
select tests.em('2026-12-22 15:30-03');
create temp table fp (nome text, f jsonb);
insert into fp select a || ', ' || o, jsonb_build_object('aba', a, 'ordem', o) from unnest(array['ativas', 'suspensas', 'banidas', 'encerradas', 'expiram_24h', 'revertidas']) a, unnest(array['recentes', 'vencimento']) o;
insert into fp values ('padrão', '{}'), ('busca no motivo', '{"aba":"encerradas","busca":"ANTIGA"}'), ('busca na reversão', '{"aba":"revertidas","busca":"reversao"}'), ('busca por apelido', '{"busca":"bia_69"}'),
  ('número curto', jsonb_build_object('busca', '#' || left(tests.id('Bia_69')::text, 8))), ('número inteiro', jsonb_build_object('busca', '#' || tests.id('Bia_69')));
select is(tests.exp('penalidades', f)->'linhas', tests.tela_pen(f), 'penalidades, as linhas da tela na mesma ordem: ' || nome) from fp;
select ok(jsonb_array_length(tests.exp('penalidades', f)->'linhas') > 0, 'penalidades, não passa por estar vazia: ' || nome) from fp;
select is(tests.exp('penalidades', '{"busca":"#"}')->'linhas', '[]'::jsonb, 'penalidades: só "#" não acha ninguém');
select is(tests.exp('penalidades', '{"aba":"encerradas"}', 4)->'linhas', tests.exp('penalidades', '{"aba":"encerradas"}')->'linhas', 'penalidades: em páginas de 4, o mesmo');
select is((select jsonb_agg(c->'rotulo') from jsonb_array_elements(tests.exp('penalidades')->'colunas') c), '["Conta","Apelido","Penalidade","Motivo","Aplicada em","Fim previsto","Situação","Revertida em","Motivo da reversão"]'::jsonb, 'penalidades: as colunas do kit, com o apelido');
select is(tests.exp('penalidades', '{"aba":"banidas"}')->'linhas'->0, jsonb_build_object('conta', tests.id('Bia_69'), 'apelido', 'Bia_69', 'penalidade', 'Banimento', 'motivo', 'Motivo-ban', 'inicio', '2026-12-20 10:00-03'::timestamptz, 'termina_em', null,
  'situacao', 'Ativa', 'revertida_em', null, 'motivo_reversao', null), 'penalidades: banimento, sem prazo');
select is((select (l->>'situacao', l->>'motivo_reversao', (l->>'revertida_em')::timestamptz = '2026-12-21 10:00-03')::text from jsonb_array_elements(tests.exp('penalidades', '{"aba":"revertidas"}')->'linhas') l), '(Revertida,Motivo-reversão,t)', 'penalidades: a reversão e o motivo dela');
select is((select string_agg(l->>'motivo', ',' order by o) from jsonb_array_elements(tests.exp('penalidades', '{"aba":"encerradas"}')->'linhas') with ordinality t(l, o) where l->>'motivo' <> 'Antiga'), 'Motivo-engano,Motivo-antes,Motivo-vencida', 'penalidades: encerrada junta a vencida, a substituída e a revertida');

select is((select array_agg(l->'termina_em' order by o) from jsonb_array_elements(tests.exp('penalidades', '{"ordem":"vencimento"}')->'linhas') with ordinality t(l, o)),
  (select array_agg(l->'termina_em' order by (l->>'termina_em')::timestamptz nulls last) from jsonb_array_elements(tests.exp('penalidades')->'linhas') l), 'penalidades por vencimento: a que termina antes primeiro, e o banimento no fim');

-- ===== a conta que se exclui =====
select tests.id('Some_69') as u_some \gset
select tests.id('Sumiu_69') as u_sumiu \gset
select ok(strpos(tests.exp('moderacao', '{"aba":"historico"}')::text, 'Some_69') > 0 and strpos(tests.exp('penalidades')::text, 'Sumiu_69') > 0, 'antes de se excluir, as duas aparecem');
select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true), excluir_minha_conta() from unnest(array[:'u_some', :'u_sumiu']::uuid[]) u;
select tests.ator('tudo69');
create temp table saida as select tests.exp('moderacao')::text || tests.exp('moderacao', '{"aba":"historico"}')::text as m,
  (select string_agg(tests.exp('penalidades', f)::text, '') from fp) as p;
select ok(strpos(m || p, x) = 0, 'conta excluída: nem o número, nem o apelido') from saida, unnest(array[:'u_some', :'u_sumiu', left(:'u_some', 8), 'Some_69', 'Sumiu_69', 'Motivo-sumiu']) x;
select is((select jsonb_agg(l - 'decidido_em') from jsonb_array_elements(tests.exp('moderacao', '{"aba":"historico"}')->'linhas') l where l->>'conta' = 'Conta excluída'),
  '[{"protocolo":null,"conta":"Conta excluída","apelido":null,"categoria":null,"bairro":"","situacao":null,"causa":"Ações em sequência","decisao":"Conta liberada"}]'::jsonb, 'conta excluída: a decisão fica, sem dizer de quem');
select is(tests.exp('moderacao', '{"aba":"historico"}')->'linhas', tests.tela_fila('{"aba":"historico"}'), 'conta excluída: igual à tela');
-- o que não sai
select is(strpos(m || p, x), 0, 'não sai: ' || x) from saida, unnest(array['@', 'Google', 'Equipe Secreta', 'Rua Secreta', 'Denuncia-secreta', 'latitude']) x;
select is(strpos(m, x), 0, 'moderação não leva o texto do motivo: ' || x) from saida, unnest(array['Motivo-da-equipe', 'Motivo-da-sancao']) x;

-- ===== o pedido, a auditoria e a busca =====
create function tests.reg(p_op uuid, p_area text, p_f jsonb, p_fase text default 'solicitada', p_n int default null) returns void language sql as $$
  select admin_exportacao_registrar(p_op, p_area, case p_area when 'moderacao' then 'fila' else p_area end, 'csv', p_f, p_fase, p_n)
$$;
select gen_random_uuid() as o1 \gset
select gen_random_uuid() as o2 \gset
select tests.reg(:'o1', 'moderacao', '{"aba":"historico","busca":"Caio_69"}') from generate_series(1, 2);
select tests.reg(:'o2', 'penalidades', '{"busca":"Bia_69"}');
select is((select jsonb_agg(contexto->'filtros') from app.admin_auditoria where operacao_id = :'o1'),
  '[{"de":"2026-11-23","ate":"2026-12-22","bairro":null,"categoria":null,"protocolo":null,"conta":null,"aba":"historico","tipo":null,"ordem":"recentes","com_busca":true}]'::jsonb, 'auditoria: uma linha, com os filtros e sem o texto da busca');
select gen_random_uuid() as o4 \gset
select tests.reg(:'o4', 'moderacao', '{"de":"2026-12-20","ate":"2026-12-21"}');
select is((select count(*)::int from app.admin_auditoria where operacao_id = :'o4' and coalesce(contexto->'filtros'->>'de', contexto->'filtros'->>'ate') is null), 1, 'auditoria: nas pendências, que o período não corta, ele não é registrado');
select is((select jsonb_agg(contexto->'filtros') from app.admin_auditoria where operacao_id = :'o2'), '[{"aba":"ativas","ordem":"recentes","conta":null,"com_busca":true}]'::jsonb, 'auditoria: penalidades, sem o texto da busca');
-- "#" e texto que não é número de conta: não acha ninguém nem se guarda, mas houve busca.
select gen_random_uuid() as o5 \gset
select gen_random_uuid() as o6 \gset
select tests.reg(:'o5', 'penalidades', '{"busca":"#Bia_69"}');
select tests.reg(:'o6', 'penalidades', '{}');
select is((select jsonb_agg(contexto->'filtros') from app.admin_auditoria where operacao_id = :'o5'), '[{"aba":"ativas","ordem":"recentes","conta":"","com_busca":true}]'::jsonb, 'auditoria: penalidades, "#" e texto é uma busca');
select is((select jsonb_agg(contexto->'filtros') from app.admin_auditoria where operacao_id = :'o6'), '[{"aba":"ativas","ordem":"recentes","conta":null,"com_busca":false}]'::jsonb, 'auditoria: penalidades, sem busca');
select is((admin_exportar(:'o1', 'moderacao', 'fila', 1)->>'total')::int, 1, 'a busca vale enquanto o pedido está aberto');
select is(tests.erro(format('select tests.reg(%L, %L, %L)', :'o1', 'moderacao', '{"aba":"historico"}')), 'operacao_reutilizada', 'operação: outros filtros não reaproveitam');
select is(tests.erro(format('select admin_exportar(%L, %L, %L, 1)', :'o1', 'penalidades', 'penalidades')), 'exportacao_nao_registrada', 'operação: não serve em outra área');
select tests.reg(o, a, '{}', 'concluida', 1) from (values (:'o1'::uuid, 'moderacao'), (:'o1'::uuid, 'moderacao'), (:'o2'::uuid, 'penalidades')) v(o, a);
select is((select array_agg(fase order by id) from app.admin_auditoria where operacao_id = :'o1'), array['solicitada', 'concluida'], 'operação: repetir a fase não duplica');
select is((select count(*)::int from app.admin_operacoes where operacao_id in (:'o1', :'o2') and (resultado::text ~* 'caio_69|bia_69' or resultado ? 'pedido')), 0, 'pedido encerrado: sem o texto da busca nem a impressão dele');
select is((select count(*)::int from app.admin_auditoria where acao = 'exportacao' and contexto::text ~* 'caio_69|bia_69'), 0, 'auditoria inteira das exportações: nenhum apelido');
select is(tests.erro(format('select admin_exportar(%L, %L, %L, 1)', :'o1', 'moderacao', 'fila')), 'exportacao_nao_registrada', 'operação: concluída não se lê de novo');
-- o pedido abandonado também perde o texto
delete from app.admin_operacoes where acao = 'exportacao';
select gen_random_uuid() as o3 \gset
select tests.reg(:'o3', 'penalidades', '{"busca":"Bia_69"}');
select tests.reg(gen_random_uuid(), 'moderacao', '{"busca":"Bia_69"}'), admin_exportacao_registrar(gen_random_uuid(), 'lista', 'all', 'csv', '{"busca":"buraco"}', 'solicitada', null);
update app.admin_operacoes set criado_em = app.agora() - interval '25 hours';
select is(app.limpar_exportacoes(), 2, 'limpeza: as duas áreas entram; a lista continua fora');
select is((select count(*)::int from app.admin_operacoes where resultado::text ~* 'bia_69'), 0, 'limpeza: nenhum apelido fica');
select is((select resultado->>'fim' from app.admin_operacoes where operacao_id = :'o3'), 'abandonada', 'limpeza: o pedido fica como abandonado');

select is(tests.erro(format('select tests.exp(%L, %L)', a, f)), 'parametros_invalidos', 'recusa: ' || a || ' ' || f) from (values
  ('moderacao', '{"aba":"x"}'), ('moderacao', '{"tipo":"x"}'), ('moderacao', '{"ordem":"vencimento"}'), ('moderacao', '[]'), ('moderacao', '{"bairro":999999}'), ('penalidades', '{"aba":"pendentes"}'), ('penalidades', '{"ordem":"antigas"}'),
  ('penalidades', '[]'), ('penalidades', jsonb_build_object('busca', repeat('x', 101))::text)) v(a, f);
select is(tests.erro('select admin_penalidades_listar(''{}'', 0)'), 'parametros_invalidos', 'a tela de penalidades continua recusando página zero');
select is(tests.erro(format('select admin_exportacao_registrar(gen_random_uuid(), %L, %L, %L, %L, %L, null)', a, t, 'csv', '{}', 'solicitada')), 'tipo_invalido', a || ' não tem ' || t) from (values ('moderacao', 'all'), ('moderacao', 'penalidades'), ('penalidades', 'fila'), ('lista', 'fila')) v(a, t);

-- "#" seguido de texto não é número de conta: não acha ninguém, e o texto também não fica guardado
delete from app.admin_operacoes where acao = 'exportacao';
select gen_random_uuid() as o5 \gset
select gen_random_uuid() as o6 \gset
select tests.reg(:'o5', 'penalidades', '{"busca":"#Bia_69"}'), tests.reg(:'o6', 'penalidades', '{"busca":"#Bia_69"}');
select is((admin_exportar(:'o5', 'penalidades', 'penalidades', 1)->>'total')::int, 0, 'penalidades: "#" com apelido não acha ninguém, como na tela');
select tests.reg(:'o5', 'penalidades', '{}', 'concluida', 0);
select is((select count(*)::int from app.admin_auditoria where operacao_id in (:'o5', :'o6') and contexto::text ~* 'bia_69'), 0, 'penalidades: "#" com apelido não fica na auditoria');
select is((select count(*)::int from app.admin_operacoes where operacao_id = :'o5' and resultado::text ~* 'bia_69'), 0, 'penalidades: nem no pedido concluído');
update app.admin_operacoes set criado_em = app.agora() - interval '25 hours' where operacao_id = :'o6';
select is(app.limpar_exportacoes(), 1, 'limpeza: o pedido com "#" entra');
select is((select count(*)::int from app.admin_operacoes where resultado::text ~* 'bia_69'), 0, 'penalidades: nem no pedido abandonado');
select is(app.penalidades_filtros(jsonb_build_object('busca', b))->'conta', to_jsonb(c), 'penalidades: número de conta em ' || b) from (values ('#ABCDEF12', 'abcdef12'), ('#abcdef12-3456-7890-abcd-ef1234567890', 'abcdef12-3456-7890-abcd-ef1234567890'),
  ('#abcdef1', ''), ('#abcdef123', ''), ('#', ''), ('# abcdef12', '')) v(b, c);
select is(tests.erro(format('select tests.exp(%L, %L, 1001)', a, '{}')), 'parametros_invalidos', a || ': até 1.000 linhas por página') from unnest(array['moderacao', 'penalidades']) a;

-- ===== portão =====
create temp table portoes as
  select a, format('select admin_exportacao_registrar(gen_random_uuid(), %L, %L, %L, %L, %L, null)', a, t, 'csv', '{}', 'solicitada') as comando, 'registrar' as passo from (values ('moderacao', 'fila'), ('penalidades', 'penalidades')) v(a, t)
  union all select a, format('select admin_exportar(gen_random_uuid(), %L, %L, 1, 10)', a, t), 'ler a página' from (values ('moderacao', 'fila'), ('penalidades', 'penalidades')) v(a, t);
grant select on portoes to anon, authenticated;
select is(tests.erro_como('ler69', comando), 'sem_permissao', 'ler e alterar não é exportar: ' || a || ', ' || passo) from portoes;
select is(tests.erro_como('fora69', comando), 'sem_permissao', 'X em outras áreas não vale: ' || a || ', ' || passo) from portoes;
select is(tests.erro_como('Ana_69', comando), 'sem_permissao', 'cidadão: ' || a || ', ' || passo) from portoes;
select is(tests.erro_como('saiu69', comando), 'membro_inativo', 'desativado: ' || a || ', ' || passo) from portoes;
select is(tests.erro_como('tudo69', comando, 'aal1'), 'mfa_necessario', 'aal1: ' || a || ', ' || passo) from portoes;
select is(tests.erro_como(null, comando), '42501', 'visitante: ' || a || ', ' || passo) from portoes;
select is(tests.erro_como('semlista69', comando), 'sem_permissao', 'a fila traz protocolos e exige lista R: ' || a || ', ' || passo) from portoes where a = 'moderacao';
select is(tests.erro_como('modx69', comando), case when a = 'penalidades' then 'sem_permissao' when passo = 'registrar' then 'ok' else 'exportacao_nao_registrada' end, 'só moderação X: ' || a || ', ' || passo) from portoes;
select is(tests.erro_como('penx69', comando), case when a = 'moderacao' then 'sem_permissao' when passo = 'registrar' then 'ok' else 'exportacao_nao_registrada' end, 'só penalidades X: ' || a || ', ' || passo) from portoes;
select is((select count(*)::int from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('moderacao_exportar_filtros', 'moderacao_linhas', 'moderacao_exportar', 'penalidades_filtros', 'penalidades_lista', 'penalidades_exportar', 'exportacao_com_busca')
              and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')), 7, 'funções internas: nenhum cliente executa');

select * from finish();
rollback;
