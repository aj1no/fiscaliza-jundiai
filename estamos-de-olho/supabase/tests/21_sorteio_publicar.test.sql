begin;
\ir _helpers.psql
select plan(58);

update config set valor = 1 where chave = 'validacao_sorteio';
update config set valor = 3 where chave = 'relatos_para_publicar';
update config set valor = 100 where chave = 'sorteio_chance_pct';
select tests.em('2026-12-16 12:00-03');

-- Pendente com um relator antigo (longe das contas perguntadas).
create function pg_temp.pendente(p_cat public.categoria, p_norte_m float8) returns uuid
language plpgsql as $$
begin
  return tests.relatar_em(
    tests.criar_usuario('rel_' || substr(gen_random_uuid()::text, 1, 8), true, '2026-01-01 12:00-03'),
    p_cat, p_norte_m);
end $$;

-- Conta que será perguntada (15 dias, sem peso dobrado).
create function pg_temp.conta() returns uuid language sql as $$
  select tests.criar_usuario('per_' || substr(gen_random_uuid()::text, 1, 8), true, '2026-12-01 12:00-03')
$$;

-- Sorteia como p_u, de p_norte_m, e devolve o id da pergunta.
create function pg_temp.sortear(p_u uuid, p_norte_m float8) returns uuid language plpgsql as $$
declare v jsonb;
begin
  perform tests.como(p_u);
  v := public.sortear_pergunta(tests.lat(p_norte_m), tests.lng());
  perform tests.como_admin_db();
  return (v->>'id')::uuid;
end $$;

create function pg_temp.responder(p_u uuid, p_id uuid, p_resposta text, p_norte_m float8)
returns text language plpgsql as $$
declare v jsonb;
begin
  perform tests.como(p_u);
  v := public.responder_pergunta(p_id, p_resposta, tests.lat(p_norte_m), tests.lng());
  perform tests.como_admin_db();
  return v->>'status';
end $$;

-- Conta nova sorteada no ponto e já respondendo; devolve o status do problema.
create function pg_temp.sorteia_e_responde(p_norte_m float8, p_resposta text) returns text
language plpgsql as $$
declare u uuid := pg_temp.conta();
begin
  return pg_temp.responder(u, pg_temp.sortear(u, p_norte_m), p_resposta, p_norte_m);
end $$;

create function pg_temp.status(p uuid) returns text language sql as $$
  select status::text from problemas where id = p
$$;

-- ---------------------------------------------------------------------------------------------
-- 3 relatos não publicam mais
select tests.relatar_em(tests.criar_usuario('r3a', true, '2026-01-01 12:00-03'), 'buraco', 70000) as p3 \gset
select tests.relatar_em(tests.criar_usuario('r3b', true, '2026-02-01 12:00-03'), 'buraco', 70000) is not null as ok \gset
select tests.relatar_em(tests.criar_usuario('r3c', true, '2026-03-01 12:00-03'), 'buraco', 70000) is not null as ok \gset
select is(pg_temp.status(:'p3'), 'pendente', '3 relatos não publicam mais');

-- com chave 0, 3 relatos publicam (regra antiga)
update config set valor = 0 where chave = 'validacao_sorteio';
select tests.relatar_em(tests.criar_usuario('r0a', true, '2026-01-01 12:00-03'), 'buraco', 71000) as p0 \gset
select tests.relatar_em(tests.criar_usuario('r0b', true, '2026-02-01 12:00-03'), 'buraco', 71000) is not null as ok \gset
select tests.relatar_em(tests.criar_usuario('r0c', true, '2026-03-01 12:00-03'), 'buraco', 71000) is not null as ok \gset
select is(pg_temp.status(:'p0'), 'aberto', 'com chave 0, 3 relatos publicam (regra antiga)');
select tests.criar_usuario('leitor0') as leitor0 \gset
select tests.como(:'leitor0');
select is(detalhe_problema(:'p0')->'sorteadas_sim', 'null'::jsonb, 'chave 0: sorteadas_sim null');
select is(detalhe_problema(:'p0')->'limiar_sorteado', 'null'::jsonb, 'chave 0: limiar_sorteado null');
select tests.como_admin_db();
update config set valor = 1 where chave = 'validacao_sorteio';

