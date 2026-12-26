begin;
\ir _helpers.psql
select plan(31);

update config set valor = 3 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');

-- Cenário: 8 problemas abertos em lugares distantes, criados dois dias antes dos testes.
select tests.em('2026-12-09 15:00+00');
create function pg_temp.mk(n int) returns uuid language plpgsql as $$
declare v uuid;
begin
  for i in 1..3 loop
    v := tests.relatar_em(tests.criar_usuario('mk' || n || '_' || i), 'buraco', n * 1000);
  end loop;
  return v;
end $$;
create function pg_temp.visto(p_u uuid, p_p uuid) returns int language plpgsql as $$
declare v int;
begin
  perform tests.como(p_u);
  v := public.eu_tambem_vi(p_p);
  perform tests.como_admin_db();
  return v;
end $$;

select pg_temp.mk(1) as p1 \gset
select pg_temp.mk(2) as p2 \gset
select pg_temp.mk(3) as p3 \gset
select pg_temp.mk(4) as p4 \gset
select pg_temp.mk(5) as p5 \gset
select pg_temp.mk(6) as p6 \gset
select pg_temp.mk(7) as p7 \gset
select is((select count(*)::int from problemas where status = 'aberto'), 7, 'cenário: 7 problemas abertos');

select tests.criar_usuario('u1') as u1 \gset
select tests.criar_usuario('u2') as u2 \gset
select tests.criar_usuario('u3') as u3 \gset
select tests.criar_usuario('u4') as u4 \gset
select tests.criar_usuario('u4b') as u4b \gset
select tests.criar_usuario('u5') as u5 \gset
select tests.criar_usuario('u6') as u6 \gset
select tests.criar_usuario('u7') as u7 \gset
select tests.criar_usuario('x1') as x1 \gset
select tests.criar_usuario('x2') as x2 \gset
select tests.criar_usuario('u8') as u8 \gset
select tests.criar_usuario('u9') as u9 \gset
select tests.criar_usuario('y1') as y1 \gset
select tests.criar_usuario('y2') as y2 \gset
select tests.criar_usuario('y3') as y3 \gset
select tests.criar_usuario('y4') as y4 \gset
select tests.criar_usuario('y5') as y5 \gset
select tests.criar_usuario('y6') as y6 \gset

-- pendentes com 2 relatores (3º relato publica): A, B e C
select tests.relatar_em(:'y1', 'buraco', -10500) as pa \gset
select tests.relatar_em(:'y2', 'buraco', -10500);
select tests.relatar_em(:'y3', 'buraco', -9500) as pb \gset
select tests.relatar_em(:'y4', 'buraco', -9500);
select tests.relatar_em(:'y5', 'buraco', -8500) as pc \gset
select tests.relatar_em(:'y6', 'buraco', -8500);

-- ===== rajada: 4 ações em 3 min não entram; a 5ª em 2 min 59 s entra =====
select tests.em('2026-12-11 15:00:00+00');
select pg_temp.visto(:'u1', :'p1');
select tests.em('2026-12-11 15:00:30+00');
select pg_temp.visto(:'u1', :'p2');
select tests.em('2026-12-11 15:01:00+00');
select pg_temp.visto(:'u1', :'p3');
select tests.em('2026-12-11 15:02:00+00');
select pg_temp.visto(:'u1', :'p4');
select is((select em_observacao from perfis where id = :'u1'), false, 'rajada: 4 ações não entram');
select tests.em('2026-12-11 15:02:59+00');
select is(pg_temp.visto(:'u1', :'p5'), 1, 'rajada: a 5ª ação é aceita (o contador da própria conta em observação soma o visto dela)');
select is((select em_observacao from perfis where id = :'u1'), true, 'rajada: 5 ações em 2 min 59 s entram');
select is((select regra from sinais_suspeita where usuario_id = :'u1'), 'rajada', 'rajada: regra gravada');
select is((select detalhe from sinais_suspeita where usuario_id = :'u1'), '{"acoes": 5, "minutos": 3}'::jsonb,
          'rajada: detalhe com acoes e minutos');
