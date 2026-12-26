begin;
\ir _helpers.psql
select plan(113);

-- Funções administrativas antigas no portão novo (lote 02, migração 230, Apêndice D do levantamento):
-- cada uma nega visitante e Consulta, aceita só a área e a letra mapeadas, mantém o comportamento
-- (amostras de 07, 11, 12, 22 e 30) e grava a auditoria com origem funcao_antiga.
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave = 'admin_exige_mfa';
update config set valor = 3 where chave = 'relatos_para_publicar';
update config set valor = 3 where chave = 'confirmacoes_para_resolver';

-- Roda a chamada e devolve 'ok', a mensagem do erro da aplicação (P0001) ou 'sqlstate:<código>'.
create function tests.resultado(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return case when sqlstate = 'P0001' then sqlerrm else 'sqlstate:' || sqlstate end;
end;
$$;

create function tests.membro(p_uid uuid, p_perfil text, p_matriz jsonb) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  select p_uid, u.email, 'Membro ' || p_perfil, p_perfil, 'vinculado' from auth.users u where u.id = p_uid
  returning id into v_id;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select v_id, e.key, true, e.value ~ 'W', e.value ~ 'X' from jsonb_each_text(p_matriz) e where e.value <> '';
  return v_id;
end;
$$;

-- ===== o mapa das 12 funções com portão por área (admin_resumo: qualquer membro ativo, abaixo) =====
create table tests.legado (n int, funcao text, chamada text, area text, letra text, passa text, escreve boolean);
insert into tests.legado values
  (1, 'admin_listar_observacao', 'select * from admin_listar_observacao()', 'moderacao', 'R', 'ok', false),
  (2, 'admin_listar_em_analise', 'select * from admin_listar_em_analise()', 'moderacao', 'R', 'ok', false),
  (3, 'admin_listar_denuncias', 'select admin_listar_denuncias()', 'moderacao', 'R', 'ok', false),
  (4, 'admin_liberar', format('select admin_liberar(%L)', gen_random_uuid()), 'moderacao', 'W', 'nao_encontrado', true),
  (5, 'admin_decidir_analise', format('select admin_decidir_analise(%L, true)', gen_random_uuid()), 'moderacao', 'W', 'nao_encontrado', true),
  (6, 'admin_decidir_verificacao', format('select admin_decidir_verificacao(%L, %L)', gen_random_uuid(), 'continua'), 'moderacao', 'W', 'nao_encontrado', true),
  (7, 'admin_decidir_denuncia', format('select admin_decidir_denuncia(%L, %L)', gen_random_uuid(), 'dispensar'), 'moderacao', 'W', 'nao_encontrado', true),
  (8, 'admin_ocultar_relato', format('select admin_ocultar_relato(%L)', gen_random_uuid()), 'moderacao', 'W', 'nao_encontrado', true),
  (9, 'admin_banir', format('select admin_banir(%L)', gen_random_uuid()), 'penalidades', 'W', 'nao_encontrado', true),
  (10, 'admin_definir_limiar', 'select admin_definir_limiar(''raio_presenca_m'', 10)', 'configuracoes', 'W', 'config_invalida', true),
  (11, 'admin_metricas_perguntas', 'select admin_metricas_perguntas(30)', 'configuracoes', 'R', 'ok', false),
  (12, 'admin_distribuicao_emblemas', 'select admin_distribuicao_emblemas()', 'comunidade', 'R', 'ok', false);

-- Gestão inteira (fixtures/permissoes.json → perfis.gestao)
create function tests.gestao() returns jsonb language sql as $$
  select '{"geral":"RX","mapa":"RX","lista":"RWX","moderacao":"RWX","penalidades":"RWX","comunidade":"RX","estatisticas":"RX","relatorios":"RX","configuracoes":"RW"}'::jsonb
$$;

-- Para cada (área, letra): uma conta só com ela e uma com toda a Gestão menos ela.
create table tests.portao (area text, letra text, u_so uuid, u_sem uuid);
insert into tests.portao (area, letra)
select distinct area, letra from tests.legado;
update tests.portao set u_so = tests.criar_usuario('l44_so_' || area || '_' || letra),
                        u_sem = tests.criar_usuario('l44_sem_' || area || '_' || letra);
select count(*) from (
  select tests.membro(u_so, 'personalizado', jsonb_build_object(area, case letra when 'R' then 'R' else 'R' || letra end)),
         tests.membro(u_sem, 'personalizado',
                      case letra when 'R' then tests.gestao() - area
                                 else tests.gestao() || jsonb_build_object(area, replace(tests.gestao()->>area, letra, '')) end)
    from tests.portao) x;
grant select on tests.legado, tests.portao to anon, authenticated;
select tests.criar_usuario('l44_consulta') as u_con \gset
select tests.membro(:'u_con', 'consulta', '{"geral":"R","mapa":"R","lista":"R","estatisticas":"R"}');
select tests.criar_usuario('l44_admin') as u_adm \gset
update perfis set admin = true where id = :'u_adm';

select max(id) as a0 from app.admin_auditoria \gset

-- visitante: sem execute (42501) ou nao_autenticado
select tests.como_anon();
select ok(tests.resultado(l.chamada) in ('sqlstate:42501', 'nao_autenticado'), l.funcao || ': visitante negado')
  from tests.legado l order by l.n;
-- Consulta: nenhuma das 12
select tests.como(:'u_con');
select is(tests.resultado(l.chamada), 'sem_permissao', l.funcao || ': Consulta negada')
  from tests.legado l order by l.n;
select tests.como_admin_db();

-- só a área e a letra mapeadas: passa o portão
create function tests.como_resultado(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $$
declare
  v text;
begin
  perform tests.como(p_uid, p_aal);
  v := tests.resultado(p_sql);
  perform tests.como_admin_db();
  return v;
end;
$$;
select is(tests.como_resultado(p.u_so, l.chamada), l.passa, format('%s: passa com só %s %s', l.funcao, l.area, l.letra))
  from tests.legado l join tests.portao p using (area, letra) order by l.n;
-- toda a Gestão menos a letra mapeada: negado
select is(tests.como_resultado(p.u_sem, l.chamada), 'sem_permissao', format('%s: negado sem %s %s', l.funcao, l.area, l.letra))
  from tests.legado l join tests.portao p using (area, letra) order by l.n;
-- aal1 continua pedindo a segunda etapa
select is(tests.como_resultado(p.u_so, l.chamada, 'aal1'), 'mfa_necessario',
          l.funcao || ': aal1 pede a segunda etapa')
  from tests.legado l join tests.portao p using (area, letra) order by l.n;
select is((select count(*)::int from app.admin_auditoria where id > :a0), 0, 'chamadas negadas ou que falham não gravam auditoria');

-- ===== admin_resumo: qualquer membro ativo =====
select tests.como_anon();
select is(admin_resumo(), null, 'admin_resumo: visitante recebe nulo');
select tests.como(:'u_con');
select is(admin_resumo()->>'precisa_mfa', 'false', 'admin_resumo: Consulta (membro ativo) recebe o resumo');
select tests.como_admin_db();

-- ===== grants e definição =====
select ok(not exists (select 1 from (values ('public.admin_listar_observacao()'), ('public.admin_listar_em_analise()'),
                                           ('public.admin_listar_denuncias()'), ('public.admin_liberar(uuid)'),
                                           ('public.admin_decidir_analise(uuid,boolean)'), ('public.admin_decidir_verificacao(uuid,text)'),
                                           ('public.admin_decidir_denuncia(uuid,text)'), ('public.admin_ocultar_relato(uuid)'),
                                           ('public.admin_metricas_perguntas(integer)'), ('public.admin_distribuicao_emblemas()')) f(sig)
                       where has_function_privilege('anon', f.sig, 'execute')),
          'anon sem execute nas funções antigas (menos as três abaixo)');
-- admin_banir e admin_definir_limiar: os testes 07 provam nao_autenticado para anon; admin_resumo: nulo (16)
select ok(has_function_privilege('anon', 'public.admin_banir(uuid)', 'execute')
          and has_function_privilege('anon', 'public.admin_definir_limiar(text,integer)', 'execute')
          and has_function_privilege('anon', 'public.admin_resumo()', 'execute'),
          'anon mantém execute em admin_banir, admin_definir_limiar e admin_resumo (o portão responde nao_autenticado ou nulo)');
select ok((select bool_and(has_function_privilege('authenticated', p.oid, 'execute')) from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in (select funcao from tests.legado)),
          'authenticated continua executando as 12');
select is((select count(*)::int from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in (select funcao from tests.legado)
              and p.prosrc ~ 'app\.exigir_permissao\(' and p.prosrc !~ 'exigir_admin'), 12,
          'as 12 usam app.exigir_permissao e nenhuma usa mais app.exigir_admin');
select ok((select bool_and(p.prosecdef and 'search_path=public, app, extensions, pg_temp' = any(p.proconfig)) from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in (select funcao from tests.legado)),
          'as 12 seguem security definer com search_path fixo');
select is((select count(*)::int from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in (select funcao from tests.legado where escreve)
              and p.prosrc ~ 'app\.auditar\(' and p.prosrc ~ 'funcao_antiga'), 7,
          'as 7 que escrevem chamam app.auditar com origem funcao_antiga');

-- ===== comportamento mantido + auditoria =====
create function tests.ultima() returns app.admin_auditoria language sql as $$
  select * from app.admin_auditoria order by id desc limit 1
$$;

-- 07: ocultar relato
select tests.problema_aberto('mato_alto') as p_oc \gset
select id as rel_oc from relatos where problema_id = :'p_oc' order by id limit 1 \gset
select tests.como(:'u_adm');
select lives_ok(format('select admin_ocultar_relato(%L)', :'rel_oc'), '07 ocultar: admin oculta');
select tests.como_admin_db();
select is((select oculto from relatos where id = :'rel_oc'), true, '07 ocultar: relato oculto');
select is(((tests.ultima()).acao, (tests.ultima()).objeto_tipo, (tests.ultima()).objeto_id, (tests.ultima()).ator,
           (tests.ultima()).contexto->>'origem', (tests.ultima()).protocolo)::text,
          format('(decisao,relato,%s,%s,funcao_antiga,%s)', :'rel_oc', :'u_adm', (select protocolo from problemas where id = :'p_oc')),
          '07 ocultar: auditoria decisao com o protocolo do problema');

-- 07: banir apaga os pontos e desfaz a publicação
select tests.criar_usuario('l44_ba') as ba \gset
select tests.criar_usuario('l44_bb') as bb \gset
select tests.criar_usuario('l44_bc') as bc \gset
select tests.relatar_em(:'ba', 'iluminacao', 7000) as p_ban \gset
select tests.relatar_em(:'bb', 'iluminacao', 7000);
select tests.relatar_em(:'bc', 'iluminacao', 7000);
select is((select status::text from problemas where id = :'p_ban'), 'aberto', '07 banir: pré, aberto com 3 relatos');
select tests.como(:'u_adm');
select lives_ok(format('select admin_banir(%L)', :'bc'), '07 banir: admin bane');
select tests.como_admin_db();
select is((select banido from perfis where id = :'bc'), true, '07 banir: perfil banido');
select is((select count(*)::int from pontos_lancamentos where usuario_id = :'bc'), 0, '07 banir: pontos apagados');
select is((select status::text from problemas where id = :'p_ban'), 'pendente', '07 banir: abaixo do limiar volta a pendente');
select is(((tests.ultima()).acao, (tests.ultima()).area, (tests.ultima()).objeto_tipo, (tests.ultima()).objeto_id,
           (tests.ultima()).depois->>'banido')::text,
          format('(banimento,penalidades,conta,%s,true)', :'bc'), '07 banir: auditoria banimento');

-- 07: limiar
select tests.como(:'u_adm');
select is(admin_definir_limiar('relatos_para_publicar', 5), 0, '07 limiar: subir não muda nada na hora');
select tests.como_admin_db();
select is((select valor from config where chave = 'relatos_para_publicar'), 5::numeric, '07 limiar: config atualizada');
select is((select (valor_antigo, valor_novo, alterado_por)::text from config_historico order by id desc limit 1),
          format('(3,5,%s)', :'u_adm'), '07 limiar: histórico');
select is(((tests.ultima()).acao, (tests.ultima()).objeto_id, (tests.ultima()).antes->>'valor', (tests.ultima()).depois->>'valor')::text,
          '(configuracao,relatos_para_publicar,3,5)', '07 limiar: auditoria configuracao com antes e depois');
update config set valor = 3 where chave = 'relatos_para_publicar';

-- 11: recusar a análise de resolução
select tests.problema_aberto('arvore') as p_an \gset
update problemas set em_analise = true, analise_motivo = 'resolucao' where id = :'p_an';
select tests.como(:'u_adm');
select is((select count(*)::int from admin_listar_em_analise() where problema_id = :'p_an' and motivo = 'resolucao'), 1,
          '11 análise: lista o problema');
select is(admin_decidir_analise(:'p_an', false)::text, 'aberto', '11 análise: recusar mantém aberto');
select tests.como_admin_db();
select is((select (em_analise, analise_recusada_em = app.agora())::text from problemas where id = :'p_an'), '(f,t)',
          '11 análise: recusar limpa a marca e grava a recusa');
select is(((tests.ultima()).acao, (tests.ultima()).protocolo, (tests.ultima()).depois->>'status')::text,
          format('(recusa,%s,aberto)', (select protocolo from problemas where id = :'p_an')), '11 análise: auditoria recusa');

-- 12: observação e liberação
select tests.criar_usuario('l44_obs') as u_obs \gset
select app.colocar_em_observacao(:'u_obs', 'rajada', '{}');
select tests.como(:'u_adm');
select is((select count(*)::int from admin_listar_observacao() where usuario_id = :'u_obs'), 1, '12 observação: lista a conta');
select is(admin_liberar(:'u_obs'), 0, '12 observação: liberar devolve quantos problemas mudaram');
select throws_ok(format('select admin_liberar(%L)', :'u_obs'), 'P0001', 'nao_em_observacao', '12 observação: liberar de novo');
select tests.como_admin_db();
select is((select (em_observacao, liberada_em = app.agora())::text from perfis where id = :'u_obs'), '(f,t)',
          '12 observação: conta liberada');
select is(((tests.ultima()).acao, (tests.ultima()).objeto_tipo, (tests.ultima()).objeto_id)::text,
          format('(decisao,conta,%s)', :'u_obs'), '12 observação: auditoria decisao');

-- 22: verificação "continua"
select tests.problema_aberto('calcada') as p_ver \gset
update problemas set em_analise = true, analise_motivo = 'verificacao' where id = :'p_ver';
select tests.como(:'u_adm');
select throws_ok(format('select admin_decidir_verificacao(%L, %L)', :'p_ver', 'talvez'), 'P0001', 'decisao_invalida',
                 '22 verificação: decisão desconhecida');
select is(admin_decidir_verificacao(:'p_ver', 'continua')::text, 'aberto', '22 verificação: continua mantém aberto');
select tests.como_admin_db();
select is((select (em_analise, verificacao_zerada_em = app.agora())::text from problemas where id = :'p_ver'), '(f,t)',
          '22 verificação: limpa a marca e zera a verificação');
select is(((tests.ultima()).acao, (tests.ultima()).depois->>'decisao', (tests.ultima()).depois->>'status')::text,
          '(decisao,continua,aberto)', '22 verificação: auditoria decisao');

-- 30: denúncia dispensada
select tests.problema_aberto('buraco') as p_den \gset
select id as rel_den, usuario_id as u_rel from relatos where problema_id = :'p_den' order by id limit 1 \gset
select tests.criar_usuario('l44_den') as u_den \gset
select tests.como(:'u_den');
select denunciar(:'rel_den', 'ofensivo');
select tests.como(:'u_adm');
select is(jsonb_array_length(admin_listar_denuncias()), 1, '30 denúncias: lista a denúncia');
select lives_ok(format('select admin_decidir_denuncia(%L, %L)', :'rel_den', 'dispensar'), '30 denúncias: dispensar');
select tests.como_admin_db();
select is((select (decisao, decidido_por)::text from denuncias where relato_id = :'rel_den'), format('(dispensado,%s)', :'u_adm'),
          '30 denúncias: decisão e autor');
select is((select oculto from relatos where id = :'rel_den'), false, '30 denúncias: dispensar não oculta');
select is(((tests.ultima()).acao, (tests.ultima()).objeto_id, (tests.ultima()).depois->>'decisao')::text,
          format('(decisao,%s,dispensado)', :'rel_den'), '30 denúncias: auditoria decisao');

-- leituras não gravam auditoria
select max(id) as a1 from app.admin_auditoria \gset
select tests.como(:'u_adm');
select count(*) from admin_listar_observacao();
select admin_metricas_perguntas(30);
select admin_distribuicao_emblemas();
select tests.como_admin_db();
select is((select count(*)::int from app.admin_auditoria where id > :a1), 0, 'leituras das funções antigas não gravam auditoria');
select is((select count(*)::int from app.admin_auditoria where id > :a0 and contexto->>'origem' = 'funcao_antiga'
             and ator = :'u_adm' and ator_nome is not null), 7,
          'sete escritas, sete linhas com ator e nome');

-- ===== foto_legivel no portão novo (migração 240): o ramo do painel pede lista R =====
update config set valor = 0 where chave = 'validacao_sorteio';
select tests.criar_usuario('l44_fotoautor') as u_fa \gset
select tests.relatar_em(:'u_fa', 'mato_alto', 3000) as p_foto \gset
select gen_random_uuid()::text || '.jpg' as f_pend \gset
insert into storage.objects (bucket_id, name, owner_id, metadata)
values ('fotos', :'f_pend', :'u_fa', jsonb_build_object('size', 1000));
update relatos set foto_path = :'f_pend' where problema_id = :'p_foto' and usuario_id = :'u_fa';
select is((select status::text from problemas where id = :'p_foto'), 'pendente', 'foto: cenário com problema pendente');
select tests.criar_usuario('l44_semlista') as u_sl \gset
select tests.membro(:'u_sl', 'personalizado', '{"geral":"R","moderacao":"RW"}');
-- como o vínculo faz (admin_equipe_vincular), o perfil fica com admin = true; sem passar pelo espelho
select set_config('app.sincronizando', '1', true);
update perfis set admin = true where id = :'u_sl';
select set_config('app.sincronizando', '', true);
select tests.criar_usuario('l44_inativo') as u_in \gset
select tests.membro(:'u_in', 'consulta', '{"geral":"R","mapa":"R","lista":"R","estatisticas":"R"}') as m_in \gset
update app.admin_equipe set ativo = false where id = :'m_in';
select tests.como_anon();
select is(public.foto_legivel(:'f_pend'), false, 'foto: visitante não lê a foto do pendente');
select tests.como(:'u_sl');
select is(public.foto_legivel(:'f_pend'), false, 'foto: membro sem lista R (aal2) não lê a foto do pendente');
select is((select count(*)::int from storage.objects where name = :'f_pend'), 0, 'foto: a política não entrega ao membro sem lista R');
select tests.como(:'u_in');
select is(public.foto_legivel(:'f_pend'), false, 'foto: membro inativo com lista R não lê');
select tests.como(:'u_con');
select is(public.foto_legivel(:'f_pend'), true, 'foto: membro com lista R em aal2 lê a foto do pendente');
select is((select count(*)::int from storage.objects where name = :'f_pend'), 1, 'foto: a política entrega ao membro com lista R');
select tests.como_aal1(:'u_con');
select is(public.foto_legivel(:'f_pend'), false, 'foto: membro com lista R em aal1 não lê');
select tests.como(:'u_adm');
select is(public.foto_legivel(:'f_pend'), true, 'foto: admin antigo (espelhado como Gestão) em aal2 lê');
select tests.como_admin_db();
update config set valor = 0 where chave = 'admin_exige_mfa';
select tests.como_aal1(:'u_con');
select is(public.foto_legivel(:'f_pend'), true, 'foto: sem exigência de MFA, lista R em aal1 lê');
select tests.como_aal1(:'u_sl');
select is(public.foto_legivel(:'f_pend'), false, 'foto: sem exigência de MFA, sem lista R continua sem ler');
select tests.como_admin_db();
update config set valor = 1 where chave = 'admin_exige_mfa';

select * from finish();
rollback;
