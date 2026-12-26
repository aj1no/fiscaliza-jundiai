begin;
\ir _helpers.psql
select plan(102);

-- Equipe do painel (lote 02, D10 e D19): app.definir_proprietario, o dono protegido,
-- admin_equipe_listar/salvar/ativar/vincular e excluir_minha_conta com dono_unico.
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave = 'admin_exige_mfa';

create function tests.n_auditoria() returns int language sql as $$ select count(*)::int from app.admin_auditoria $$;
create function tests.membro_id(p_email text) returns uuid language sql as $$
  select id from app.admin_equipe where email = p_email::extensions.citext
$$;
create function tests.versao(p_email text) returns int language sql as $$
  select versao from app.admin_equipe where email = p_email::extensions.citext
$$;
create function tests.matriz(p_email text) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(p.area, case when p.ler then 'R' else '' end || case when p.alterar then 'W' else '' end
                                           || case when p.exportar then 'X' else '' end), '{}')
    from app.admin_permissoes p join app.admin_equipe e on e.id = p.membro_id
   where e.email = p_email::extensions.citext
$$;

select tests.criar_usuario('e42_dono') as u_dono \gset
select tests.criar_usuario('e42_gestao') as u_ges \gset
select tests.criar_usuario('e42_cidadao') as u_cid \gset
select tests.criar_usuario('e42_convidada') as u_conv \gset
select tests.criar_usuario('e42_naoconf', false) as u_nc \gset
update perfis set admin = true where id = :'u_ges';

-- ===== definir_proprietario (D10): comando único de implantação, só para postgres =====
select ok(not exists (select 1 from (values ('public'), ('anon'), ('authenticated'), ('service_role')) r(papel)
                       where has_function_privilege(r.papel, 'app.definir_proprietario(extensions.citext)', 'execute')),
          'definir_proprietario: ninguém além de postgres executa');
select throws_ok($$ select app.definir_proprietario('ninguem@teste.local') $$, 'P0001', 'nao_encontrado',
                 'definir_proprietario: e-mail sem conta');
select tests.n_auditoria() as a0 \gset
select app.definir_proprietario('E42_DONO@teste.local') as m_dono \gset
select is((select (usuario_id, perfil, proprietario, ativo, convite)::text from app.admin_equipe where id = :'m_dono'),
          format('(%s,gestao,t,t,vinculado)', :'u_dono'), 'definir_proprietario: cria o dono Gestão vinculado');
select is((select admin from perfis where id = :'u_dono'), true, 'definir_proprietario: perfis.admin acompanha');
select is(tests.n_auditoria(), :a0 + 1, 'definir_proprietario: grava uma linha na auditoria');
select is((select contexto->>'rotulo' from app.admin_auditoria order by id desc limit 1), 'Proprietário definido',
          'definir_proprietario: rótulo da auditoria');
select is(app.definir_proprietario('e42_dono@teste.local'), :'m_dono'::uuid, 'definir_proprietario: repetir devolve o mesmo membro');
select is(tests.n_auditoria(), :a0 + 1, 'definir_proprietario: repetir não grava de novo');
select is((select count(*)::int from app.admin_equipe where proprietario), 1, 'um proprietário');

-- ===== listar: só o dono =====
select tests.como(:'u_ges');
select throws_ok($$ select admin_equipe_listar() $$, 'P0001', 'sem_permissao', 'listar: Gestão não lista a equipe');
select tests.como_aal1(:'u_dono');
select throws_ok($$ select admin_equipe_listar() $$, 'P0001', 'mfa_necessario', 'listar: dono em aal1');
select tests.como(:'u_dono');
select is(jsonb_array_length(admin_equipe_listar()->'membros'), 2, 'listar: dono e o admin antigo');
select is(admin_equipe_listar()->'membros'->0->>'id', :'m_dono', 'listar: o dono vem primeiro');
select ok((select bool_and(m ?& array['id','nome','email','perfil','proprietario','ativo','convite','permissoes','criado_em','versao'])
             from jsonb_array_elements(admin_equipe_listar()->'membros') m), 'listar: os campos de cada membro');
select ok(jsonb_typeof(admin_equipe_listar()->'versao') = 'number', 'listar: versão da equipe');
select tests.como_admin_db();

