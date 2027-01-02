begin;
\ir _helpers.psql
select plan(47);

-- estes testes dependem dos limiares: fixamos explicitamente
-- e não tratam de observação: desligam as regras de rajada e de confirmação em massa
update config set valor = 1000 where chave in ('obs_rajada_acoes', 'obs_confirmacoes_dia');
update config set valor = 3 where chave = 'relatos_para_publicar';
update config set valor = 3 where chave = 'confirmacoes_para_resolver';
update config set valor = 90 where chave = 'dias_reabrir';
update config set valor = 30 where chave = 'dias_estorno_confirmacao';

select tests.em('2026-01-01 15:00+00');
select tests.criar_usuario('a') as a \gset
select tests.criar_usuario('b') as b \gset
select tests.criar_usuario('c') as c \gset
select tests.criar_usuario('x') as x \gset
select tests.criar_usuario('y') as y \gset
select tests.criar_usuario('z') as z \gset
select tests.criar_usuario('n') as n \gset

-- cinco problemas de buraco, longe uns dos outros, abertos em 2026-01-01 por a, b, c (a é o pioneiro)
select tests.relatar_em(:'a','buraco',0) as p \gset
select tests.relatar_em(:'a','buraco',1000) as q \gset
select tests.relatar_em(:'a','buraco',2000) as r \gset
select tests.relatar_em(:'a','buraco',3000) as s \gset
select tests.relatar_em(:'a','buraco',4000) as t \gset
select tests.relatar_em(u,'buraco',m)
  from (values (:'b'::uuid), (:'c'::uuid)) us(u), (values (0), (1000), (2000), (3000), (4000)) ms(m);
select is((select count(*) from problemas where id in (:'p',:'q',:'r',:'s',:'t') and status='aberto'), 5::bigint, 'os cinco abertos');

-- resolvidos em 2026-01-11 (10 dias) por x, y, z
select tests.em('2026-01-11 15:00+00');
select tests.confirmar_em(u, pr)
  from (values (:'x'::uuid), (:'y'::uuid), (:'z'::uuid)) us(u),
       (values (:'p'::uuid), (:'q'::uuid), (:'r'::uuid), (:'s'::uuid), (:'t'::uuid)) ps(pr);
select is((select count(*) from problemas where id in (:'p',:'q',:'r',:'s',:'t') and status='resolvido'), 5::bigint, 'os cinco resolvidos');
select is((select sum(pontos)::int from pontos_lancamentos where usuario_id=:'a'), 75, 'a: +10 +5 em cada um dos cinco');

-- ===== reabertura em 20 dias: reabre e estorna =====
select tests.em('2026-01-31 15:00+00');
select is(tests.relatar_em(:'a','buraco',0), :'p'::uuid, 'relato no ponto de um resolvido entra nele');
select is((select status::text from problemas where id=:'p'), 'aberto', 'um relato reabre');
select is((select ciclo_atual from problemas where id=:'p'), 2, 'ciclo 2');
select is((select resolvido_em from problemas where id=:'p'), null::timestamptz, 'resolvido_em limpo');
select is((select publicado_em from problemas where id=:'p'), '2026-01-01 15:00+00'::timestamptz, 'publicado_em mantido');
select is((select inicio from ciclos where problema_id=:'p' and numero=2), '2026-01-31 15:00+00'::timestamptz, 'ciclo 2 começa no relato que reabriu');
select is((select fim from ciclos where problema_id=:'p' and numero=2), null::timestamptz, 'ciclo 2 em aberto');
select is((select fim from ciclos where problema_id=:'p' and numero=1), '2026-01-11 15:00+00'::timestamptz, 'ciclo 1 continua fechado');
select is((select count(*) from eventos where problema_id=:'p' and tipo='reaberto'), 1::bigint, 'evento reaberto');
select is((select ciclo from eventos where problema_id=:'p' and tipo='reaberto'), 2, 'evento reaberto no ciclo 2');
select is((select count(*) from relatos where problema_id=:'p' and usuario_id=:'a' and ciclo=2), 1::bigint, 'relato gravado no ciclo 2');
select is((select sum(pontos)::int from pontos_lancamentos where tipo like '%confirmacao' and problema_id=:'p'), 0, 'reaberto em 20 dias estorna os +5');
select is((select count(*) from pontos_lancamentos where tipo='estorno_confirmacao' and problema_id=:'p' and ciclo=1 and pontos=-5), 3::bigint, 'um estorno de -5 por confirmação, no ciclo 1');
select is((select sum(pontos)::int from pontos_lancamentos where usuario_id=:'a' and problema_id=:'p'), 15, 'reabrir não rende pontos de novo');
select throws_ok(format($$select tests.relatar_em(%L,'buraco',0)$$, :'a'), 'ja_relatou', 'um relato por usuário no novo ciclo');
select is(tests.relatar_em(:'b','buraco',0), :'p'::uuid, 'b relata no ciclo 2 (já aberto)');
select is((select sum(pontos)::int from pontos_lancamentos where usuario_id=:'b' and problema_id=:'p'), 10, 'b também não ganha +10 de novo');

