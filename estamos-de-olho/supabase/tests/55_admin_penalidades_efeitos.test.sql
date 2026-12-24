begin;
\ir _helpers.psql
select plan(159);

-- Efeitos das penalidades no aplicativo (lote 05, D6): o que a suspensão e o banimento bloqueiam, tirado do catálogo; o
-- que fica como estava; e a reversão do banimento, que devolve pontos e níveis como se ele não tivesse acontecido.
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
create function tests.detalhe_como(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform tests.como(p_uid);
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v = pg_exception_detail;
  end;
  perform tests.como_admin_db();
  return v;
end; $$;
create function tests.id(p_apelido text) returns uuid language sql stable security definer as $$ select id from public.perfis where apelido = p_apelido $$;
-- pune e reverte como a equipe
create function tests.punir(p_apelido text, p_tipo text default 'banimento', p_dias int default null) returns bigint language plpgsql as $$
begin
  perform tests.ator(tests.id('adm55'));
  return (admin_penalidade_aplicar(tests.id(p_apelido), p_tipo, p_dias, 'Teste', gen_random_uuid())->>'penalidade_id')::bigint;
end; $$;
create function tests.reverter(p_apelido text) returns void language plpgsql as $$
declare v app.penalidades := app.penalidade_ativa(tests.id(p_apelido));
begin
  perform tests.ator(tests.id('adm55'));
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

select tests.criar_usuario(x, true, '2026-01-01') from unnest(array['adm55', 'ana', 'bia', 'caio', 'davi', 'edu', 'fabi', 'gil', 'hugo', 'iris']) x;
update perfis set admin = true where apelido = 'adm55';

-- ===== base: uma publicada por três, uma por quatro, uma resolvida =====
select tests.publicado(array['ana', 'bia', 'caio'], 0) as p3 \gset
select tests.publicado(array['ana', 'bia', 'caio', 'davi'], 2000) as p4 \gset
select tests.publicado(array['edu', 'fabi', 'gil'], 4000, 'buraco') as pr \gset
select tests.em('2026-12-10 10:00-03');
select tests.confirmam(array['ana', 'bia', 'caio'], :'pr');
select tests.em('2026-12-22 15:30-03');
select tests.retrato() as antes \gset
select tests.mundo() as mundo \gset
select is(tests.situacao(:'p3') || tests.situacao(:'p4') || tests.situacao(:'pr'), 'abertoabertoresolvido', 'pré: as três situações');

-- ===== quais funções agem: do catálogo =====
-- Toda função que o cidadão logado executa e que grava alguma coisa. Uma nova entra sozinha nesta lista: ou recusa a
-- conta punida, ou alguém precisa escrever aqui por que ela pode ficar de fora.
create temp table fora(nome text primary key, porque text);
insert into fora values
  ('excluir_minha_conta', 'excluir a conta sempre pode'),
  ('definir_apelido', 'o D6 não lista; a banida é recusada pela própria função'),
  ('dispensar_pergunta', 'fecha a própria pergunta, sem responder'),
  ('marcar_pergunta_exibida', 'só diz que a pergunta apareceu'),
  ('sortear_pergunta', 'não falha: responde que não há pergunta'),
  ('minhas_conquistas_novas', 'leitura da própria festa'),
  ('marcar_conquista_exibida', 'a própria festa'),
  ('renovar_conquista', 'a própria festa');
create temp table acoes as
select p.proname as nome, format('select public.%I(%s)', p.proname, (select string_agg('null::' || format_type(t, null), ', ' order by o) from unnest(p.proargtypes::oid[]) with ordinality u(t, o))) as comando
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.provolatile = 'v' and p.prokind = 'f' and p.proname !~ '^admin_'
   and has_function_privilege('authenticated', p.oid, 'execute')
   and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
   and p.proname not in (select nome from fora);
grant select on acoes to authenticated;
select ok((select array_agg(nome::text) from acoes) @> array['relatar', 'eu_tambem_vi', 'confirmar_resolucao', 'contestar_resolucao', 'responder_pergunta', 'denunciar'], 'o catálogo traz as ações do D6');
select is((select count(*)::int from fora where nome not in (select proname from pg_proc)), 0, 'nenhuma exceção sobrou de função que não existe mais');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prorettype = 'trigger'::regtype and p.proname in (select nome from acoes)), 0, 'nenhum gatilho entre as ações');
select is((select array_agg(schemaname || '.' || tablename || '.' || policyname order by 1) from pg_policies
            where cmd <> 'SELECT' and (schemaname in ('public', 'app') or (schemaname = 'storage' and tablename = 'objects'))),
          array['storage.objects.fotos_insert'], 'fora das funções, só o envio de foto grava');

savepoint base;

-- ===== suspensa =====
insert into storage.objects (bucket_id, name, owner_id) values ('fotos', '0f0e0d0c-0b0a-0908-0706-050403020155.jpg', tests.id('bia')::text);
select tests.punir('ana', 'suspensao', 24) \g /dev/null
select is((select string_agg(nome, ',' order by nome) from acoes where tests.erro_como(tests.id('ana'), comando) <> 'conta_suspensa'), null, 'suspensa: todas as ações recusam');
select is(tests.detalhe_como(tests.id('ana'), 'select eu_tambem_vi(null)'), '2027-01-15T15:30', 'o DETAIL traz o término na hora de Jundiaí');
select is(tests.erro_como(tests.id('ana'), format('insert into storage.objects (bucket_id, name, owner_id) values (%L, %L, %L)', 'fotos', '1f0e0d0c-0b0a-0908-0706-050403020155.jpg', tests.id('ana'))), '42501', 'suspensa: não envia foto');
select is(tests.erro_como(tests.id('davi'), format('insert into storage.objects (bucket_id, name, owner_id) values (%L, %L, %L)', 'fotos', '2f0e0d0c-0b0a-0908-0706-050403020155.jpg', tests.id('davi'))), 'ok', 'outra conta envia');
select is(tests.retrato(), :'antes'::jsonb, 'suspensa: pontos e níveis de todos iguais');
select is(app.conta_valida(tests.id('ana')), true, 'suspensa: o que ela já fez continua contando');
select is(tests.situacao(:'p3'), 'aberto', 'suspensa: nenhuma ocorrência muda');
select tests.como(tests.id('ana'));
select is((select count(*)::int from perfil_publico where id = tests.id('ana')), 1, 'suspensa: perfil público intacto');
select ok((select count(*) from problemas_no_mapa() where id in (:'p3', :'p4')) = 2, 'suspensa: vê o mapa');
select is(detalhe_problema(:'p3') is not null, true, 'suspensa: abre a ocorrência');
select is((select max(nivel) from meus_emblemas()) >= 1, true, 'suspensa: vê os próprios emblemas');
select is(tests.erro($$select definir_apelido('ana_nova')$$), 'ok', 'suspensa: troca o apelido');
select is(tests.erro($$select definir_apelido('ana')$$), 'ok', 'e volta');
select tests.como_admin_db();
-- sorteio
update config set valor = 1 where chave = 'validacao_sorteio';
update config set valor = 100 where chave in ('sorteio_chance_pct', 'sorteio_chance_max_pct');
insert into problemas (categoria, ponto, status, criado_em) values ('calcada', app.ponto_de(tests.lat(6000), tests.lng()), 'pendente', app.agora()) returning id as pq \gset
insert into ciclos (problema_id, numero, inicio) values (:'pq', 1, app.agora());
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto) select :'pq', 1, tests.id('hugo'), 'calcada', ponto from problemas where id = :'pq';
select is(app.conta_elegivel_sorteio(tests.id('ana')), false, 'suspensa: não é sorteada');
select is(app.conta_elegivel_sorteio(tests.id('iris')), true, 'as outras, sim');
select tests.como(tests.id('ana'));
select is(sortear_pergunta(tests.lat(6000), tests.lng()), null, 'suspensa: sem pergunta e sem erro');
select tests.como_admin_db();
rollback to base;
-- a pergunta que já estava aberta também não se responde
select tests.punir('ana', 'suspensao', 1) \g /dev/null
select tests.em('2026-12-23 15:30-03');
select is(tests.erro_como(tests.id('ana'), 'select eu_tambem_vi(gen_random_uuid())'), 'nao_encontrado', 'no término a suspensão para de bloquear, sem o cron');
select is(app.conta_pode_agir(tests.id('ana')), true, 'e a foto volta a ser aceita');
rollback to base;
select tests.punir('ana', 'suspensao', 1) \g /dev/null
select tests.reverter('ana');
select is(tests.erro_como(tests.id('ana'), 'select eu_tambem_vi(gen_random_uuid())'), 'nao_encontrado', 'revertida: volta a agir na hora');
rollback to base;