-- ===== salvar: criar =====
select tests.n_auditoria() as a1 \gset
select tests.como(:'u_dono');
select admin_equipe_salvar(null, '  Convidada  ', 'E42_Convidada@Teste.Local', 'consulta', null, null, gen_random_uuid()) as r_cria \gset
select is(:'r_cria'::jsonb->'membro'->>'convite', 'pendente', 'criar: convite pendente');
select is(:'r_cria'::jsonb->'membro'->>'email', 'e42_convidada@teste.local', 'criar: e-mail em minúsculas');
select is(:'r_cria'::jsonb->'membro'->>'nome', 'Convidada', 'criar: nome sem espaços nas pontas');
select is(:'r_cria'::jsonb->'membro'->>'perfil', 'consulta', 'criar: perfil pronto sem matriz usa a do perfil');
select tests.como_admin_db();
select is(tests.matriz('e42_convidada@teste.local'), '{"geral":"R","mapa":"R","lista":"R","estatisticas":"R"}'::jsonb,
          'criar: permissões do perfil Consulta gravadas');
select is((select usuario_id from app.admin_equipe where email = 'e42_convidada@teste.local'), null,
          'criar: sem vínculo até o primeiro login');
select is((select (criado_por, atualizado_por)::text from app.admin_equipe where email = 'e42_convidada@teste.local'),
          format('(%s,%s)', :'u_dono', :'u_dono'), 'criar: autor gravado');
select is(tests.n_auditoria(), :a1 + 1, 'criar: uma linha na auditoria');
select is((select (acao, objeto_tipo, objeto_id, contexto->>'rotulo', depois->>'email')::text from app.admin_auditoria order by id desc limit 1),
          format('(equipe,membro,%s,"Cadastro criado",e42_convidada@teste.local)', tests.membro_id('e42_convidada@teste.local')),
          'criar: auditoria da equipe com o depois');

-- convite pendente não dá privilégio
select tests.como(:'u_conv');
select is(admin_sessao(), null, 'convite pendente: admin_sessao nulo antes do vínculo');
select is(admin_resumo(), null, 'convite pendente: admin_resumo nulo');
select throws_ok($$ select * from admin_listar_observacao() $$, 'P0001', 'sem_permissao', 'convite pendente: sem privilégio');
select tests.como_admin_db();

-- ===== salvar: validações (nenhuma deixa auditoria) =====
select tests.n_auditoria() as a2 \gset
select tests.como(:'u_dono');
select throws_ok($$ select admin_equipe_salvar(null, '   ', 'x1@teste.local', 'consulta', null, null, gen_random_uuid()) $$,
                 'P0001', 'nome_invalido', 'nome vazio');
select throws_ok(format($$ select admin_equipe_salvar(null, %L, 'x1@teste.local', 'consulta', null, null, gen_random_uuid()) $$, repeat('a', 71)),
                 'P0001', 'nome_invalido', 'nome com 71 caracteres');
select throws_ok($$ select admin_equipe_salvar(null, 'X', 'sem-arroba', 'consulta', null, null, gen_random_uuid()) $$,
                 'P0001', 'email_invalido', 'e-mail sem formato');
select throws_ok($$ select admin_equipe_salvar(null, 'X', 'a b@teste.local', 'consulta', null, null, gen_random_uuid()) $$,
                 'P0001', 'email_invalido', 'e-mail com espaço');
select throws_ok(format($$ select admin_equipe_salvar(null, 'X', %L, 'consulta', null, null, gen_random_uuid()) $$, repeat('a', 140) || '@teste.local'),
                 'P0001', 'email_invalido', 'e-mail com mais de 150 caracteres');
select throws_ok($$ select admin_equipe_salvar(null, 'X', 'E42_CONVIDADA@teste.local', 'consulta', null, null, gen_random_uuid()) $$,
                 'P0001', 'email_em_uso', 'e-mail único sem diferença de maiúsculas');
select throws_ok($$ select admin_equipe_salvar(null, 'X', 'x1@teste.local', 'personalizado', '{}', null, gen_random_uuid()) $$,
                 'P0001', 'sem_area', 'sem nenhuma área');
select throws_ok($$ select admin_equipe_salvar(null, 'X', 'x1@teste.local', 'personalizado', null, null, gen_random_uuid()) $$,
                 'P0001', 'sem_area', 'personalizado sem matriz');