-- 1 sim não publica; detalhe_problema traz sorteadas_sim e limiar_sorteado
select pg_temp.pendente('buraco', 72000) as p1 \gset
select is(pg_temp.sorteia_e_responde(72000, 'sim'), 'pendente', '1 sim não publica');
select tests.como(:'leitor0');
select is((detalhe_problema(:'p1')->>'sorteadas_sim')::int, 1, 'detalhe_problema traz sorteadas_sim');
select is((detalhe_problema(:'p1')->>'limiar_sorteado')::int, 2, 'detalhe_problema traz limiar_sorteado');
select tests.como_admin_db();

-- 2 sim sorteados publicam e dão +5 a cada um
select pg_temp.pendente('buraco', 73000) as p2 \gset
select pg_temp.conta() as a1 \gset
select pg_temp.conta() as a2 \gset
select pg_temp.sortear(:'a1', 73000) as q1 \gset
select pg_temp.sortear(:'a2', 73000) as q2 \gset
select is(pg_temp.responder(:'a1', :'q1', 'sim', 73000), 'pendente', '2 sim: o primeiro não publica');
select is(pg_temp.responder(:'a2', :'q2', 'sim', 73000), 'aberto', '2 sim sorteados publicam');
select is((select count(*)::int from pontos_lancamentos
            where problema_id = :'p2' and tipo = 'confirmacao_sorteada' and pontos = 5
              and usuario_id in (:'a1', :'a2')), 2, '2 sim publicam e dão +5 a cada um');
select is((select count(*)::int from eventos where problema_id = :'p2' and tipo = 'publicado'), 1,
          'publicação por sorteio registra o evento publicado');
select is((select resposta from sorteios where id = :'q1'), 'sim', 'grava a resposta');
select isnt((select respondida_em from sorteios where id = :'q1'), null, 'grava respondida_em');

-- responder duas vezes: ja_respondida
select tests.como(:'a1');
select throws_ok(format('select responder_pergunta(%L, %L, %s, %s)', :'q1', 'sim', tests.lat(73000), tests.lng()),
                 'P0001', 'ja_respondida', 'responder duas vezes: ja_respondida');
select tests.como_admin_db();

-- pergunta sorteada, o problema publica por outras respostas, a resposta atrasada é recusada
select pg_temp.pendente('buraco', 74000) as p4 \gset
select pg_temp.conta() as b1 \gset
select pg_temp.conta() as b2 \gset
select pg_temp.conta() as b3 \gset
select pg_temp.sortear(:'b1', 74000) as qb1 \gset
select pg_temp.sortear(:'b2', 74000) as qb2 \gset
select pg_temp.sortear(:'b3', 74000) as qb3 \gset
select pg_temp.responder(:'b1', :'qb1', 'sim', 74000) is not null as ok \gset
select is(pg_temp.responder(:'b2', :'qb2', 'sim', 74000), 'aberto', 'atrasada: publicado pelas outras');
select tests.como(:'b3');
select throws_ok(format('select responder_pergunta(%L, %L, %s, %s)', :'qb3', 'nao', tests.lat(74000), tests.lng()),
                 'P0001', 'status_invalido', 'problema já publicado: resposta atrasada é status_invalido');
select tests.como_admin_db();
select is((select resposta from sorteios where id = :'qb3'), null, 'resposta atrasada não é gravada');

-- 2 sim e 1 não publicam
select pg_temp.pendente('buraco', 75000) as p5 \gset
select pg_temp.sorteia_e_responde(75000, 'nao') is not null as ok \gset
select pg_temp.sorteia_e_responde(75000, 'sim') is not null as ok \gset
select is(pg_temp.sorteia_e_responde(75000, 'sim'), 'aberto', '2 sim e 1 não publicam');

