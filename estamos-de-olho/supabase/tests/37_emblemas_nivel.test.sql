begin;
\ir _helpers.psql
select plan(48);

-- Níveis guardados (app.emblemas_nivel): perfil_publico lê a tabela em vez de calcular
-- app.emblemas_de por linha. Os gatilhos mantêm a tabela igual ao cálculo ao vivo.
select tests.em('2026-12-18 12:00-03');
insert into bairros (nome) values ('Niv A'), ('Niv B');

create function tests.contribuir(p_u uuid, p_cat public.categoria, p_quando timestamptz, p_bairro text default null)
returns uuid language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
  v_ponto geography := ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(random() * 100000)), 4326)::geography;
begin
  insert into problemas (id, categoria, ponto, bairro_id, status, criado_em, publicado_em)
  values (v_id, p_cat, v_ponto, (select id from bairros where nome = p_bairro), 'aberto', p_quando, p_quando);
  insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em)
  values (v_id, 1, p_u, p_cat, v_ponto, p_quando);
  insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  values (p_u, v_id, 1, 'relato', 10, p_quando);
  return v_id;
end;
$$;

-- guardado = ao vivo (nível >= 1; conta banida ou excluída não guarda nada)
create function tests.guardado(p_u uuid) returns text language sql as $$
  select coalesce(string_agg(codigo || ':' || nivel, ' ' order by codigo), '') from app.emblemas_nivel where usuario_id = p_u
$$;
create function tests.ao_vivo(p_u uuid) returns text language sql as $$
  select coalesce(string_agg(e.codigo || ':' || e.nivel, ' ' order by e.codigo), '')
    from app.emblemas_de(p_u) e join perfis u on u.id = p_u
   where e.nivel >= 1 and not u.banido and not u.excluido
$$;

-- ===== tabela =====
select has_table('app', 'emblemas_nivel', 'app.emblemas_nivel existe');
select ok((select relrowsecurity from pg_class where oid = 'app.emblemas_nivel'::regclass)
          and not has_table_privilege('anon', 'app.emblemas_nivel', 'select')
          and not has_table_privilege('authenticated', 'app.emblemas_nivel', 'select')
          and not has_table_privilege('authenticated', 'app.emblemas_nivel', 'insert'),
          'app.emblemas_nivel: RLS ligada e sem grant');
select ok((select prosecdef from pg_proc where oid = 'app.recalcular_emblemas(uuid)'::regprocedure)
          and not has_function_privilege('authenticated', 'app.recalcular_emblemas(uuid)', 'execute')
          and not has_function_privilege('anon', 'app.recalcular_emblemas(uuid)', 'execute'),
          'app.recalcular_emblemas: security definer e sem grant');

-- ===== novo lançamento =====
select tests.criar_usuario('niv1') as u \gset
select tests.contribuir(:'u', 'buraco', '2026-11-02 12:00-03', 'Niv A') as b1 \gset
select tests.contribuir(:'u', 'buraco', '2026-11-03 12:00-03', 'Niv A') as b2 \gset
select is(tests.guardado(:'u'), 'primeiro_relato:1', '2 buracos: só primeiro relato guardado');
select tests.contribuir(:'u', 'buraco', '2026-11-04 12:00-03', 'Niv A') as b3 \gset
select is(tests.guardado(:'u'), 'cacador_buracos:1 primeiro_relato:1', 'novo lançamento: caçador menta guardado');
select is(tests.guardado(:'u'), tests.ao_vivo(:'u'), 'novo lançamento: guardado = ao vivo');

-- ===== recategorização =====
update problemas set categoria = 'mato_alto' where id = :'b3';
select is(tests.guardado(:'u'), 'primeiro_relato:1', 'recategorizar: o caçador cai');
select is(tests.guardado(:'u'), tests.ao_vivo(:'u'), 'recategorizar: guardado = ao vivo');
update problemas set categoria = 'buraco' where id = :'b3';
select is(tests.guardado(:'u'), 'cacador_buracos:1 primeiro_relato:1', 'recategorizar de volta: o caçador volta');

