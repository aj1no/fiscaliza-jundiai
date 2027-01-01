begin;
\ir _helpers.psql
select plan(59);

-- Recálculo dos emblemas em lotes (lote 09): salvar metas não recalcula ninguém na hora; os lotes seguem a meta nova para
-- cima e para baixo, sem festa, e continuam de onde pararam. Concorrência e queda no meio: admin-v1:metas-concorrencia.
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave in ('admin_exige_mfa', 'validacao_sorteio');

create function tests.id(p_apelido text) returns uuid language sql stable security definer as $$ select id from public.perfis where apelido = p_apelido::extensions.citext $$;
create function tests.membro(p_uid uuid, p_nome text, p_matriz jsonb) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  select p_uid, u.email, p_nome, 'personalizado', 'vinculado' from auth.users u where u.id = p_uid returning id into v_id;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select v_id, e.key, true, e.value ~ 'W', e.value ~ 'X' from jsonb_each_text(p_matriz) e;
  return v_id;
end; $$;
create function tests.chamar(p_quem text, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $$
declare v text;
begin
  if p_quem is null then perform tests.como_anon(); else perform tests.como(tests.id(p_quem), p_aal); end if;
  begin
    execute p_sql into v;
  exception when others then v := case when sqlstate = 'P0001' then sqlerrm else sqlstate end;
  end;
  perform tests.como_admin_db();
  return v;
end; $$;
create function tests.metas(p_codigo text, p_niveis text) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('codigo', p_codigo, 'niveis', p_niveis::jsonb)) $$;
create function tests.salvar(p_metas jsonb, p_valores jsonb default null) returns jsonb language sql volatile as $$
  select tests.chamar('dono61', format('select admin_config_salvar(%L, %L, null, %s, %L)', p_valores, p_metas, (select max(versao) from app.config_versoes), gen_random_uuid()))::jsonb
$$;
create function tests.situacao(p_id bigint) returns jsonb language sql volatile as $$ select tests.chamar('ler61', format('select admin_recalculo_situacao(%L)', p_id))::jsonb $$;
-- n calçadas (emblema passo_seguro) em semanas diferentes, sem bairro
create function tests.calcadas(p_quem text, p_n int, p_quando timestamptz default null) returns void language plpgsql as $$
declare v_id uuid; i int;
begin
  for i in 1..p_n loop
    insert into problemas (categoria, ponto, status, criado_em, publicado_em) values ('calcada', app.ponto_de(tests.lat(0), tests.lng()), 'aberto', now(), now()) returning id into v_id;
    insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em) values (tests.id(p_quem), v_id, 1, 'relato', 10, coalesce(p_quando, '2026-06-01 12:00-03'::timestamptz + make_interval(days => 7 * i)));
  end loop;
  set constraints all immediate;
  set constraints all deferred;
end; $$;
create function tests.nivel(p_quem text) returns int language sql volatile as $$ select coalesce((select nivel::int from app.emblemas_nivel where usuario_id = tests.id(p_quem) and codigo = 'passo_seguro'), 0) $$;
create function tests.niveis() returns text language sql volatile as $$ select string_agg(x || tests.nivel('g' || x), ' ' order by x) from unnest(array['a', 'b', 'c', 'd', 'e', 'f']) x $$;
-- o que a pessoa receberia de festa do passo_seguro, sem gastar
create function tests.festas(p_quem text) returns text language plpgsql as $$
declare v text;
begin
  begin
    perform tests.como(tests.id(p_quem));
    select coalesce(string_agg(nivel || '/' || anterior, ' '), '') into v from minhas_conquistas_novas() where codigo = 'passo_seguro';
    raise exception 'desfaz' using errcode = 'P0099';
  exception when sqlstate 'P0099' then null;
  end;
  perform tests.como_admin_db();
  return v;
end; $$;
-- roda lotes até acabar; devolve quantos
create function tests.ate_o_fim(p_lote int default 500) returns int language plpgsql as $$
declare n int := 1;
begin
  while app.recalcular_metas_lote(p_lote) loop n := n + 1; end loop;
  return n;
end; $$;
create function tests.errados() returns int language sql volatile as $$
  select count(*)::int from (
    select p.id, e.codigo, e.nivel::int from perfis p cross join lateral app.emblemas_de(p.id) e where not p.banido and not p.excluido and e.nivel >= 1) certo
    full join (select usuario_id as id, codigo, nivel::int from app.emblemas_nivel) tem using (id, codigo, nivel) where certo.id is null or tem.id is null
$$;

