begin;
\ir _helpers.psql
select plan(105);

-- Modelo do painel administrativo (lote 01): equipe, permissões por área, auditoria só de acréscimo,
-- operações idempotentes e o protocolo sequencial dos problemas (D5 a, visível só para a equipe).
select tests.em('2026-12-22 15:30-03');

-- Simula a chamada de dentro de uma RPC security definer: o papel continua postgres, mas auth.uid()
-- passa a ser p_uid (ou nulo).
create function tests.ator(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', 'authenticated')::text end, true)
$$;
create function tests.membro(p_uid uuid, p_nome text, p_email text) returns uuid language sql as $$
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  values (p_uid, p_email, p_nome, 'moderacao', 'vinculado') returning id
$$;

-- ===== áreas =====
select is(app.areas_admin(),
          '{geral,mapa,lista,moderacao,penalidades,comunidade,estatisticas,relatorios,configuracoes}'::text[],
          'app.areas_admin(): as 9 áreas na ordem do painel');
select volatility_is('app', 'areas_admin', '{}'::name[], 'immutable', 'app.areas_admin é immutable');

-- ===== tabelas e colunas =====
select has_table('app', 'admin_equipe', 'app.admin_equipe existe');
select has_table('app', 'admin_permissoes', 'app.admin_permissoes existe');
select has_table('app', 'admin_auditoria', 'app.admin_auditoria existe');
select has_table('app', 'admin_operacoes', 'app.admin_operacoes existe');
select columns_are('app', 'admin_equipe',
  array['id','usuario_id','email','nome','perfil','proprietario','ativo','convite','versao',
        'criado_em','criado_por','atualizado_em','atualizado_por'], 'admin_equipe: colunas');
select columns_are('app', 'admin_permissoes', array['membro_id','area','ler','alterar','exportar'],
  'admin_permissoes: colunas');
select columns_are('app', 'admin_auditoria',
  array['id','operacao_id','ator','ator_nome','acao','area','objeto_tipo','objeto_id','protocolo',
        'antes','depois','motivo','contexto','fase','criado_em'], 'admin_auditoria: colunas');
select columns_are('app', 'admin_operacoes', array['operacao_id','ator','acao','resultado','criado_em'],
  'admin_operacoes: colunas');
select col_is_pk('app', 'admin_equipe', 'id', 'admin_equipe: pk id');
select col_is_pk('app', 'admin_permissoes', array['membro_id','area'], 'admin_permissoes: pk (membro_id, area)');
select col_is_pk('app', 'admin_operacoes', 'operacao_id', 'admin_operacoes: pk operacao_id');
select ok((select atttypid = 'extensions.citext'::regtype from pg_attribute
            where attrelid = 'app.admin_equipe'::regclass and attname = 'email'), 'admin_equipe.email é citext');
select col_not_null('app', 'admin_equipe', 'email', 'admin_equipe.email not null');
select col_is_null('app', 'admin_equipe', 'usuario_id', 'admin_equipe.usuario_id aceita nulo (convite pendente)');
select col_default_is('app', 'admin_equipe', 'versao', '1', 'admin_equipe.versao começa em 1');
select col_default_is('app', 'admin_equipe', 'proprietario', 'false', 'admin_equipe.proprietario começa falso');
select col_default_is('app', 'admin_equipe', 'ativo', 'true', 'admin_equipe.ativo começa verdadeiro');
select col_is_unique('app', 'admin_equipe', 'usuario_id', 'admin_equipe.usuario_id único');
select col_is_unique('app', 'admin_equipe', 'email', 'admin_equipe.email único');
select ok((select confdeltype = 'n' from pg_constraint
            where conrelid = 'app.admin_equipe'::regclass and contype = 'f'
              and confrelid = 'auth.users'::regclass), 'admin_equipe.usuario_id: on delete set null');
select ok((select confdeltype = 'c' from pg_constraint
            where conrelid = 'app.admin_permissoes'::regclass and contype = 'f'
              and confrelid = 'app.admin_equipe'::regclass), 'admin_permissoes.membro_id: on delete cascade');
select col_default_is('app', 'admin_auditoria', 'fase', 'concluida', 'admin_auditoria.fase padrão concluida');
select col_is_null('app', 'admin_auditoria', 'ator', 'admin_auditoria.ator aceita nulo (sistema)');
select col_not_null('app', 'admin_auditoria', 'acao', 'admin_auditoria.acao not null');
select ok((select attidentity in ('a','d') from pg_attribute
            where attrelid = 'app.admin_auditoria'::regclass and attname = 'id'), 'admin_auditoria.id é identity');
select ok((select count(*) = 4 from pg_index i
            where i.indrelid = 'app.admin_auditoria'::regclass and not i.indisprimary
              and pg_get_indexdef(i.indexrelid) ~ any(array[
                '\(criado_em DESC\)$', '\(ator, criado_em DESC\)$', '\(acao, criado_em DESC\)$', '\(protocolo\)$'])),
          'admin_auditoria: índices por data, ator, ação e protocolo');

-- ===== restrições da equipe =====
select throws_ok($$ insert into app.admin_equipe (email, nome, perfil, convite) values ('x@teste.local', '  ', 'consulta', 'pendente') $$,
                 '23514', null, 'equipe: nome vazio recusado');
select throws_ok($$ insert into app.admin_equipe (email, nome, perfil, convite) values ('x@teste.local', repeat('a', 71), 'consulta', 'pendente') $$,
                 '23514', null, 'equipe: nome com 71 caracteres recusado');
select lives_ok($$ insert into app.admin_equipe (email, nome, perfil, convite) values ('setenta@teste.local', repeat('a', 70), 'consulta', 'pendente') $$,
                'equipe: nome com 70 caracteres aceito');
select throws_ok($$ insert into app.admin_equipe (email, nome, perfil, convite) values (repeat('a', 140) || '@teste.local', 'X', 'consulta', 'pendente') $$,
                 '23514', null, 'equipe: e-mail com mais de 150 caracteres recusado');
select throws_ok($$ insert into app.admin_equipe (email, nome, perfil, convite) values ('y@teste.local', 'Y', 'dono', 'pendente') $$,
                 '23514', null, 'equipe: perfil fora da lista recusado');
select throws_ok($$ insert into app.admin_equipe (email, nome, perfil, convite) values ('y@teste.local', 'Y', 'consulta', 'enviado') $$,
                 '23514', null, 'equipe: convite fora da lista recusado');
select throws_ok($$ insert into app.admin_equipe (email, nome, perfil, convite) values ('SETENTA@teste.local', 'Z', 'consulta', 'pendente') $$,
                 '23505', null, 'equipe: e-mail único sem diferença de maiúsculas');

-- ===== restrições das permissões =====
select id as m_perm from app.admin_equipe where email = 'setenta@teste.local' \gset
select throws_ok(format($$ insert into app.admin_permissoes values (%L, 'ver_como', true, false, false) $$, :'m_perm'),
                 '23514', null, 'permissões: área fora da lista recusada');
select throws_ok(format($$ insert into app.admin_permissoes values (%L, 'lista', false, true, false) $$, :'m_perm'),
                 '23514', null, 'permissões: alterar sem ler recusado');
select throws_ok(format($$ insert into app.admin_permissoes values (%L, 'lista', false, false, true) $$, :'m_perm'),
                 '23514', null, 'permissões: exportar sem ler recusado');
select throws_ok(format($$ insert into app.admin_permissoes values (%L, 'geral', true, true, false) $$, :'m_perm'),
                 '23514', null, 'permissões: alterar em geral recusado (W só em lista, moderação, penalidades, configurações)');
select throws_ok(format($$ insert into app.admin_permissoes values (%L, 'estatisticas', true, true, false) $$, :'m_perm'),
                 '23514', null, 'permissões: alterar em estatísticas recusado');
select throws_ok(format($$ insert into app.admin_permissoes values (%L, 'configuracoes', true, false, true) $$, :'m_perm'),
                 '23514', null, 'permissões: exportar em configurações recusado');
select lives_ok(format($$ insert into app.admin_permissoes values
                         (%1$L, 'lista', true, true, true), (%1$L, 'moderacao', true, true, true),
                         (%1$L, 'penalidades', true, true, true), (%1$L, 'configuracoes', true, true, false),
                         (%1$L, 'relatorios', true, false, true) $$, :'m_perm'),
                'permissões: combinações válidas aceitas');
delete from app.admin_equipe where id = :'m_perm';
select is((select count(*)::int from app.admin_permissoes where membro_id = :'m_perm'), 0,
          'permissões: apagar o membro apaga as permissões');

-- ===== RLS e grants =====
select ok((select bool_and(relrowsecurity) from pg_class
            where oid in ('app.admin_equipe'::regclass, 'app.admin_permissoes'::regclass,
                          'app.admin_auditoria'::regclass, 'app.admin_operacoes'::regclass)),
          'RLS ligada nas 4 tabelas');
select ok(not exists (
            select 1 from (values ('app.admin_equipe'), ('app.admin_permissoes'), ('app.admin_auditoria'), ('app.admin_operacoes')) t(tab)
              cross join (values ('anon'), ('authenticated')) r(papel)
              cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p(priv)
             where has_table_privilege(r.papel, t.tab, p.priv)),
          'nenhum privilégio de tabela para anon e authenticated');
select ok(not exists (select 1 from information_schema.role_table_grants
                        where table_schema = 'app' and table_name like 'admin\_%'
                          and grantee in ('PUBLIC', 'anon', 'authenticated')),
          'nenhum grant registrado para PUBLIC, anon e authenticated');
select ok(not has_sequence_privilege('anon', 'app.admin_auditoria_id_seq', 'usage')
          and not has_sequence_privilege('authenticated', 'app.admin_auditoria_id_seq', 'usage')
          and not has_sequence_privilege('authenticated', 'app.admin_auditoria_id_seq', 'select'),
          'sequência da auditoria sem grant');
select ok(not exists (
            select 1 from (values ('app.auditar(uuid,text,text,text,text,bigint,jsonb,jsonb,text,jsonb,text)'),
                                  ('app.operacao_anterior(uuid,text)'), ('app.operacao_concluir(uuid,text,jsonb)'),
                                  ('app.carregar_equipe_de_perfis()'), ('app.auditoria_imutavel()'),
                                  ('app.protocolo_texto(bigint)')) f(sig)
              cross join (values ('public'), ('anon'), ('authenticated')) r(papel)
             where has_function_privilege(r.papel, f.sig, 'execute')),
          'funções internas sem execute para public, anon e authenticated');
select ok(not has_table_privilege('service_role', 'app.admin_auditoria', 'update')
          and not has_table_privilege('service_role', 'app.admin_auditoria', 'delete')
          and not has_table_privilege('service_role', 'app.admin_auditoria', 'truncate'),
          'service_role não altera, apaga nem trunca a auditoria');

-- ===== auditar =====
select tests.criar_usuario('aud_moderador') as u_mod \gset
select tests.membro(:'u_mod', 'Moderadora Um', 'aud_moderador@teste.local') as m_mod \gset
select tests.ator(:'u_mod');
select app.auditar(gen_random_uuid(), 'teste_auditar', 'moderacao', 'problema', 'abc', 42,
                   '{"status":"aberto"}', '{"status":"resolvido"}', 'motivo curto',
                   '{"token":"t","url":"u","signedUrl":"s","senha":"x","codigo":"123456","origem":"painel",
                     "foto":{"signedUrl":"s2","path":"a/b.jpg"},"itens":[{"token":"t2","n":1}]}') as aud1 \gset
select tests.ator(null);
select is((select ator from app.admin_auditoria where id = :aud1), :'u_mod'::uuid, 'auditar: grava ator = auth.uid()');
select is((select ator_nome from app.admin_auditoria where id = :aud1), 'Moderadora Um', 'auditar: grava o nome do membro');
select is((select contexto from app.admin_auditoria where id = :aud1),
          '{"origem":"painel","foto":{"path":"a/b.jpg"},"itens":[{"n":1}]}'::jsonb,
          'auditar: contexto sem token, url, signedUrl, senha nem codigo (também aninhados)');
select is((select (fase, area, objeto_tipo, objeto_id, protocolo, motivo)::text from app.admin_auditoria where id = :aud1),
          '(concluida,moderacao,problema,abc,42,"motivo curto")', 'auditar: fase padrão e demais campos');
select is((select (antes, depois)::text from app.admin_auditoria where id = :aud1),
          '("{""status"": ""aberto""}","{""status"": ""resolvido""}")', 'auditar: antes e depois guardados');
select is((select criado_em from app.admin_auditoria where id = :aud1), '2026-12-22 15:30-03'::timestamptz,
          'auditar: criado_em vem de app.agora()');
update app.admin_equipe set nome = 'Moderadora Renomeada' where id = :'m_mod';
select tests.ator(:'u_mod');
select app.auditar(gen_random_uuid(), 'teste_auditar', null, null, null, null, null, null, null, null, 'tentativa') as aud2 \gset
select tests.ator(null);
select is((select string_agg(ator_nome, ' / ' order by id) from app.admin_auditoria where id in (:aud1, :aud2)),
          'Moderadora Um / Moderadora Renomeada', 'auditar: o nome é o daquela hora (linha antiga não muda)');
select is((select fase from app.admin_auditoria where id = :aud2), 'tentativa', 'auditar: grava a fase pedida');
select app.auditar(null, 'teste_sistema', null, null, null, null, null, null, null, null) as aud3 \gset
select is((select (ator is null and ator_nome is null) from app.admin_auditoria where id = :aud3), true,
          'auditar: sem sessão, o ator é o sistema (nulo)');
select tests.criar_usuario('aud_cidadao') as u_cid \gset
select tests.ator(:'u_cid');
select app.auditar(null, 'teste_nao_membro', null, null, null, null, null, null, null, null) as aud4 \gset
select tests.ator(null);
select is((select (ator = :'u_cid'::uuid and ator_nome is null) from app.admin_auditoria where id = :aud4), true,
          'auditar: quem não é membro fica sem nome');
select throws_ok($$ select app.auditar(null, 'x', null, null, null, null, null, null, repeat('m', 501), null) $$,
                 '23514', null, 'auditar: motivo com mais de 500 caracteres recusado');
select throws_ok($$ select app.auditar(null, 'x', null, null, null, null, null, null, null, null, 'pendente') $$,
                 '23514', null, 'auditar: fase fora da lista recusada');
select lives_ok($$ select app.auditar(null, 'x', null, null, null, null, null, null, repeat('m', 500), null, 'falhou') $$,
                'auditar: motivo com 500 caracteres e fase falhou aceitos');

-- ===== auditoria só de acréscimo =====
select throws_ok(format('update app.admin_auditoria set motivo = %L where id = %s', 'mudou', :aud1),
                 'P0001', 'auditoria_imutavel', 'auditoria: update recusado');
select throws_ok(format('delete from app.admin_auditoria where id = %s', :aud1),
                 'P0001', 'auditoria_imutavel', 'auditoria: delete recusado');
select throws_ok('truncate app.admin_auditoria', 'P0001', 'auditoria_imutavel', 'auditoria: truncate recusado');
select is((select motivo from app.admin_auditoria where id = :aud1), 'motivo curto', 'auditoria: a linha ficou como estava');
select ok((select count(*) = 2 from pg_trigger
            where tgrelid = 'app.admin_auditoria'::regclass and not tgisinternal
              and tgfoid = 'app.auditoria_imutavel()'::regprocedure
              and (tgtype & 2) = 2),
          'auditoria: os gatilhos são before');

-- ===== operações idempotentes =====
select gen_random_uuid() as op1 \gset
select tests.ator(:'u_mod');
select is(app.operacao_anterior(:'op1', 'decidir'), null, 'operação nova: operacao_anterior devolve nulo');
select is(app.operacao_concluir(:'op1', 'decidir', '{"ok":true,"versao":2}'), '{"ok":true,"versao":2}'::jsonb,
          'operacao_concluir devolve o resultado');
select is(app.operacao_anterior(:'op1', 'decidir'), '{"ok":true,"versao":2}'::jsonb,
          'repetição: operacao_anterior devolve o resultado guardado');
select is((select (ator, acao, criado_em)::text from app.admin_operacoes where operacao_id = :'op1'),
          format('(%s,decidir,"%s")', :'u_mod', '2026-12-22 15:30-03'::timestamptz), 'operação guarda ator, ação e hora');
select throws_ok(format('select app.operacao_anterior(%L, %L)', :'op1', 'banir'), 'P0001', 'operacao_reutilizada',
                 'mesma operação com outra ação é recusada');
select throws_ok(format('select app.operacao_concluir(%L, %L, %L)', :'op1', 'decidir', '{}'), '23505', null,
                 'concluir duas vezes a mesma operação é recusado');
select tests.ator(:'u_cid');
select throws_ok(format('select app.operacao_anterior(%L, %L)', :'op1', 'decidir'), 'P0001', 'operacao_reutilizada',
                 'mesma operação com outro ator é recusada');
select tests.ator(null);
select throws_ok(format('select app.operacao_anterior(%L, %L)', :'op1', 'decidir'), 'P0001', 'operacao_reutilizada',
                 'mesma operação sem ator é recusada');
select throws_ok($$ select app.operacao_anterior(null, 'decidir') $$, 'P0001', 'operacao_obrigatoria',
                 'operacao_anterior sem id é recusada');
select throws_ok($$ select app.operacao_concluir(null, 'decidir', '{}') $$, 'P0001', 'operacao_obrigatoria',
                 'operacao_concluir sem id é recusada');

-- ===== carga inicial a partir de perfis.admin =====
select is((select count(*)::int from app.admin_auditoria where acao = 'migracao_equipe'), 1,
          'a migração gravou uma linha migracao_equipe');
select is((select (ator is null and fase = 'concluida') from app.admin_auditoria where acao = 'migracao_equipe'), true,
          'migracao_equipe tem ator nulo (sistema)');
select is((select (contexto->>'membros')::int from app.admin_auditoria where acao = 'migracao_equipe'),
          (select count(*)::int from app.admin_equipe where perfil = 'gestao' and convite = 'vinculado' and criado_por is null
             and usuario_id in (select id from public.perfis where admin)),
          'a migração criou um membro por perfis.admin');

-- Admins que já existem sem membro (ex.: a conta admin do teste:criar, criada depois das migrações)
-- também entram na carga; o teste conta a partir deles para não depender do estado do banco.
select count(*)::int as pre from public.perfis pf join auth.users u on u.id = pf.id
 where pf.admin and u.email is not null and char_length(u.email) <= 150
   and not exists (select 1 from app.admin_equipe e where e.usuario_id = pf.id or e.email = u.email::extensions.citext) \gset
select tests.criar_usuario('carga_adm') as u_adm \gset
select tests.criar_usuario('carga_adm2') as u_adm2 \gset
select tests.criar_usuario('carga_banido') as u_ban \gset
-- Admins de antes do espelho de perfis.admin (lote 02): a marca de sessão desliga o espelho, que
-- senão criaria o membro na hora e não sobraria nada para a carga.
select set_config('app.sincronizando', '1', true);
update public.perfis set admin = true where id in (:'u_adm', :'u_adm2', :'u_ban');
select set_config('app.sincronizando', '', true);
update public.perfis set banido = true where id = :'u_ban';
update public.perfis set apelido = null where id = :'u_adm2';
select is(app.carregar_equipe_de_perfis(), :pre + 3, 'carga: um membro por perfis.admin sem membro');
select is((select (email::text, nome, perfil, convite, ativo, proprietario, versao)::text from app.admin_equipe where usuario_id = :'u_adm'),
          '(carga_adm@teste.local,carga_adm,gestao,vinculado,t,f,1)', 'carga: gestao, vinculado, ativo, e-mail de auth.users');
select is((select nome from app.admin_equipe where usuario_id = :'u_adm2'), 'carga_adm2',
          'carga: sem apelido, o nome vem do e-mail');
select is((select ativo from app.admin_equipe where usuario_id = :'u_ban'), false,
          'carga: admin banido entra desativado');
select is((select string_agg(area || ':' || case when ler then 'R' else '' end || case when alterar then 'W' else '' end
                             || case when exportar then 'X' else '' end, ' ' order by array_position(app.areas_admin(), area))
             from app.admin_permissoes p join app.admin_equipe e on e.id = p.membro_id where e.usuario_id = :'u_adm'),
          'geral:RX mapa:RX lista:RWX moderacao:RWX penalidades:RWX comunidade:RX estatisticas:RX relatorios:RX configuracoes:RW',
          'carga: permissões do perfil Gestão (Apêndice D)');
select is((select count(*)::int from app.admin_auditoria where acao = 'migracao_equipe'), 2, 'carga: grava migracao_equipe');
select is((select (contexto->>'membros')::int from app.admin_auditoria where acao = 'migracao_equipe' order by id desc limit 1), :pre + 3,
          'carga: a auditoria conta os membros criados');
select is(app.carregar_equipe_de_perfis(), 0, 'carga repetida não duplica');

-- ===== protocolo =====
select has_column('public', 'problemas', 'protocolo', 'problemas.protocolo existe');
select col_type_is('public', 'problemas', 'protocolo', 'bigint', 'problemas.protocolo é bigint');
select col_not_null('public', 'problemas', 'protocolo', 'problemas.protocolo not null');
select col_default_is('public', 'problemas', 'protocolo', 'nextval(''problemas_protocolo_seq''::regclass)',
                      'problemas.protocolo vem da sequência');
select col_is_unique('public', 'problemas', 'protocolo', 'problemas.protocolo único');
select has_sequence('public', 'problemas_protocolo_seq', 'public.problemas_protocolo_seq existe');
select ok(not has_sequence_privilege('anon', 'public.problemas_protocolo_seq', 'usage')
          and not has_sequence_privilege('authenticated', 'public.problemas_protocolo_seq', 'usage')
          and not has_sequence_privilege('authenticated', 'public.problemas_protocolo_seq', 'select'),
          'sequência do protocolo sem grant para clientes');
select ok(not has_column_privilege('anon', 'public.problemas', 'protocolo', 'select')
          and not has_column_privilege('authenticated', 'public.problemas', 'protocolo', 'select'),
          'clientes não leem problemas.protocolo direto');
create function tests.problema_novo(p_quando timestamptz) returns uuid language sql as $$
  insert into problemas (categoria, ponto, status, criado_em)
  values ('buraco', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(random() * 1000)), 4326)::geography, 'aberto', p_quando)
  returning id