-- ===== banida =====
select tests.punir('caio') \g /dev/null
select is((select string_agg(nome, ',' order by nome) from acoes where tests.erro_como(tests.id('caio'), comando) <> 'conta_banida'), null, 'banida: todas as ações recusam');
select is(tests.erro_como(tests.id('caio'), $$select definir_apelido('outro55')$$), 'conta_banida', 'banida: não troca o apelido');
select is(app.conta_pode_agir(tests.id('caio')), false, 'banida: não envia foto');
select is(tests.linhas(:'p4'), 'ana:pioneiro,ana:relato,bia:relato,caio:relato,davi:relato', 'ocorrência que continua publicada: nenhum ponto sai, nem o da banida');
select is(tests.situacao(:'p3') || ' ' || tests.linhas(:'p3'), 'pendente ', 'ocorrência que perde a publicação: a regra de sempre tira os pontos');
select is(tests.situacao(:'pr') || ' ' || tests.linhas(:'pr'), 'aberto edu:pioneiro,edu:relato,fabi:relato,gil:relato', 'conserto que perde o mínimo: idem');
select is((select count(*)::int from app.penalidade_pontos), 7, 'a cópia guarda as 4 linhas da publicação e as 3 do conserto');
select is((select count(*)::int from app.emblemas_nivel where usuario_id = tests.id('caio')), 0, 'banida: sem níveis');
select tests.como(tests.id('caio'));
select is((select count(*)::int from perfil_publico where id = tests.id('caio')), 0, 'banida: perfil público escondido');
select ok((select count(*) from problemas_no_mapa() where id = :'p4') = 1, 'banida: vê o mapa');
select tests.como_admin_db();
savepoint banida;

-- ===== reversão simples =====
select tests.reverter('caio');
select is(tests.retrato(), :'antes'::jsonb, 'reversão: pontos (id e data) e níveis de todos exatamente como antes');
select is(tests.mundo(), :'mundo'::jsonb, 'e as ocorrências também: situação, datas, mínimos, ciclos, eventos (sem repetição) e estatísticas');
select is((select count(*)::int from app.penalidade_pontos), 0, 'a cópia não sobra');
select is((select count(*)::int from app.penalidade_quedas), 0, 'nem o estado guardado');
-- banir e reverter outra vez
select tests.punir('caio') \g /dev/null
select tests.reverter('caio');
select is(tests.mundo(), :'mundo'::jsonb, 'segundo banimento e segunda reversão: igual de novo');
rollback to banida;

-- ===== publicada, resolvida ou expirada antes da reversão =====
select tests.relatar_em(tests.id('hugo'), 'iluminacao', 0) \g /dev/null
select tests.confirmam(array['iris'], :'pr');
select is(tests.situacao(:'p3') || tests.situacao(:'pr'), 'abertoresolvido', 'pré: outra pessoa publicou e outra confirmou');
select jsonb_agg(to_jsonb(l) order by l.id) as novos from pontos_lancamentos l where usuario_id in (tests.id('hugo'), tests.id('iris')) \gset
select tests.reverter('caio');
select is(tests.linhas(:'p3'), 'ana:pioneiro,ana:relato,bia:relato,caio:relato,hugo:relato', 'publicada antes: ninguém em dobro, e o da banida volta');
select is(tests.linhas(:'pr'), 'ana:confirmacao,bia:confirmacao,caio:confirmacao,edu:pioneiro,edu:relato,fabi:relato,gil:relato,iris:confirmacao', 'resolvida antes: idem');
select is((select jsonb_agg(to_jsonb(l) order by l.id) from pontos_lancamentos l where usuario_id in (tests.id('hugo'), tests.id('iris'))), :'novos'::jsonb, 'os pontos novos de outras pessoas ficam intocados');
select is((select jsonb_agg(to_jsonb(l) order by l.id) from pontos_lancamentos l where usuario_id not in (tests.id('hugo'), tests.id('iris'))), :'antes'::jsonb->'pontos', 'e os antigos têm o id e a data de antes');
rollback to banida;
-- o pioneiro muda de mão enquanto o primeiro autor está banido
select tests.reverter('caio');
select tests.punir('ana') \g /dev/null
select tests.relatar_em(tests.id('hugo'), 'iluminacao', 0) \g /dev/null
select is(tests.linhas(:'p3'), 'bia:pioneiro,bia:relato,caio:relato,hugo:relato', 'pré: com a primeira autora banida, a segunda é a pioneira');
select tests.reverter('ana');
select is(tests.linhas(:'p3'), 'ana:pioneiro,ana:relato,bia:pioneiro,bia:relato,caio:relato,hugo:relato', 'a primeira autora recupera o pioneiro, e o que a outra ganhou não é tocado');
rollback to banida;
update problemas set criado_em = app.agora() - interval '61 days' where id = :'p3';
select app.expirar_pendentes() \g /dev/null
select is(tests.situacao(:'p3'), 'expirado', 'pré: venceu por idade enquanto estava caída');
select tests.reverter('caio');
select is(tests.mundo(), jsonb_set(:'mundo'::jsonb, '{problemas}', (select jsonb_agg(to_jsonb(p) order by p.id) from problemas p)), 'vencida por idade durante o banimento: volta ao mapa, sem o evento do vencimento');
select is(tests.situacao(:'p3'), 'aberto', 'aberta');
rollback to banida;

