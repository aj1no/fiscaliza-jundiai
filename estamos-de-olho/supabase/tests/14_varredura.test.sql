begin;
\ir _helpers.psql
select plan(23);

-- rajada e confirmação em massa não podem interferir: aqui só interessa a varredura
update config set valor = 1000 where chave in ('obs_rajada_acoes', 'obs_confirmacoes_dia');

-- relata como u em um problema a p_norte m ao norte, no instante p_ts
create function pg_temp.rel(p_u uuid, p_norte float8, p_ts timestamptz) returns uuid language plpgsql as $$
begin
  perform tests.em(p_ts);
  return tests.relatar_em(p_u, 'buraco', p_norte);
end $$;

-- problema aberto criado por três contas antigas e espaçadas (não formam grupo nem sequência)
create function pg_temp.mk(n int) returns uuid language plpgsql as $$
declare v uuid;
begin
  for i in 1..3 loop
    v := pg_temp.rel(
      tests.criar_usuario('mk' || n || '_' || i, true, '2026-10-01 10:00+00'::timestamptz + ((n * 3 + i) || ' days')::interval),
      n * 3000, '2026-12-01 10:00+00'::timestamptz + ((n * 3 + i) || ' hours')::interval);
  end loop;
  return v;
end $$;

select tests.em('2026-12-01 09:00+00');
select pg_temp.mk(20) as m1 \gset
select pg_temp.mk(21) as m2 \gset
select pg_temp.mk(22) as m3 \gset
select pg_temp.mk(23) as m4 \gset
select pg_temp.mk(24) as m5 \gset
select pg_temp.mk(25) as m6 \gset
select is((select count(*)::int from problemas where status = 'aberto'), 6, 'cenário: 6 problemas abertos');

-- confirmações pendentes (contestar exige) em m4..m6, de contas antigas e espaçadas
select tests.criar_usuario('ca1', true, '2026-10-02 10:00+00') as ca1 \gset
select tests.criar_usuario('ca2', true, '2026-10-12 10:00+00') as ca2 \gset
select tests.criar_usuario('ca3', true, '2026-10-22 10:00+00') as ca3 \gset
select tests.criar_usuario('cb1', true, '2026-10-03 10:00+00') as cb1 \gset
select tests.criar_usuario('cb2', true, '2026-10-13 10:00+00') as cb2 \gset
select tests.criar_usuario('cb3', true, '2026-10-23 10:00+00') as cb3 \gset
select tests.em('2026-12-05 10:00+00'); select tests.confirmar_em(:'ca1', :'m4');
select tests.em('2026-12-06 10:00+00'); select tests.confirmar_em(:'ca2', :'m5');
select tests.em('2026-12-07 10:00+00'); select tests.confirmar_em(:'ca3', :'m6');

-- contas
select tests.criar_usuario('a', true, '2026-11-01 10:00+00') as a \gset
select tests.criar_usuario('b', true, '2026-11-02 10:00+00') as b \gset
select tests.criar_usuario('c', true, '2026-11-03 10:00+00') as c \gset
select tests.criar_usuario('d', true, '2026-11-04 10:00+00') as d \gset
select tests.criar_usuario('e', true, '2026-11-05 10:00+00') as e \gset
select tests.criar_usuario('f', true, '2026-11-06 10:00+00') as f \gset
select tests.criar_usuario('g', true, '2026-11-07 10:00+00') as g \gset
select tests.criar_usuario('h', true, '2026-11-08 10:00+00') as h \gset
select tests.criar_usuario('i', true, '2026-11-09 10:00+00') as i \gset
select tests.criar_usuario('j', true, '2026-11-10 10:00+00') as j \gset
select tests.criar_usuario('k', true, '2026-11-11 10:00+00') as k \gset
select tests.criar_usuario('l', true, '2026-11-12 10:00+00') as l \gset
select tests.criar_usuario('m', true, '2026-09-01 10:00+00') as m \gset
select tests.criar_usuario('n', true, '2026-09-02 10:00+00') as n \gset
select tests.criar_usuario('s1', true, '2026-11-15 10:00+00') as s1 \gset
select tests.criar_usuario('s2', true, '2026-11-15 10:04+00') as s2 \gset
select tests.criar_usuario('s3', true, '2026-11-15 10:08+00') as s3 \gset
select tests.criar_usuario('t1', true, '2026-11-16 10:00+00') as t1 \gset
select tests.criar_usuario('t2', true, '2026-11-16 10:06+00') as t2 \gset
select tests.criar_usuario('t3', true, '2026-11-16 10:12+00') as t3 \gset