select throws_ok($$ select admin_equipe_salvar(null, 'X', 'x1@teste.local', 'personalizado', '{"moderacao":"RW"}', null, gen_random_uuid()) $$,
                 'P0001', 'sem_area', 'moderação sem lista some na normalização e não sobra área');
select throws_ok($$ select admin_equipe_salvar(null, 'X', 'x1@teste.local', 'personalizado', '{"geral":"RW"}', null, gen_random_uuid()) $$,
                 'P0001', 'permissoes_invalidas', 'W onde não existe');
select throws_ok($$ select admin_equipe_salvar(null, 'X', 'x1@teste.local', 'dono', '{"geral":"R"}', null, gen_random_uuid()) $$,
                 'P0001', 'perfil_invalido', 'perfil fora da lista');
select throws_ok($$ select admin_equipe_salvar(null, 'X', 'x1@teste.local', 'consulta', null, null, null) $$,
                 'P0001', 'operacao_obrigatoria', 'sem id de operação');
select tests.como_admin_db();
select is(tests.n_auditoria(), :a2, 'falhas não deixam auditoria parcial');
select is((select count(*)::int from app.admin_equipe where email = 'x1@teste.local'), 0, 'falhas não deixam membro');

-- ===== salvar: normalização (regras 1–7) =====
select tests.como(:'u_dono');
select admin_equipe_salvar(null, 'Norma', 'norma@teste.local', 'consulta', '{"lista":"W","moderacao":"R","geral":"R"}', null, gen_random_uuid()) as r_norma \gset
select is(:'r_norma'::jsonb->'membro'->>'perfil', 'personalizado', 'regra 7: matriz diferente do perfil vira Personalizado');
select tests.como_admin_db();
select is(tests.matriz('norma@teste.local'), '{"geral":"R","lista":"RW","moderacao":"R"}'::jsonb, 'regra 1: W em lista traz o R');
select tests.como(:'u_dono');
select admin_equipe_salvar(null, 'Pena', 'pena@teste.local', 'personalizado',
                           '{"geral":"R","moderacao":"RW","penalidades":"RWX"}', null, gen_random_uuid()) as r_pena \gset
select tests.como_admin_db();
select is(tests.matriz('pena@teste.local'), '{"geral":"R","penalidades":"RX"}'::jsonb,
          'regras 5 e 6: sem lista sai a moderação, e penalidades perde o W');
select tests.como(:'u_dono');
select admin_equipe_salvar(null, 'Analista', 'analista@teste.local', 'analise',
                           '{"geral":"RX","mapa":"RX","lista":"R","estatisticas":"RX","relatorios":"RX"}', null, gen_random_uuid()) as r_ana \gset
select is(:'r_ana'::jsonb->'membro'->>'perfil', 'analise', 'matriz igual à do perfil mantém o perfil');
select is(:'r_ana'::jsonb->'membro'->'permissoes'->'relatorios', '{"r": true, "w": false, "x": true}'::jsonb,
          'o resultado traz as permissões em {r,w,x}');
select tests.como_admin_db();

-- ===== salvar: editar, versão e idempotência =====
select tests.membro_id('e42_convidada@teste.local') as m_conv \gset
select tests.versao('e42_convidada@teste.local') as v_conv \gset
select tests.n_auditoria() as a3 \gset
select gen_random_uuid() as op_ed \gset
select tests.como(:'u_dono');
select throws_ok(format($$ select admin_equipe_salvar(%L, 'Convidada', 'e42_convidada@teste.local', 'moderacao', null, %s, gen_random_uuid()) $$,
                        :'m_conv', :v_conv + 1),
                 'P0001', 'versao_conflito', 'editar com versão errada: versao_conflito');
select throws_ok(format($$ select admin_equipe_salvar(%L, 'Convidada', 'e42_convidada@teste.local', 'moderacao', null, 1, gen_random_uuid()) $$,
                        gen_random_uuid()),
                 'P0001', 'nao_encontrado', 'editar membro inexistente');