-- ===== outra causa no meio =====
update config set valor = 5 where chave = 'relatos_para_publicar';
savepoint minimo;
update relatos set oculto = true where problema_id = :'p3' and usuario_id = tests.id('bia');
select tests.reverter('caio');
select is(tests.linhas(:'p3'), 'ana:pioneiro,ana:relato,caio:relato', 'relato ocultado no meio: o ponto dele não volta; os outros, sim');
rollback to minimo;
select tests.como(tests.id('bia')); select excluir_minha_conta(); select tests.como_admin_db();
select is((select count(*)::int from app.penalidade_pontos c where not exists (select 1 from perfis pf where pf.id = c.usuario_id and not pf.excluido)), 0, 'conta excluída: a cópia dela some na hora');
insert into app.penalidade_pontos (lancamento_id, queda_id, usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select gen_random_uuid(), (select id from app.penalidade_quedas where problema_id = :'p3'), id, :'p3', 1, 'relato', 1, app.agora() from perfis where excluido limit 1;
select app.encerrar_penalidades() \g /dev/null
select is((select count(*)::int from app.penalidade_pontos c join perfis pf on pf.id = c.usuario_id and pf.excluido), 0, 'cópia feita durante a exclusão: o cron apaga');
select tests.reverter('caio');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p3'), 3, 'autora excluída no meio: as linhas dela não voltam');
rollback to banida;
select tests.relatar_em(tests.id('hugo'), 'iluminacao', 0) \g /dev/null
update problemas set em_analise = true, analise_motivo = 'verificacao' where id = :'p3';
select app.decidir_verificacao_interna(:'p3', 'falso') \g /dev/null
select tests.reverter('caio');
select is(tests.linhas(:'p3'), '', 'decidida como falsa no meio: nenhum ponto volta');
select is((select count(*)::int from app.penalidade_pontos where problema_id = :'p3'), 0, 'e a cópia dela é descartada');
rollback to banida;
-- outra autora posta em observação: sem o banimento, a ocorrência teria caído do mesmo jeito
select app.colocar_em_observacao(tests.id('bia'), 'rajada', '{}') \g /dev/null
select tests.reverter('caio');
select is(tests.situacao(:'p3') || ' ' || tests.linhas(:'p3'), 'pendente ', 'autora em observação: nada volta');
select tests.ator(tests.id('adm55')); select admin_liberar(tests.id('bia')) \g /dev/null
select is(tests.linhas(:'p3'), 'ana:pioneiro,ana:relato,bia:relato,caio:relato', 'e a liberação dela segue a regra de sempre');
rollback to base;
-- a queda veio da soma das duas causas: só o banimento de uma e a observação da outra derrubam a de quatro
select tests.punir('caio') \g /dev/null
select app.colocar_em_observacao(tests.id('davi'), 'rajada', '{}') \g /dev/null
select is(tests.situacao(:'p4') || ' ' || tests.linhas(:'p4'), 'pendente ', 'pré: banida uma e observada outra, cai');
select tests.reverter('caio');
select is(tests.linhas(:'p4'), 'ana:pioneiro,ana:relato,bia:relato,caio:relato,davi:relato', 'sem o banimento a observação não a derrubaria: tudo volta');
rollback to base;

-- ===== duas banidas na mesma ocorrência =====
select tests.punir('bia') \g /dev/null
select tests.punir('caio') \g /dev/null
savepoint duas;
select tests.reverter('bia');
select is(tests.linhas(:'p3') || tests.situacao(:'p3'), 'pendente', 'reverter a primeira: a outra sozinha ainda derruba, nada volta');
select is((select count(*)::int from app.penalidade_pontos where problema_id = :'p3'), 4, 'e a cópia fica guardada');
select tests.reverter('caio');
select is(tests.retrato(), :'antes'::jsonb, 'reverter a segunda: tudo volta');
rollback to duas;
select tests.reverter('caio');
select is(tests.linhas(:'p3') || tests.situacao(:'p3'), 'pendente', 'na outra ordem: nada volta com a primeira reversão');
select tests.reverter('bia');
select is(tests.retrato(), :'antes'::jsonb, 'e tudo volta com a segunda');
rollback to duas;
-- na de quatro, foi a segunda que derrubou; reverter a primeira já basta para a outra sozinha não derrubar
select tests.reverter('bia');
select is(tests.situacao(:'p4') || ' ' || tests.linhas(:'p4'), 'aberto ana:pioneiro,ana:relato,bia:relato,caio:relato,davi:relato', 'a que uma só não derruba volta já na primeira reversão');
rollback to base;

-- ===== banimento sobre suspensão =====
select tests.punir('caio', 'suspensao', 30) \g /dev/null
select tests.punir('caio') \g /dev/null
select tests.reverter('caio');
select is(tests.retrato(), :'antes'::jsonb, 'banimento sobre suspensão, revertido: pontos e níveis iguais');
select is(app.conta_pode_agir(tests.id('caio')), true, 'e a suspensão antiga não volta');
rollback to base;

-- ===== o mínimo subiu no meio =====
select tests.punir('caio') \g /dev/null
update config set valor = 5 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');
select tests.reverter('caio');
-- vale o mínimo guardado, o de quando ela foi publicada: é por ele que a regra de sempre julga uma ocorrência publicada
select is(tests.mundo(), :'mundo'::jsonb, 'mínimo maior no meio: tudo volta mesmo assim');
select app.recalcular_problema(x) from unnest(array[:'p3', :'pr']::uuid[]) x \g /dev/null
select is(tests.mundo(), :'mundo'::jsonb, 'e um recálculo depois não derruba');
select app.colocar_em_observacao(tests.id('bia'), 'rajada', '{}') \g /dev/null
select is(tests.situacao(:'p3') || ' ' || tests.linhas(:'p3'), 'pendente ', 'se cair depois por outra causa, a regra de sempre tira os pontos');
select is((select count(*)::int from app.penalidade_quedas), 0, 'sem banida na ocorrência, nada é guardado');
rollback to base;

-- ===== com o sorteio ligado (a regra em vigor) =====
update config set valor = 1 where chave = 'validacao_sorteio';
savepoint sorteio;
select tests.punir('caio') \g /dev/null
select tests.reverter('caio');
select is(tests.mundo(), :'mundo'::jsonb, 'publicada só por relatos: volta ao mapa, embora hoje relatos sozinhos não publiquem');
select tests.punir('caio') \g /dev/null
select tests.punir('bia') \g /dev/null
select tests.reverter('caio');
select is(tests.linhas(:'p3') || tests.situacao(:'p3'), 'pendente', 'e o resultado não depende da ordem: outra banida, nada de pontos');
select tests.reverter('bia');
select is(tests.mundo(), :'mundo'::jsonb, 'e tudo volta com a última');
rollback to sorteio;
select tests.punir('bia') \g /dev/null
select tests.punir('caio') \g /dev/null
update problemas set criado_em = app.agora() - interval '61 days' where id = :'p3';
select app.expirar_pendentes() \g /dev/null
savepoint vencida;
select tests.reverter('bia'); select is(tests.situacao(:'p3'), 'expirado', 'duas banidas e vencida: a primeira reversão não basta');
select tests.reverter('caio');
select is(tests.situacao(:'p3') || ' ' || tests.linhas(:'p3'), 'aberto ana:pioneiro,ana:relato,bia:relato,caio:relato', 'a segunda traz de volta');
rollback to vencida;
select tests.reverter('caio'); select tests.reverter('bia');
select is((select (publicado_em, status)::text from problemas where id = :'p3'), (select format('("%s",aberto)', (p->>'publicado_em')::timestamptz) from jsonb_array_elements(:'mundo'::jsonb->'problemas') p where p->>'id' = :'p3'), 'na outra ordem também, com a data de publicação original');
rollback to sorteio;
-- os "não" dos cidadãos encerram a ocorrência durante o banimento: outra causa
create function tests.responde(p_quem text[], p uuid, p_resposta text, p_tipo text default 'publicar') returns void language sql as $$
  insert into sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, criado_em, expira_em, resposta, respondida_em)
  select tests.id(x), p, 1, p_tipo, true, app.agora(), app.agora() + interval '1 hour', p_resposta, app.agora() from unnest(p_quem) x