-- 2 sim e 2 não: em análise publicacao
select pg_temp.pendente('buraco', 76000) as p6 \gset
select pg_temp.conta() as e1 \gset
select pg_temp.conta() as e4 \gset
select pg_temp.responder(:'e1', pg_temp.sortear(:'e1', 76000), 'sim', 76000) is not null as ok \gset
select pg_temp.sorteia_e_responde(76000, 'nao') is not null as ok \gset
select is(pg_temp.sorteia_e_responde(76000, 'nao'), 'pendente', '1 sim e 2 não: não descarta');
select is(pg_temp.responder(:'e4', pg_temp.sortear(:'e4', 76000), 'sim', 76000), 'pendente', '2 sim e 2 não: segue pendente');
select is((select em_analise from problemas where id = :'p6'), true, '2 sim e 2 não: em análise');
select is((select analise_motivo from problemas where id = :'p6'), 'publicacao', '2 sim e 2 não: motivo publicacao');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p6' and tipo = 'confirmacao_sorteada'),
          0, 'empate não dá pontos');

-- admin aprova empate e publica
select tests.criar_usuario('adm21', true, '2026-01-01 12:00-03') as adm \gset
update perfis set admin = true where id = :'adm';
select tests.como(:'adm');
select is(admin_decidir_analise(:'p6', true)::text, 'aberto', 'admin aprova empate e publica');
select tests.como_admin_db();
select is((select count(*)::int from pontos_lancamentos
            where problema_id = :'p6' and tipo = 'confirmacao_sorteada' and usuario_id in (:'e1', :'e4')),
          2, 'admin aprova: os sim sorteados ganham +5');

-- admin aprova publicacao com só 1 sim: não publica (chave 1)
select pg_temp.pendente('buraco', 77000) as p7 \gset
select pg_temp.sorteia_e_responde(77000, 'sim') is not null as ok \gset
update problemas set em_analise = true, analise_motivo = 'publicacao' where id = :'p7';
select tests.como(:'adm');
select is(admin_decidir_analise(:'p7', true)::text, 'pendente', 'admin aprova com 1 sim: segue pendente');
select tests.como_admin_db();

-- 2 não e 0 sim: expirado com evento
select pg_temp.pendente('buraco', 78000) as p8 \gset
select pg_temp.conta() as n1 \gset
select pg_temp.responder(:'n1', pg_temp.sortear(:'n1', 78000), 'nao', 78000) is not null as ok \gset
select is(pg_temp.sorteia_e_responde(78000, 'nao'), 'expirado', '2 não e 0 sim: expirado');
select is((select count(*)::int from eventos where problema_id = :'p8' and tipo = 'expirado'), 1,
          '2 não e 0 sim: evento expirado');
select is((select count(*)::int from pontos_lancamentos
            where problema_id = :'p8' and tipo = 'confirmacao_sorteada' and pontos = 5), 2,
          'descarte: os não sorteados ganham +5');

-- nao_sei não conta
select pg_temp.pendente('buraco', 79000) as p9 \gset
select pg_temp.sorteia_e_responde(79000, 'sim') is not null as ok \gset
select pg_temp.sorteia_e_responde(79000, 'nao_sei') is not null as ok \gset
select is(pg_temp.sorteia_e_responde(79000, 'nao_sei'), 'pendente', 'nao_sei não conta para publicar');
select is(app.sorteadas(:'p9', 1, 'sim'), 1, 'sorteadas: 1 sim');
select is(app.sorteadas(:'p9', 1, 'nao_sei'), 2, 'sorteadas: 2 nao_sei');
select pg_temp.pendente('buraco', 79500) as p9b \gset
select pg_temp.sorteia_e_responde(79500, 'nao_sei') is not null as ok \gset
select is(pg_temp.sorteia_e_responde(79500, 'nao_sei'), 'pendente', 'nao_sei não conta para descartar');

-- erros
select pg_temp.pendente('buraco', 80000) as p10 \gset
select pg_temp.conta() as c1 \gset
select pg_temp.sortear(:'c1', 80000) as qc1 \gset

select tests.como_anon();
select throws_ok(format('select responder_pergunta(%L, %L, %s, %s)', :'qc1', 'sim', tests.lat(80000), tests.lng()),
                 'P0001', 'nao_autenticado', 'anônimo: nao_autenticado');
select tests.como_admin_db();

select pg_temp.conta() as c2 \gset
select tests.como(:'c2');
select throws_ok(format('select responder_pergunta(%L, %L, %s, %s)', :'qc1', 'sim', tests.lat(80000), tests.lng()),
                 'P0001', 'nao_encontrado', 'pergunta de outra conta: nao_encontrado');
select tests.como_admin_db();