-- ===== dias em aberto somam os ciclos =====
select tests.em('2026-02-10 15:00+00');
select is(app.dias_aberto(:'p'), 20, '10 (ciclo 1) + 10 (ciclo 2 até agora)');
select tests.em('2026-02-10 14:59+00');
select is(app.dias_aberto(:'p'), 19, 'arredonda para baixo');
select tests.em('2026-02-10 15:00+00');

-- ===== reabertura em exatamente 30 dias ainda estorna; reabridor novo ganha +10 =====
select is(tests.relatar_em(:'n','buraco',4000), :'t'::uuid, 'n reabre t');
select is((select ciclo_atual from problemas where id=:'t'), 2, 't no ciclo 2');
select is((select sum(pontos)::int from pontos_lancamentos where tipo like '%confirmacao' and problema_id=:'t'), 0, '30 dias exatos ainda estorna');
select is((select sum(pontos)::int from pontos_lancamentos where usuario_id=:'n' and problema_id=:'t'), 10, 'reabridor que nunca relatou ganha +10');
select is((select ciclo from pontos_lancamentos where usuario_id=:'n' and problema_id=:'t'), 2, '+10 lançado no ciclo 2');

-- ===== resolver o ciclo 2 e reabrir de novo: estorna só o ciclo anterior =====
select tests.confirmar_em(u, :'p') from (values (:'x'::uuid), (:'y'::uuid), (:'z'::uuid)) us(u);
select is((select status::text from problemas where id=:'p'), 'resolvido', 'p resolvido no ciclo 2');
select is((select sum(pontos)::int from pontos_lancamentos where tipo='confirmacao' and problema_id=:'p' and ciclo=2), 15, '+5 por confirmação do ciclo 2');
select tests.em('2026-02-20 15:00+00');
select is(tests.relatar_em(:'c','buraco',0), :'p'::uuid, 'c reabre p');
select is((select ciclo_atual from problemas where id=:'p'), 3, 'ciclo 3');
select is((select count(*) from eventos where problema_id=:'p' and tipo='reaberto'), 2::bigint, 'duas reaberturas no histórico');
select is((select count(*) from pontos_lancamentos where tipo='estorno_confirmacao' and problema_id=:'p'), 6::bigint, 'ciclo 1 não é estornado de novo');
select is((select sum(pontos)::int from pontos_lancamentos where tipo like '%confirmacao' and problema_id=:'p'), 0, 'confirmações dos dois ciclos estornadas');
select is(app.dias_aberto(:'p'), 20, '10 + 10 + 0 dias');

-- ===== reabertura em 49 dias: reabre e não estorna =====
select tests.em('2026-03-01 15:00+00');
select is(tests.relatar_em(:'b','buraco',1000), :'q'::uuid, 'b reabre q');
select is((select status::text from problemas where id=:'q'), 'aberto', 'q reaberto');
select is((select sum(pontos)::int from pontos_lancamentos where tipo like '%confirmacao' and problema_id=:'q'), 15, 'reaberto em 49 dias não estorna (> 30)');
select is((select count(*) from pontos_lancamentos where tipo='estorno_confirmacao' and problema_id=:'q'), 0::bigint, 'nenhum estorno');

-- ===== 90 dias exatos ainda reabre; problemas_proximos usa a mesma regra =====
select tests.em('2026-04-11 15:00+00');
select tests.como(:'c');
select ok(:'s'::uuid in (select id from problemas_proximos('buraco', tests.lat(3000), tests.lng(), tests.lat(3000), tests.lng())), 'resolvido há 90 dias aparece nos próximos');
select is(public.relatar('buraco', tests.lat(3000), tests.lng(), tests.lat(3000), tests.lng(), null, null, :'s', p_precisao_m => 12), :'s'::uuid, 'relato explícito reabre s');
select tests.como_admin_db();
select is((select status::text from problemas where id=:'s'), 'aberto', 's reaberto em 90 dias exatos');

-- ===== 94 dias: não absorve, nasce problema novo =====
select tests.em('2026-04-15 15:00+00');
select tests.como(:'a');
select ok(:'r'::uuid not in (select id from problemas_proximos('buraco', tests.lat(2000), tests.lng(), tests.lat(2000), tests.lng())), 'resolvido há 94 dias some dos próximos');
select throws_ok(format($$select public.relatar('buraco', tests.lat(2000), tests.lng(), tests.lat(2000), tests.lng(), null, null, %L, p_precisao_m => 12)$$, :'r'),
  'problema_incompativel', 'relato explícito em resolvido há 94 dias é recusado');
select tests.como_admin_db();
select tests.relatar_em(:'a','buraco',2000) as r2 \gset
select isnt(:'r2'::uuid, :'r'::uuid, 'relatado em 94 dias cria problema novo');
select is((select status::text from problemas where id=:'r2'), 'pendente', 'o novo nasce pendente');
select is((select status::text from problemas where id=:'r'), 'resolvido', 'o antigo segue resolvido');

select * from finish();
rollback;
