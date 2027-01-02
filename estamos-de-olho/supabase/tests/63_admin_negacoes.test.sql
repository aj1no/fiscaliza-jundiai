begin;
\ir _helpers.psql
select plan(405);

-- A varredura final do painel (lote 10): toda função public.admin_* nega quem não pode, toda a que escreve deixa a
-- linha na auditoria, e ninguém muda nem apaga a auditoria. As listas saem do catálogo: uma função nova sem caso aqui
-- faz o teste falhar. Inclui as antigas, que o painel não chama mais.
select tests.em('2026-12-20 10:00-03');
update config set valor = 1 where chave = 'admin_exige_mfa';
update config set valor = 3 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');

create function tests.membro(p_uid uuid, p_nome text, p_matriz jsonb) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  select p_uid, u.email, p_nome, 'personalizado', 'vinculado' from auth.users u where u.id = p_uid returning id into v_id;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select v_id, e.key, true, e.value ~ 'W', e.value ~ 'X' from jsonb_each_text(p_matriz) e;
  return v_id;
end; $$;
create function tests.erro(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return case when sqlstate = 'P0001' then sqlerrm else sqlstate end;
end; $$;
-- p_uid nulo: visitante
create function tests.erro_como(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $$
declare v text;
begin
  if p_uid is null then perform tests.como_anon(); else perform tests.como(p_uid, p_aal); end if;
  v := tests.erro(p_sql);
  perform tests.como_admin_db();
  return v;
end; $$;

create function tests.erro_servico(p_sql text) returns text language plpgsql as $$
declare v text := 'ok';
begin
  execute 'set local role service_role';
  begin
    execute p_sql;
  exception when others then v := sqlstate;
  end;
  execute 'reset role';
  return v;
end; $$;

select tests.criar_usuario('n63_dono') as u_dono \gset
select tests.criar_usuario('n63_gestora') as u_ges \gset
select tests.criar_usuario('n63_sem_letra') as u_sem \gset
select tests.criar_usuario('n63_inativo') as u_ina \gset
select tests.criar_usuario('n63_cidada') as u_cid \gset
select app.definir_proprietario('n63_dono@teste.local') as m_dono \gset
select tests.membro(:'u_ges', 'Gestora', app.permissoes_perfil('gestao')) as m_ges \gset
select tests.membro(:'u_sem', 'Sem nenhuma área', '{}');
select tests.membro(:'u_ina', 'Desativada', app.permissoes_perfil('gestao')) as m_ina \gset
update app.admin_equipe set ativo = false where id = :'m_ina';

-- ===== o catálogo =====
-- Chama com todos os argumentos nulos. As que recebem a área precisam de uma que exista: sem ela, a resposta é
-- parametros_invalidos para todo mundo, antes de olhar quem é.
create table tests.area (funcao text primary key, args text);
insert into tests.area values ('admin_registrar_acesso', $$'geral', null, null$$), ('admin_mapa_bairros', $$null, 'mapa'$$),
  ('admin_exportar', $$null, 'geral', 'matrix', null, null$$), ('admin_exportacao_registrar', $$null, 'geral', 'matrix', null, null, null, null$$);
create table tests.funcoes as
  select p.oid, p.proname::text as funcao, p.oid::regprocedure::text as assinatura, p.provolatile = 'v' as volatil,
         format('select * from public.%I(%s)', p.proname,
                coalesce((select a.args from tests.area a where a.funcao = p.proname),
                         (select string_agg(format('null::%s', format_type(t, null)), ', ' order by o) from unnest(p.proargtypes::oid[]) with ordinality x(t, o)), '')) as chamada
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%';
-- Sem portão próprio, porque quem ainda não é da equipe as chama: respondem sem dizer nada, e são conferidas uma a uma.
create table tests.abertas (funcao text primary key);
insert into tests.abertas values ('admin_sessao'), ('admin_resumo'), ('admin_equipe_vincular');

select cmp_ok((select count(*)::int from tests.funcoes), '>=', 60, 'o catálogo foi lido');
select is((select count(*)::int from tests.funcoes), (select count(distinct funcao)::int from tests.funcoes), 'uma função por nome: nenhuma versão antiga sobrou com outros argumentos');
select is(array(select funcao from tests.area union select funcao from tests.abertas except select funcao from tests.funcoes), '{}', 'as listas deste teste só citam funções que existem');
select max(id) as a0 from app.admin_auditoria \gset

-- ===== visitante =====
-- As três que o visitante ainda executa, e por quê: os testes 07 (banir e limiar) e 16 (resumo), anteriores ao painel e
-- que não se editam, provam a recusa pela resposta da função, e não pela falta de EXECUTE. Nenhuma outra.
create table tests.visitante (funcao text primary key, motivo text);
insert into tests.visitante values ('admin_banir', 'teste 07: nao_autenticado'), ('admin_definir_limiar', 'teste 07: nao_autenticado'), ('admin_resumo', 'teste 16 e a página Eu: nulo');
select is(array(select funcao from tests.funcoes where has_function_privilege('anon', oid, 'execute') order by 1),
          array(select funcao from tests.visitante order by 1), 'visitante: EXECUTE só nas três exceções');
select is(array(select funcao from tests.funcoes f join pg_proc p using (oid)
                 where exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0) order by 1), '{}', 'nenhuma é de todos (PUBLIC)');
select is(tests.erro_como(null, chamada), '42501', 'visitante: ' || funcao) from tests.funcoes where funcao not in (select funcao from tests.visitante) order by funcao;
select is(tests.erro_como(null, chamada), 'nao_autenticado', 'visitante, com EXECUTE: ' || funcao) from tests.funcoes where funcao in ('admin_banir', 'admin_definir_limiar') order by funcao;
-- com argumentos que dariam certo para quem pode
select is(tests.erro_como(null, format('select admin_banir(%L)', :'u_cid')), 'nao_autenticado', 'visitante: banir uma conta que existe');
select is(tests.erro_como(null, $$ select admin_definir_limiar('relatos_para_publicar', 7) $$), 'nao_autenticado', 'visitante: mudar um limiar');
select is((select (banido, (select valor from config where chave = 'relatos_para_publicar'))::text from perfis where id = :'u_cid'), '(f,3)', 'e nada mudou');
select tests.como_anon();
select is(admin_resumo(), null, 'visitante: o resumo é nulo');
select tests.como_admin_db();

-- ===== quem entrou e não pode =====
select is(tests.erro_como(:'u_cid', chamada), 'sem_permissao', 'cidadão: ' || funcao) from tests.funcoes where funcao not in (select funcao from tests.abertas) order by funcao;
select is(tests.erro_como(:'u_sem', chamada), 'sem_permissao', 'membro sem a letra: ' || funcao) from tests.funcoes where funcao not in (select funcao from tests.abertas) order by funcao;
select is(tests.erro_como(:'u_ina', chamada), 'membro_inativo', 'desativado: ' || funcao) from tests.funcoes where funcao not in (select funcao from tests.abertas) order by funcao;
select is(tests.erro_como(:'u_dono', chamada, 'aal1'), 'mfa_necessario', 'dono sem a segunda etapa: ' || funcao) from tests.funcoes where funcao not in (select funcao from tests.abertas) order by funcao;

-- ===== as três sem portão =====
select tests.como(:'u_cid');
select is(jsonb_build_array(admin_sessao(), admin_resumo(), admin_equipe_vincular()), '[null, null, {"vinculado": false}]', 'cidadão: sem sessão do painel, sem resumo e sem vínculo');
select tests.como(:'u_ina');
select is(jsonb_build_array(admin_sessao(), admin_resumo()), '[null, null]', 'desativado: sem sessão do painel e sem resumo');
select is(admin_equipe_vincular(), '{"vinculado": true}', 'desativado: o vínculo antigo não dá acesso');
select is(admin_sessao(), null, 'e continua sem sessão do painel');
select tests.como_aal1(:'u_dono');
select is(jsonb_build_array(admin_sessao(), admin_resumo()), '[{"precisa_mfa": true}, {"precisa_mfa": true, "observacao": 0, "em_analise": 0}]', 'dono sem a segunda etapa: só que ela falta, sem nenhum número');
select tests.como_admin_db();
select is((select max(id) from app.admin_auditoria), :a0::bigint, 'nenhuma negativa gravou na auditoria');

-- ===== toda escrita na auditoria =====
-- O que a função deixou: quem, em quê, com que operação, o motivo e os campos de antes e depois. Os valores conhecidos
-- pelo caso vão em p_antes e p_depois; quem grava um dos dois tem de trazer o valor esperado.
create table tests.casos (funcao text, resultado text);
create function tests.caso(p_funcao text, p_uid uuid, p_chamada text, p_objeto text, p_op uuid default null, p_antes jsonb default null, p_depois jsonb default null) returns text language plpgsql as $$
declare v_antes bigint; v_erro text; a app.admin_auditoria; n int; v text;
begin
  select max(id) into v_antes from app.admin_auditoria;
  v_erro := tests.erro_como(p_uid, format('select public.%I(%s)', p_funcao, p_chamada));
  if v_erro <> 'ok' then return 'erro: ' || v_erro; end if;
  select count(*) into n from app.admin_auditoria where id > v_antes;
  if n <> 1 then return n || ' linhas'; end if;
  select * into a from app.admin_auditoria where id > v_antes;
  if a.ator is distinct from p_uid or a.ator_nome is null then return 'autor errado'; end if;
  if a.objeto_id is distinct from p_objeto then return 'objeto errado: ' || coalesce(a.objeto_id, 'nulo'); end if;
  if p_op is not null and a.operacao_id is distinct from p_op then return 'operação errada'; end if;
  if (a.antes is not null and p_antes is null) or (a.depois is not null and p_depois is null) then return 'caso sem os valores de antes ou depois'; end if;
  if p_antes is not null and not coalesce(a.antes @> p_antes, false) then return 'antes errado: ' || coalesce(a.antes::text, 'nulo'); end if;
  if p_depois is not null and not coalesce(a.depois @> p_depois, false) then return 'depois errado: ' || coalesce(a.depois::text, 'nulo'); end if;
  v := concat_ws(' · ', a.acao, a.area, a.objeto_tipo, case when p_op is not null then 'operação do pedido' when a.operacao_id is not null then 'operação própria' end,
                 'motivo ' || a.motivo,
                 'antes ' || (select string_agg(k, ',' order by k collate "C") from jsonb_object_keys(a.antes) k),
                 'depois ' || (select string_agg(k, ',' order by k collate "C") from jsonb_object_keys(a.depois) k));
  insert into tests.casos values (p_funcao, v);
  return v;
end; $$;
-- uma ocorrência aberta por três pessoas novas, longe das outras
create function tests.aberta(p_norte float8) returns uuid language plpgsql as $$
declare v uuid;
begin
  for i in 1..3 loop v := tests.relatar_em(tests.criar_usuario('r63_' || p_norte || '_' || i), 'buraco', p_norte); end loop;
  return v;
end; $$;
create function tests.em_analise(p_norte float8, p_motivo text) returns uuid language plpgsql as $$
declare v uuid := tests.aberta(p_norte);
begin
  update problemas set em_analise = true, analise_motivo = p_motivo where id = v;
  return v;
end; $$;
create function tests.denunciado(p_norte float8) returns uuid language plpgsql as $$
declare v uuid; v_problema uuid := tests.aberta(p_norte);
begin
  select id into v from relatos where problema_id = v_problema order by ordem limit 1;
  perform tests.como(tests.criar_usuario('d63_' || p_norte));
  perform public.denunciar(v, 'ofensivo');
  perform tests.como_admin_db();
  return v;
end; $$;
create function tests.observada(p_apelido text) returns uuid language plpgsql as $$
declare v uuid := tests.criar_usuario(p_apelido);
begin
  perform app.colocar_em_observacao(v, 'rajada', '{}');
  return v;
end; $$;

select gen_random_uuid() as o1, gen_random_uuid() as o2, gen_random_uuid() as o3, gen_random_uuid() as o4, gen_random_uuid() as o5, gen_random_uuid() as o6, gen_random_uuid() as o7,
       gen_random_uuid() as o8, gen_random_uuid() as o9, gen_random_uuid() as o10, gen_random_uuid() as o11, gen_random_uuid() as o12 \gset

-- equipe
select is(tests.caso('admin_equipe_ativar', :'u_dono', format('%L, true, (select %s), %L', :'m_ina', (select versao from app.admin_equipe where id = :'m_ina'), :'o1'), :'m_ina', :'o1',
            p_antes => '{"ativo":false}', p_depois => '{"ativo":true}'),
          'equipe · membro · operação do pedido · antes ativo · depois ativo', 'escreve: admin_equipe_ativar');
select is(tests.caso('admin_equipe_salvar', :'u_dono', format('%L, %L, %L, %L, null, %s, %L', :'m_ges', 'Gestora Nova', 'n63_gestora@teste.local', 'consulta', (select versao from app.admin_equipe where id = :'m_ges'), :'o2'), :'m_ges', :'o2',
            p_antes => '{"nome":"Gestora","perfil":"personalizado"}', p_depois => '{"nome":"Gestora Nova","perfil":"consulta"}'),
          'equipe · membro · operação do pedido · antes nome,perfil,permissoes · depois nome,perfil,permissoes', 'escreve: admin_equipe_salvar');
insert into app.admin_equipe (email, nome, perfil, convite) values ('n63_cidada@teste.local', 'Convidada', 'consulta', 'pendente') returning id as m_cid \gset
select is(tests.caso('admin_equipe_vincular', :'u_cid', '', :'m_cid',
            p_antes => '{"convite":"pendente"}', p_depois => '{"convite":"vinculado"}'), 'equipe · membro · operação própria · antes convite · depois convite', 'escreve: admin_equipe_vincular');
delete from app.admin_equipe where id = :'m_ges';
select tests.membro(:'u_ges', 'Gestora', app.permissoes_perfil('gestao')) as m_ges \gset

-- ocorrência
select tests.em_analise(1000, 'resolucao') as p_problema \gset
select is(tests.caso('admin_decidir_problema', :'u_ges', format('%L, %L, %L, %L, %L, %L', :'p_problema', 'resolucao', 'recusar', 'Sem prova', (select app.problema_estado(pr) from problemas pr where id = :'p_problema'), :'o3'), :'p_problema', :'o3',
            p_antes => '{"status":"aberto","em_analise":true,"analise_motivo":"resolucao","situacao":"aberto"}', p_depois => '{"status":"aberto","em_analise":false,"analise_motivo":null,"situacao":"aberto","decisao":"recusar"}'),
          'recusa · moderacao · problema · operação do pedido · motivo Sem prova · antes analise_motivo,ciclo_atual,em_analise,situacao,status · depois analise_motivo,ciclo_atual,decisao,em_analise,situacao,status',
          'escreve: admin_decidir_problema');
select max(id) as recusa from app.admin_auditoria \gset
select tests.em_analise(2000, 'resolucao') as p_analise \gset
select is(tests.caso('admin_decidir_analise', :'u_ges', format('%L, false', :'p_analise'), :'p_analise',
            p_antes => '{"status":"aberto","em_analise":true,"analise_motivo":"resolucao"}', p_depois => '{"status":"aberto","em_analise":false,"aprovar":false}'),
          'recusa · moderacao · problema · operação própria · antes analise_motivo,em_analise,status · depois aprovar,em_analise,status', 'escreve: admin_decidir_analise');
select tests.em_analise(3000, 'verificacao') as p_verificacao \gset
select is(tests.caso('admin_decidir_verificacao', :'u_ges', format('%L, %L', :'p_verificacao', 'continua'), :'p_verificacao',
            p_antes => '{"status":"aberto","em_analise":true,"analise_motivo":"verificacao"}', p_depois => '{"status":"aberto","em_analise":false,"decisao":"continua"}'),
          'decisao · moderacao · problema · operação própria · antes analise_motivo,em_analise,status · depois decisao,em_analise,status', 'escreve: admin_decidir_verificacao');
select is(tests.caso('admin_nota_adicionar', :'u_ges', format('%L, %L, %L', :'p_analise', 'Recado', :'o4'), :'p_analise', :'o4'), 'nota · lista · problema · operação do pedido', 'escreve: admin_nota_adicionar');
select is((select contexto->>'texto' from app.admin_auditoria order by id desc limit 1), 'Recado', 'a nota não tem antes nem depois: o texto fica no contexto');
select is(tests.caso('admin_acompanhar', :'u_ges', format('%L, true, %L', :'p_analise', :'o5'), :'p_analise', :'o5',
            p_antes => '{"acompanhando":false}', p_depois => '{"acompanhando":true}'),
          'acompanhamento · lista · problema · operação do pedido · antes acompanhando · depois acompanhando', 'escreve: admin_acompanhar');

-- relato
select tests.denunciado(4000) as r_denuncia \gset
select tests.denunciado(5000) as r_relato \gset
select is(tests.caso('admin_decidir_denuncia', :'u_ges', format('%L, %L', :'r_denuncia', 'dispensar'), :'r_denuncia',
            p_antes => null, p_depois => '{"decisao":"dispensado","oculto":false}'),
          'decisao · moderacao · relato · operação própria · depois decisao,oculto', 'escreve: admin_decidir_denuncia');
select is(tests.caso('admin_ocultar_relato', :'u_ges', format('%L', :'r_denuncia'), :'r_denuncia',
            p_antes => null, p_depois => '{"oculto":true}'), 'decisao · moderacao · relato · operação própria · depois oculto', 'escreve: admin_ocultar_relato');
select is(tests.caso('admin_decidir_relato', :'u_ges', format('%L, %L, %L, %L, %L', :'r_relato', 'ocultar', 'Ofensivo',
                       (select jsonb_build_object('denuncias', jsonb_agg(id)) from denuncias where relato_id = :'r_relato' and decisao is null), :'o6'), :'r_relato', :'o6',
            p_antes => '{"oculto":false,"denuncias_abertas":1}', p_depois => '{"oculto":true,"denuncias_abertas":0,"decisao":"ocultado"}'),
          'decisao · moderacao · relato · operação do pedido · motivo Ofensivo · antes denuncias_abertas,oculto · depois decisao,denuncias_abertas,oculto', 'escreve: admin_decidir_relato');

-- conta
select tests.observada('n63_liberar') as u_liberar \gset
select tests.observada('n63_manter') as u_manter \gset
select is(tests.caso('admin_liberar', :'u_ges', format('%L', :'u_liberar'), :'u_liberar',
            p_antes => '{"em_observacao":true}', p_depois => '{"em_observacao":false,"problemas_mudaram":0}'), 'decisao · moderacao · conta · operação própria · antes em_observacao · depois em_observacao,problemas_mudaram', 'escreve: admin_liberar');
select is(tests.caso('admin_decidir_conta', :'u_ges', format('%L, %L, %L, %L, %L, %L', :'u_manter', 'manter', 'Ainda em dúvida', (select array_agg(sinal_id) from app.sinais_pendentes() where usuario_id = :'u_manter'),
                       (select app.conta_estado(pf) from perfis pf where id = :'u_manter'), :'o7'), :'u_manter', :'o7',
            p_antes => '{"em_observacao":true}', p_depois => '{"em_observacao":true,"decisao":"mantida","sinais_revisados":1,"problemas_mudaram":0}'),
          'decisao · moderacao · conta · operação do pedido · motivo Ainda em dúvida · antes em_observacao · depois decisao,em_observacao,problemas_mudaram,sinais_revisados', 'escreve: admin_decidir_conta');
select is(tests.caso('admin_penalidade_aplicar', :'u_ges', format('%L, %L, 7, %L, %L', :'u_manter', 'suspensao', 'Repetiu', :'o8'), :'u_manter', :'o8',
            p_antes => '{"banido":false,"em_observacao":true}', p_depois => '{"banido":false,"tipo":"suspensao","dias":7,"termina_em":"2026-12-27T13:00:00+00:00"}'),
          'suspensao · penalidades · conta · operação do pedido · motivo Repetiu · antes banido,em_observacao · depois banido,dias,termina_em,tipo', 'escreve: admin_penalidade_aplicar');
select id as pen, versao as pen_versao from app.penalidades where usuario_id = :'u_manter' \gset
select is(tests.caso('admin_penalidade_detalhe', :'u_ges', :'pen', :'u_manter'), 'consulta · penalidades · conta', 'registra a consulta: admin_penalidade_detalhe');
select is(tests.caso('admin_penalidade_reverter', :'u_ges', format('%s, %L, %s, %L', :'pen', 'Engano', :'pen_versao', :'o9'), :'u_manter', :'o9',
            p_antes => '{"banido":false,"tipo":"suspensao","dias":7}', p_depois => '{"banido":false,"em_observacao":true}'),
          'reversao · penalidades · conta · operação do pedido · motivo Engano · antes banido,dias,termina_em,tipo · depois banido,em_observacao', 'escreve: admin_penalidade_reverter');
select tests.aberta(6000) as p_devolver \gset
select usuario_id as u_banida from relatos where problema_id = :'p_devolver' order by ordem limit 1 \gset
select is(tests.caso('admin_banir', :'u_ges', format('%L', :'u_banida'), :'u_banida',
            p_antes => '{"banido":false,"em_observacao":false}', p_depois => '{"banido":true,"tipo":"banimento","problemas":1}'),
          'banimento · penalidades · conta · operação própria · motivo Função antiga, sem motivo informado · antes banido,em_observacao · depois banido,problemas,problemas_mudaram,tipo', 'escreve: admin_banir');
select tests.como(:'u_banida');
select excluir_minha_conta();
select tests.como(:'u_ges');
select admin_devolucao_ocorrencia(:'p_devolver')->'casos'->0 as caso \gset
select tests.como_admin_db();
select is(tests.caso('admin_devolver_banimento', :'u_ges', format('%L, %L, %L, %L, %L', :'p_devolver', :'caso'::jsonb->>'caso', 'Banida por engano', :'caso'::jsonb->>'estado', :'o10'), :'p_devolver', :'o10',
            p_antes => '{"situacao":"validacao"}', p_depois => '{"situacao":"aberto"}'),
          'reversao · penalidades · problema · operação do pedido · motivo Banida por engano · antes situacao · depois ocorrencias_mudaram,pessoas,pontos,situacao', 'escreve: admin_devolver_banimento');

-- regras e exportação
select is(tests.caso('admin_definir_limiar', :'u_ges', $$'relatos_para_publicar', 4$$, 'relatos_para_publicar',
            p_antes => '{"chave":"relatos_para_publicar","valor":3}', p_depois => '{"chave":"relatos_para_publicar","valor":4}'),
          'configuracao · configuracoes · config · operação própria · antes chave,valor · depois Ocorrências enviadas para análise,chave,problemas_mudaram,valor', 'escreve: admin_definir_limiar');
select is(tests.caso('admin_config_salvar', :'u_ges', format('%L, null, %L, %s, %L', '{"raio_presenca_m":180}', 'Prédios altos', app.config_versao_atual(), :'o11'), (app.config_versao_atual() + 1)::text, :'o11',
            p_antes => '{"Raio de presença":"150 m"}', p_depois => '{"Raio de presença":"180 m"}'),
          'configuracao · configuracoes · config · operação do pedido · motivo Prédios altos · antes Raio de presença · depois Raio de presença', 'escreve: admin_config_salvar');
select is(tests.caso('admin_exportacao_registrar', :'u_ges', format('%L, %L, %L, %L, %L, %L, null', :'o12', 'geral', 'matrix', 'csv', '{}', 'solicitada'), 'matrix', :'o12'),
          'exportacao · geral · exportacao · operação do pedido', 'escreve: admin_exportacao_registrar');

-- as leituras que registram a consulta (D22)
select is(tests.caso('admin_registrar_acesso', :'u_ges', $$'mapa', null, null$$, null), 'consulta · mapa', 'registra a consulta: admin_registrar_acesso');
select is(tests.caso('admin_ocorrencia_ficha', :'u_ges', format('%L', :'p_analise'), :'p_analise'), 'consulta · lista · ficha', 'registra a consulta: admin_ocorrencia_ficha');
select is(tests.caso('admin_auditoria_ficha', :'u_dono', :'recusa', :'p_problema'), 'consulta · lista · ficha', 'registra a consulta: admin_auditoria_ficha');
select is(tests.caso('admin_conta_atividade', :'u_ges', format('%L, %L, 365', :'u_manter', 'tudo'), :'u_manter'), 'consulta · moderacao · conta', 'registra a consulta: admin_conta_atividade');
select is(tests.caso('admin_conta_trechos', :'u_ges', format('%L, %L', :'u_manter', '2026-12-20'), :'u_manter'), 'consulta · moderacao · trecho', 'registra a consulta: admin_conta_trechos');
select is(tests.caso('admin_perfil', :'u_ges', format('%L', :'u_manter'), :'u_manter'), 'consulta · comunidade · perfil', 'registra a consulta: admin_perfil');

-- a lista sai do catálogo: só uma função volátil pode escrever
select is(array(select funcao from tests.funcoes where volatil except select funcao from tests.casos), '{}', 'toda função que pode escrever tem um caso que deixou a linha na auditoria');
select is(array(select funcao from tests.casos except select funcao from tests.funcoes where volatil), '{}', 'e nenhum caso é de função que não escreve');
-- Uma função estável não escreve sozinha, mas poderia chamar uma volátil que escreve. Segue as chamadas pelo corpo das
-- funções, com ou sem o esquema no nome. Qualquer volátil alcançada conta, escreva ou não; e também um execute, porque
-- o que ele chama não se vê no corpo.
create function tests.volateis_por_baixo(p_oids oid[]) returns text[] language sql as $$
  with recursive corpo as (
    select p.oid, p.proname, p.provolatile, p.prosrc from pg_proc p
     where p.pronamespace in ('app'::regnamespace, 'public'::regnamespace) and p.prokind = 'f'
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  ),
  chama as materialized (
    select distinct c.oid as de, q.oid as para from corpo c cross join lateral regexp_matches(c.prosrc, '"?\m([a-z_0-9]+)\M"?\s*\(', 'gi') m join corpo q on q.proname = lower(m[1])
  ),
  f as (
    select c.oid, c.oid as origem from corpo c where c.oid = any (p_oids)
    union
    select h.para, f.origem from f join chama h on h.de = f.oid
  )
  select coalesce(array_agg(distinct o.proname || ' → ' || case when c.provolatile = 'v' then c.proname else 'execute em ' || c.proname end), '{}')
    from f join corpo c on c.oid = f.oid join corpo o on o.oid = f.origem
   where c.provolatile = 'v' or c.prosrc ~* '\mexecute\M'
$$;
select is(tests.volateis_por_baixo(array(select oid from tests.funcoes where not volatil)), '{}', 'nenhuma leitura chega a uma função volátil, nem usa execute');
-- e a busca acha uma escrita de verdade, escondida de três jeitos: chamada sem o esquema, escrita sem o esquema e execute
create function app.prova_escreve() returns int language plpgsql set search_path = public, app as $$ begin update config set valor = valor; return 1; end $$;
create function app.prova_meio() returns int language sql stable set search_path = public, app as $$ select prova_escreve() $$;
create function public.prova_sem_esquema() returns int language sql stable set search_path = public, app as $$ select prova_meio() $$;
create function public.prova_com_esquema() returns int language sql stable as $$ select app.prova_escreve() $$;
create function public.prova_execute() returns int language plpgsql stable as $$ declare n int; begin execute 'select app.prova' || '_escreve()' into n; return n; end $$;
select is(tests.volateis_por_baixo(array['public.prova_sem_esquema()'::regprocedure, 'public.prova_com_esquema()'::regprocedure, 'public.prova_execute()'::regprocedure]::oid[]),
          array['prova_com_esquema → prova_escreve', 'prova_execute → execute em prova_execute', 'prova_sem_esquema → prova_escreve'], 'e a busca acha a escrita, sem o esquema no nome ou por execute');

-- ===== ninguém muda nem apaga a auditoria =====
select count(*) as n_linhas, md5(string_agg(a::text, ',' order by a.id)) as retrato from app.admin_auditoria a \gset
create table tests.mexer (n int, oque text, comando text);
insert into tests.mexer values (1, 'alterar', 'update app.admin_auditoria set motivo = ''outro'''), (2, 'apagar', 'delete from app.admin_auditoria'), (3, 'esvaziar', 'truncate app.admin_auditoria');
select is(tests.erro_como(:'u_dono', comando), '42501', 'o dono, pelo papel authenticated, não consegue ' || oque) from tests.mexer order by n;
select is(tests.erro_como(:'u_dono', $$ insert into app.admin_auditoria (acao) values ('aprovacao') $$), '42501', 'nem acrescentar uma linha à mão');
select is(tests.erro_como(null, comando), '42501', 'o visitante não consegue ' || oque) from tests.mexer order by n;
select is(tests.erro_servico(comando), '42501', 'a chave de serviço não consegue ' || oque) from tests.mexer order by n;
select is(tests.erro(comando), 'auditoria_imutavel', 'nem o dono das tabelas, no banco, consegue ' || oque) from tests.mexer order by n;
select is(array(select r || ' ' || o from unnest(array['anon', 'authenticated', 'service_role']) r cross join unnest(array['UPDATE', 'DELETE', 'TRUNCATE']) o
                 where has_table_privilege(r, 'app.admin_auditoria', o)), '{}', 'nenhum papel da API tem UPDATE, DELETE ou TRUNCATE');
select is(array(select p.oid::regprocedure::text from pg_proc p where p.pronamespace in ('app'::regnamespace, 'public'::regnamespace)
                 and p.prosrc ~* '\m(update|delete\s+from|truncate(\s+table)?)\s+(only\s+)?(app\.)?admin_auditoria\M'), '{}', 'nenhuma função do banco tenta');
select is((select count(*) || ' ' || md5(string_agg(a::text, ',' order by a.id)) from app.admin_auditoria a), :'n_linhas' || ' ' || :'retrato', 'e as linhas são as mesmas');

select * from finish();
rollback;