-- par não sorteado (sorteada = false) não é pergunta
update config set valor = 0 where chave = 'sorteio_chance_pct';
select pg_temp.conta() as c3 \gset
select is(pg_temp.sortear(:'c3', 80000), null, 'chance 0: par não sorteado');
update config set valor = 100 where chave = 'sorteio_chance_pct';
select id as qc3 from sorteios where usuario_id = :'c3' \gset
select tests.como(:'c3');
select throws_ok(format('select responder_pergunta(%L, %L, %s, %s)', :'qc3', 'sim', tests.lat(80000), tests.lng()),
                 'P0001', 'nao_encontrado', 'par não sorteado: nao_encontrado');
select tests.como_admin_db();

select tests.como(:'c1');
select throws_ok(format('select responder_pergunta(%L, %L, %s, %s)', :'qc1', 'talvez', tests.lat(80000), tests.lng()),
                 'P0001', 'resposta_invalida', 'resposta fora da lista: resposta_invalida');
select throws_ok(format('select responder_pergunta(%L, %L, %s, %s)', :'qc1', 'sim', tests.lat(80400), tests.lng()),
                 'P0001', 'fora_do_raio', 'resposta a 400 m: fora_do_raio');
select tests.como_admin_db();
select is((select resposta from sorteios where id = :'qc1'), null, 'fora do raio: não grava a resposta');

-- resposta depois de 10 min: pergunta_expirada
select tests.em('2026-12-16 12:11-03');
select tests.como(:'c1');
select throws_ok(format('select responder_pergunta(%L, %L, %s, %s)', :'qc1', 'sim', tests.lat(80000), tests.lng()),
                 'P0001', 'pergunta_expirada', 'resposta depois de 10 min: pergunta_expirada');
select tests.como_admin_db();
select tests.em('2026-12-16 12:00-03');

-- ===== recálculo (observação, ban) com o sorteio =====
-- Pendente com 2 relatores antigos de épocas diferentes; devolve o id.
create function pg_temp.pendente2(p_norte_m float8, out p uuid, out r2 uuid) language plpgsql as $$
begin
  p := pg_temp.pendente('buraco', p_norte_m);
  r2 := tests.criar_usuario('rel2_' || substr(gen_random_uuid()::text, 1, 8), true, '2026-02-01 12:00-03');
  perform tests.relatar_em(r2, 'buraco', p_norte_m);
end $$;

-- publicado pelo sorteio continua publicado quando um relator entra em observação
select p as pr1, r2 as pr1_r2 from pg_temp.pendente2(81000) \gset
select pg_temp.conta() as s1 \gset
select pg_temp.conta() as s2 \gset
select pg_temp.responder(:'s1', pg_temp.sortear(:'s1', 81000), 'sim', 81000) is not null as ok \gset
select is(pg_temp.responder(:'s2', pg_temp.sortear(:'s2', 81000), 'sim', 81000), 'aberto',
          'recálculo: publicado por 2 relatores e 2 sim');
select app.colocar_em_observacao(:'pr1_r2', 'rajada', '{}') is not null as ok \gset
select is(pg_temp.status(:'pr1'), 'aberto', 'relator em observação: publicado pelo sorteio continua aberto');
select is((select count(*)::int from eventos where problema_id = :'pr1' and tipo = 'publicado'), 1,
          'relator em observação: evento publicado continua');

-- um dos 2 sim em observação: volta a pendente, sem evento e sem os +5
select app.colocar_em_observacao(:'s1', 'rajada', '{}') is not null as ok \gset
select is(pg_temp.status(:'pr1'), 'pendente', 'um dos 2 sim em observação: volta a pendente');
select is((select count(*)::int from eventos where problema_id = :'pr1' and tipo = 'publicado'), 0,
          'um dos 2 sim em observação: evento publicado sai');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'pr1' and tipo = 'confirmacao_sorteada'),
          0, 'um dos 2 sim em observação: os +5 saem');

