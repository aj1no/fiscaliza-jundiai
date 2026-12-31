begin;
\ir _helpers.psql
select plan(273);

-- Comunidade (lote 06): indicadores, diretório, bairros, perfil, atividades, emblemas e exportação. Do cidadão, só apelido e número
-- interno (D9), nunca o bairro mais frequente (D8).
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

select tests.criar_usuario(x, true, '2026-01-01 12:00-03')
  from unnest(array['tudo59', 'so59', 'mod59', 'pen59', 'x59', 'fora59', 'saiu59']) x;
select tests.membro(tests.id('tudo59'), 'Tudo', '{"comunidade":"RX","lista":"R","moderacao":"RW","penalidades":"RW"}');
select tests.membro(tests.id('so59'), 'Só comunidade', '{"comunidade":"R"}');
select tests.membro(tests.id('mod59'), 'Modera', '{"comunidade":"R","lista":"R","moderacao":"R"}');
select tests.membro(tests.id('pen59'), 'Penalidades', '{"comunidade":"R","penalidades":"R"}');
select tests.membro(tests.id('x59'), 'Exporta', '{"comunidade":"RX"}');
select tests.membro(tests.id('fora59'), 'Outras áreas', '{"geral":"RX","mapa":"RX","lista":"RWX","moderacao":"RWX","penalidades":"RWX","estatisticas":"RX","relatorios":"RX","configuracoes":"RW"}');
select tests.membro(tests.id('saiu59'), 'Saiu', '{"comunidade":"RX"}') as m_saiu \gset
update app.admin_equipe set ativo = false where id = :'m_saiu';

-- os moradores; os apelidos com %, # e \ não passam pelo aplicativo, mas a busca não pode tratá-los como curinga
select tests.criar_usuario(x, true, ts) from (values
  ('João_Ção', timestamptz '2026-02-01 12:00-03'), ('joao.b', '2026-02-02 12:00-03'), ('cem%ok', '2026-02-03 12:00-03'), ('cemXok', '2026-02-04 12:00-03'),
  ('sub_x59', '2026-02-05 12:00-03'), ('subax59', '2026-02-06 12:00-03'), ('ti#59', '2026-02-07 12:00-03'), ('barra\59', '2026-02-08 12:00-03'),
  ('Antiga', '2025-01-01 12:00-03'), ('Suspensa', '2026-02-10 12:00-03'), ('Vencida', '2026-02-11 12:00-03'), ('Banida', '2026-02-12 12:00-03'),
  ('Observada', '2026-02-13 12:00-03'), ('Analisada', '2026-02-14 12:00-03'), ('Citada', '2026-02-15 12:00-03'), ('Excluida', '2026-02-16 12:00-03'),
  ('Emblemas', '2026-02-17 12:00-03'), ('BanidaSemLinha', '2026-02-18 12:00-03'), ('ObsSuspensa', '2026-02-19 12:00-03')) v(x, ts);
insert into perfis (id, criado_em) values ('59000000-0000-4000-8000-000000000001', '2026-02-20 12:00-03'); -- nunca escolheu apelido

-- as ocorrências
create temp table prob (n int primary key, id uuid);
grant select on prob to authenticated;
insert into prob select i, gen_random_uuid() from generate_series(1, 60) i;
insert into problemas (id, categoria, ponto, bairro_id, status, criado_em, publicado_em)
select id, (enum_range(null::categoria))[1 + n % 9], app.ponto_de(tests.lat(n), tests.lng()), case when n = 60 then null else 1 + n % 3 end, 'aberto', '2025-10-01 12:00-03', '2025-10-01 12:00-03'
  from prob order by n;
insert into ciclos (problema_id, numero, inicio) select id, 1, '2025-10-01 12:00-03' from prob;
create function tests.p(p_n int) returns uuid language sql stable security definer as $$ select id from prob where n = p_n $$;
create function tests.ev(p_quem text, p_tipo text, p_n int, p_em timestamptz, p_foto text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  if p_tipo = 'r' then
    insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, foto_path, criado_em)
    select pr.id, 1, tests.id(p_quem), pr.categoria, pr.ponto, 'Texto', p_foto, p_em from problemas pr where pr.id = tests.p(p_n) returning id into v;
  elsif p_tipo = 'v' then
    insert into vistos (problema_id, usuario_id, dia, criado_em) values (tests.p(p_n), tests.id(p_quem), app.dia_local(p_em), p_em) returning id into v;
  else
    insert into confirmacoes_resolucao (problema_id, ciclo, usuario_id, criado_em) values (tests.p(p_n), 1, tests.id(p_quem), p_em) returning id into v;
  end if;
  return v;
end; $$;
select tests.ev(q, t, n, e::timestamptz, f) from (values
  ('João_Ção', 'r', 1, '2026-12-22 14:49-03', 'joao-1.jpg'), ('João_Ção', 'r', 2, '2026-12-22 04:20-03', null), ('João_Ção', 'r', 4, '2026-10-25 02:35-03', null),
  ('João_Ção', 'v', 3, '2026-08-20 04:19-03', null), ('João_Ção', 'v', 3, '2026-08-21 04:19-03', null), ('João_Ção', 'c', 5, '2026-10-13 18:24-03', null),
  -- o primeiro dia da janela de 365 e o anterior; o primeiro da de 30 e o anterior
  ('joao.b', 'r', 6, '2025-12-23 00:00-03', null), ('joao.b', 'r', 7, '2025-12-22 23:59-03', null), ('joao.b', 'c', 8, '2026-11-23 00:00-03', null),
  ('cem%ok', 'v', 9, '2026-11-22 23:59-03', null), ('cemXok', 'r', 60, '2026-12-01 10:00-03', null),
  ('Antiga', 'r', 10, '2025-10-02 12:00-03', null),
  ('Suspensa', 'r', 11, '2026-12-10 12:00-03', null), ('Vencida', 'r', 12, '2026-12-10 12:00-03', null), ('Banida', 'r', 13, '2026-12-10 12:00-03', null),
  ('Observada', 'r', 14, '2026-12-10 12:00-03', null), ('Analisada', 'r', 15, '2026-12-10 12:00-03', null), ('Citada', 'r', 16, '2026-12-10 12:00-03', null),
  ('Excluida', 'r', 17, '2026-12-22 15:00-03', 'exc.jpg'), ('Excluida', 'c', 18, '2026-12-22 15:01-03', null), ('Excluida', 'v', 19, '2026-12-22 15:02-03', null),
  -- a foto dos apoios: a do primeiro relato à vista, de quem não excluiu a conta
  ('Excluida', 'r', 3, '2025-10-02 12:00-03', 'exc-3.jpg'), ('Observada', 'r', 3, '2025-10-03 12:00-03', 'oculta-3.jpg'), ('Analisada', 'r', 3, '2025-10-04 12:00-03', 'boa-3.jpg')
) v(q, t, n, e, f);
update relatos set oculto = true where foto_path = 'oculta-3.jpg';

-- as situações, pelas funções da equipe quando existem
select tests.id('Excluida') as u_exc \gset
select tests.ator('tudo59');
select tests.em('2026-12-20 10:00-03');
select admin_penalidade_aplicar(tests.id('Vencida'), 'suspensao', 1, 'Motivo-secreto-vencida', gen_random_uuid());
select tests.em('2026-12-22 15:30-03');
select admin_penalidade_aplicar(tests.id('Suspensa'), 'suspensao', 10, 'Motivo-secreto-suspensa', gen_random_uuid());
select admin_penalidade_aplicar(tests.id('ObsSuspensa'), 'suspensao', 10, 'Motivo-secreto-obs', gen_random_uuid());
select admin_penalidade_aplicar(tests.id('Banida'), 'suspensao', 3, 'Motivo-secreto-antes', gen_random_uuid());
select admin_penalidade_aplicar(tests.id('Banida'), 'banimento', null, 'Motivo-secreto-banida', gen_random_uuid());
update perfis set banido = true where id = tests.id('BanidaSemLinha');
select app.colocar_em_observacao(tests.id('Observada'), 'rajada', '{"acoes":40,"minutos":5}');
select app.colocar_em_observacao(tests.id('ObsSuspensa'), 'rajada', '{"acoes":40,"minutos":5}');
insert into sinais_suspeita (usuario_id, regra, detalhe, criado_em) values
  (tests.id('Analisada'), 'deslocamento', jsonb_build_object('de_evento', 'relato:' || (select id from relatos where problema_id = tests.p(3) and usuario_id = tests.id('Analisada')),
     'ate_evento', 'relato:' || (select id from relatos where problema_id = tests.p(15)), 'metros', 9000, 'minutos', 1), '2026-12-10 12:05-03'),
  (tests.id('Citada'), 'problema_falso', jsonb_build_object('problema', tests.p(16)), '2026-12-11 12:00-03');