$$;
savepoint causas;
select tests.punir('caio') \g /dev/null
select tests.responde(array['edu', 'fabi', 'gil', 'hugo', 'iris'], :'p3', 'nao');
select app.avaliar_pendente(:'p3');
select is(tests.situacao(:'p3'), 'expirado', 'pré: descartada pelas respostas');
select tests.reverter('caio');
select ok(tests.situacao(:'p3') = 'expirado' and tests.linhas(:'p3') !~ 'relato|pioneiro', 'descartada pelos cidadãos no meio: nem o estado nem os pontos voltam');
select is((select count(*)::int from app.penalidade_quedas where problema_id = :'p3'), 0, 'e o guardado é descartado');
rollback to causas;
select tests.punir('caio') \g /dev/null
update problemas set analise_recusada_em = app.agora() where id = :'p3';
select tests.reverter('caio');
select is(tests.situacao(:'p3') || ' ' || tests.linhas(:'p3'), 'pendente ', 'recusada pela equipe no meio: idem');
rollback to causas;
select tests.punir('caio') \g /dev/null
update problemas set verificacao_zerada_em = app.agora() where id = :'pr';
select tests.reverter('caio');
select is(tests.situacao(:'pr') || ' ' || tests.linhas(:'pr'), 'aberto edu:pioneiro,edu:relato,fabi:relato,gil:relato', 'a equipe disse que continua: o conserto não volta');
rollback to causas;
select tests.punir('caio') \g /dev/null
update problemas set em_analise = true, analise_motivo = 'verificacao' where id = :'pr';
select app.decidir_verificacao_interna(:'pr', 'resolvido') \g /dev/null
select tests.reverter('caio');
select is(tests.situacao(:'pr') || ' ' || tests.linhas(:'pr'), 'resolvido ana:confirmacao,bia:confirmacao,caio:confirmacao,edu:pioneiro,edu:relato,fabi:relato,gil:relato', 'a equipe resolveu no meio: a decisão dela fica, e os pontos voltam');
select is((select resolvido_verificacao from ciclos where problema_id = :'pr'), true, 'continua registrada como decisão da equipe');
rollback to causas;
-- contestado enquanto o conserto estava caído
select tests.punir('caio') \g /dev/null
select tests.contestar_em(tests.id('hugo'), :'pr');
select tests.reverter('caio');
select is(tests.situacao(:'pr') || ' ' || tests.linhas(:'pr'), 'aberto edu:pioneiro,edu:relato,fabi:relato,gil:relato', 'contestado no meio: o conserto não volta');
rollback to causas;
-- quem relatou enquanto ela estava caída recebe, como quem relata uma ocorrência aberta
select tests.punir('caio') \g /dev/null
select tests.relatar_em(tests.id('hugo'), 'iluminacao', 0) \g /dev/null
select tests.reverter('caio');
select is(tests.linhas(:'p3'), 'ana:pioneiro,ana:relato,bia:relato,caio:relato,hugo:relato', 'relato feito enquanto ela estava caída também pontua');
rollback to causas;

-- ===== verificação que o banimento cancelou =====
select tests.responde(array['gil', 'hugo', 'iris'], :'p4', 'nao', 'continua');
select app.avaliar_aberto(:'p4');
select tests.mundo() as em_verificacao \gset
select is((select analise_motivo from problemas where id = :'p4'), 'verificacao', 'pré: três "não" põem em verificação');
select tests.punir('gil') \g /dev/null
select is((select em_analise from problemas where id = :'p4'), false, 'banir uma delas cancela a verificação, como antes');
select tests.reverter('gil');
select is(tests.mundo(), :'em_verificacao'::jsonb, 'a reversão a devolve à fila');
rollback to causas;

-- ===== o que caiu por outra causa não volta =====
-- edu só confirmou um conserto; quem derruba a publicação é a observação de bia
select tests.confirmar_em(tests.id('edu'), :'p3');
savepoint alheia;
select tests.punir('edu') \g /dev/null
select app.colocar_em_observacao(tests.id('bia'), 'rajada', '{}') \g /dev/null
select is(tests.situacao(:'p3') || (select count(*) from app.penalidade_quedas where problema_id = :'p3'), 'pendente0', 'queda alheia ao banimento: nada é guardado');
select tests.ator(tests.id('adm55')); select admin_liberar(tests.id('bia')) \g /dev/null
select tests.reverter('edu');
select is(tests.situacao(:'p3') || ' ' || tests.linhas(:'p3'), 'pendente ', 'liberada a outra e revertido o banimento: nada volta, como sem banimento');
rollback to alheia;
select app.colocar_em_observacao(tests.id('bia'), 'rajada', '{}') \g /dev/null
select tests.punir('edu') \g /dev/null
select tests.ator(tests.id('adm55')); select admin_liberar(tests.id('bia')) \g /dev/null
select tests.reverter('edu');
select is(tests.situacao(:'p3') || ' ' || tests.linhas(:'p3'), 'pendente ', 'na outra ordem: igual');
rollback to alheia;
-- o banimento derruba, e depois outra causa também derrubaria
select tests.punir('caio') \g /dev/null
select app.colocar_em_observacao(tests.id('bia'), 'rajada', '{}') \g /dev/null
select tests.ator(tests.id('adm55')); select admin_liberar(tests.id('bia')) \g /dev/null
select tests.reverter('caio');
select is(tests.situacao(:'p3') || ' ' || tests.linhas(:'p3'), 'pendente ', 'outra causa depois do banimento: nada volta, como sem banimento');
rollback to base;