select tests.criar_usuario(x, true, '2026-01-01 12:00-03') from unnest(array['dono61', 'ler61', 'fora61', 'ga', 'gb', 'gc', 'gd', 'ge', 'gf', 'gban']) x;
select tests.membro(tests.id('dono61'), 'Quem salva', '{"configuracoes":"RW"}');
select tests.membro(tests.id('ler61'), 'Só lê', '{"configuracoes":"R"}');
select tests.membro(tests.id('fora61'), 'Outras', '{"geral":"RX","mapa":"RX","lista":"RWX","moderacao":"RWX","penalidades":"RWX","comunidade":"RX","estatisticas":"RX","relatorios":"RX"}');
select tests.calcadas('ga', 2), tests.calcadas('gb', 3), tests.calcadas('gc', 12), tests.calcadas('gd', 1), tests.calcadas('gban', 12);
update perfis set banido = true where id = tests.id('gban');
set constraints all immediate;
set constraints all deferred;
select app.carregar_conquistas_exibidas(); -- o que havia antes já foi visto
select is(tests.niveis(), 'a0 b1 c2 d0 e0 f0', 'antes: níveis pela meta 3, 10 e 30');

-- ===== estrutura =====
select is((select format('%s|%s', schedule, command) from cron.job where jobname = 'recalcular-metas' and active), '* * * * *|call app.processar_recalculo_metas()', 'cron: a cada minuto');
select ok((select relrowsecurity from pg_class where oid = 'app.recalculos_metas'::regclass) and not has_table_privilege('authenticated', 'app.recalculos_metas', 'select'), 'recalculos_metas: RLS ligada e sem grant');
select is((select string_agg(p.proname, ' ') from pg_proc p where p.pronamespace = 'app'::regnamespace
             and p.proname in ('recalculo_ativo', 'nivel_antes_de', 'refazer_emblemas', 'recalcular_metas_lote', 'processar_recalculo_metas', 'recalcular_emblemas', 'metas_mudaram')
             and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), null, 'as internas: nenhum cliente executa');
select is((select string_agg(tgname, ' ' order by tgname) from pg_trigger where tgfoid = 'app.gat_emblemas_todos()'::regprocedure), 'emblemas_especialidades emblemas_metas', 'os dois gatilhos continuam, para mudança direta no banco');

-- ===== portão da situação =====
select is(tests.chamar(null, 'select admin_recalculo_situacao()'), '42501', 'visitante sem execute');
select is(tests.chamar('ga', 'select admin_recalculo_situacao()'), 'sem_permissao', 'cidadão');
select is(tests.chamar('fora61', 'select admin_recalculo_situacao()'), 'sem_permissao', 'todas as outras áreas');
select is(tests.chamar('ler61', 'select admin_recalculo_situacao()', 'aal1'), 'mfa_necessario', 'aal1');
select is(tests.chamar('ler61', 'select admin_recalculo_situacao()'), null, 'R basta; nunca houve recálculo: nulo');
select is(tests.chamar('ler61', 'select admin_recalculo_situacao(0)'), 'nao_encontrado', 'recálculo que não existe');

-- ===== salvar não recalcula; os lotes sim =====
select is(tests.salvar(null, '{"raio_presenca_m": 180}')->'recalculo_id', 'null'::jsonb, 'só regras: sem recálculo');
select is((select count(*)::int from app.recalculos_metas), 0, 'só regras: nenhuma linha');
select is(app.recalcular_metas_lote(3), false, 'sem recálculo, o lote não faz nada');
select (tests.salvar(tests.metas('passo_seguro', '[{"q": 2, "v": 0}, {"q": 3, "v": 2}, {"q": 12, "v": 3}]'))->>'recalculo_id')::bigint as r1 \gset
select is((select (versao = (select max(versao) from app.config_versoes), estado, feitos)::text from app.recalculos_metas where id = :r1), '(t,pendente,0)', 'metas: cria o recálculo da versão');
set constraints all immediate; -- o que um commit faria
set constraints all deferred;
select is(tests.niveis(), 'a0 b1 c2 d0 e0 f0', 'metas: ninguém mudou de nível ao salvar');
select is(tests.situacao(:r1), jsonb_build_object('id', :r1, 'versao', 2, 'estado', 'pendente', 'total', null, 'feitos', 0, 'iniciado_em', null, 'concluido_em', null), 'situação: pendente');
select count(*)::int as contas from perfis \gset
select is(app.recalcular_metas_lote(4), true, 'primeiro lote: falta mais');
select is(tests.situacao(:r1) - 'iniciado_em', jsonb_build_object('id', :r1, 'versao', 2, 'estado', 'rodando', 'total', :contas, 'feitos', 4, 'concluido_em', null), 'situação: 4 conferidas');
select is((select cursor from app.recalculos_metas where id = :r1), (select id from perfis order by id offset 3 limit 1), 'o cursor é a quarta conta');
select is(tests.ate_o_fim(4), ceil((:contas - 4) / 4.0)::int, 'os outros lotes continuam do cursor');
select is(tests.situacao(null) - 'iniciado_em' - 'concluido_em', jsonb_build_object('id', :r1, 'versao', 2, 'estado', 'concluido', 'total', :contas, 'feitos', :contas), 'sem id: o mais novo, concluído');
select ok((select iniciado_em is not null and concluido_em is not null and erro is null from app.recalculos_metas where id = :r1), 'início e fim gravados');
select is(tests.niveis(), 'a1 b2 c3 d0 e0 f0', 'sobem para a meta nova');
select is(tests.errados(), 0, 'todos os níveis guardados são os de app.emblemas_de');
select is(tests.nivel('gban'), 0, 'banida segue sem nível');
select is(tests.festas('ga') || tests.festas('gb') || tests.festas('gc'), '', 'nível ganho pela meta não abre festa');
select is(app.recalcular_metas_lote(4), false, 'concluído: nada a fazer');