select set_config('request.jwt.claims', json_build_object('sub', :'u_exc', 'role', 'authenticated', 'aal', 'aal2')::text, true);
select excluir_minha_conta();

-- os emblemas: três buracos e um estorno que tira o terceiro conserto
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select tests.id('Emblemas'), id, 1, 'relato', 10, '2026-03-01 12:00-03'::timestamptz + interval '1 day' * n from prob where n in (9, 18, 27);
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select tests.id('Emblemas'), id, 1, 'confirmacao', 5, '2026-04-01 12:00-03'::timestamptz + interval '1 day' * n from prob where n in (30, 31, 32);
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select tests.id('João_Ção'), id, 1, 'relato', 10, '2026-12-22 14:49-03' from prob where n = 1;

create function tests.lista(p_f jsonb default '{}', p_ordem text default 'recente', p_pagina int default 1) returns jsonb language sql as $$
  select admin_comunidade_listar(p_f, p_ordem, p_pagina)
$$;
-- os apelidos de todas as páginas, na ordem
create function tests.nomes(p_f jsonb default '{}', p_ordem text default 'recente') returns text[] language plpgsql as $$
declare v jsonb; r text[] := '{}'; i int := 1;
begin
  loop
    v := admin_comunidade_listar(p_f, p_ordem, i);
    exit when jsonb_array_length(v->'itens') = 0;
    r := r || array(select coalesce(x->>'apelido', '(sem)') from jsonb_array_elements(v->'itens') with ordinality t(x, o) order by o);
    i := i + 1;
  end loop;
  if cardinality(r) <> (v->>'total')::int then raise exception 'total diferente das páginas'; end if;
  return r;
end; $$;
create function tests.achados(p_f jsonb) returns text[] language sql as $$ select coalesce(array_agg(x order by x collate "C"), '{}') from unnest(tests.nomes(p_f)) x $$;
create function tests.item(p_apelido text) returns jsonb language sql as $$ select tests.lista(jsonb_build_object('busca', '#' || tests.id(p_apelido)))->'itens'->0 $$;
create function tests.chaves(p jsonb) returns text[] language sql as $$ select array_agg(k order by k collate "C") from jsonb_object_keys(p) k $$;
create function tests.perfil(p_apelido text) returns jsonb language sql as $$ select admin_perfil(tests.id(p_apelido)) $$;

-- ===== portão =====
create temp table portoes (nome text, comando text, letra text);
grant select on portoes to authenticated, anon;
insert into portoes values
  ('resumo', 'select admin_comunidade_resumo()', 'r'), ('listar', $$ select admin_comunidade_listar('{}', 'recente', 1) $$, 'r'), ('bairros', 'select admin_comunidade_bairros()', 'r'),
  ('perfil', format('select admin_perfil(%L)', tests.id('João_Ção')), 'r'), ('atividades', format($$ select admin_perfil_atividades(%L, 'tudo', 1) $$, tests.id('João_Ção')), 'r'),
  ('emblemas', format('select admin_perfil_emblemas(%L)', tests.id('João_Ção')), 'r'),
  ('exportar', $$ select admin_exportacao_registrar(gen_random_uuid(), 'comunidade', 'diretorio', 'csv', '{}', 'solicitada', null) $$, 'x');
select is(tests.erro_como('joao.b', comando), 'sem_permissao', nome || ': cidadão') from portoes order by nome;
select is(tests.erro_como('fora59', comando), 'sem_permissao', nome || ': todas as outras áreas, sem comunidade') from portoes order by nome;
select is(tests.erro_como('tudo59', comando, 'aal1'), 'mfa_necessario', nome || ': sem a segunda etapa') from portoes order by nome;
select is(tests.erro_como('saiu59', comando), 'membro_inativo', nome || ': membro desativado') from portoes order by nome;
select is(tests.erro_como(null, comando), '42501', nome || ': visitante') from portoes order by nome;
select is(tests.erro_como('so59', comando), case letra when 'x' then 'sem_permissao' else 'ok' end, nome || ': só comunidade R') from portoes order by nome;
select is(tests.erro_como('x59', comando), 'ok', nome || ': comunidade RX') from portoes order by nome;
select is(tests.erro_como('so59', $$ select admin_exportar(gen_random_uuid(), 'comunidade', 'diretorio', 1) $$), 'sem_permissao', 'ler a página da exportação também exige X');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ '^admin_(comunidade|perfil)' and p.prosecdef
              and not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute')
              and p.proconfig @> array['search_path=public, app, extensions, pg_temp']), 6, 'as seis: security definer, search_path fixo, sem visitante');