-- ===== prova nova dos cidadãos enquanto o banimento valia =====
-- Cada caso roda duas vezes, sem e com o banimento, e tudo tem de terminar igual. Os números das linhas novas (id) não contam.
create function tests.mundo_sem_id() returns jsonb language sql as $$
  select tests.mundo() - 'pontos' - 'eventos' || jsonb_build_object(
    'pontos', (select jsonb_agg(to_jsonb(l) - 'id' order by (to_jsonb(l) - 'id')::text) from pontos_lancamentos l),
    'eventos', (select jsonb_agg(to_jsonb(e) - 'id' order by (to_jsonb(e) - 'id')::text) from eventos e),
    'relatos', (select jsonb_agg(to_jsonb(r) - 'id' - 'ordem' order by r.problema_id, r.usuario_id, r.criado_em) from relatos r),
    'confirmacoes', (select jsonb_agg(to_jsonb(c) - 'id' order by c.problema_id, c.usuario_id, c.criado_em) from confirmacoes_resolucao c),
    'vistos', (select jsonb_agg(to_jsonb(v) - 'id' order by v.problema_id, v.usuario_id, v.dia) from vistos v),
    'respostas', (select jsonb_agg(to_jsonb(s) - 'id' order by s.problema_id, s.usuario_id, s.criado_em) from sorteios s))
$$;
-- roda os passos, guarda o mundo do fim e desfaz tudo
create function tests.fim(p_passos text, p_banidas text[], p_reverter text[], p_ate timestamptz) returns jsonb language plpgsql as $$
declare v jsonb; x text;
begin
  begin
    perform tests.em('2026-12-22 16:00-03');
    foreach x in array p_banidas loop perform tests.punir(x); end loop;
    execute p_passos;
    perform tests.em(p_ate);
    foreach x in array p_reverter loop perform tests.reverter(x); end loop;
    v := tests.mundo_sem_id();
    raise exception 'desfaz';
  exception when raise_exception then
    if sqlerrm <> 'desfaz' then v := jsonb_build_object('erro', sqlerrm); end if;
  end;
  return v;
end; $$;
-- o que ficou diferente: vazio quando o banimento revertido não deixou marca
create function tests.diferenca(p_passos text, p_banidas text[] default '{caio}', p_reverter text[] default null, p_ate timestamptz default '2026-12-28 10:00-03') returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(coalesce(a.key, b.key), jsonb_build_object('sem', a.value, 'com', b.value)), '{}')
    from jsonb_each(tests.fim(p_passos, '{}', '{}', p_ate)) a
    full join jsonb_each(tests.fim(p_passos, p_banidas, coalesce(p_reverter, p_banidas), p_ate)) b on b.key = a.key
   where a.value is distinct from b.value or coalesce(a.key, b.key) = 'erro'
$$;
create function tests.relata(p_quem text, p_em timestamptz, p_cat public.categoria default 'buraco', p_norte float8 default 4000) returns uuid language plpgsql as $$
begin
  perform tests.em(p_em);
  return tests.relatar_em(tests.id(p_quem), p_cat, p_norte);
end; $$;
create function tests.confirma(p_quem text, p uuid, p_em timestamptz) returns void language plpgsql as $$
begin
  perform tests.em(p_em);
  perform tests.confirmar_em(tests.id(p_quem), p);
end; $$;
create function tests.relata_com_foto(p_quem text, p_em timestamptz) returns void language plpgsql as $$
begin
  perform tests.em(p_em);
  insert into storage.objects (bucket_id, name, owner_id) values ('fotos', '3f0e0d0c-0b0a-0908-0706-050403020155.jpg', tests.id(p_quem)::text);
  perform tests.como(tests.id(p_quem));
  perform relatar('buraco', tests.lat(4000), tests.lng(), tests.lat(4000), tests.lng(), p_descricao => 'Voltou', p_foto_path => '3f0e0d0c-0b0a-0908-0706-050403020155.jpg', p_precisao_m => 12);
  perform tests.como_admin_db();
end; $$;
create function tests.solta(p_quem text) returns void language plpgsql as $$
begin
  perform tests.ator(tests.id('adm55'));
  perform admin_liberar(tests.id(p_quem));
end; $$;
create function tests.continua(p_quem text[], p uuid, p_resposta text, p_em timestamptz) returns void language plpgsql as $$
begin
  perform tests.em(p_em);
  insert into sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, criado_em, expira_em, resposta, respondida_em)
  select tests.id(x), p, (select ciclo_atual from problemas where id = p), 'continua', true, p_em, p_em + interval '1 hour', p_resposta, p_em from unnest(p_quem) x;
  perform app.avaliar_aberto(p);