-- ===== para baixo, e de volta =====
select (tests.salvar(tests.metas('passo_seguro', '[{"q": 4, "v": 0}, {"q": 20, "v": 3}, {"q": 30, "v": 8}]'))->>'recalculo_id')::bigint as r2 \gset
select is(tests.ate_o_fim(), 1, 'um lote só quando cabe');
select is(tests.niveis(), 'a0 b0 c1 d0 e0 f0', 'descem para a meta nova');
select tests.calcadas('gb', 1, app.agora());
select is(tests.nivel('gb') || ':' || tests.festas('gb'), '1:', 'quem volta a um nível já visto não repete a festa');

-- ===== crédito no meio do recálculo =====
-- meta 4 -> 2: ga tem 2 (sobe só pela meta), gd tem 1, ge tem 0, gf tem 2 e ganha o terceiro crédito
select tests.calcadas('gf', 2);
delete from app.conquistas_exibicao where codigo = 'passo_seguro';
select tests.salvar(tests.metas('passo_seguro', '[{"q": 2, "v": 0}, {"q": 3, "v": 0}, {"q": 30, "v": 8}]')) is not null as ok \gset
select tests.calcadas('gd', 1, app.agora());
select is(tests.nivel('gd') || ':' || tests.festas('gd'), '1:1/0', 'crédito que completa o nível antes do lote: nível na hora, com festa');
select tests.calcadas('gf', 1, app.agora());
select is(tests.nivel('gf') || ':' || tests.festas('gf'), '2:2/1', 'o nível 1 veio da meta (visto), o 2 do crédito (festa)');
select tests.calcadas('ga', 1, '2026-12-22 15:29-03');
select is(tests.nivel('ga') || ':' || tests.festas('ga'), '2:', 'o que já bastava antes deste crédito não abre festa');
select is(tests.ate_o_fim(2) > 1, true, 'os lotes passam por todos');
select is(tests.festas('gd') || ' ' || tests.festas('gf'), '1/0 2/1', 'o lote não apaga a festa de quem contribuiu');
select is(tests.errados(), 0, 'níveis certos no fim');
select tests.calcadas('ge', 2, app.agora());
select is(tests.nivel('ge') || ':' || tests.festas('ge'), '1:1/0', 'depois do recálculo, a festa de sempre');

-- Confirmador: confirmou, houve estorno, e confirma de novo no ciclo seguinte antes de o lote chegar. A confirmação estornada não
-- conta como antiga: o nível é do crédito novo, e abre festa.
select tests.criar_usuario('gconf', true, '2026-01-01 12:00-03') as gconf \gset
insert into problemas (categoria, ponto, status, criado_em, publicado_em) select 'arvore', app.ponto_de(tests.lat(0), tests.lng()), 'aberto', now(), now() returning id as pc \gset
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em) values (:'gconf', :'pc', 1, 'confirmacao', 5, '2026-06-01 12:00-03'), (:'gconf', :'pc', 1, 'estorno_confirmacao', -5, '2026-06-02 12:00-03');
set constraints all immediate;
set constraints all deferred;
select tests.salvar(tests.metas('confirmador', '[{"q": 1, "v": 0}, {"q": 10, "v": 3}, {"q": 25, "v": 8}]')) is not null as ok \gset
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em) values (:'gconf', :'pc', 2, 'confirmacao', 5, app.agora());
set constraints all immediate;
set constraints all deferred;
select is((select nivel::int from app.emblemas_nivel where usuario_id = :'gconf' and codigo = 'confirmador'), 1, 'confirmador: o crédito novo dá o nível');
select is((select count(*)::int from app.conquistas_exibicao where usuario_id = :'gconf' and codigo = 'confirmador' and exibido_em is not null), 0, 'confirmador: a confirmação estornada não conta como antiga, e a festa fica');
select tests.ate_o_fim() as ok \gset
select count(*)::int as contas from perfis \gset