select admin_equipe_salvar(:'m_conv', 'Convidada Silva', 'e42_convidada@teste.local', 'moderacao', null, :v_conv, :'op_ed') as r_ed \gset
select is(:'r_ed'::jsonb->'membro'->>'nome', 'Convidada Silva', 'editar: nome novo');
select is((:'r_ed'::jsonb->'membro'->>'versao')::int, :v_conv + 1, 'editar: versão sobe');
select is(admin_equipe_salvar(:'m_conv', 'Convidada Silva', 'e42_convidada@teste.local', 'moderacao', null, :v_conv, :'op_ed'),
          :'r_ed'::jsonb, 'repetir a mesma operação devolve o mesmo resultado');
select tests.como_admin_db();
select is(tests.n_auditoria(), :a3 + 1, 'editar e repetir: uma linha só na auditoria');
select is(tests.matriz('e42_convidada@teste.local'),
          '{"geral":"R","mapa":"R","lista":"RW","moderacao":"RW","penalidades":"R","comunidade":"R"}'::jsonb,
          'editar: permissões trocadas pelas do perfil Moderação');
select is((select contexto->'mudancas' from app.admin_auditoria order by id desc limit 1), '["nome", "perfil", "permissoes"]'::jsonb,
          'editar: a auditoria lista as mudanças');
select is((select (antes->>'nome', depois->>'nome', antes->>'perfil', depois->>'perfil')::text from app.admin_auditoria order by id desc limit 1),
          '(Convidada,"Convidada Silva",consulta,moderacao)', 'editar: antes e depois');
select tests.como(:'u_dono');
select throws_ok(format($$ select admin_equipe_salvar(%L, 'Outro', 'norma@teste.local', 'moderacao', null, %s, gen_random_uuid()) $$,
                        :'m_conv', :v_conv + 1),
                 'P0001', 'email_em_uso', 'editar para um e-mail de outro membro');
select tests.como_admin_db();

-- ===== dono protegido e ao menos um dono =====
select tests.versao('e42_dono@teste.local') as v_dono \gset
select tests.como(:'u_dono');
select throws_ok(format($$ select admin_equipe_salvar(%L, 'Dono', 'e42_dono@teste.local', 'consulta', null, %s, gen_random_uuid()) $$,
                        :'m_dono', :v_dono),
                 'P0001', 'dono_protegido', 'o perfil do dono não muda');
select throws_ok(format($$ select admin_equipe_ativar(%L, false, %s, gen_random_uuid()) $$, :'m_dono', :v_dono),
                 'P0001', 'dono_protegido', 'o dono não é desativado');
select is(admin_equipe_salvar(:'m_dono', 'Dono Renomeado', 'e42_dono@teste.local', 'gestao',
                              admin_equipe_listar()->'membros'->0->'permissoes', :v_dono, gen_random_uuid())->'membro'->>'nome',
          'Dono Renomeado', 'o nome do dono pode mudar');
select tests.como_admin_db();
select throws_ok(format('update app.admin_equipe set ativo = false where id = %L', :'m_dono'), 'P0001', 'dono_protegido',
                 'gatilho: desativar o dono direto no banco é recusado');
select throws_ok(format('update app.admin_equipe set perfil = %L where id = %L', 'consulta', :'m_dono'), 'P0001', 'dono_protegido',
                 'gatilho: trocar o perfil do dono é recusado');
select throws_ok(format('update app.admin_equipe set proprietario = false where id = %L', :'m_dono'), 'P0001', 'dono_protegido',
                 'gatilho: tirar o único dono é recusado');
select throws_ok(format('delete from app.admin_equipe where id = %L', :'m_dono'), 'P0001', 'dono_protegido',
                 'gatilho: apagar o único dono é recusado');
select throws_ok('delete from app.admin_equipe where proprietario', 'P0001', 'dono_protegido',
                 'gatilho: apagar todos os donos de uma vez é recusado');
-- com um segundo dono, o primeiro pode deixar de ser dono
select app.definir_proprietario('e42_gestao@teste.local') as m_dono2 \gset
select lives_ok(format('update app.admin_equipe set proprietario = false where id = %L', :'m_dono2'),
                'com outro dono ativo, deixar de ser dono é possível');
select is((select count(*)::int from app.admin_equipe where proprietario and ativo), 1, 'continua um dono ativo');
select throws_ok(format('update app.admin_equipe set proprietario = false where id = %L', :'m_dono'), 'P0001', 'dono_protegido',
                 'o último dono continua protegido');