end; $$;
-- pré: sem banimento, um relato novo reabre a consertada; é com isto que os casos se comparam
select is((select jsonb_path_query_array(tests.fim($$select tests.relata('hugo', '2026-12-23 10:00-03')$$, '{}', '{}', '2026-12-28 10:00-03'), '$.eventos[*] ? (@.tipo == "reaberto").ciclo')), '[2]', 'pré: sem banimento, o relato novo reabre');
select is(tests.diferenca($$select tests.relata('hugo', '2026-12-23 10:00-03')$$), '{}', 'consertada, um relato novo no meio: reabre, como sem banimento');
select is(tests.diferenca($$select tests.relata('hugo', '2026-12-23 10:00-03'), tests.relata('iris', '2026-12-24 10:00-03'), tests.relata('davi', '2026-12-25 10:00-03')$$), '{}', 'vários relatos novos: um ciclo novo, com todos');
select is(tests.diferenca($$select tests.relata_com_foto('hugo', '2026-12-23 10:00-03')$$), '{}', 'relato com foto e descrição: vai junto para o ciclo novo');
select is(tests.diferenca($$select tests.relata('hugo', '2026-12-23 10:00-03')$$, '{bia,caio}', '{bia,caio}'), '{}', 'duas banidas, na ordem dos banimentos');
select is(tests.diferenca($$select tests.relata('hugo', '2026-12-23 10:00-03')$$, '{bia,caio}', '{caio,bia}'), '{}', 'duas banidas, na outra ordem');
select is(tests.diferenca($$select tests.relata('hugo', '2027-01-05 10:00-03')$$, p_ate => '2027-01-20 10:00-03'), '{}', 'o estorno de 30 dias conta do relato, não da reversão');
select is(tests.diferenca($$select app.colocar_em_observacao(tests.id('hugo'), 'rajada', '{}'), tests.relata('hugo', '2026-12-23 10:00-03')$$), '{}', 'relato de conta em observação: não reabre');
select is(tests.diferenca($$select app.colocar_em_observacao(tests.id('hugo'), 'rajada', '{}'), tests.relata('hugo', '2026-12-23 10:00-03'), tests.em('2026-12-24 10:00-03'), tests.solta('hugo')$$), '{}', 'nem se ela for liberada depois');
select is(tests.diferenca($$select tests.relata('hugo', '2026-12-23 10:00-03'), tests.em('2026-12-24 10:00-03'), app.colocar_em_observacao(tests.id('hugo'), 'rajada', '{}')$$), '{}', 'relato que valia quando chegou: reabre, mesmo com a conta em observação depois');
select is(tests.diferenca($$select tests.relata('hugo', '2026-12-23 10:00-03'), tests.confirma('davi', $$ || quote_literal(:'pr') || $$, '2026-12-24 10:00-03')$$), '{}', 'relato novo e uma confirmação depois, que com as antigas fecharia de novo: conta no ciclo novo');
select is(tests.diferenca($$select tests.relata('hugo', '2026-12-23 10:00-03'), tests.confirma('davi', $$ || quote_literal(:'pr') || $$, '2026-12-24 10:00-03'), tests.confirma('iris', $$ || quote_literal(:'pr') || $$, '2026-12-25 10:00-03'), tests.confirma('edu', $$ || quote_literal(:'pr') || $$, '2026-12-26 10:00-03')$$, '{ana,bia,caio}'), '{}', 'relato novo e três confirmações novas: consertada no ciclo novo, com a data delas');
-- o relato chega antes de o banimento soltar a ocorrência, mas é gravado depois: a hora dele é a de quando começou
savepoint corrida;
select tests.punir('caio') \g /dev/null
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em) select id, 1, tests.id('hugo'), categoria, ponto, app.agora() - interval '2 seconds' from problemas where id = :'pr';
select tests.reverter('caio');
select is(tests.situacao(:'pr'), 'aberto', 'relato que esperou o banimento terminar: também reabre');
rollback to corrida;
-- relato ocultado: não reabre (decisão do coordenador; sem banimento, a ocultação chegaria depois da reabertura e não a desfaria)
select tests.punir('caio') \g /dev/null
select tests.relata('hugo', '2026-12-23 10:00-03') \g /dev/null
update relatos set oculto = true where usuario_id = tests.id('hugo');
savepoint oculto;
select tests.reverter('caio');
select is((select (status, ciclo_atual, resolvido_em = '2026-12-10 10:00-03')::text from problemas where id = :'pr'), '(resolvido,1,t)', 'relato ocultado: o conserto volta e não reabre');
rollback to oculto;
select tests.relata('iris', '2026-12-24 10:00-03') \g /dev/null
select tests.reverter('caio');
select is((select (pr.status, c.numero, c.inicio = '2026-12-24 10:00-03')::text from problemas pr join ciclos c on c.problema_id = pr.id and c.numero = pr.ciclo_atual where pr.id = :'pr'), '(aberto,2,t)', 'um ocultado e outro visível: reabre pelo visível');
rollback to corrida;
select tests.relata('hugo', '2026-12-23 10:00-03') \g /dev/null
update relatos set oculto = true where usuario_id = tests.id('hugo');
select is((select (status, ciclo_atual)::text from problemas where id = :'pr'), '(aberto,2)', 'a diferença, registrada: sem banimento, ele já teria reaberto, e ocultar não desfaz');
rollback to corrida;
-- a terceira confirmação chega com uma das outras banida, e depois um relato novo
select tests.confirmam(array['ana', 'caio'], :'p4');
select is(tests.diferenca($$select tests.confirma('edu', $$ || quote_literal(:'p4') || $$, '2026-12-23 10:00-03')$$), '{}', 'confirmação feita no meio: a reversão fecha com a data em que teria fechado');
select is(tests.diferenca($$select tests.confirma('edu', $$ || quote_literal(:'p4') || $$, '2026-12-23 10:00-03'), tests.relata('hugo', '2026-12-24 10:00-03', 'iluminacao', 2000)$$), '{}', 'confirmação e depois relato novo, tudo no meio: fecha e reabre');
rollback to corrida;
-- a publicação também caiu
select is(tests.diferenca($$select tests.relata('hugo', '2026-12-23 10:00-03', 'iluminacao', 0), tests.relata('iris', '2026-12-24 10:00-03', 'iluminacao', 0)$$), '{}', 'publicação caída, relatos novos: ficam e pontuam como sem banimento');
select is(tests.diferenca($$select tests.em('2026-12-23 10:00-03'), tests.como(tests.id('hugo')), eu_tambem_vi($$ || quote_literal(:'p3') || $$), tests.como_admin_db()$$), '{}', 'publicação caída, "Eu também vi": continua contado');
select is(tests.fim($$select tests.confirma('hugo', $$ || quote_literal(:'p3') || $$, '2026-12-23 10:00-03')$$, '{caio}', '{caio}', '2026-12-28 10:00-03')->>'erro', 'status_invalido', 'publicação caída, confirmação de conserto: recusada na hora, nada a perder');
select tests.confirmam(array['ana', 'bia', 'caio'], :'p3');
select is(tests.situacao(:'p3'), 'resolvido', 'pré: consertada em que a banida relatou e confirmou');
select is(tests.diferenca('select 1'), '{}', 'caem a publicação e o conserto: voltam os dois');
select is(tests.diferenca($$select tests.relata('hugo', '2026-12-23 10:00-03', 'iluminacao', 0)$$), '{}', 'e com relato novo enquanto estava pendente: volta o conserto e reabre');
rollback to corrida;
select tests.punir('caio') \g /dev/null
update problemas set criado_em = app.agora() - interval '61 days' where id = :'p3';
select app.expirar_pendentes() \g /dev/null
select tests.relata('hugo', '2026-12-23 10:00-03', 'iluminacao', 0) as nova \gset
select tests.reverter('caio');
select is(tests.situacao(:'p3') || ' ' || (select pr.status || ' ' || count(*) from problemas pr join relatos r on r.problema_id = pr.id where pr.id = :'nova' and pr.id <> :'p3' group by pr.status), 'aberto pendente 1', 'vencida por idade: o relato novo abriu outra ocorrência, e a reversão não mexe nela');
rollback to corrida;