-- ===== bairro (fiscal) =====
select tests.contribuir(:'u', 'lixo_entulho', '2026-11-05 12:00-03', 'Niv A') as b4 \gset
select tests.contribuir(:'u', 'lixo_entulho', '2026-11-06 12:00-03', 'Niv A');
select ok(tests.guardado(:'u') ~ 'fiscal_do_bairro:1', '5 no mesmo bairro: fiscal guardado');
update problemas set bairro_id = (select id from bairros where nome = 'Niv B') where id = :'b4';
select is(tests.guardado(:'u'), tests.ao_vivo(:'u'), 'trocar o bairro: guardado = ao vivo');
select ok(tests.guardado(:'u') !~ 'fiscal_do_bairro', 'trocar o bairro: o fiscal cai');

-- ===== estorno =====
select tests.criar_usuario('niv2') as c \gset
insert into problemas (id, categoria, ponto, status, criado_em, publicado_em, resolvido_em)
select gen_random_uuid(), 'calcada', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(700000 + g)), 4326)::geography,
       'resolvido', '2026-10-01 12:00-03', '2026-10-01 12:00-03', '2026-10-01 12:00-03'
  from generate_series(1, 3) g;
create temp table _conf as select id from problemas where ponto in (
  select ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(700000 + g)), 4326)::geography from generate_series(1, 3) g);
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select :'c', id, 1, 'confirmacao', 5, '2026-10-01 12:00-03' from _conf;
select is(tests.guardado(:'c'), 'confirmador:1', '3 confirmações: confirmador guardado');
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select :'c', id, 1, 'estorno_confirmacao', -5, '2026-10-02 12:00-03' from _conf limit 1;
select is(tests.guardado(:'c'), '', 'estorno: o confirmador cai');
select is(tests.guardado(:'c'), tests.ao_vivo(:'c'), 'estorno: guardado = ao vivo');

-- ===== banimento e exclusão =====
update perfis set banido = true where id = :'u';
select is(tests.guardado(:'u'), '', 'banido: nada guardado');
update perfis set banido = false where id = :'u';
select is(tests.guardado(:'u'), tests.ao_vivo(:'u'), 'desbanido: volta igual ao vivo');
update perfis set excluido = true where id = :'u';
select is(tests.guardado(:'u'), '', 'excluído: nada guardado');
update perfis set excluido = false where id = :'u';
select is(tests.guardado(:'u'), tests.ao_vivo(:'u'), 'reincluído: volta igual ao vivo');

-- ===== metas =====
select tests.criar_usuario('niv3') as m \gset
select tests.contribuir(:'m', 'iluminacao', '2026-11-02 12:00-03');
select tests.contribuir(:'m', 'iluminacao', '2026-11-03 12:00-03');
select ok(tests.guardado(:'m') !~ 'luz_na_rua', '2 iluminações: luz em 0');
update app.metas_especialidades set quantidade = 2 where codigo = 'luz_na_rua' and nivel = 1;
select ok(tests.guardado(:'m') ~ 'luz_na_rua:1', 'meta alterada: luz sobe para 1 sem lançamento novo');
update app.metas_especialidades set quantidade = 3 where codigo = 'luz_na_rua' and nivel = 1;
select ok(tests.guardado(:'m') !~ 'luz_na_rua', 'meta de volta: luz volta a 0');

-- ===== especialidades =====
update app.especialidades set categoria = 'buraco' where codigo = 'olhar_atento';
select ok(tests.guardado(:'u') ~ 'olhar_atento:1', 'especialidade trocada de categoria: olhar_atento guardado');
select is(tests.guardado(:'u'), tests.ao_vivo(:'u'), 'especialidade trocada: guardado = ao vivo');
update app.especialidades set categoria = 'outros' where codigo = 'olhar_atento';
select ok(tests.guardado(:'u') !~ 'olhar_atento', 'especialidade de volta: olhar_atento sai');