-- ===== ativar: desativar e reativar preservando as permissões =====
select tests.membro_id('norma@teste.local') as m_norma \gset
select tests.versao('norma@teste.local') as v_norma \gset
select max(id) as a4 from app.admin_auditoria \gset
select tests.como(:'u_dono');
select throws_ok(format($$ select admin_equipe_ativar(%L, false, %s, gen_random_uuid()) $$, :'m_norma', :v_norma + 5),
                 'P0001', 'versao_conflito', 'ativar com versão errada');
select is(admin_equipe_ativar(:'m_norma', false, :v_norma, gen_random_uuid())->'membro'->>'ativo', 'false', 'desativar');
select is(admin_equipe_ativar(:'m_norma', true, :v_norma + 1, gen_random_uuid())->'membro'->>'ativo', 'true', 'reativar');
select tests.como_admin_db();
select is(tests.matriz('norma@teste.local'), '{"geral":"R","lista":"RW","moderacao":"R"}'::jsonb,
          'desativar e reativar preservam as permissões');
select is((select array_agg(contexto->>'rotulo' order by id) from app.admin_auditoria where id > :a4),
          '{"Acesso desativado","Acesso reativado"}'::text[], 'auditoria: Acesso desativado e Acesso reativado');
select tests.como(:'u_ges');
select throws_ok(format($$ select admin_equipe_ativar(%L, false, %s, gen_random_uuid()) $$, :'m_norma', :v_norma + 2),
                 'P0001', 'sem_permissao', 'ativar: só o dono');
select tests.como_admin_db();
-- desativar um membro vinculado vale na chamada seguinte e acompanha perfis.admin
select tests.membro_id('e42_gestao@teste.local') as m_ges \gset
select tests.versao('e42_gestao@teste.local') as v_ges \gset
select tests.como(:'u_dono');
select admin_equipe_ativar(:'m_ges', false, :v_ges, gen_random_uuid());
select tests.como(:'u_ges');
select throws_ok($$ select * from admin_listar_observacao() $$, 'P0001', 'membro_inativo', 'desativado: membro_inativo na chamada seguinte');
select tests.como_admin_db();
select is((select admin from perfis where id = :'u_ges'), false, 'desativar: perfis.admin acompanha');
select is((select ativo from app.admin_equipe where id = :'m_ges'), false, 'desativar pelo painel não é desfeito pelo espelho');

-- ===== vincular (D19): primeiro login com o mesmo e-mail confirmado =====
select tests.como_anon();
select throws_ok($$ select admin_equipe_vincular() $$, '42501', null, 'vincular: visitante não executa');
select tests.como(:'u_cid');
select is(admin_equipe_vincular(), '{"vinculado": false}'::jsonb, 'vincular: sem convite para este e-mail');
select tests.como_admin_db();
select tests.como(:'u_dono');
select admin_equipe_salvar(null, 'Sem confirmação', 'e42_naoconf@teste.local', 'consulta', null, null, gen_random_uuid());
select tests.como(:'u_nc');
select is(admin_equipe_vincular(), '{"vinculado": false}'::jsonb, 'vincular: e-mail não confirmado não liga');
select tests.como_admin_db();
select is((select (usuario_id is null and convite = 'pendente') from app.admin_equipe where email = 'e42_naoconf@teste.local'), true,
          'vincular: o convite continua pendente');
select max(id) as a5 from app.admin_auditoria \gset
select tests.como(:'u_conv');
select is(admin_equipe_vincular(), '{"vinculado": true}'::jsonb, 'vincular: e-mail confirmado igual liga');
select is(admin_equipe_vincular(), '{"vinculado": true}'::jsonb, 'vincular: repetir não muda nada');
select is(admin_sessao()->'membro'->>'id', :'m_conv', 'vincular: admin_sessao passa a ver o membro');
select tests.como_admin_db();
select is((select (usuario_id, convite)::text from app.admin_equipe where id = :'m_conv'), format('(%s,vinculado)', :'u_conv'),
          'vincular: grava a conta e marca vinculado');