-- A e B: 3 problemas, 5 min de diferença
select pg_temp.rel(:'a', 30000, '2026-12-10 10:00+00'); select pg_temp.rel(:'b', 30000, '2026-12-10 10:05+00');
select pg_temp.rel(:'a', 33000, '2026-12-10 11:00+00'); select pg_temp.rel(:'b', 33000, '2026-12-10 11:05+00');
select pg_temp.rel(:'a', 36000, '2026-12-10 12:00+00'); select pg_temp.rel(:'b', 36000, '2026-12-10 12:05+00');
-- C e D: só 2 problemas
select pg_temp.rel(:'c', 39000, '2026-12-10 10:00+00'); select pg_temp.rel(:'d', 39000, '2026-12-10 10:05+00');
select pg_temp.rel(:'c', 42000, '2026-12-10 11:00+00'); select pg_temp.rel(:'d', 42000, '2026-12-10 11:05+00');
-- E e F: 3 problemas, mas 11 min em um deles
select pg_temp.rel(:'e', 45000, '2026-12-10 10:00+00'); select pg_temp.rel(:'f', 45000, '2026-12-10 10:05+00');
select pg_temp.rel(:'e', 48000, '2026-12-10 11:00+00'); select pg_temp.rel(:'f', 48000, '2026-12-10 11:05+00');
select pg_temp.rel(:'e', 51000, '2026-12-10 12:00+00'); select pg_temp.rel(:'f', 51000, '2026-12-10 12:11+00');
-- G e H: vistos em 3 problemas abertos e contestações em 3 abertos, tudo em 5 min
select tests.em('2026-12-10 13:00+00');
select tests.como(:'g'); select eu_tambem_vi(:'m1'); select eu_tambem_vi(:'m2'); select eu_tambem_vi(:'m3'); select tests.como_admin_db();
select tests.em('2026-12-10 13:05+00');
select tests.como(:'h'); select eu_tambem_vi(:'m1'); select eu_tambem_vi(:'m2'); select eu_tambem_vi(:'m3'); select tests.como_admin_db();
select tests.contestar_em(:'g', :'m4'); select tests.contestar_em(:'g', :'m5'); select tests.contestar_em(:'g', :'m6');
-- novas confirmações para o H poder contestar
select tests.em('2026-12-10 13:06+00');
select tests.confirmar_em(:'cb1', :'m4'); select tests.confirmar_em(:'cb2', :'m5'); select tests.confirmar_em(:'cb3', :'m6');
select tests.em('2026-12-10 13:07+00');
select tests.contestar_em(:'h', :'m4'); select tests.contestar_em(:'h', :'m5'); select tests.contestar_em(:'h', :'m6');
-- I (banida) e J: 3 problemas juntos
select pg_temp.rel(:'i', 54000, '2026-12-10 10:00+00'); select pg_temp.rel(:'j', 54000, '2026-12-10 10:05+00');
select pg_temp.rel(:'i', 57000, '2026-12-10 11:00+00'); select pg_temp.rel(:'j', 57000, '2026-12-10 11:05+00');
select pg_temp.rel(:'i', 60000, '2026-12-10 12:00+00'); select pg_temp.rel(:'j', 60000, '2026-12-10 12:05+00');
update perfis set banido = true where id = :'i';
-- K e L: juntos em 3 problemas, mas a liberação é posterior
select pg_temp.rel(:'k', 63000, '2026-12-09 10:00+00'); select pg_temp.rel(:'l', 63000, '2026-12-09 10:05+00');
select pg_temp.rel(:'k', 66000, '2026-12-09 11:00+00'); select pg_temp.rel(:'l', 66000, '2026-12-09 11:05+00');
select pg_temp.rel(:'k', 69000, '2026-12-09 12:00+00'); select pg_temp.rel(:'l', 69000, '2026-12-09 12:05+00');
update perfis set liberada_em = '2026-12-09 18:00+00' where id in (:'k', :'l');
-- M e N: juntos em 3 problemas, mas há mais de 30 dias
select pg_temp.rel(:'m', 72000, '2026-10-01 10:00+00'); select pg_temp.rel(:'n', 72000, '2026-10-01 10:05+00');
select pg_temp.rel(:'m', 75000, '2026-10-01 11:00+00'); select pg_temp.rel(:'n', 75000, '2026-10-01 11:05+00');
select pg_temp.rel(:'m', 78000, '2026-10-01 12:00+00'); select pg_temp.rel(:'n', 78000, '2026-10-01 12:05+00');
-- S1..S3: criadas em 8 min, mesmo problema em 6 h
select pg_temp.rel(:'s1', 81000, '2026-12-10 08:00+00');
select pg_temp.rel(:'s2', 81000, '2026-12-10 11:00+00');
select pg_temp.rel(:'s3', 81000, '2026-12-10 14:00+00');
-- T1..T3: criadas em 12 min, mesmo problema em 6 h
select pg_temp.rel(:'t1', 84000, '2026-12-10 08:00+00');
select pg_temp.rel(:'t2', 84000, '2026-12-10 11:00+00');
select pg_temp.rel(:'t3', 84000, '2026-12-10 14:00+00');