select is((select array_agg(p.proname::text || case when has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') then ' aberta' else '' end order by p.proname::text collate "C")
             from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname ~ 'comunidade|exportacao_filtros|limpar_exportacoes'),
          array['comunidade_atividades', 'comunidade_banida', 'comunidade_casos', 'comunidade_contas', 'comunidade_desde', 'comunidade_emblemas', 'comunidade_eventos', 'comunidade_exportar', 'comunidade_filtros', 'comunidade_moderacao',
                'comunidade_top3', 'exportacao_filtros', 'exportacao_filtros_guardados', 'limpar_exportacoes'], 'funções internas: todas as do lote, e nenhum cliente executa');

select tests.ator('tudo59');
-- ===== indicadores: contados à parte, direto nas tabelas =====
create temp view vivos as select id from perfis where not excluido;
select is(admin_comunidade_resumo(), jsonb_build_object(
  'contas', (select count(*) from vivos),
  'ativos_30d', (select count(distinct u) from (select usuario_id u, criado_em c from relatos union all select usuario_id, criado_em from vistos union all select usuario_id, criado_em from confirmacoes_resolucao) x
                  where c >= '2026-11-23 00:00-03' and u in (select id from vivos)),
  'confirmacoes_365d', (select count(*) from confirmacoes_resolucao where criado_em >= '2025-12-23 00:00-03' and usuario_id in (select id from vivos)),
  'com_emblemas', (select count(distinct usuario_id) from app.emblemas_nivel)), 'indicadores iguais às tabelas');
select is(admin_comunidade_resumo(), '{"contas":26,"ativos_30d":9,"confirmacoes_365d":2,"com_emblemas":2}'::jsonb, 'indicadores: os números esperados, sem a conta excluída');
select is((tests.lista()->>'total')::int, (admin_comunidade_resumo()->>'contas')::int, 'a lista sem filtro tem todas as contas do indicador');

-- ===== item =====
select is(tests.chaves(tests.item('João_Ção')), array['apelido','apoios','consertos','conta_id','criado_em','emblemas','penalidades','relatos','situacao','top3','ultima_atividade'], 'item: só estes campos');
select is(tests.item('João_Ção') - array['conta_id', 'criado_em'], jsonb_build_object('apelido', 'João_Ção', 'situacao', 'regular', 'relatos', 3, 'apoios', 2, 'consertos', 1, 'emblemas', 1, 'penalidades', 0,
  'top3', '[{"codigo":"primeiro_relato","nivel":1}]'::jsonb,
  'ultima_atividade', jsonb_build_object('em', '2026-12-22 14:49-03'::timestamptz, 'bairro', (select nome from bairros where id = 2))), 'item: os valores');
-- o que a pessoa fez conta mesmo quando a ação deixou de valer (R71)
select tests.perfil('João_Ção')->'contagens' as fez, admin_comunidade_bairros() as bairros_antes, admin_comunidade_resumo() as resumo_antes \gset
savepoint r71;
update relatos set oculto = true where problema_id = tests.p(2);
update confirmacoes_resolucao set zerada_em = app.agora() where usuario_id = tests.id('João_Ção');
update problemas set status = 'expirado', analise_recusada_em = app.agora() where id = tests.p(4);
select is(jsonb_build_array(tests.perfil('João_Ção')->'contagens', admin_comunidade_bairros(), admin_comunidade_resumo(), tests.item('João_Ção')->'relatos', tests.item('João_Ção')->'consertos'),
          jsonb_build_array(:'fez'::jsonb, :'bairros_antes'::jsonb, :'resumo_antes'::jsonb, 3, 1), 'relato oculto, ocorrência recusada e confirmação anulada continuam contando');
insert into confirmacoes_resolucao (problema_id, ciclo, usuario_id, criado_em) values (tests.p(5), 1, tests.id('João_Ção'), '2026-12-01 10:00-03');
select is((tests.item('João_Ção')->>'consertos')::int, 2, 'confirmar de novo depois da contestação soma mais uma');
rollback to savepoint r71;
select is((tests.item('joao.b')->>'relatos')::int, 1, 'janela de 365 dias: o primeiro dia entra, o anterior não');
select is(array[tests.item('Antiga')->>'relatos', to_jsonb((tests.item('Antiga')->'ultima_atividade'->>'em')::timestamptz) #>> '{}'], array['0', to_jsonb('2025-10-02 12:00-03'::timestamptz) #>> '{}'], 'última atividade: a de verdade, mesmo com mais de um ano');
select is(tests.item('sub_x59')->'ultima_atividade', 'null'::jsonb, 'sem atividade: nula');
select is(tests.item('cemXok')->'ultima_atividade'->'bairro', 'null'::jsonb, 'ocorrência sem bairro: bairro nulo');
select is(tests.lista('{"busca":"#59000000"}')->'itens'->0->'apelido', 'null'::jsonb, 'quem não escolheu apelido aparece com ele nulo');
select is(tests.lista()->'agora', to_jsonb('2026-12-22 15:30-03'::timestamptz), 'a lista diz a hora do servidor');

-- ===== situações =====
select is(tests.item(q)->>'situacao', s, 'situação: ' || q) from (values ('Suspensa', 'suspensa'), ('Vencida', 'regular'), ('Banida', 'banida'), ('BanidaSemLinha', 'banida'),
  ('Observada', 'em_observacao'), ('ObsSuspensa', 'suspensa'), ('Analisada', 'em_analise'), ('Citada', 'em_analise'), ('joao.b', 'regular')) v(q, s);
select is((select encerrada_em from app.penalidades where usuario_id = tests.id('Vencida')), null, 'a vencida ainda não passou pelo cron: vale a hora do servidor');
select is(tests.achados('{"situacao":"suspensa"}'), array['ObsSuspensa', 'Suspensa'], 'filtro: suspensas');
select is(tests.achados('{"situacao":"banida"}'), array['Banida', 'BanidaSemLinha'], 'filtro: banidas');
select is(tests.achados('{"situacao":"em_observacao"}'), array['Observada'], 'filtro: em observação');
select is(tests.achados('{"situacao":"em_analise"}'), array['Analisada', 'Citada'], 'filtro: em análise');
select is((select sum((tests.lista(jsonb_build_object('situacao', s))->>'total')::int)::int from unnest(array['regular', 'em_analise', 'em_observacao', 'suspensa', 'banida']) s), 26, 'cada conta tem uma situação só');
select is(array(select (tests.item(q)->>'penalidades')::int from unnest(array['Banida', 'Vencida', 'BanidaSemLinha', 'joao.b']) with ordinality t(q, o) order by o), array[2, 1, 0, 0], 'penalidades: todas as registradas, também as que acabaram');
select tests.em('2027-01-01 15:30-03');
select is(tests.item('Suspensa')->>'situacao', 'regular', 'no instante do término a suspensão deixa de valer');
select is(tests.item('ObsSuspensa')->>'situacao', 'em_observacao', 'e a observação de baixo aparece');
select tests.em('2026-12-22 15:30-03');

-- ===== busca =====
select is(tests.achados(jsonb_build_object('busca', b)), e, 'busca: ' || n) from (values
  ('sem acento nem maiúscula', 'JOAO', array['João_Ção', 'joao.b']), ('com acento', ' joão_ção ', array['João_Ção']), ('acento decomposto', normalize('ção', NFD), array['João_Ção']),
  ('% literal', '%', array['cem%ok']), ('_ literal', 'sub_x', array['sub_x59']), ('\ literal', '\', array['barra\59']), ('só #', '#', array['ti#59']), ('# no meio', 'i#5', array['ti#59']),
  ('# que não é número', '#zz', '{}'::text[]), ('aspas', '''; drop', '{}'), ('e-mail não é pesquisado', 'joao.b@teste', '{}')) v(n, b, e);
select is(tests.nomes(jsonb_build_object('busca', x)), array['joao.b'], 'busca pelo número: ' || n) from (values ('# e os oito primeiros', '#' || left(tests.id('joao.b')::text, 8)), ('# e inteiro', '#' || tests.id('joao.b')),
  ('maiúsculo', '#' || upper(tests.id('joao.b')::text)), ('inteiro sem #', tests.id('joao.b')::text), ('oito primeiros sem #', left(tests.id('joao.b')::text, 8))) v(n, x);
select is(tests.nomes(jsonb_build_object('busca', '#' || :'u_exc')), '{}', 'busca pelo número da conta excluída: nada');
select is(tests.nomes('{"busca":"  ","bairro":"","situacao":null}'), tests.nomes(), 'vazio e nulo não filtram');

-- ===== bairro e filtros juntos =====
select is(tests.achados('{"bairro":1}'), (select array_agg(distinct pf.apelido::text collate "C" order by pf.apelido::text collate "C") from relatos r join problemas p on p.id = r.problema_id join perfis pf on pf.id = r.usuario_id
   where p.bairro_id = 1 and r.criado_em >= '2025-12-23 00:00-03' and not pf.excluido), 'bairro: quem relatou nele em 365 dias');
select ok(not 'João_Ção' = any (tests.nomes('{"bairro":1,"busca":"ção"}')) and 'João_Ção' = any (tests.nomes('{"bairro":2,"busca":"ção"}')), 'bairro: apoiar ali não é relatar');
select is(tests.nomes(jsonb_build_object('bairro', (select bairro_id from problemas where id = tests.p(11)), 'situacao', 'suspensa', 'busca', 'SUSP')), array['Suspensa'], 'bairro, situação e busca juntos');
select is(tests.lista('{"situacao":"banida","busca":"joao"}') - 'agora', '{"itens":[],"total":0}'::jsonb, 'filtros sem ninguém em comum');
select is(tests.erro(format('select admin_comunidade_listar(%L, %L, %L)', f, o, p)), 'parametros_invalidos', 'recusa: ' || n) from (values
  ('situação', '{"situacao":"feliz"}', 'recente', 1), ('bairro que não existe', '{"bairro":99999}', 'recente', 1), ('bairro em texto', '{"bairro":"x"}', 'recente', 1), ('lista no lugar de objeto', '[]', 'recente', 1),
  ('busca longa', jsonb_build_object('busca', repeat('a', 101))::text, 'recente', 1), ('ordem', '{}', 'nome', 1), ('ordem nula', '{}', null, 1), ('página zero', '{}', 'recente', 0), ('página nula', '{}', 'recente', null)) v(n, f, o, p);

-- ===== ordem e páginas =====
select is((tests.nomes())[1], 'João_Ção', 'recente: a última atividade primeiro');
select is((tests.nomes('{}', 'participativos'))[1], 'João_Ção', 'participativos: mais relatos, apoios e consertos primeiro');
select is((tests.nomes('{}', 'emblemas'))[1:2], array['Emblemas', 'João_Ção'], 'emblemas: quem tem mais primeiro');
select is((tests.nomes('{}', 'emblemas'))[25:26], array['Banida', 'BanidaSemLinha'], 'emblemas: as banidas, sem número, depois das outras; entre elas, o total de atividades');
select is((tests.nomes('{}', 'penalidades'))[1], 'Banida', 'penalidades: quem tem mais primeiro');
-- 40 contas iguais em tudo: só o número interno desempata
insert into perfis (id, apelido, criado_em) select ('59aaaaaa-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'igual' || i, '2026-03-01' from generate_series(1, 40) i order by random();
select is(tests.nomes('{"busca":"igual"}', o), (select array_agg('igual' || i order by i) from generate_series(1, 40) i), 'empate em quatro páginas, sem repetir nem faltar: ' || o)
  from unnest(array['recente', 'participativos', 'emblemas', 'penalidades']) o;
-- três com a mesma última atividade e totais diferentes: o total desempata antes do número
insert into vistos (problema_id, usuario_id, dia, criado_em)
select tests.p(20 + k), tests.id('igual' || c), '2026-11-01', '2026-11-01 12:00-03' from (values (3, 1), (7, 2), (20, 3)) v(c, n) cross join lateral generate_series(1, n) k;
select is(tests.nomes('{"busca":"igual"}', o), array['igual20', 'igual7', 'igual3'] || (select array_agg('igual' || i order by i) from generate_series(1, 40) i where i not in (3, 7, 20)), 'o total de atividades desempata antes do número: ' || o)
  from unnest(array['recente', 'participativos', 'emblemas', 'penalidades']) o;
select is(jsonb_array_length(tests.lista('{"busca":"igual"}', 'recente', p)->'itens'), n, 'página ' || p) from (values (1, 10), (4, 10), (5, 0), (2147483647, 0)) v(p, n);
select is((tests.lista('{"busca":"igual"}', 'recente', 5)->>'total')::int, 40, 'além do fim: vazia, com o total');
delete from vistos where usuario_id in (select id from perfis where apelido::text like 'igual%');
delete from perfis where apelido::text like 'igual%';

-- ===== por bairro =====
select is(tests.chaves(admin_comunidade_bairros()->0), array['autores', 'bairro', 'bairro_id', 'media', 'relatos'], 'bairros: só estes campos');
select is((select count(*)::int from jsonb_array_elements(admin_comunidade_bairros()) b where b->>'bairro_id' is not null
             and (b->>'autores')::int <> (tests.lista(jsonb_build_object('bairro', b->'bairro_id'))->>'total')::int), 0, 'bairros: os autores são os que o filtro mostra');
select is((select sum((b->>'relatos')::int)::int from jsonb_array_elements(admin_comunidade_bairros()) b), (select count(*)::int from relatos r join vivos v on v.id = r.usuario_id where r.criado_em >= '2025-12-23 00:00-03'), 'bairros: somam os relatos de 365 dias, sem a conta excluída');
select is(admin_comunidade_bairros()->-1, '{"bairro_id":null,"bairro":null,"autores":1,"relatos":1,"media":1.0}'::jsonb, 'bairros: a ocorrência sem bairro vem no fim');
select tests.ev('João_Ção', 'r', 10, '2026-12-01 10:00-03'), tests.ev('João_Ção', 'r', 13, '2026-12-01 10:01-03');
select is((select b->'media' from jsonb_array_elements(admin_comunidade_bairros()) b where b->>'bairro_id' = '2'),
          (select to_jsonb(round(count(*)::numeric / count(distinct r.usuario_id), 1)) from relatos r join problemas p on p.id = r.problema_id join vivos v on v.id = r.usuario_id where p.bairro_id = 2 and r.criado_em >= '2025-12-23 00:00-03'), 'bairros: média com uma casa');
delete from relatos where usuario_id = tests.id('João_Ção') and problema_id in (tests.p(10), tests.p(13));

-- ===== perfil =====
select is(tests.chaves(tests.perfil('João_Ção')), array['agora','apelido','conquistas','conta_id','contagens','criado_em','moderacao','penalidades','recentes','situacao'], 'perfil: os blocos de quem pode tudo');
select is(tests.perfil('João_Ção')->'contagens', '{"relatos":3,"apoios":2,"consertos":1,"emblemas":1}'::jsonb, 'perfil: contagens');
select is((select count(*)::int from vivos v cross join lateral (select admin_perfil(v.id) as p) x cross join lateral (select tests.lista(jsonb_build_object('busca', '#' || v.id))->'itens'->0 as i) y
            where p->'situacao' <> i->'situacao' or p->'contagens' <> jsonb_build_object('relatos', i->'relatos', 'apoios', i->'apoios', 'consertos', i->'consertos', 'emblemas', i->'emblemas') or p->'conquistas' <> i->'top3'), 0, 'perfil e lista dizem o mesmo de todas as contas');
select is(array(select x->>'tipo' || ' ' || (select n from prob where id = (x->>'problema_id')::uuid) from jsonb_array_elements(tests.perfil('João_Ção')->'recentes') with ordinality t(x, o) order by o),
          array['relato 1', 'relato 2', 'relato 4', 'confirmacao 5', 'apoio 3'], 'perfil: as cinco mais recentes, na ordem');
select is(tests.chaves(tests.perfil('João_Ção')->'recentes'->0), array['bairro', 'categoria', 'criado_em', 'evento', 'foto_path', 'problema_id', 'protocolo', 'tipo'], 'atividade: só estes campos');
select tests.perfil('joao.b');
select is(((a).acao, (a).area, (a).objeto_tipo, (a).objeto_id, (a).contexto)::text, ('consulta', 'comunidade', 'perfil', tests.id('joao.b')::text, '{"origem":"painel","rotulo":"Consultou o perfil na Comunidade"}'::jsonb)::text, 'perfil: a consulta fica na auditoria, só com o número')
  from (select a from app.admin_auditoria a order by a.id desc limit 1) x;
select is(tests.erro(format(c, u)), 'nao_encontrado', n || ': ' || q) from (values ('perfil', 'select admin_perfil(%L)'), ('atividades', 'select admin_perfil_atividades(%L, ''tudo'', 1)'), ('emblemas', 'select admin_perfil_emblemas(%L)')) f(n, c),
  (values ('conta excluída', :'u_exc'), ('conta que não existe', '59ffffff-0000-4000-8000-000000000000'), ('número nulo', null)) v(q, u);
create function tests.erro_inteiro(p_sql text) returns text language plpgsql as $$
declare m text; d text; h text; c text; g text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics m = message_text, d = pg_exception_detail, h = pg_exception_hint, c = column_name, g = constraint_name;
  return concat_ws('|', sqlstate, m, d, h, c, g);
end; $$;
select is(tests.erro_inteiro(format(c, :'u_exc')), 'P0001|nao_encontrado||||', 'conta excluída: o erro inteiro não diz o número nem que ela existiu: ' || c)
  from unnest(array['select admin_perfil(%L)', 'select admin_perfil_atividades(%L, ''tudo'', 1)', 'select admin_perfil_emblemas(%L)']) c;

-- os blocos de cada permissão
select is(tests.chaves(tests.perfil('Analisada')) && array['moderacao', 'penalidades'], false, 'só comunidade R: sem moderação nem penalidades') from tests.ator('so59');
select ok(strpos(tests.perfil('Suspensa')::text, 'secreto') = 0, 'só comunidade R: nenhum motivo de penalidade');
select is(array(select k from unnest(tests.chaves(tests.perfil('Banida'))) k where k in ('moderacao', 'penalidades')), array['moderacao'], 'moderação R: só o bloco dela') from tests.ator('mod59');
select is(array(select k from unnest(tests.chaves(tests.perfil('Banida'))) k where k in ('moderacao', 'penalidades')), array['penalidades'], 'penalidades R: só o bloco dela') from tests.ator('pen59');
select is((select jsonb_agg(distinct x->'foto_path') from jsonb_array_elements(tests.perfil('João_Ção')->'recentes') x), '[null]'::jsonb, 'sem lista R: nenhuma foto') from tests.ator('pen59');
select tests.ator('tudo59');

-- moderação e penalidades
select is(tests.perfil('joao.b')->'moderacao', '{"alertas":[],"item_fila":null,"ultima_revisao":null}'::jsonb, 'moderação: conta sem nada');
select is(tests.perfil('Analisada')->'moderacao'->'item_fila' #- '{deslocamento}', jsonb_build_object('item', 'conta:' || tests.id('Analisada'), 'tipo', 'conta', 'causa', 'deslocamento', 'causa_rotulo', 'Deslocamento atípico', 'pendente', true), 'moderação: o item da fila de contas');
select is(tests.perfil('Analisada')->'moderacao'->'item_fila'->'deslocamento'->>'dia', '2026-12-10', 'moderação: o dia do trecho, para abrir no lugar certo');
select is((select count(*)::int from unnest(array['Analisada', 'Citada', 'Observada']) q where not exists (select 1 from app.fila_itens() i where i.item = tests.perfil(q)->'moderacao'->'item_fila'->>'item')), 0, 'moderação: o item existe na fila');
select is(tests.perfil('Citada')->'moderacao'->'item_fila'->>'item', 'fraude:' || tests.p(16), 'moderação: sinal de ocorrência falsa leva ao item da ocorrência');
select is(tests.chaves(tests.perfil('Observada')->'moderacao'->'alertas'->0), array['contas_ligadas', 'criado_em', 'evidencia', 'explicacao', 'ocorrencias', 'regra', 'rotulo', 'sinal_id'], 'moderação: o que cada alerta traz');
select admin_decidir_conta(tests.id('Observada'), 'manter', 'Seguir olhando', array(select sinal_id from app.sinais_pendentes() where usuario_id = tests.id('Observada')), app.conta_estado(pf), gen_random_uuid()) from perfis pf where id = tests.id('Observada');
select is(tests.perfil('Observada')->'moderacao' #- '{ultima_revisao,criado_em}', jsonb_build_object('alertas', '[]'::jsonb,
  'item_fila', jsonb_build_object('item', 'conta:' || tests.id('Observada'), 'tipo', 'conta', 'causa', 'rajada', 'causa_rotulo', 'Ações em sequência', 'pendente', false),
  'ultima_revisao', '{"decisao":"mantida","rotulo":"Observação mantida","motivo":"Seguir olhando"}'::jsonb), 'moderação: mantida em observação, sem nada pendente');
select is(tests.erro(format('select admin_sinal_detalhe(%L)', tests.perfil('Observada')->'moderacao'->'item_fila'->>'item')), 'ok', 'moderação: e o item dela abre na Moderação');
select is(tests.perfil('joao.b')->'penalidades', '{"total":0,"em_vigor":0,"itens":[]}'::jsonb, 'penalidades: conta sem nenhuma');
select is((tests.perfil(q)->'penalidades') - 'itens', jsonb_build_object('total', t, 'em_vigor', v), 'penalidades: ' || q) from (values ('Banida', 2, 1), ('Vencida', 1, 0), ('Suspensa', 1, 1), ('BanidaSemLinha', 0, 0)) x(q, t, v);
select is(array(select (x->>'tipo') || ' ' || (x->>'situacao') from jsonb_array_elements(tests.perfil('Banida')->'penalidades'->'itens') with ordinality t(x, o) order by o), array['banimento ativa', 'suspensao encerrada'], 'penalidades: a mais nova primeiro');
select ok(not (tests.perfil('Banida')->'penalidades'->'itens'->0 ? 'conta'), 'penalidades: sem repetir a conta');

-- ===== atividades =====
create function tests.ativ(p_apelido text, p_tipo text default 'tudo', p_pagina int default 1) returns jsonb language sql as $$ select admin_perfil_atividades(tests.id(p_apelido), p_tipo, p_pagina) $$;
select is(tests.ativ('João_Ção') - 'itens', jsonb_build_object('total', 6, 'pagina', 1, 'tamanho', 20, 'contagens', '{"tudo":6,"relatos":3,"apoios":2,"consertos":1}'::jsonb, 'agora', '2026-12-22 15:30-03'::timestamptz), 'atividades: total, contagens e página');
select is(array(select distinct x->>'tipo' from jsonb_array_elements(tests.ativ('João_Ção', t)->'itens') x) || (tests.ativ('João_Ção', t)->>'total'), array[k, n], 'atividades: só ' || t) from (values ('relatos', 'relato', '3'), ('apoios', 'apoio', '2'), ('consertos', 'confirmacao', '1')) v(t, k, n);
select is(tests.ativ('João_Ção')->'itens'->0->>'foto_path', 'joao-1.jpg', 'foto: no relato, a da própria pessoa');
select is(array(select x->>'foto_path' from jsonb_array_elements(tests.ativ('João_Ção', 'apoios')->'itens') x), array['boa-3.jpg', 'boa-3.jpg'], 'foto: no apoio, a primeira à vista; nem oculta nem de conta excluída');
select is(tests.ativ('Observada')->'itens'->0->'foto_path', 'null'::jsonb, 'foto: relato sem foto');
update relatos set oculto = true where foto_path = 'joao-1.jpg';
select is(tests.ativ('João_Ção')->'itens'->0->'foto_path', 'null'::jsonb, 'foto: a de um relato oculto não sai, nem no perfil de quem o fez');
update relatos set oculto = false where foto_path = 'joao-1.jpg';
select is(array[(tests.ativ('joao.b')->>'total')::int, (tests.ativ('Antiga')->>'total')::int], array[2, 0], 'atividades: a mesma janela da lista');
select tests.ev('sub_x59', 'v', 1 + i % 50, '2026-06-01 12:00-03'::timestamptz + interval '1 day' * (i / 3)) from generate_series(0, 44) i;
select is((select array_agg(jsonb_array_length(tests.ativ('sub_x59', 'tudo', p)->'itens') order by p) from generate_series(1, 4) p), array[20, 20, 5, 0], 'atividades: páginas de 20, e além do fim vazia');
select is((select count(distinct x->>'evento')::int from generate_series(1, 3) p, jsonb_array_elements(tests.ativ('sub_x59', 'tudo', p)->'itens') x), 45, 'atividades: horas empatadas, sem repetir nem faltar');
select is(tests.erro(format('select tests.ativ(%L, %L, %L)', 'joao.b', t, p)), 'parametros_invalidos', 'atividades: recusa ' || n) from (values ('tipo', 'vistos', 1), ('tipo nulo', null, 1), ('página zero', 'tudo', 0), ('página nula', 'tudo', null)) v(n, t, p);
delete from vistos where usuario_id = tests.id('sub_x59');

select is((select array_agg(pf.apelido::text) from perfis pf join vivos v on v.id = pf.id cross join lateral (select admin_conta_atividade(v.id, 'tudo')->'contagens' as m, admin_perfil_atividades(v.id, 'tudo', 1)->'contagens' as c) x
            where (x.m->'relatos', x.m->'apoios', x.m->'confirmacoes') is distinct from (x.c->'relatos', x.c->'apoios', x.c->'consertos')), null, 'a atividade da conta, na Moderação, conta a mesma janela em todas as contas');

-- ===== emblemas =====
create function tests.embl(p_apelido text, p_codigo text) returns jsonb language sql as $$ select x from jsonb_array_elements(admin_perfil_emblemas(tests.id(p_apelido))) x where x->>'codigo' = p_codigo $$;
select is(jsonb_array_length(admin_perfil_emblemas(tests.id('sub_x59'))), 13, 'emblemas: os 13, também de quem não tem nenhum');
select is(tests.embl('Emblemas', 'cacador_buracos'), '{"codigo":"cacador_buracos","nivel":1,"total":3,"variedade":3,"proxima":{"q":10,"v":3}}'::jsonb, 'emblemas: nível, total, variedade e a próxima meta');
select is(tests.embl('Emblemas', 'primeiro_relato')->'proxima', 'null'::jsonb, 'emblemas: no último nível não há próxima meta');
select is((tests.embl('Emblemas', 'confirmador')->>'nivel')::int, 1, 'emblemas: três consertos, nível 1');
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em) values (tests.id('Emblemas'), tests.p(32), 1, 'estorno_confirmacao', -5, '2026-05-10 12:00-03');
select is(tests.embl('Emblemas', 'confirmador') - 'variedade', '{"codigo":"confirmador","nivel":0,"total":2,"proxima":{"q":3,"v":0}}'::jsonb, 'emblemas: o estorno tira o nível');
select is((tests.item('Emblemas')->>'emblemas')::int, (select count(*)::int from app.emblemas_nivel where usuario_id = tests.id('Emblemas')), 'emblemas: a lista acompanha o estorno');
-- fiscal do bairro: cinco no total, mas não no mesmo bairro
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em) select tests.id('subax59'), id, 1, 'relato', 10, '2026-05-01 12:00-03' from prob where n in (1, 4, 7, 10, 2, 5);
select is(array[tests.embl('subax59', 'fiscal_do_bairro')->>'nivel', tests.embl('subax59', 'fiscal_do_bairro')->>'total'], array['0', '4'], 'fiscal do bairro: conta o bairro com mais, não a soma');
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em) select tests.id('subax59'), id, 1, 'relato', 10, '2026-05-01 12:00-03' from prob where n = 13;
select is(array[tests.embl('subax59', 'fiscal_do_bairro')->>'nivel', tests.embl('subax59', 'fiscal_do_bairro')->>'total'], array['1', '5'], 'fiscal do bairro: cinco no mesmo bairro');
select is((select count(*)::int from vivos v join perfis pf on pf.id = v.id and not pf.banido cross join lateral jsonb_array_elements(admin_perfil_emblemas(v.id)) x left join app.emblemas_nivel n on n.usuario_id = v.id and n.codigo = x->>'codigo'
            where (x->>'nivel')::int <> coalesce(n.nivel, 0)), 0, 'níveis iguais a app.emblemas_nivel em todas as contas');
select is((select count(*)::int from vivos v join perfis pf on pf.id = v.id and not pf.banido cross join lateral jsonb_array_elements(admin_perfil_emblemas(v.id)) x join app.emblemas_de(v.id) d on d.codigo = x->>'codigo'
            where ((x->>'nivel')::int, (x->>'total')::int, (x->>'variedade')::int, (x->'proxima'->>'q')::int, (x->'proxima'->>'v')::int)
                  is distinct from (d.nivel, d.total, d.variedade, d.prox_quantidade, d.prox_variedade)), 0, 'e o livro é o da página Eu (app.emblemas_de)');
select is(tests.item('Emblemas')->'top3', (select jsonb_agg(jsonb_build_object('codigo', x->'codigo', 'nivel', x->'nivel') order by o) from jsonb_array_elements(admin_perfil_emblemas(tests.id('Emblemas'))) with ordinality t(x, o) where o <= 3 and (x->>'nivel')::int > 0), 'top3: os primeiros do livro, só os conquistados');
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em) values (tests.id('BanidaSemLinha'), tests.p(1), 1, 'relato', 10, '2026-05-01 12:00-03');
-- a banida (R70): nulo, e não zero, em toda leitura; a reversão traz tudo de volta
create function tests.sem_valor(p_apelido text) returns jsonb language sql as $$
  select jsonb_build_object('lista', jsonb_build_array(i->'emblemas', i->'top3'), 'perfil', jsonb_build_array(p->'contagens'->'emblemas', p->'conquistas'), 'livro', admin_perfil_emblemas(tests.id(p_apelido)))
    from (select tests.item(p_apelido) as i, tests.perfil(p_apelido) as p) x
$$;
create function tests.nulo() returns jsonb language sql as $$
  select jsonb_build_object('lista', '[null,null]'::jsonb, 'perfil', '[null,null]'::jsonb, 'livro',
    (select jsonb_agg(jsonb_build_object('codigo', e.codigo, 'nivel', null, 'total', null, 'variedade', null, 'proxima', null) order by e.ordem) from app.especialidades e))
$$;
select is(tests.sem_valor('BanidaSemLinha'), tests.nulo(), 'conta banida com pontos: emblemas, níveis, totais e metas nulos, com as chaves');
select is((tests.perfil('BanidaSemLinha')->'contagens') ? 'emblemas' and tests.item('BanidaSemLinha') ? 'top3', true, 'conta banida: as chaves continuam no retorno');
select tests.sem_valor('Emblemas') as emb_antes, admin_comunidade_resumo()->>'com_emblemas' as com_antes \gset
select ok((:'emb_antes'::jsonb)->'lista'->>0 <> '0', 'antes do banimento, a conta tinha emblemas');
select admin_penalidade_aplicar(tests.id('Emblemas'), 'banimento', null, 'Teste', gen_random_uuid());
select is(tests.sem_valor('Emblemas'), tests.nulo(), 'banida agora: tudo nulo');
select is((admin_comunidade_resumo()->>'com_emblemas')::int, :com_antes - 1, 'com_emblemas: a banida sai do indicador');
select admin_penalidade_reverter(p.id, 'Teste', p.versao, gen_random_uuid()) from app.penalidade_ativa(tests.id('Emblemas')) p;
select is(tests.sem_valor('Emblemas'), :'emb_antes'::jsonb, 'banimento revertido: os mesmos emblemas, níveis e totais de antes');
select is((admin_comunidade_resumo()->>'com_emblemas')::int, :com_antes, 'com_emblemas: ela volta ao indicador');

-- ===== a conta que se exclui no meio =====
select tests.criar_usuario('SaiAgora', true, '2026-02-21 12:00-03') as u_sai \gset
select tests.ev('SaiAgora', 'r', 20, '2026-12-22 15:10-03');
select is(tests.erro(format('select admin_perfil(%L)', :'u_sai')), 'ok', 'saída: o perfil abria');
select admin_comunidade_resumo()->>'contas' as antes \gset
select set_config('request.jwt.claims', json_build_object('sub', :'u_sai', 'role', 'authenticated', 'aal', 'aal2')::text, true);
select excluir_minha_conta();
select tests.ator('tudo59');
select is(tests.erro(format(c, :'u_sai')), 'nao_encontrado', 'saída: ' || c) from unnest(array['select admin_perfil(%L)', 'select admin_perfil_atividades(%L, ''tudo'', 1)', 'select admin_perfil_emblemas(%L)']) c;
select is((admin_comunidade_resumo()->>'contas')::int, :antes - 1, 'saída: sai do indicador');
select ok(strpos(tests.lista()::text, :'u_sai') = 0, 'saída: sai da lista');

-- ===== exportação =====
create function tests.reg(p_op uuid, p_f jsonb default '{}', p_fase text default 'solicitada', p_n int default null) returns void language sql as $$
  select admin_exportacao_registrar(p_op, 'comunidade', 'diretorio', 'csv', p_f, p_fase, p_n)
$$;
create function tests.pag(p_op uuid, p_pagina int default 1, p_tam int default 1000) returns jsonb language sql as $$ select admin_exportar(p_op, 'comunidade', 'diretorio', p_pagina, p_tam) $$;
create function tests.exp(p_f jsonb default '{}', p_pagina int default 1, p_tam int default 1000) returns jsonb language plpgsql as $$
declare v uuid := gen_random_uuid();
begin perform tests.reg(v, p_f); return tests.pag(v, p_pagina, p_tam); end; $$;
select tests.ator('x59');
select is((select jsonb_agg(x->>'rotulo' order by o) from jsonb_array_elements(tests.exp()->'colunas') with ordinality t(x, o)),
          '["Conta","Apelido","Cadastro","Última atividade","Relatos","Apoios","Consertos confirmados","Emblemas","Situação","Penalidades"]'::jsonb, 'exportação: as colunas, com comunidade X e sem lista R');
select is(tests.chaves(tests.exp()->'linhas'->0), (select array_agg(x->>'chave' order by x->>'chave' collate "C") from jsonb_array_elements(tests.exp()->'colunas') x), 'exportação: as linhas só têm as colunas anunciadas');
select ok(strpos(lower(tests.exp()::text), 'bairro') = 0 and strpos(tests.exp()::text, '@') = 0 and strpos(tests.exp()::text, 'secreto') = 0 and strpos(tests.exp()::text, :'u_exc') = 0, 'exportação: sem bairro, e-mail, motivo nem conta excluída');
select is((tests.exp()->>'total')::int, (admin_comunidade_resumo()->>'contas')::int, 'exportação: todas as contas');
select is((select count(*)::int from jsonb_array_elements(tests.exp()->'linhas') l cross join lateral (select tests.lista(jsonb_build_object('busca', '#' || (l->>'conta')))->'itens'->0 as i) y
            where (l->'apelido', l->'relatos', l->'apoios', l->'consertos', l->'emblemas', l->'situacao', l->'penalidades', l->'ultima_atividade')
                  is distinct from (i->'apelido', i->'relatos', i->'apoios', i->'consertos', i->'emblemas', i->'situacao', i->'penalidades', coalesce(i->'ultima_atividade'->'em', 'null'))), 0, 'exportação: os mesmos valores da lista');
select is((select count(distinct l->>'conta')::int from generate_series(1, (tests.exp('{}', 1, 7)->>'paginas')::int) p, jsonb_array_elements(tests.exp('{}', p, 7)->'linhas') l), (admin_comunidade_resumo()->>'contas')::int, 'exportação: em páginas de 7, sem repetir nem faltar');
select is((select count(distinct tests.exp('{}', p, 7)->>'impressao')::int from generate_series(1, 3) p), 1, 'exportação: impressão igual entre as páginas');
select tests.exp()->>'impressao' as i0 \gset
select tests.ev('sub_x59', 'v', 1, '2026-12-22 15:20-03');
select isnt(tests.exp()->>'impressao', :'i0', 'exportação: uma atividade nova muda a impressão');
select is((select l->'emblemas' from jsonb_array_elements(tests.exp()->'linhas') l where l->>'apelido' = 'BanidaSemLinha'), 'null'::jsonb, 'exportação: conta banida sem número de emblemas');
select is((select array_agg(l->>'apelido' order by l->>'apelido' collate "C") from jsonb_array_elements(tests.exp('{"busca":"joao","situacao":"regular"}')->'linhas') l), array['João_Ção', 'joao.b'], 'exportação: segue os filtros');
select is(tests.erro('select tests.exp(''{"situacao":"x"}'')'), 'parametros_invalidos', 'exportação: filtro inválido');
select is(tests.erro(format('select admin_exportacao_registrar(gen_random_uuid(), %L, %L, %L, %L, %L, null)', a, t, 'csv', '{}', 'solicitada')), 'tipo_invalido', 'exportação: ' || a || ' não tem ' || t)
  from (values ('comunidade', 'all'), ('comunidade', 'b')) v(a, t);
-- o texto da busca pode ser um nome ou um e-mail: não vai para a auditoria, nem fica guardado depois do fim
select gen_random_uuid() as o1 \gset
select tests.reg(:'o1', '{"busca":"fulano@exemplo.com","situacao":"regular"}');
select is((tests.pag(:'o1')->>'total')::int, 0, 'exportação: a busca vale enquanto o pedido está aberto');
select tests.reg(:'o1', '{"busca":"fulano@exemplo.com","situacao":"regular"}');
select tests.reg(:'o1', null, 'concluida', 0);
select is((select array_agg(fase order by id) from app.admin_auditoria where operacao_id = :'o1'), array['solicitada', 'concluida'], 'exportação: as duas fases, sem duplicar');
select is((select jsonb_agg(distinct contexto->'filtros') from app.admin_auditoria where operacao_id = :'o1'), '[{"conta":null,"bairro":null,"situacao":"regular","com_busca":true}]'::jsonb, 'exportação: a auditoria diz que houve busca, sem o texto');
create function tests.com_texto() returns int language sql security definer as $$
  select ((select count(*) from app.admin_auditoria a where a::text ~* 'fulano|joao') + (select count(*) from app.admin_operacoes o where o::text ~* 'fulano|joao'))::int
$$;
select is((select o.resultado - 'filtros' from app.admin_operacoes o where o.operacao_id = :'o1'), '{"area":"comunidade","tipo":"diretorio","formato":"csv","fim":"concluida"}'::jsonb, 'exportação: do pedido encerrado sai também a impressão do filtro');
select tests.reg(:'o1', '{"busca":"fulano@exemplo.com","situacao":"regular"}');
select is(tests.erro(format('select tests.reg(%L, %L)', :'o1', '{"situacao":"banida"}')), 'operacao_reutilizada', 'exportação: encerrada, ainda recusa outro pedido com o mesmo número');
select is((select count(*)::int from app.admin_auditoria where operacao_id = :'o1'), 2, 'exportação: repetir a encerrada não grava de novo');
-- a abandonada: a aba se fechou e ninguém disse que terminou
select is((select schedule || ' | ' || command from cron.job where jobname = 'limpar-exportacoes'), '40 6 * * * | select app.limpar_exportacoes()', 'limpeza: cron de todo dia');
select tests.em('2026-12-23 15:31-03');
select gen_random_uuid() as o2, gen_random_uuid() as o3 \gset
select tests.reg(:'o2', '{"busca":"joao"}');
select admin_exportacao_registrar(:'o3', 'comunidade', 'diretorio', 'csv', '{"busca":"fulano"}', 'solicitada', null);
insert into app.admin_operacoes (operacao_id, ator, acao, resultado, criado_em)
select '59000000-0000-4000-8000-0000000000aa', auth.uid(), 'exportacao', '{"area":"lista","tipo":"all","formato":"csv","filtros":{"busca":"rua"},"pedido":"x"}', '2026-01-01';
select tests.em('2026-12-24 15:30-03');
select ok(tests.com_texto() >= 3, 'limpeza: antes dela, o texto das abandonadas está lá');
select ok(app.limpar_exportacoes() >= 1, 'limpeza: encerra as de mais de um dia');
select is((select count(*)::int from app.admin_operacoes o where o.criado_em < '2026-12-23 15:30-03' and o.resultado->>'area' = 'comunidade' and (not o.resultado ? 'fim' or o.resultado ? 'pedido' or o::text ~* 'fulano|joao')), 0, 'limpeza: nenhuma antiga fica aberta, com o texto ou com a impressão dele');
select is((tests.pag(:'o2')->>'total')::int, 2, 'limpeza: a de 23h59 continua valendo, com a busca');
select is(tests.erro(format('select tests.reg(%L, %L)', :'o2', '{"busca":"joao"}')), 'ok', 'limpeza: e repetir o pedido dela também');
select tests.reg(:'o2', null, 'concluida', 2);
select is((select array_agg(fase order by id) from app.admin_auditoria where operacao_id = :'o2'), array['solicitada', 'concluida'], 'limpeza: ela termina normalmente');
select tests.em('2026-12-24 15:31-03');
select is(app.limpar_exportacoes(), 1, 'limpeza: com um dia completo, a outra é encerrada');
select is((select o.resultado->>'fim' from app.admin_operacoes o where o.operacao_id = :'o3'), 'abandonada', 'limpeza: fica como abandonada');
select is(tests.com_texto(), 0, 'limpeza: o texto da busca não fica em lugar nenhum');
select is(tests.erro(format('select tests.pag(%L)', :'o3')), 'exportacao_nao_registrada', 'limpeza: a encerrada não se lê, em vez de sair sem o filtro');
select is(array(select fase from app.admin_auditoria where operacao_id = :'o3'), array['solicitada'], 'limpeza: a auditoria não ganha um fim que ninguém viu');
select is(app.limpar_exportacoes(), 0, 'limpeza: repetir não faz nada');
select is((select o.resultado from app.admin_operacoes o where o.operacao_id = '59000000-0000-4000-8000-0000000000aa'), '{"area":"lista","tipo":"all","formato":"csv","filtros":{"busca":"rua"},"pedido":"x"}'::jsonb, 'limpeza: as outras áreas não mudam');
select tests.em('2026-12-22 15:30-03');
select is(tests.erro(format('select tests.pag(%L)', :'o1')), 'exportacao_nao_registrada', 'exportação: concluída não se lê de novo');

-- ===== "em análise" é ter caso aberto na fila =====
-- Um alerta que não abre caso fica à vista no perfil, sem mudar a situação. Os números daqui são os da fila (app.fila_itens).
select tests.criar_usuario(x, true, '2026-02-21 12:00-03') from unnest(array['Isolada', 'ObsSemAlerta', 'ObsComAlerta']) x;
insert into sinais_suspeita (usuario_id, regra, detalhe, criado_em) values
  (tests.id('Isolada'), 'rajada', '{"acoes":40,"minutos":5}', '2026-12-12 12:00-03'),
  (tests.id('Isolada'), 'problema_falso', jsonb_build_object('problema', gen_random_uuid()), '2026-12-12 12:01-03'); -- a ocorrência não existe mais
select app.colocar_em_observacao(tests.id('ObsComAlerta'), 'rajada', '{"acoes":40,"minutos":5}');
update perfis set em_observacao = true, observacao_desde = '2026-12-12 12:00-03' where id = tests.id('ObsSemAlerta');
create function tests.situacoes(p_apelido text) returns text[] language sql as $$
  select array[tests.item(p_apelido)->>'situacao', tests.perfil(p_apelido)->>'situacao',
               (select l->>'situacao' from jsonb_array_elements(tests.exp()->'linhas') l where l->>'conta' = tests.id(p_apelido)::text)]
$$;
create function tests.quantas(p_situacao text) returns int language sql as $$ select (tests.lista(jsonb_build_object('situacao', p_situacao))->>'total')::int $$;
create function tests.soma_das_situacoes() returns int language sql as $$ select sum(tests.quantas(s))::int from unnest(array['regular', 'em_analise', 'em_observacao', 'suspensa', 'banida']) s $$;
-- quem devia estar em análise, contado pela fila: o caso é da conta, ou da ocorrência que um alerta dela cita
create function tests.com_caso() returns text[] language sql security definer as $$
  select coalesce(array_agg(pf.apelido::text order by pf.apelido::text collate "C"), '{}') from public.perfis pf
   where not pf.em_observacao and exists (select 1 from app.fila_itens() i where i.usuario_id = pf.id
            or i.tipo = 'fraude' and exists (select 1 from app.sinais_pendentes() s where s.usuario_id = pf.id and i.problema_id = any (app.sinal_problemas(s.regra, s.detalhe))))
$$;
select tests.ator('tudo59');
select is(tests.situacoes('Isolada'), array['regular', 'regular', 'regular'], 'alerta isolado: regular na lista, no perfil e na exportação');
select is(jsonb_array_length(tests.perfil('Isolada')->'moderacao'->'alertas'), 2, 'alerta isolado: continua no perfil');
select is(tests.perfil('Isolada')->'moderacao'->'item_fila', 'null'::jsonb, 'alerta isolado: sem caso na fila');
select is(tests.situacoes('Citada'), array['em_analise', 'em_analise', 'em_analise'], 'alerta que abriu o caso da ocorrência: em análise nas três leituras');
select is(tests.achados('{"situacao":"em_analise"}'), tests.com_caso(), 'filtro: em análise é quem tem caso na fila');
select is(tests.quantas('em_analise'), 2, 'contagem: as duas com caso, sem a do alerta isolado');
select is(tests.situacoes('ObsComAlerta'), array['em_observacao', 'em_observacao', 'em_observacao'], 'em observação, com alerta e caso aberto: em observação');
select is((tests.perfil('ObsComAlerta')->'moderacao'->'item_fila'->>'pendente')::boolean, true, 'em observação com alerta: o caso está aberto');
select is(tests.situacoes('ObsSemAlerta'), array['em_observacao', 'em_observacao', 'em_observacao'], 'em observação, sem alerta: em observação');
select is(tests.soma_das_situacoes(), (tests.lista()->>'total')::int, 'a soma das situações é o total, com alerta isolado');
insert into sinais_suspeita (usuario_id, regra, detalhe, criado_em) values (tests.id('Isolada'), 'deslocamento', '{"metros":9000,"minutos":1}', '2026-12-13 12:00-03');
select is(tests.situacoes('Isolada'), array['em_analise', 'em_analise', 'em_analise'], 'alerta que abriu o caso da conta: em análise nas três leituras');
select is(tests.perfil('Isolada')->'moderacao'->'item_fila'->>'item', 'conta:' || tests.id('Isolada'), 'e o perfil aponta para esse caso');
select is(tests.achados('{"situacao":"em_analise"}'), array['Analisada', 'Citada', 'Isolada'], 'filtro: a conta entra com o caso');
select is(tests.soma_das_situacoes(), (tests.lista()->>'total')::int, 'a soma das situações é o total, com o caso aberto');
select admin_decidir_conta(tests.id('Isolada'), 'liberar', 'Conferido', array(select sinal_id from app.sinais_pendentes() where usuario_id = tests.id('Isolada')), app.conta_estado(pf), gen_random_uuid()) from perfis pf where id = tests.id('Isolada');
select is(tests.situacoes('Isolada'), array['regular', 'regular', 'regular'], 'caso decidido: volta a regular');
select is(tests.perfil('Isolada')->'moderacao'->'item_fila', 'null'::jsonb, 'caso decidido: nada na fila');
select is(tests.achados('{"situacao":"em_analise"}'), tests.com_caso(), 'filtro: decidido o caso, a conta sai');
select is(tests.soma_das_situacoes(), (tests.lista()->>'total')::int, 'a soma das situações é o total, com o caso decidido');

-- ===== nada além de apelido e número =====
select tests.ator('tudo59');
select ok(strpos(tests.lista()::text || tests.lista('{}', 'recente', 2)::text || tests.lista('{}', 'recente', 3)::text || (select string_agg(admin_perfil(id)::text || admin_perfil_atividades(id, 'tudo', 1)::text, '') from vivos), '@teste.local') = 0, 'nenhum e-mail na lista, nos perfis e nas atividades');
select ok(not exists (select 1 from app.admin_auditoria a where a.area = 'comunidade' and (a::text ~ '@teste' or a::text ~* 'jo[ãa]o')), 'nenhum e-mail nem apelido na auditoria da Comunidade');
-- D8: toda chave com "bairro", em qualquer nível da resposta, tem de ser uma destas
create function tests.chaves_bairro(p jsonb) returns text[] language sql as $$
  with recursive n(caminho, v) as (
    select '', p
    union all
    select n.caminho || f.k, f.v from n cross join lateral (
      select '.' || e.key as k, e.value as v from jsonb_each(case when jsonb_typeof(n.v) = 'object' then n.v else '{}' end) e
      union all select '[]', a from jsonb_array_elements(case when jsonb_typeof(n.v) = 'array' then n.v else '[]' end) a) f
  )
  select coalesce(array_agg(distinct caminho order by caminho), '{}') from n where caminho ~* '(bairro|regi)[^.]*$'
$$;
select is(tests.chaves_bairro((select jsonb_agg(admin_perfil(id)) from vivos)), array['[].recentes[].bairro'], 'D8, perfil: só o bairro de cada atividade');
select is(tests.chaves_bairro((select jsonb_agg(admin_perfil_atividades(id, 'tudo', 1)) from vivos)), array['[].itens[].bairro'], 'D8, atividades: só o bairro de cada uma');
select is(tests.chaves_bairro((select jsonb_agg(tests.lista('{}', 'recente', p)) from generate_series(1, 3) p)), array['[].itens[].ultima_atividade.bairro'], 'D8, lista: só o bairro da última atividade');
select is(tests.chaves_bairro((select jsonb_agg(admin_perfil_emblemas(id)) from vivos)), '{}', 'D8, emblemas: nenhum bairro, nem no Fiscal do bairro');

select * from finish();
rollback;