select is((select admin from perfis where id = :'u_conv'), true, 'vincular: perfis.admin acompanha');
select is((select string_agg(contexto->>'rotulo', ',') from app.admin_auditoria where id > :a5), 'Acesso vinculado',
          'vincular: uma linha na auditoria');
select is((select ator from app.admin_auditoria where id > :a5), :'u_conv'::uuid, 'vincular: o ator é a própria conta');

-- ===== excluir_minha_conta: o único dono não exclui a conta =====
select tests.como(:'u_dono');
select throws_ok($$ select excluir_minha_conta() $$, 'P0001', 'dono_unico', 'o único dono não exclui a própria conta');
select tests.como_admin_db();
select is((select excluido from perfis where id = :'u_dono'), false, 'dono_unico: nada muda');
select tests.como(:'u_conv');
select lives_ok($$ select excluir_minha_conta() $$, 'membro que não é dono exclui a conta normalmente');
select tests.como_admin_db();
update app.admin_equipe set proprietario = true where id = :'m_dono2';
update app.admin_equipe set ativo = true where id = :'m_dono2';
select tests.como(:'u_dono');
select lives_ok($$ select excluir_minha_conta() $$, 'com outro dono ativo, o dono exclui a conta');
select tests.como_admin_db();
select is((select (usuario_id is null, proprietario, ativo)::text from app.admin_equipe where id = :'m_dono'),
          '(t,f,t)', 'exclusão em dois passos: a linha do dono que saiu fica sem conta e deixa de ser dono');
select is((select array_agg(id) from app.admin_equipe where proprietario and ativo), array[:'m_dono2'::uuid],
          'exclusão em dois passos: sobra um único dono ativo, o que tem conta');
select tests.como(:'u_ges');
select throws_ok($$ select excluir_minha_conta() $$, 'P0001', 'dono_unico',
                 'exclusão em dois passos: o dono que sobrou é o único e não exclui a conta');
select tests.como_admin_db();
select is((select excluido from perfis where id = :'u_ges'), false, 'exclusão em dois passos: nada muda para o segundo dono');
select throws_ok(format('update app.admin_equipe set proprietario = false where id = %L', :'m_dono2'), 'P0001', 'dono_protegido',
                 'gatilho: o dono que sobrou continua protegido');
-- uma linha órfã marcada como dona direto no banco (estado antigo) também não conta
update app.admin_equipe set proprietario = true where id = :'m_dono';
select throws_ok(format('update app.admin_equipe set proprietario = false where id = %L', :'m_dono2'), 'P0001', 'dono_protegido',
                 'gatilho: dono órfão (sem conta) não libera tirar o dono ligado');
select throws_ok(format('delete from app.admin_equipe where id = %L', :'m_dono2'), 'P0001', 'dono_protegido',
                 'gatilho: dono órfão (sem conta) não libera apagar o dono ligado');
select tests.como(:'u_ges');
select throws_ok($$ select excluir_minha_conta() $$, 'P0001', 'dono_unico',
                 'excluir_minha_conta: dono órfão (sem conta) não conta como outro dono');
select tests.como_admin_db();

-- ===== grants =====
select ok(not exists (
            select 1 from (values ('public.admin_equipe_listar()'),
                                  ('public.admin_equipe_salvar(uuid,text,text,text,jsonb,integer,uuid)'),
                                  ('public.admin_equipe_ativar(uuid,boolean,integer,uuid)'),
                                  ('public.admin_equipe_vincular()')) f(sig)
              cross join (values ('public'), ('anon')) r(papel)
             where has_function_privilege(r.papel, f.sig, 'execute'))
          and has_function_privilege('authenticated', 'public.admin_equipe_salvar(uuid,text,text,text,jsonb,integer,uuid)', 'execute'),
          'RPCs da equipe: só authenticated executa');
select ok((select bool_and(prosecdef and 'search_path=public, app, extensions, pg_temp' = any(proconfig)) from pg_proc
            where pronamespace = 'public'::regnamespace and proname like 'admin\_equipe\_%'),
          'RPCs da equipe: security definer com search_path fixo');
select ok(not exists (select 1 from (values ('public'), ('anon'), ('authenticated')) r(papel)
                       where has_function_privilege(r.papel, 'app.garantir_proprietario()', 'execute')),
          'gatilho do dono sem execute para clientes');

select * from finish();
rollback;