$$;
select tests.problema_novo('2026-12-22 10:00-03') as pr1 \gset
select tests.problema_novo('2026-12-22 09:00-03') as pr2 \gset
select tests.problema_novo('2026-12-22 11:00-03') as pr3 \gset
select is((select array_agg(protocolo - (select protocolo from problemas where id = :'pr1') order by protocolo)
             from problemas where id in (:'pr1', :'pr2', :'pr3')), '{0,1,2}'::bigint[],
          'protocolo: novos problemas recebem números seguidos');
select ok((select protocolo from problemas where id = :'pr1') < (select protocolo from problemas where id = :'pr2')
          and (select protocolo from problemas where id = :'pr2') < (select protocolo from problemas where id = :'pr3'),
          'protocolo segue a ordem de criação');
select throws_ok(format($$ insert into problemas (categoria, ponto, status, protocolo)
                           values ('buraco', ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, 'aberto',
                                   (select protocolo from problemas where id = %L)) $$, tests.lng(), tests.lat(0), :'pr1'),
                 '23505', null, 'protocolo repetido é recusado');
select throws_ok(format('update problemas set protocolo = 999999 where id = %L', :'pr1'),
                 'P0001', 'protocolo_imutavel', 'o protocolo não muda depois de criado');
select lives_ok(format('update problemas set em_analise = true where id = %L', :'pr1'),
                'outras colunas do problema continuam mudando');
select is(app.protocolo_texto(123), 'JO-00123', 'protocolo_texto(123) = JO-00123');
select is(app.protocolo_texto(123456), 'JO-123456', 'protocolo_texto não corta números grandes');
select volatility_is('app', 'protocolo_texto', array['bigint']::name[], 'immutable', 'app.protocolo_texto é immutable');
select ok(not exists (
            select 1 from pg_proc p
             where p.pronamespace = 'public'::regnamespace
               and p.proname not like 'admin\_%'
               and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
               and (pg_get_function_result(p.oid) ~* 'protocolo' or p.prosrc ~* '\mprotocolo\M')),
          'nenhuma RPC cidadã (fora as admin_*) devolve o protocolo');

select * from finish();
rollback;