select is((select count(*)::int from vistos where usuario_id = :'u1'), 5, 'rajada: os 5 vistos ficaram gravados');

-- ===== 5 ações espalhadas em 4 min não entram =====
select tests.em('2026-12-11 16:00:00+00');
select pg_temp.visto(:'u2', :'p1');
select tests.em('2026-12-11 16:01:00+00');
select pg_temp.visto(:'u2', :'p2');
select tests.em('2026-12-11 16:02:00+00');
select pg_temp.visto(:'u2', :'p3');
select tests.em('2026-12-11 16:03:00+00');
select pg_temp.visto(:'u2', :'p4');
select tests.em('2026-12-11 16:04:00+00');
select pg_temp.visto(:'u2', :'p5');
select is((select em_observacao from perfis where id = :'u2'), false, 'rajada: 5 ações espalhadas em 4 min não entram');

-- ===== mistura de tipos: 2 relatos + 2 vistos + 1 contestação em 3 min =====
select tests.em('2026-12-11 17:00:00+00');
select tests.confirmar_em(:'x1', :'p6');
select tests.relatar_em(:'u3', 'buraco', -12500);
select tests.relatar_em(:'u3', 'buraco', -11500);
select pg_temp.visto(:'u3', :'p1');
select pg_temp.visto(:'u3', :'p2');
select is((select em_observacao from perfis where id = :'u3'), false, 'mistura: 4 ações não entram');
select tests.em('2026-12-11 17:01:00+00');
select tests.contestar_em(:'u3', :'p6');
select is((select regra from sinais_suspeita where usuario_id = :'u3'), 'rajada', 'mistura: relatos, vistos e contestação somam');

-- ===== liberada: só contam as ações depois de liberada_em =====
select tests.em('2026-12-11 18:00:00+00');
insert into vistos (problema_id, usuario_id, dia, criado_em)
select p, :'u4', app.hoje(), app.agora() - interval '2 minutes' from unnest(array[:'p1', :'p2', :'p3', :'p4']::uuid[]) p;
insert into vistos (problema_id, usuario_id, dia, criado_em)
select p, :'u4b', app.hoje(), app.agora() - interval '2 minutes' from unnest(array[:'p1', :'p2', :'p3', :'p4']::uuid[]) p;
update perfis set liberada_em = app.agora() - interval '1 minute' where id = :'u4';
select pg_temp.visto(:'u4', :'p5');
select pg_temp.visto(:'u4b', :'p5');
select is((select em_observacao from perfis where id = :'u4'), false, 'liberada: ações antes da liberação não contam');
select is((select em_observacao from perfis where id = :'u4b'), true, 'controle: sem liberação as mesmas ações entram');

-- ===== confirmação em massa =====
select tests.em('2026-12-11 19:00:00+00');
select tests.confirmar_em(:'u5', :'p1');
select tests.em('2026-12-11 19:04:00+00');
select tests.confirmar_em(:'u5', :'p2');
select tests.em('2026-12-11 19:08:00+00');
select tests.confirmar_em(:'u5', :'p3');
select tests.em('2026-12-11 19:12:00+00');
select tests.confirmar_em(:'u5', :'p4');
select is((select em_observacao from perfis where id = :'u5'), false, 'massa: 4 confirmações no dia não entram');
select tests.em('2026-12-11 19:16:00+00');
select tests.confirmar_em(:'u5', :'p5');
select is((select regra || ' ' || (detalhe->>'confirmacoes') from sinais_suspeita where usuario_id = :'u5'),
          'confirmacao_em_massa 5', 'massa: 5 confirmações no mesmo dia entram');

-- 4 hoje e 1 ontem às 23h59 de São Paulo
select tests.em('2026-12-11 02:59:00+00');
select tests.confirmar_em(:'u6', :'p1');
select tests.em('2026-12-11 20:00:00+00');
select tests.confirmar_em(:'u6', :'p2');
select tests.em('2026-12-11 20:04:00+00');
select tests.confirmar_em(:'u6', :'p3');
select tests.em('2026-12-11 20:08:00+00');
select tests.confirmar_em(:'u6', :'p4');
select tests.em('2026-12-11 20:12:00+00');
select tests.confirmar_em(:'u6', :'p5');
select is((select em_observacao from perfis where id = :'u6'), false, 'massa: 4 hoje e 1 ontem (23h59 em São Paulo) não entram');