-- com o sorteio ligado
create function tests.responde(p_quem text[], p uuid, p_resposta text) returns void language sql as $$
  insert into sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, criado_em, expira_em, resposta, respondida_em)
  select tests.id(x), p, 1, 'publicar', true, app.agora(), app.agora() + interval '1 hour', p_resposta, app.agora() from unnest(p_quem) x
$$;
update config set valor = 1 where chave = 'validacao_sorteio';
select is(tests.diferenca($$select tests.relata('hugo', '2026-12-23 10:00-03'), tests.continua(array['davi', 'iris', 'edu'], $$ || quote_literal(:'pr') || $$, 'nao', '2026-12-24 10:00-03')$$), '{}', 'relato novo e três "não" depois: a verificação é do ciclo novo');
-- "Eu também vi" numa consertada que caiu: sem relato, a regra de sempre não reabre; o visto fica
savepoint visto;
select tests.punir('caio') \g /dev/null
select tests.em('2026-12-23 10:00-03');
select tests.como(tests.id('hugo')); select eu_tambem_vi(:'pr') \g /dev/null
select tests.como_admin_db();
select tests.confirma('davi', :'p4', '2026-12-23 11:00-03');
select tests.reverter('caio');
select is(tests.situacao(:'pr') || (select count(*) from vistos where problema_id = :'pr'), 'resolvido1', 'só "Eu também vi" no meio: o conserto volta, e o visto continua registrado');
rollback to visto;
-- uma confirmação a mais, que sem o banimento seria recusada: fica registrada, sem ponto
select tests.punir('bia') \g /dev/null
select tests.punir('caio') \g /dev/null
select tests.confirma('davi', :'pr', '2026-12-23 10:00-03');
select tests.reverter('caio'); select tests.reverter('bia');
select is(tests.situacao(:'pr') || ' ' || tests.linhas(:'pr') || ' ' || (select count(*) from confirmacoes_resolucao where problema_id = :'pr'), 'resolvido ana:confirmacao,bia:confirmacao,caio:confirmacao,edu:pioneiro,edu:relato,fabi:relato,gil:relato 4', 'confirmação que só coube por causa do banimento: fica registrada e não pontua');
rollback to visto;
-- caiu publicada por relatos e voltou pelas respostas
select tests.punir('caio') \g /dev/null
select tests.em('2026-12-23 10:00-03');
select tests.responde(array['iris', 'davi'], :'p3', 'sim');
select app.avaliar_pendente(:'p3');
select is(tests.situacao(:'p3') || ' ' || tests.linhas(:'p3'), 'aberto ana:pioneiro,ana:relato,bia:relato,davi:confirmacao_sorteada,iris:confirmacao_sorteada', 'pré: publicada de novo pelas respostas');
select tests.reverter('caio');
select is(tests.linhas(:'p3') || ' ' || (select count(*) from sorteios where problema_id = :'p3'), 'ana:pioneiro,ana:relato,bia:relato,caio:relato 2', 'volta a publicação por relatos: os pontos das respostas saem, as respostas ficam');
select app.colocar_em_observacao(tests.id('bia'), 'rajada', '{}') \g /dev/null
select is(tests.situacao(:'p3') || ' ' || tests.linhas(:'p3'), 'pendente ', 'e, se ela cair depois por outra causa, nenhum ponto sobra');
rollback to visto;
select tests.punir('caio') \g /dev/null
select tests.em('2026-12-23 10:00-03');
select tests.responde(array['iris'], :'p3', 'nao');
select app.avaliar_pendente(:'p3');
select tests.reverter('caio');
select is(tests.situacao(:'p3') || ' ' || tests.linhas(:'p3') || ' ' || (select count(*) from sorteios where problema_id = :'p3' and resposta = 'nao'), 'aberto ana:pioneiro,ana:relato,bia:relato,caio:relato 1', 'um "não" sem descarte: a publicação volta, e a resposta fica registrada');
rollback to visto;
-- nenhum ponto que não existiria sem o banimento
select is(tests.diferenca($$select app.colocar_em_observacao(tests.id('hugo'), 'rajada', '{}'), tests.relata('hugo', '2026-12-23 10:00-03', 'iluminacao', 0), tests.em('2026-12-24 10:00-03'), tests.solta('hugo')$$), '{}', 'relatou em observação e foi liberada antes da reversão: não pontua');
select is(tests.diferenca($$select tests.relata('hugo', '2026-12-23 10:00-03', 'iluminacao', 0), tests.em('2026-12-24 10:00-03'), app.colocar_em_observacao(tests.id('hugo'), 'rajada', '{}'), tests.em('2026-12-25 10:00-03'), tests.solta('hugo')$$), '{}', 'relatou antes de entrar em observação: pontua, como sem banimento');
rollback to base;

-- ===== ação em andamento quando o banimento é gravado =====
select tests.punir('hugo') \g /dev/null
-- o que a corrida deixaria: a de três, publicada contando com a banida
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em) select id, 1, tests.id('hugo'), categoria, ponto, app.agora() from problemas where id = :'p3';
update problemas set limiar_publicacao = 4, publicado_em = app.agora() where id = :'p3';
select is(app.revisar_banimentos(), 0, 'antes de um minuto: espera');
select tests.em('2026-12-22 15:31-03');
select is(app.revisar_banimentos(), 1, 'depois, o cron refaz só o que mudou desde o banimento');
select is(tests.situacao(:'p3'), 'pendente', 'a contribuição da banida não conta');
select is(app.revisar_banimentos(), 0, 'uma vez por banimento');
select is((select schedule || ' | ' || command from cron.job where jobname = 'revisar-banimentos'), '* * * * * | select app.revisar_banimentos()', 'cron de um minuto');
select tests.reverter('hugo');
select is(tests.situacao(:'p3') || ' ' || tests.linhas(:'p3'), 'aberto ana:pioneiro,ana:relato,bia:relato,caio:relato,hugo:relato', 'e a reversão a devolve, com o ponto que ela teria recebido');
rollback to base;

-- ===== conta em observação antes do banimento =====
select app.colocar_em_observacao(tests.id('caio'), 'rajada', '{}') \g /dev/null
select observacao_desde as desde from perfis where apelido = 'caio' \gset
select tests.retrato() as observada \gset
select tests.em('2026-12-22 16:30-03');
select tests.punir('caio') \g /dev/null
select is((select em_observacao from perfis where apelido = 'caio'), false, 'banir encerra a observação, como antes');
select tests.reverter('caio');
select is((select (em_observacao, observacao_desde = :'desde'::timestamptz)::text from perfis where apelido = 'caio'), '(t,t)', 'a reversão devolve a observação: banir e reverter não libera ninguém');
select is(tests.retrato(), :'observada'::jsonb, 'e os pontos ficam como estavam em observação');
select is((select count(*)::int from app.fila_itens() where usuario_id = tests.id('caio')), 1, 'a conta volta à fila');
rollback to base;