-- empate em análise sobrevive ao recálculo
select p as pr2, r2 as pr2_r2 from pg_temp.pendente2(82000) \gset
select pg_temp.sorteia_e_responde(82000, 'sim') is not null as ok \gset
select pg_temp.sorteia_e_responde(82000, 'nao') is not null as ok \gset
select pg_temp.sorteia_e_responde(82000, 'nao') is not null as ok \gset
select pg_temp.sorteia_e_responde(82000, 'sim') is not null as ok \gset
select is((select em_analise from problemas where id = :'pr2'), true, 'empate: em análise');
select app.colocar_em_observacao(:'pr2_r2', 'rajada', '{}') is not null as ok \gset
select is((select em_analise from problemas where id = :'pr2'), true, 'empate em análise sobrevive ao recálculo');

-- admin aprova empate sem relator válido: não publica
select tests.criar_usuario('rel_m1', true, '2026-01-01 12:00-03') as rm1 \gset
select tests.relatar_em(:'rm1', 'buraco', 83000) as pr3 \gset
select pg_temp.sorteia_e_responde(83000, 'sim') is not null as ok \gset
select pg_temp.sorteia_e_responde(83000, 'nao') is not null as ok \gset
select pg_temp.sorteia_e_responde(83000, 'nao') is not null as ok \gset
select pg_temp.sorteia_e_responde(83000, 'sim') is not null as ok \gset
update perfis set banido = true where id = :'rm1';
select tests.como(:'adm');
select is(admin_decidir_analise(:'pr3', true)::text, 'pendente', 'admin aprova sem relator válido: não publica');
select tests.como_admin_db();

-- empate aprovado pelo admin: um não em observação não despublica (o admin desempatou)
select pg_temp.conta() as d1 \gset
select pg_temp.conta() as d2 \gset
select pg_temp.conta() as d3 \gset
select pg_temp.conta() as d4 \gset
select pg_temp.pendente('buraco', 84000) as pr4 \gset
select pg_temp.responder(:'d1', pg_temp.sortear(:'d1', 84000), 'sim', 84000) is not null as ok \gset
select pg_temp.responder(:'d2', pg_temp.sortear(:'d2', 84000), 'nao', 84000) is not null as ok \gset
select pg_temp.responder(:'d3', pg_temp.sortear(:'d3', 84000), 'nao', 84000) is not null as ok \gset
select pg_temp.responder(:'d4', pg_temp.sortear(:'d4', 84000), 'sim', 84000) is not null as ok \gset
select tests.como(:'adm');
select is(admin_decidir_analise(:'pr4', true)::text, 'aberto', 'admin desempata e publica');
select tests.como_admin_db();
select app.colocar_em_observacao(:'d2', 'rajada', '{}') is not null as ok \gset
select is(pg_temp.status(:'pr4'), 'aberto', 'desempate do admin: um não em observação não despublica');

-- liberar uma conta com o sorteio ligado não publica por 3 relatos
select tests.criar_usuario('r5c', true, '2026-04-01 12:00-03') as r5c \gset
select tests.relatar_em(tests.criar_usuario('r5a', true, '2026-01-01 12:00-03'), 'buraco', 85000) as pr5 \gset
select tests.relatar_em(tests.criar_usuario('r5b', true, '2026-02-01 12:00-03'), 'buraco', 85000) is not null as ok \gset
select tests.relatar_em(:'r5c', 'buraco', 85000) is not null as ok \gset
select app.colocar_em_observacao(:'r5c', 'rajada', '{}') is not null as ok \gset
select tests.como(:'adm');
select is(admin_liberar(:'r5c'), 0, 'liberar com o sorteio: nenhum problema muda');
select tests.como_admin_db();
select is(pg_temp.status(:'pr5'), 'pendente', 'liberar com o sorteio: 3 relatos não publicam');

-- baixar o limiar de relatos com o sorteio ligado não publica
select tests.como(:'adm');
select is(admin_definir_limiar('relatos_para_publicar', 2), 0, 'limiar com o sorteio: nenhum problema muda');
select tests.como_admin_db();
select is(pg_temp.status(:'pr5'), 'pendente', 'limiar com o sorteio: pendente com 3 relatos segue pendente');
update config set valor = 3 where chave = 'relatos_para_publicar';

-- nenhuma coluna de sorteios guarda posição
select hasnt_column('public', 'sorteios', 'lat', 'sorteios não tem lat');
select hasnt_column('public', 'sorteios', 'lng', 'sorteios não tem lng');

select * from finish();
rollback;
