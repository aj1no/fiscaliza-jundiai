begin;
\ir _helpers.psql
select plan(83);

-- A conta banida por engano que se excluiu (lote 05, parte C3): devolver às outras pessoas o que caiu com o banimento, sem
-- recriar a conta nem dizer de quem era (D9).
select tests.em('2026-12-01 10:00-03');
update config set valor = 0 where chave = 'admin_exige_mfa';
update config set valor = 3 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');
update config set valor = 100000 where chave in ('obs_rajada_acoes', 'obs_confirmacoes_dia');

create function tests.ator(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function tests.erro(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return case when sqlstate = 'P0001' then sqlerrm else sqlstate end;
end; $$;
create function tests.erro_como(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform tests.como(p_uid);
  v := tests.erro(p_sql);
  perform tests.como_admin_db();
  return v;
end; $$;
create function tests.id(p_apelido text) returns uuid language sql stable security definer as $$ select id from public.perfis where apelido = p_apelido $$;
-- pune e reverte como a equipe
create function tests.punir(p_apelido text, p_tipo text default 'banimento', p_dias int default null) returns bigint language plpgsql as $$
begin
  perform tests.ator(tests.id('adm58'));
  return (admin_penalidade_aplicar(tests.id(p_apelido), p_tipo, p_dias, 'Teste', gen_random_uuid())->>'penalidade_id')::bigint;
end; $$;
create function tests.reverter(p_apelido text) returns void language plpgsql as $$
declare v app.penalidades := app.penalidade_ativa(tests.id(p_apelido));
begin
  perform tests.ator(tests.id('adm58'));
  perform admin_penalidade_reverter(v.id, 'Teste', v.versao, gen_random_uuid());
end; $$;
-- tudo que a reversão tem de devolver: as linhas inteiras (id e data) e os níveis de todas as pessoas
create function tests.retrato() returns jsonb language sql as $$
  select jsonb_build_object('pontos', (select coalesce(jsonb_agg(to_jsonb(l) order by l.id), '[]') from pontos_lancamentos l),
                            'niveis', (select coalesce(jsonb_agg(to_jsonb(n) order by n.usuario_id, n.codigo), '[]') from app.emblemas_nivel n))
$$;
-- e tudo o que é público das ocorrências: situação, datas, mínimos, ciclos, eventos e estatísticas
create function tests.mundo() returns jsonb language sql as $$
  select tests.retrato() || jsonb_build_object(
    'problemas', (select jsonb_agg(to_jsonb(p) order by p.id) from problemas p), 'ciclos', (select jsonb_agg(to_jsonb(c) order by c.problema_id, c.numero) from ciclos c),
    'eventos', (select jsonb_agg(to_jsonb(e) order by e.id) from eventos e), 'festas', (select count(*) from app.conquistas_exibicao), 'sorteios', (select count(*) from sorteios),
    'estatisticas', (select jsonb_agg(estatisticas(x) - 'referencia') from unnest(array['30d', '12m', 'tudo']) x))
$$;
create function tests.linhas(p_problema uuid) returns text language sql as $$
  select coalesce(string_agg(pf.apelido || ':' || l.tipo, ',' order by pf.apelido, l.tipo), '') from pontos_lancamentos l join perfis pf on pf.id = l.usuario_id where l.problema_id = p_problema
$$;
create function tests.situacao(p uuid) returns text language sql as $$ select status::text from problemas where id = p $$;
create function tests.publicado(p_quem text[], p_norte float8, p_cat public.categoria default 'iluminacao') returns uuid language plpgsql as $$
declare v uuid; x text;
begin
  foreach x in array p_quem loop v := tests.relatar_em(tests.id(x), p_cat, p_norte); end loop;
  return v;
end; $$;
create function tests.confirmam(p_quem text[], p uuid) returns void language plpgsql as $$
declare x text;
begin
  foreach x in array p_quem loop perform tests.confirmar_em(tests.id(x), p); end loop;
end; $$;

select tests.criar_usuario(x, true, '2026-01-01') from unnest(array['adm58', 'ana', 'bia', 'caio', 'davi', 'edu', 'fabi', 'gil', 'hugo', 'iris']) x;
update perfis set admin = true where apelido = 'adm58';

-- ===== base: uma publicada por três, uma por quatro, uma resolvida =====
select tests.publicado(array['ana', 'bia', 'caio'], 0) as p3 \gset
select tests.publicado(array['ana', 'bia', 'caio', 'davi'], 2000) as p4 \gset
select tests.publicado(array['edu', 'fabi', 'gil'], 4000, 'buraco') as pr \gset
select tests.em('2026-12-10 10:00-03');
select tests.confirmam(array['ana', 'bia', 'caio'], :'pr');
select tests.em('2026-12-22 15:30-03');
select tests.retrato() as antes \gset
select is(tests.situacao(:'p3') || tests.situacao(:'p4') || tests.situacao(:'pr'), 'abertoabertoresolvido', 'pré: as três situações');


create function tests.casos(p uuid) returns jsonb language plpgsql as $$
begin
  perform tests.ator(tests.id('adm58'));
  return admin_devolucao_ocorrencia(p);
end; $$;
-- devolve o caso n (0 é o primeiro) da ocorrência, com o estado que a leitura deu
create function tests.devolver(p uuid, n int default 0, p_op uuid default gen_random_uuid(), p_motivo text default 'Banida por engano') returns jsonb language plpgsql as $$
declare c jsonb := tests.casos(p)->'casos'->n;
begin
  return admin_devolver_banimento(p, (c->>'caso')::uuid, p_motivo, c->>'estado', p_op);
end; $$;
create function tests.lista() returns text language sql as $$ select coalesce(string_agg(distinct d.problema_id::text, ',' order by d.problema_id::text), '') from app.devolucao_quedas() d $$;
create function tests.excluir(p_apelido text) returns void language plpgsql as $$
begin
  perform tests.como(tests.id(p_apelido));
  perform excluir_minha_conta();
  perform tests.como_admin_db();
end; $$;
create function tests.pontos_menos(p uuid) returns jsonb language sql as $$ select coalesce(jsonb_agg(to_jsonb(l) order by l.id), '[]') from pontos_lancamentos l where l.usuario_id <> p $$;
create function tests.pontos_de(p uuid) returns jsonb language sql as $$ select coalesce(jsonb_agg(to_jsonb(l) order by l.id), '[]') from pontos_lancamentos l where l.usuario_id = p $$;
create function tests.publico() returns jsonb language sql as $$
  select jsonb_build_object('problemas', (select jsonb_agg(to_jsonb(p) order by p.id) from problemas p), 'ciclos', (select jsonb_agg(to_jsonb(c) order by c.problema_id, c.numero) from ciclos c),
                            'eventos', (select jsonb_agg(to_jsonb(e) order by e.id) from eventos e))
$$;
select tests.id('caio') as caio \gset
select tests.id('adm58') as adm \gset
select tests.publico() as publico \gset
select tests.pontos_menos(:'caio') as dos_outros \gset
savepoint base;

-- ===== antes da exclusão: o caminho é a reversão de sempre =====
select tests.punir('caio') as pen \gset
select is(tests.situacao(:'p3') || tests.situacao(:'p4') || tests.situacao(:'pr'), 'pendenteabertoaberto', 'pré: o banimento derrubou a publicação de uma e o conserto de outra');
select is(tests.lista(), '', 'conta que ainda existe não tem o que devolver: quem quer desfazer usa Penalidades');
select is(tests.casos(:'p3')->'casos', '[]', 'nem na ocorrência');

-- ===== o que resta depois da exclusão =====
select tests.excluir('caio');
select is((select count(*)::int from app.penalidade_quedas), 2, 'as duas quedas continuam guardadas');
select is((select string_agg(distinct pf.apelido, ',' order by pf.apelido) from app.penalidade_pontos c left join perfis pf on pf.id = c.usuario_id), 'ana,bia', 'e só os pontos das outras pessoas');
select ok((select banido and excluido and apelido is null from perfis where id = :'caio'), 'da conta, só a linha sem nome, banida');
select tests.ator(:'adm');
select is(tests.erro(format('select admin_penalidade_reverter(%s, ''Teste'', 1, gen_random_uuid())', :'pen')), 'nao_encontrado', 'a reversão de sempre continua sem achar a conta excluída');

-- ===== leitura =====
select is(tests.lista(), (select string_agg(x::text, ',' order by x::text) from unnest(array[:'p3', :'pr']::uuid[]) x), 'há o que devolver nas duas ocorrências que caíram, e não na que continuou publicada');
select tests.casos(:'p3') as c3 \gset
select tests.casos(:'pr') as cr \gset
select is(array(select jsonb_object_keys(:'c3'::jsonb->'casos'->0) order by 1), '{caso,conserto,estado,outras,outro_banimento,pessoas,pontos,publicacao}', 'o que cada caso diz');
select is((:'c3'::jsonb->'casos'->0) - array['caso', 'estado'], '{"publicacao":true,"conserto":false,"pessoas":2,"pontos":25,"outras":true,"outro_banimento":false}', 'a publicação, os pontos das duas outras (com o pioneiro) e que há outras ocorrências');
select is((:'cr'::jsonb->'casos'->0) - array['caso', 'estado'], '{"publicacao":false,"conserto":true,"pessoas":2,"pontos":10,"outras":true,"outro_banimento":false}', 'o conserto e os pontos de quem confirmou');
select is(:'c3'::jsonb->'pode_devolver', 'true', 'quem tem Penalidades com Alterar pode devolver');
select isnt(:'c3'::jsonb->'casos'->0->>'caso', :'cr'::jsonb->'casos'->0->>'caso', 'o mesmo banimento tem um código em cada ocorrência: elas não se ligam');
select isnt(:'c3'::jsonb->'casos'->0->>'estado', :'cr'::jsonb->'casos'->0->>'estado', 'e um estado em cada uma: ele também não as liga');
select ok(to_regprocedure('public.admin_devolucoes_listar(integer)') is null, 'nenhuma leitura lista as ocorrências à espera (D9)');
select is(tests.casos(:'p4')->'casos', '[]', 'ocorrência que não caiu não tem caso');
select is(tests.erro('select admin_devolucao_ocorrencia(gen_random_uuid())'), 'nao_encontrado', 'ocorrência que não existe');

-- ===== portões =====
select :'c3'::jsonb->'casos'->0->>'caso' as caso, :'c3'::jsonb->'casos'->0->>'estado' as estado \gset
create function tests.pedido(p uuid, p_caso text, p_estado text, p_motivo text default 'Banida por engano') returns text language sql as $$
  select format('select admin_devolver_banimento(%L, %L, %L, %L, gen_random_uuid())', p, p_caso, p_motivo, p_estado)
$$;
insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
select id, email, 'Leitora', 'personalizado', 'vinculado' from auth.users where id = tests.id('hugo') returning id as leitora \gset
insert into app.admin_permissoes (membro_id, area, ler, alterar) values (:'leitora', 'penalidades', true, false), (:'leitora', 'moderacao', true, true);
select tests.ator(tests.id('hugo'));
select is(admin_devolucao_ocorrencia(:'p3')->'pode_devolver', 'false', 'quem só lê Penalidades vê o caso, mas não devolve');
select is(tests.erro(tests.pedido(:'p3', :'caso', :'estado')), 'sem_permissao', 'e o servidor recusa');
update app.admin_permissoes set ler = false, alterar = false where membro_id = :'leitora' and area = 'penalidades';
select is(tests.erro(x), 'sem_permissao', 'sem Penalidades: ' || x) from unnest(array[format('select admin_devolucao_ocorrencia(%L)', :'p3')]) x;
select is(tests.erro_como(tests.id('ana'), x), 'sem_permissao', 'cidadã: ' || left(x, 40))
  from unnest(array[format('select admin_devolucao_ocorrencia(%L)', :'p3'), tests.pedido(:'p3', :'caso', :'estado')]) x;
select ok(not has_function_privilege('anon', p.oid, 'execute'), 'sem conta, nada: ' || p.proname) from pg_proc p where p.proname ~ '^admin_devol';
select ok(not has_function_privilege('authenticated', p.oid, 'execute'), 'interna: ' || p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'app'
 where p.proname in ('travar_penalidade', 'desfazer_penalidade', 'devolucao_quedas', 'devolucao_caso', 'devolucao_estado', 'devolucao_ponto');

-- ===== recusas =====
select tests.ator(:'adm');
select is(tests.erro(tests.pedido(:'p3', :'caso', :'estado', x)), 'motivo_obrigatorio', 'motivo vazio ou longo demais') from unnest(array['  ', repeat('x', 501)]) x;
select is(tests.erro(tests.pedido(:'pr', :'caso', :'estado')), 'nao_encontrado', 'o código de uma ocorrência não serve em outra');
select is(tests.erro(tests.pedido(:'p3', :'caso', 'outro')), 'estado_mudou', 'estado que não é o de agora');
select is(tests.erro(tests.pedido(:'p3', :'caso', null)), 'estado_mudou', 'sem estado');
select is(tests.erro(format('select admin_devolver_banimento(%L, %L, ''x'', %L, null)', :'p3', :'caso', :'estado')), 'operacao_obrigatoria', 'sem operação');
savepoint excluida;

-- ===== devolver =====
-- a hora passa: nada do que volta leva a data de hoje
select tests.em('2026-12-24 10:00-03');
select tests.pontos_de(:'caio') as da_excluida \gset
select gen_random_uuid() as op \gset
select tests.devolver(:'p3', 0, :'op') as r \gset
select is(:'r'::jsonb - array['agora'], jsonb_build_object('protocolo', (select protocolo from problemas where id = :'p3'), 'situacao_antes', 'validacao', 'situacao', 'aberto',
                                                          'ocorrencias_mudaram', 2, 'pessoas', 2, 'pontos', 35), 'o resultado: a ocorrência aberta, quantas mudaram e o que as pessoas receberam');
select is(tests.publico(), :'publico'::jsonb, 'as ocorrências voltam como eram, com as datas e os eventos de antes');
select is(tests.pontos_menos(:'caio'), :'dos_outros'::jsonb, 'as outras pessoas voltam a ter as mesmas linhas de pontos');
select is(tests.pontos_de(:'caio'), :'da_excluida'::jsonb, 'nada volta para a conta excluída');
select ok((select excluido and apelido is null and not banido from perfis where id = :'caio'), 'que continua excluída e sem nome');
select is((select count(*)::int from auth.users where id = :'caio'), 0, 'e sem conta para entrar');
select is((select count(*)::int from app.emblemas_nivel where usuario_id = :'caio'), 0, 'sem emblemas');
select is(admin_penalidades_listar('{"aba":"revertidas"}', 1)->'itens', '[]', 'nem aparece em Penalidades');
select is(tests.lista(), '', 'nada mais a devolver');
select is(tests.casos(x)->'casos', '[]', 'em nenhuma das duas') from unnest(array[:'p3', :'pr']::uuid[]) x;

-- ===== o rastro não identifica (D9) =====
select to_jsonb(a) as aud from app.admin_auditoria a order by id desc limit 1 \gset
select is((:'aud'::jsonb->>'acao') || ' ' || (:'aud'::jsonb->>'objeto_tipo') || ' ' || (:'aud'::jsonb->>'objeto_id') || ' ' || (:'aud'::jsonb->>'motivo'), 'reversao problema ' || :'p3' || ' Banida por engano', 'auditoria: a ocorrência aberta, com o motivo');
select is(:'aud'::jsonb->'contexto'->>'rotulo', 'Devolução aos moradores', 'com rótulo próprio');
select ok(x not like '%' || :'caio' || '%' and x !~ 'penalidade_id|conta_id', 'sem a conta nem a penalidade')
  from unnest(array[:'aud', :'r', :'c3', :'cr', (select resultado::text from app.admin_operacoes where operacao_id = :'op')]) x;
select ok(:'aud' not like '%' || :'pr' || '%' and :'r' not like '%' || :'pr' || '%', 'nem as outras ocorrências do mesmo banimento');

-- ===== uma vez só =====
select is(admin_devolver_banimento(:'p3', :'caso', 'Banida por engano', :'estado', :'op'), :'r'::jsonb, 'a mesma operação repete a resposta');
select is(tests.erro(format('select admin_devolver_banimento(%L, %L, ''Outro'', %L, %L)', :'p3', :'caso', :'estado', :'op')), 'operacao_reutilizada', 'com outro pedido, não');
select is(tests.erro(tests.pedido(:'p3', :'caso', :'estado')), 'estado_mudou', 'outra operação chega tarde');
select is(tests.erro(tests.pedido(:'pr', :'cr'::jsonb->'casos'->0->>'caso', :'cr'::jsonb->'casos'->0->>'estado')), 'estado_mudou', 'também pela outra ocorrência');
select is(tests.pontos_menos(:'caio'), :'dos_outros'::jsonb, 'e nada foi dado duas vezes');
rollback to excluida;

-- ===== o que a equipe ou os moradores decidiram depois vale =====
select tests.em('2026-12-23 10:00-03');
update problemas set analise_recusada_em = app.agora() where id = :'p3';
select is(tests.lista(), :'pr', 'recusada pela equipe depois: não há publicação a devolver');
select is(tests.erro(tests.pedido(:'p3', :'caso', :'estado')), 'estado_mudou', 'e a tela antiga não devolve');
select tests.devolver(:'pr') \g /dev/null
select is(tests.situacao(:'p3') || tests.linhas(:'p3'), 'pendente', 'devolver pela outra não passa por cima da recusa');
select is(tests.situacao(:'pr'), 'resolvido', 'e a outra volta');
rollback to excluida;

select tests.em('2026-12-23 10:00-03');
select tests.relatar_em(tests.id('iris'), 'buraco', 4000) \g /dev/null
select tests.em('2026-12-24 10:00-03');
select tests.devolver(:'pr')->>'situacao' as nova \gset
select is(:'nova' || (select ciclo_atual from problemas where id = :'pr'), 'aberto2', 'relatada de novo depois da queda: o conserto volta e ela reabre no ciclo novo, como na reversão');
rollback to excluida;

-- o caso muda enquanto a pessoa decide
select tests.casos(:'p3')->'casos'->0->>'estado' as e1 \gset
select tests.punir('bia') \g /dev/null
select is(tests.casos(:'p3')->'casos'->0->'outro_banimento', 'true', 'outra conta banida na mesma ocorrência: ela pode continuar fora');
select is(tests.erro(tests.pedido(:'p3', :'caso', :'e1')), 'estado_mudou', 'e o estado de antes não vale mais');

-- ===== duas excluídas na mesma ocorrência =====
select tests.id('bia') as bia \gset
select tests.excluir('bia');
select is(jsonb_array_length(tests.casos(:'p3')->'casos'), 2, 'dois banimentos, dois casos');
select is((tests.devolver(:'p3')->>'situacao'), 'validacao', 'devolver um não basta: falta o outro');
select is(jsonb_array_length(tests.casos(:'p3')->'casos'), 1, 'e o outro continua à espera');
select is((tests.devolver(:'p3')->>'situacao'), 'aberto', 'com os dois, ela volta');
select is(tests.linhas(:'p3'), 'ana:pioneiro,ana:relato', 'e só quem ainda tem conta recebe');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p3' and usuario_id in (:'bia', :'caio')), 0, 'nenhuma linha das excluídas');
rollback to base;

-- a conta excluída não contava: nada caiu por ela, e devolver não mudaria nada
update perfis set em_observacao = true, observacao_desde = app.agora() where apelido = 'davi';
select tests.punir('davi') \g /dev/null
select tests.punir('caio') \g /dev/null
select is(tests.situacao(:'p4'), 'pendente', 'pré: sem a em observação e sem o outro banido, a de quatro cai');
select tests.excluir('davi');
select is(tests.casos(:'p4')->'casos', '[]', 'quem já estava em observação antes do banimento não contava: não há caso');
rollback to base;
insert into sorteios (problema_id, ciclo, usuario_id, tipo, sorteada, resposta, respondida_em, criado_em) values (:'p3', 1, tests.id('hugo'), 'publicar', true, 'sim', app.agora(), app.agora());
select tests.punir('caio') \g /dev/null
select tests.punir('hugo') \g /dev/null
select tests.excluir('hugo');
select is(tests.casos(:'p3')->'casos', '[]', 'nem quem só respondeu à pergunta de uma ocorrência publicada pelos relatos');
rollback to base;

-- ===== o estado acompanha o que mudaria o resultado =====
select tests.punir('caio') \g /dev/null
select tests.excluir('caio');
select tests.casos(:'p3')->'casos'->0->>'estado' as e3 \gset
select tests.casos(:'pr')->'casos'->0->>'estado' as er \gset
savepoint estado;
update relatos set oculto = true where problema_id = :'p3' and usuario_id = tests.id('ana');
select isnt(tests.casos(:'p3')->'casos'->0->>'estado', :'e3', 'relato ocultado depois da queda');
rollback to estado;
select tests.em('2026-12-23 10:00-03');
select tests.relatar_em(tests.id('iris'), 'buraco', 4000) \g /dev/null
select isnt(tests.casos(:'pr')->'casos'->0->>'estado', :'er', 'relato novo depois da queda do conserto');
rollback to base;

-- ===== outra pessoa que também excluiu a conta, sem ser banida =====
select tests.publicado(array['caio', 'ana'], 8000) as pe \gset
select tests.punir('caio') \g /dev/null
select tests.excluir('caio');
select tests.excluir('ana');
select tests.relatar_em(tests.id('davi'), 'iluminacao', 8000) \g /dev/null
select tests.id('ana') as ana \gset
select tests.devolver(:'pr')->>'pessoas' as n \gset
select is(tests.situacao(:'pe') || ' ' || (select string_agg(coalesce(pf.apelido, '?'), ',') from pontos_lancamentos l join perfis pf on pf.id = l.usuario_id where l.problema_id = :'pe'), 'aberto davi', 'publicada agora: nenhuma conta excluída recebe ponto');
rollback to base;

-- ===== o que só agora completa o mínimo =====
select tests.publicado(array['caio', 'ana'], 6000) as pn \gset
select tests.punir('caio') \g /dev/null
select tests.excluir('caio');
select tests.relatar_em(tests.id('davi'), 'iluminacao', 6000) \g /dev/null
select is(tests.situacao(:'pn'), 'pendente', 'pré: com a banida fora, faltava um');
select tests.devolver(:'p3') \g /dev/null
select is(tests.situacao(:'pn') || ' ' || tests.linhas(:'pn'), 'aberto ana:relato,davi:relato', 'publicada agora: pontos só para as outras, nem o de pioneira para a excluída');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'pn' and usuario_id = :'caio'), 0, 'a excluída não ganha nada');

select * from finish();
rollback;