-- ===== salvar de novo com um recálculo no meio =====
select (tests.salvar(tests.metas('passo_seguro', '[{"q": 1, "v": 0}, {"q": 50, "v": 0}, {"q": 60, "v": 8}]'))->>'recalculo_id')::bigint as r4 \gset
select app.recalcular_metas_lote(5) as ok \gset
select (tests.salvar(tests.metas('passo_seguro', '[{"q": 3, "v": 0}, {"q": 10, "v": 3}, {"q": 30, "v": 8}]'))->>'recalculo_id')::bigint as r5 \gset
select is((tests.situacao(:r4)->>'estado') || ' ' || (tests.situacao(:r5)->>'estado'), 'substituido pendente', 'o anterior já aparece como substituído');
select is(tests.ate_o_fim(5) > 1, true, 'o novo recomeça do início');
select is((select string_agg(estado, ' ' order by id) from app.recalculos_metas where id in (:r4, :r5)), 'substituido concluido', 'só o novo conclui');
select is(tests.niveis(), 'a1 b1 c2 d0 e0 f1', 'valem as metas da última gravação');
select is(tests.errados(), 0, 'níveis certos no fim');

-- ===== falha: conta a tentativa, não perde o cursor, e volta sozinho =====
create function tests.quebrar() returns trigger language plpgsql as $$
begin
  if new.usuario_id = (select max(usuario_id::text)::uuid from pontos_lancamentos where usuario_id <> tests.id('gban')) then raise exception using errcode = 'XX001', message = 'segredo'; end if;
  return new;
end; $$;
select (tests.salvar(tests.metas('passo_seguro', '[{"q": 1, "v": 0}, {"q": 2, "v": 0}, {"q": 3, "v": 0}]'))->>'recalculo_id')::bigint as r6 \gset
select app.recalcular_metas_lote(1) as ok \gset
create trigger quebrar before insert on app.emblemas_nivel for each row execute function tests.quebrar();
select tests.niveis() as n6 \gset
select is(app.recalcular_metas_lote(500), false, 'lote com erro: espera o próximo minuto');
select is((select (estado, feitos, tentativas, erro, erro_conta = (select max(usuario_id::text)::uuid from pontos_lancamentos where usuario_id <> tests.id('gban')))::text from app.recalculos_metas where id = :r6), '(rodando,1,1,XX001,t)', 'erro: conta a tentativa, guarda o código e a conta, e não anda');
select is(tests.niveis(), :'n6', 'erro: o lote inteiro volta atrás');
select is(app.recalcular_metas_lote(500) or app.recalcular_metas_lote(500), false, 'mais dois erros');
select is(tests.situacao(:r6)->>'estado', 'falhou', 'três seguidos: falhou');
select ok(tests.situacao(:r6)::text !~ 'XX001|segredo|erro|conta', 'a resposta não leva o erro nem a conta');
drop trigger quebrar on app.emblemas_nivel;
select is(tests.ate_o_fim(), 1, 'tentado de novo, continua');
select is((select (estado, feitos, tentativas, erro, erro_conta)::text from app.recalculos_metas where id = :r6), format('(concluido,%s,0,,)', :contas), 'e conclui');
select is(tests.errados(), 0, 'níveis certos no fim');

-- o primeiro lote já falha: o total vem assim mesmo
create trigger quebrar before insert on app.emblemas_nivel for each row execute function tests.quebrar();
select (tests.salvar(tests.metas('passo_seguro', '[{"q": 1, "v": 0}, {"q": 2, "v": 0}, {"q": 4, "v": 0}]'))->>'recalculo_id')::bigint as r7 \gset
select app.recalcular_metas_lote(500) as ok \gset
select is((select jsonb_build_object('estado', s->'estado', 'total', s->'total', 'feitos', s->'feitos') from tests.situacao(:r7) s), jsonb_build_object('estado', 'rodando', 'total', :contas, 'feitos', 0), 'falha no primeiro lote: o total já vem');
drop trigger quebrar on app.emblemas_nivel;
select tests.ate_o_fim() as ok \gset

-- ===== mudança direta no banco: recalcula no commit, como antes =====
update app.metas_especialidades set quantidade = 5 where codigo = 'passo_seguro' and nivel = 3;
set constraints all immediate;
set constraints all deferred;
select is((select count(*)::int from app.recalculos_metas where concluido_em is null), 0, 'direto no banco: nenhum recálculo em lotes');
select is(tests.errados(), 0, 'direto no banco: todos recalculados na hora');
select is(coalesce(current_setting('app.metas_em_lotes', true), ''), '', 'o aviso do painel não fica ligado depois de salvar');
select throws_ok('select app.recalcular_metas_lote(0)', 'P0001', 'parametros_invalidos', 'lote de tamanho zero é recusado');

select * from finish();
rollback;