-- ===== data do relato (semanas) =====
select tests.criar_usuario('niv4') as w \gset
select tests.contribuir(:'w', 'buraco', '2026-11-02 12:00-03' ::timestamptz + make_interval(hours => g + 7 * 24 * (g % 2)))
  from generate_series(1, 10) g;
select ok(tests.guardado(:'w') ~ 'cacador_buracos:1', '10 buracos em 2 semanas: caçador menta');
update relatos set criado_em = '2026-11-20 12:00-03'
 where id = (select id from relatos where usuario_id = :'w' order by criado_em limit 1);
select ok(tests.guardado(:'w') ~ 'cacador_buracos:2', 'relato movido para uma 3ª semana: caçador prata guardado');
update relatos set oculto = true where usuario_id = :'w';
select is(tests.guardado(:'w'), tests.ao_vivo(:'w'), 'ocultar relatos: guardado = ao vivo');

-- ===== lançamento apagado (problema apagado em cascata) =====
delete from problemas where id = :'b1';
select is(tests.guardado(:'u'), tests.ao_vivo(:'u'), 'lançamento apagado: guardado = ao vivo');

-- ===== todas as contas =====
select is((select count(*)::int from perfis p where tests.guardado(p.id) <> tests.ao_vivo(p.id)), 0,
          'todas as contas: guardado = ao vivo');

-- ===== perfil_publico não calcula por linha =====
set local track_functions = 'all';
create temp table _massa as
select tests.contribuir(tests.criar_usuario('massa' || g), 'buraco', '2026-11-02 12:00-03') from generate_series(1, 40) g;
create function pg_temp.chamadas() returns bigint language sql as $$
  select coalesce(pg_stat_get_xact_function_calls('app.emblemas_de(uuid)'::regprocedure), 0)
$$;
select pg_temp.chamadas() as antes \gset
select count(*) from app.emblemas_de(:'u') \gset
select is(pg_temp.chamadas(), :'antes'::bigint + 1, 'o contador vê cada chamada de app.emblemas_de');
select pg_temp.chamadas() as antes \gset
select tests.como_anon();
select count(*) as n1 from perfil_publico \gset
select count(*) as n2 from perfil_publico where emblemas @> '[{"codigo": "primeiro_relato"}]' \gset
select tests.como_admin_db();
select is(pg_temp.chamadas(), :'antes'::bigint,
          'anon: count(*) e filtro em perfil_publico não chamam app.emblemas_de');
select ok(:n1 >= 40 and :n2 >= 40, 'as leituras de anon viram as 40 contas da massa');

-- lançamento atualizado sem mudar o que entra no cálculo (só os pontos): nenhum recálculo
select pg_temp.chamadas() as antes \gset
update pontos_lancamentos set pontos = pontos + 1 where usuario_id = :'u';
select is(pg_temp.chamadas(), :'antes'::bigint, 'mudar só os pontos de um lançamento não recalcula');

-- tipos que app.contribuicoes não lê (sorteio) não recalculam: inserir, atualizar e apagar
create function pg_temp.recalculos() returns bigint language sql as $$
  select coalesce(pg_stat_get_xact_function_calls('app.recalcular_emblemas(uuid)'::regprocedure), 0)