select tests.em('2026-12-11 12:00+00');
select is(app.varrer_suspeitas(), 5, 'primeira varredura põe 5 contas em observação');

select is((select count(*)::int from perfis where id in (:'a', :'b') and em_observacao), 2, 'grupinho: A e B em observação');
select is((select count(*)::int from sinais_suspeita where usuario_id in (:'a', :'b') and regra = 'grupinho'), 2,
          'grupinho: um sinal para cada');
select is((select detalhe->>'com' from sinais_suspeita where usuario_id = :'a' and regra = 'grupinho'), :'b',
          'grupinho: detalhe aponta a outra conta');
select is((select jsonb_array_length(detalhe->'problemas') from sinais_suspeita where usuario_id = :'b' and regra = 'grupinho'), 3,
          'grupinho: três problemas no detalhe');
select is((select count(*)::int from perfis where id in (:'c', :'d') and em_observacao), 0, 'dois problemas juntos: nada');
select is((select count(*)::int from perfis where id in (:'e', :'f') and em_observacao), 0, 'um dos três com 11 min: nada');
select is((select count(*)::int from perfis where id in (:'g', :'h') and em_observacao), 0, 'vistos e contestações não formam grupinho');
select is((select count(*)::int from sinais_suspeita where usuario_id in (:'g', :'h')), 0, 'vistos e contestações: sem sinal');
select is((select count(*)::int from sinais_suspeita where usuario_id in (:'i', :'j')), 0, 'banida não forma par');
select is((select em_observacao from perfis where id = :'j'), false, 'parceira de banida segue fora');
select is((select count(*)::int from sinais_suspeita where usuario_id in (:'k', :'l')), 0, 'contribuições antes da liberação não contam');
select is((select count(*)::int from sinais_suspeita where usuario_id in (:'m', :'n')), 0, 'fora da janela de dias não conta');

select is((select count(*)::int from perfis where id in (:'s1', :'s2', :'s3') and em_observacao), 3,
          'sequência: 3 contas criadas em 8 min entram');
select is((select count(*)::int from sinais_suspeita where usuario_id in (:'s1', :'s2', :'s3') and regra = 'contas_em_sequencia'), 3,
          'sequência: um sinal para cada');
select is((select jsonb_array_length(detalhe->'contas') from sinais_suspeita where usuario_id = :'s2' and regra = 'contas_em_sequencia'), 3,
          'sequência: três contas no detalhe');
select is((select detalhe->>'problema' from sinais_suspeita where usuario_id = :'s1' and regra = 'contas_em_sequencia'),
          (select problema_id::text from relatos where usuario_id = :'s1'), 'sequência: detalhe aponta o problema');
select is((select count(*)::int from perfis where id in (:'t1', :'t2', :'t3') and em_observacao), 0, 'criadas em 12 min: nada');

select count(*)::int as sinais_antes from sinais_suspeita \gset
select is(app.varrer_suspeitas(), 0, 'segunda varredura não põe ninguém');
select is((select count(*)::int from sinais_suspeita), :sinais_antes, 'segunda varredura não cria sinais');

select is((select count(*)::int from cron.job where jobname = 'varrer-suspeitas'), 1, 'cron: um único job');
select ok((select command like '%processar_recalculos_pendentes%varrer_suspeitas%' from cron.job where jobname = 'varrer-suspeitas'),
          'cron: recálculos pendentes antes da varredura');

select * from finish();
rollback;