-- ===== a 3ª confirmação vinda de quem acabou de entrar em observação não resolve =====
select tests.em('2026-12-11 21:00:00+00');
select tests.confirmar_em(:'x1', :'p7');
select tests.confirmar_em(:'x2', :'p7');
select tests.em('2026-12-11 22:00:00+00');
select pg_temp.visto(:'u7', :'p1');
select tests.em('2026-12-11 22:00:30+00');
select pg_temp.visto(:'u7', :'p2');
select tests.em('2026-12-11 22:01:00+00');
select pg_temp.visto(:'u7', :'p3');
select tests.em('2026-12-11 22:01:30+00');
select pg_temp.visto(:'u7', :'p4');
select tests.em('2026-12-11 22:02:00+00');
select tests.confirmar_em(:'u7', :'p7');
select is((select status::text from problemas where id = :'p7'), 'aberto', 'a 3ª confirmação da conta que entrou não resolve');
select is((select em_observacao from perfis where id = :'u7'), true, 'a conta que confirmou entrou em observação');
select is((select count(*)::int from confirmacoes_resolucao where problema_id = :'p7' and usuario_id = :'u7'), 1,
          'a confirmação foi aceita e gravada');

-- ===== a ação que faz entrar é um relatar: só o problema travado é recalculado na hora =====
select tests.em('2026-12-11 23:00:00+00');
select is(tests.relatar_em(:'u8', 'buraco', -10500), :'pa'::uuid, 'relatar: 1ª ação publica A');
select tests.em('2026-12-11 23:00:30+00');
select pg_temp.visto(:'u8', :'p1');
select pg_temp.visto(:'u8', :'p2');
select pg_temp.visto(:'u8', :'p3');
select tests.em('2026-12-11 23:02:00+00');
select is(tests.relatar_em(:'u8', 'buraco', -9500), :'pb'::uuid, 'relatar: a 5ª ação é aceita e devolve o problema');
select is((select em_observacao from perfis where id = :'u8'), true, 'relatar: a conta entrou em observação');
select is((select status::text from problemas where id = :'pb'), 'pendente', 'relatar: o problema travado foi recalculado na hora');
select is((select status::text from problemas where id = :'pa'), 'aberto', 'relatar: o outro problema tocado ainda não foi recalculado');
select is((select recalculo_pendente from perfis where id = :'u8'), true, 'relatar: recalculo_pendente marcado');
select app.processar_recalculos_pendentes();
select is((select status::text from problemas where id = :'pa'), 'pendente', 'varredura recalcula o outro problema');
select is((select recalculo_pendente from perfis where id = :'u8'), false, 'varredura limpa recalculo_pendente');

-- ===== a ação que faz entrar é um eu_tambem_vi: trava o problema e é aceita =====
select tests.em('2026-12-11 23:30:00+00');
select is(tests.relatar_em(:'u9', 'buraco', -8500), :'pc'::uuid, 'visto: 1ª ação publica C');
select tests.em('2026-12-11 23:30:30+00');
select pg_temp.visto(:'u9', :'p1');
select pg_temp.visto(:'u9', :'p2');
select pg_temp.visto(:'u9', :'p3');
select tests.em('2026-12-11 23:32:00+00');
select pg_temp.visto(:'u9', :'p5');
select is((select em_observacao from perfis where id = :'u9'), true, 'visto: a conta entrou em observação');
select is((select recalculo_pendente from perfis where id = :'u9'), true, 'visto: outros problemas tocados ficam pendentes');
select is((select status::text from problemas where id = :'pc'), 'aberto', 'visto: C só é recalculado pela varredura');
select is((select count(*)::int from vistos where usuario_id = :'u9' and problema_id = :'p5'), 1, 'visto: a ação foi aceita');

select * from finish();
rollback;