$$;
select problema_id as prob from pontos_lancamentos where usuario_id = :'w' limit 1 \gset
select pg_temp.recalculos() as antes \gset
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
values (:'w', :'prob', 1, 'confirmacao_sorteada', 5, '2026-11-21 12:00-03');
select is(pg_temp.recalculos(), :'antes'::bigint, 'inserir lançamento de sorteio não recalcula');
update pontos_lancamentos set criado_em = '2026-11-22 12:00-03' where usuario_id = :'w' and tipo = 'confirmacao_sorteada';
select is(pg_temp.recalculos(), :'antes'::bigint, 'mudar a data de um lançamento de sorteio não recalcula');
delete from pontos_lancamentos where usuario_id = :'w' and tipo = 'confirmacao_sorteada';
select is(pg_temp.recalculos(), :'antes'::bigint, 'apagar lançamento de sorteio não recalcula');
update pontos_lancamentos set criado_em = criado_em + interval '1 day' where usuario_id = :'w' and tipo = 'relato';
select ok(pg_temp.recalculos() > :'antes'::bigint, 'mudar a data de um relato recalcula');

-- trava por pessoa no recálculo (a prova com duas sessões é npm run teste:emblemas-concorrencia)
select ok((select prosrc from pg_proc where oid = 'app.recalcular_emblemas(uuid)'::regprocedure)
          ~ 'pg_advisory_xact_lock\(hashtextextended\(''emblemas_nivel:''',
          'recalcular_emblemas pega a trava da pessoa antes de apagar e inserir');

-- ===== lançamento que muda de um tipo que conta para um que não conta =====
select tests.criar_usuario('niv5') as t \gset
insert into problemas (id, categoria, ponto, status, criado_em, publicado_em, resolvido_em)
select gen_random_uuid(), 'calcada', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(800000 + g)), 4326)::geography,
       'resolvido', '2026-10-01 12:00-03', '2026-10-01 12:00-03', '2026-10-01 12:00-03'
  from generate_series(1, 3) g;
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select :'t', id, 1, 'confirmacao', 5, '2026-10-01 12:00-03' from problemas where ponto in (
  select ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(800000 + g)), 4326)::geography from generate_series(1, 3) g);
select is(tests.guardado(:'t'), 'confirmador:1', '3 confirmações: confirmador guardado');
update pontos_lancamentos set tipo = 'confirmacao_sorteada'
 where id = (select id from pontos_lancamentos where usuario_id = :'t' and tipo = 'confirmacao' limit 1);
select is(tests.guardado(:'t'), '', 'confirmacao virou confirmacao_sorteada: recalcula e o confirmador cai');
select is(tests.guardado(:'t'), tests.ao_vivo(:'t'), 'confirmacao virou confirmacao_sorteada: guardado = ao vivo');

-- ===== recálculo no commit (o modo normal; _helpers.psql liga o imediato para os outros testes) =====
select ok((select tgdeferrable and tginitdeferred from pg_trigger
            where tgrelid = 'app.emblemas_pendentes'::regclass and tgname = 'emblemas_drenar'),
          'emblemas_drenar é adiável e começa adiado (roda no commit)');
select ok((select relrowsecurity from pg_class where oid = 'app.emblemas_pendentes'::regclass)
          and not has_table_privilege('authenticated', 'app.emblemas_pendentes', 'select')
          and not has_table_privilege('authenticated', 'app.emblemas_pendentes', 'insert')
          and not has_function_privilege('authenticated', 'app.marcar_emblemas(uuid[])', 'execute'),
          'app.emblemas_pendentes: RLS ligada e sem grant');
set constraints app.emblemas_drenar deferred;
select tests.criar_usuario('niv6') as d \gset
select tests.contribuir(:'d', 'buraco', '2026-11-02 12:00-03');
select is(tests.guardado(:'d'), '', 'adiado: antes do commit nada foi recalculado');
select is((select count(*)::int from app.emblemas_pendentes where usuario_id = :'d'), 1,
          'adiado: a pessoa está na fila da transação uma vez só');
set constraints app.emblemas_drenar immediate;
select ok(tests.guardado(:'d') <> '' and tests.guardado(:'d') = tests.ao_vivo(:'d'),
          'na hora do commit: recalculado e guardado = ao vivo');
select is((select count(*)::int from app.emblemas_pendentes), 0, 'depois do recálculo a fila fica vazia');

select * from finish();
rollback;