-- ===== publicação pelas respostas sorteadas =====
update config set valor = 1 where chave = 'validacao_sorteio';
insert into problemas (categoria, ponto, status, criado_em) values ('calcada', app.ponto_de(tests.lat(6000), tests.lng()), 'pendente', app.agora()) returning id as ps \gset
insert into ciclos (problema_id, numero, inicio) values (:'ps', 1, app.agora());
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em) select :'ps', 1, tests.id('hugo'), 'calcada', ponto, app.agora() from problemas where id = :'ps';
insert into sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, criado_em, expira_em, resposta, respondida_em)
select tests.id(x), :'ps', 1, 'publicar', true, app.agora(), app.agora() + interval '1 hour', 'sim', app.agora() from (select unnest(array['iris', 'gil', 'davi', 'fabi', 'edu']) x limit app.cfg('confirmacoes_sorteadas_publicar')::int) t;
select app.avaliar_pendente(:'ps');
select tests.em('2026-12-23 10:00-03');
select tests.mundo() as sorteio \gset
select matches(tests.situacao(:'ps') || ' ' || tests.linhas(:'ps'), '^aberto .*iris:confirmacao_sorteada', 'pré: publicada pelas respostas');
select tests.punir('iris') \g /dev/null
select is(tests.linhas(:'ps'), '', 'banir quem respondeu derruba a publicação');
select tests.reverter('iris');
select is(tests.mundo(), :'sorteio'::jsonb, 'a reversão devolve a publicação e os pontos das respostas');
select tests.punir('iris') \g /dev/null
update problemas set criado_em = app.agora() - interval '61 days' where id = :'ps';
select app.expirar_pendentes() \g /dev/null
select tests.reverter('iris');
select is(tests.situacao(:'ps') || (select publicado_sorteio_limiar from problemas where id = :'ps'), 'aberto2', 'também se venceu por idade no meio');
rollback to base;

-- ===== empate que a equipe aprovou =====
update config set valor = 1 where chave = 'validacao_sorteio';
insert into problemas (categoria, ponto, status, criado_em, em_analise, analise_motivo) values ('calcada', app.ponto_de(tests.lat(6000), tests.lng()), 'pendente', app.agora(), true, 'publicacao') returning id as pe \gset
insert into ciclos (problema_id, numero, inicio) values (:'pe', 1, app.agora());
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em) select :'pe', 1, tests.id('hugo'), 'calcada', ponto, app.agora() from problemas where id = :'pe';
insert into sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, criado_em, expira_em, resposta, respondida_em)
select tests.id(x), :'pe', 1, 'publicar', true, app.agora(), app.agora() + interval '1 hour', case when x in ('iris', 'gil') then 'sim' else 'nao' end, app.agora() from unnest(array['iris', 'gil', 'davi', 'fabi']) x;
select app.decidir_analise_interna(:'pe', true) \g /dev/null
select tests.mundo() as empate \gset
select is((select (status, publicado_sorteio_admin)::text from problemas where id = :'pe'), '(aberto,t)', 'pré: empate publicado pela equipe');
select tests.em('2026-12-23 10:00-03');
select tests.punir('iris') \g /dev/null
select is(tests.situacao(:'pe'), 'pendente', 'banir quem disse sim derruba');
select tests.reverter('iris');
select is(tests.mundo()->'problemas', :'empate'::jsonb->'problemas', 'a reversão devolve a publicação aprovada, sem pedir nova análise');
rollback to base;

-- ===== festa =====
select tests.como(tests.id('caio'));
select marcar_conquista_exibida(id) from minhas_conquistas_novas() \g /dev/null
select tests.como(tests.id('ana'));
select marcar_conquista_exibida(id) from minhas_conquistas_novas() \g /dev/null
select tests.como_admin_db();
select tests.punir('caio') \g /dev/null
select tests.como(tests.id('caio'));
select is((select count(*)::int from minhas_conquistas_novas()), 0, 'banida: sem festa');
select tests.como_admin_db();
select tests.reverter('caio');
select is(tests.niveis, 0, 'nível que só voltou não faz festa de novo: ' || tests.quem)
  from (select x as quem, (select count(*)::int from app.emblemas_nivel n cross join lateral generate_series(1, n.nivel) k where n.usuario_id = tests.id(x)
                            and not exists (select 1 from app.conquistas_exibicao c where c.usuario_id = n.usuario_id and c.codigo = n.codigo and c.nivel = k and c.exibido_em is not null)) as niveis
          from unnest(array['caio', 'ana']) x) tests;
select tests.como(tests.id('caio'));
select is((select count(*)::int from minhas_conquistas_novas()), 0, 'e a fila de festas vem vazia');
select tests.como(tests.id('bia'));
select ok((select count(*) from minhas_conquistas_novas()) > 0, 'quem ainda não tinha visto a festa de antes continua com ela');
select tests.como_admin_db();
rollback to base;

-- ===== excluir a conta punida =====
select tests.punir('caio') \g /dev/null
select tests.punir('ana', 'suspensao', 5) \g /dev/null
select tests.id('caio') as caio \gset
select tests.id('ana') as ana \gset
select is(tests.erro_como(x, 'select excluir_minha_conta()'), 'ok', 'conta punida consegue ser excluída') from unnest(array[:'caio', :'ana']::uuid[]) x;
select is((select banido from perfis where id = :'caio'), true, 'excluir não desfaz o banimento');
select is(app.relatores_validos(:'p3', 1), 2, 'e o que a banida fez continua sem contar');
select is(tests.erro_como(x, 'select eu_tambem_vi(gen_random_uuid())'), 'conta_excluida', 'a sessão que sobrou não age') from unnest(array[:'caio', :'ana']::uuid[]) x;
select is(tests.erro_como(:'ana', 'select responder_pergunta(null, null, null, null)'), 'conta_excluida', 'nem responde pergunta');
select tests.em('2026-12-30 10:00-03');
select set_config('request.jwt.claims', '', true);
select is(app.encerrar_penalidades(), 1, 'a suspensão da excluída termina');
select is((select objeto_id from app.admin_auditoria where acao = 'expiracao' order by id desc limit 1), null, 'e o registro não diz de quem era');
select is((select contexto ? 'penalidade_id' from app.admin_auditoria where acao = 'expiracao' order by id desc limit 1), false, 'nem aponta para a penalidade, que levaria à conta');

select * from finish();
rollback;
