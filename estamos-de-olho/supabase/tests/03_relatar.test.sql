begin;
\ir _helpers.psql
select plan(57);

-- este teste depende do limiar de publicação: fixamos explicitamente
update config set valor = 3 where chave = 'relatos_para_publicar';
select tests.em('2026-12-10 15:00+00');

select tests.criar_usuario('a') as a \gset
select tests.criar_usuario('b') as b \gset
select tests.criar_usuario('c') as c \gset
select tests.criar_usuario('d') as d \gset
select tests.criar_usuario('e') as e \gset
select tests.criar_usuario('f') as f \gset
select tests.criar_usuario('g') as g \gset

-- ===== agrupamento e publicação =====
select tests.relatar_em(:'a','buraco',0) as p \gset
select is((select status::text from problemas where id=:'p'), 'pendente', 'primeiro relato cria pendente');
select is((select inicio from ciclos where problema_id=:'p' and numero=1), '2026-12-10 15:00+00'::timestamptz, 'ciclo 1 começa no primeiro relato');
select is((select count(*) from eventos where problema_id=:'p' and tipo='relatado' and ciclo=1), 1::bigint, 'evento relatado');
select is((select count(*) from relatos where problema_id=:'p' and usuario_id=:'a' and ciclo=1), 1::bigint, 'relato gravado no ciclo 1');
select is(tests.relatar_em(:'b','buraco',40), :'p'::uuid, '40 m exatos agrupa');
select tests.relatar_em(:'c','buraco',41) as q \gset
select isnt(:'q'::uuid, :'p'::uuid, '41 m do ponto do problema cria outro');
select isnt(tests.relatar_em(:'c','mato_alto',5), :'p'::uuid, 'categoria diferente cria outro');
select is((select coalesce(sum(pontos),0) from pontos_lancamentos), 0::bigint, 'pendente não dá pontos');
select is((select count(*) from eventos where problema_id=:'p' and tipo='relatado'), 1::bigint, 'relato em problema existente não gera outro evento relatado');
-- d a 10 m: candidatos q (31 m) e p (10 m); vai para o mais próximo, e é o 3º relator distinto de p
select is(tests.relatar_em(:'d','buraco',10), :'p'::uuid, 'dois candidatos: o mais próximo vence');
select is((select status::text from problemas where id=:'p'), 'aberto', 'publica no limiar');
select is((select publicado_em from problemas where id=:'p'), '2026-12-10 15:00+00'::timestamptz, 'publicado_em');
select is((select limiar_publicacao from problemas where id=:'p'), 3, 'guarda o limiar em vigor');
select is((select count(*) from eventos where problema_id=:'p' and tipo='publicado'), 1::bigint, 'evento publicado');
select is((select sum(pontos)::int from pontos_lancamentos where usuario_id=:'a'), 15, 'a: +10 relato +5 pioneiro');
select is((select sum(pontos)::int from pontos_lancamentos where usuario_id=:'b'), 10, 'b: +10');
select is((select sum(pontos)::int from pontos_lancamentos where usuario_id=:'d'), 10, 'd: +10');
select is((select count(distinct usuario_id) from pontos_lancamentos), 3::bigint, 'só a, b e d pontuam (c está em pendentes)');
select is((select usuario_id from pontos_lancamentos where tipo='pioneiro'), :'a'::uuid, 'pioneiro é o autor do primeiro relato');
select is(tests.relatar_em(:'e','buraco',0), :'p'::uuid, 'relato depois de aberto agrupa');
select is((select sum(pontos)::int from pontos_lancamentos where usuario_id=:'e'), 10, 'relato depois de aberto ganha +10 na hora');
select is((select status::text from problemas where id=:'p'), 'aberto', 'continua aberto');
select is((select count(*) from eventos where problema_id=:'p' and tipo='publicado'), 1::bigint, 'não publica de novo');
select throws_ok(format($$select tests.relatar_em(%L,'buraco',0)$$, :'a'), 'ja_relatou');

-- ===== presença =====
select lives_ok(format($$select tests.relatar_em(%L,'lixo_entulho',500,150)$$, :'f'), '150 m de distância pode');
select throws_ok(format($$select tests.relatar_em(%L,'lixo_entulho',900,151)$$, :'f'), 'fora_do_raio');

-- ===== p_problema_id explícito =====
select tests.como(:'f');
select is(relatar('buraco', tests.lat(100), tests.lng(), tests.lat(100), tests.lng(), null, null, :'q', p_precisao_m => 12),
          :'q'::uuid, 'p_problema_id explícito junta mesmo além do raio de agrupamento');
select throws_ok(format($$select relatar('mato_alto', tests.lat(100), tests.lng(), tests.lat(100), tests.lng(), null, null, %L, p_precisao_m => 12)$$, :'q'),
                 'problema_incompativel', 'categoria errada');
select throws_ok(format($$select relatar('buraco', tests.lat(300), tests.lng(), tests.lat(300), tests.lng(), null, null, %L, p_precisao_m => 12)$$, :'q'),
                 'fora_do_raio', 'problema explícito longe do usuário');
select throws_ok(format($$select relatar('buraco', tests.lat(100), tests.lng(), tests.lat(100), tests.lng(), null, null, %L, p_precisao_m => 12)$$, gen_random_uuid()),
                 'nao_encontrado', 'problema explícito inexistente');
select tests.como_admin_db();
select is((select count(*) from relatos where problema_id=:'q'), 2::bigint, 'q tem os relatos de c e f');

-- ===== usuário apto =====
select tests.criar_usuario('h', false) as h \gset
select tests.criar_usuario(null) as i \gset
select tests.criar_usuario('j') as j \gset
select tests.criar_usuario('k') as k \gset
update perfis set banido = true where id = :'j';
update perfis set excluido = true where id = :'k';
select throws_ok(format($$select tests.relatar_em(%L,'buraco',0)$$, :'h'), 'email_nao_confirmado');
select throws_ok(format($$select tests.relatar_em(%L,'buraco',0)$$, :'i'), 'sem_apelido');
select throws_ok(format($$select tests.relatar_em(%L,'buraco',0)$$, :'j'), 'conta_banida');
select throws_ok(format($$select tests.relatar_em(%L,'buraco',0)$$, :'k'), 'conta_excluida');
select tests.como_anon();
select throws_ok($$select relatar('buraco', -23.1857, -46.8978, -23.1857, -46.8978, p_precisao_m => 12)$$, 'nao_autenticado');
select tests.como_admin_db();
select is(current_user::text, 'postgres', 'relatar_em volta para o papel do banco mesmo depois de erro');

-- ===== foto =====
-- arquivos no bucket com caminho opaco: um de a, um de b
insert into storage.objects (bucket_id, name, owner_id) values ('fotos', '11111111-2222-3333-4444-555555555555.jpg', :'a'), ('fotos', '22222222-2222-3333-4444-555555555555.jpg', :'b');
select tests.como(:'a');
select throws_ok(format($$select relatar('arvore', tests.lat(7000), tests.lng(), tests.lat(7000), tests.lng(), null, %L, p_precisao_m => 12)$$, '22222222-2222-3333-4444-555555555555.jpg'),
                 'foto_invalida', 'foto de outro usuário');
select throws_ok($$select relatar('arvore', tests.lat(7000), tests.lng(), tests.lat(7000), tests.lng(), null, 'x.jpg', p_precisao_m => 12)$$,
                 'foto_invalida', 'nome fora do formato <uuid>.jpg');
select relatar('arvore', tests.lat(7000), tests.lng(), tests.lat(7000), tests.lng(), 'galho caído', '11111111-2222-3333-4444-555555555555.jpg', p_precisao_m => 12) as foto_p \gset
select tests.como_admin_db();
select is((select foto_path from relatos where problema_id=:'foto_p'), '11111111-2222-3333-4444-555555555555.jpg', 'foto do próprio usuário (caminho opaco) é aceita');

-- ===== limite diário com virada de dia em São Paulo =====
select tests.em('2026-12-11 02:00+00'); -- 23h em SP, ainda dia 10
select lives_ok(format($$select count(tests.relatar_em(%L,'calcada',n*500.0)) from generate_series(0,9) n$$, :'g'), '10 relatos no dia');
select is((select count(*) from relatos where usuario_id=:'g'), 10::bigint, '10 relatos gravados');
select tests.em('2026-12-11 02:30+00');
select throws_ok(format($$select tests.relatar_em(%L,'calcada',5000)$$, :'g'), 'limite_diario');
select tests.em('2026-12-11 03:10+00'); -- 00h10 em SP, dia 11
select lives_ok(format($$select tests.relatar_em(%L,'calcada',5500)$$, :'g'), 'novo dia em SP libera');

-- ===== conta banida não conta como relator válido =====
select tests.criar_usuario('m') as m \gset
select tests.criar_usuario('n') as n \gset
select tests.criar_usuario('o') as o \gset
select tests.criar_usuario('r') as r \gset
select tests.relatar_em(:'n','vazamento_esgoto',3000) as v \gset
select tests.relatar_em(:'m','vazamento_esgoto',3000);
update perfis set banido = true where id = :'n';
select tests.relatar_em(:'o','vazamento_esgoto',3000);
select is(app.relatores_validos(:'v', 1), 2, 'banido não conta');
select is((select status::text from problemas where id=:'v'), 'pendente', '3 relatos mas só 2 válidos: pendente');
select tests.relatar_em(:'r','vazamento_esgoto',3000);
select is((select status::text from problemas where id=:'v'), 'aberto', '3 válidos: publica');
select is((select count(*) from pontos_lancamentos where problema_id=:'v' and usuario_id=:'n'), 0::bigint, 'banido não pontua');
select is((select usuario_id from pontos_lancamentos where problema_id=:'v' and tipo='pioneiro'), :'m'::uuid, 'pioneiro é o primeiro relator válido');

-- ===== limiar lido da config =====
update config set valor = 4 where chave = 'relatos_para_publicar';
select tests.relatar_em(:'a','arvore',6000) as t \gset
select tests.relatar_em(:'b','arvore',6000);
select tests.relatar_em(:'c','arvore',6000);
select is((select status::text from problemas where id=:'t'), 'pendente', 'limiar 4: 3 relatos não publicam');
select tests.relatar_em(:'d','arvore',6000);
select is((select status::text from problemas where id=:'t'), 'aberto', 'limiar 4: 4º relato publica');
select is((select limiar_publicacao from problemas where id=:'t'), 4, 'guarda limiar 4');

-- ===== problemas_proximos =====
select tests.em('2026-12-11 12:00+00');
insert into problemas (categoria, ponto, status, resolvido_em) values
  ('sinalizacao', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(20)),4326)::geography, 'resolvido', app.agora() - interval '10 days'),
  ('sinalizacao', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(30)),4326)::geography, 'resolvido', app.agora() - interval '100 days'),
  ('sinalizacao', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(10)),4326)::geography, 'expirado', null),
  ('sinalizacao', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(200)),4326)::geography, 'aberto', null),
  ('sinalizacao', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(100)),4326)::geography, 'pendente', null);
select id as s20 from problemas where categoria='sinalizacao' and status='resolvido' and resolvido_em > app.agora() - interval '20 days' \gset
select id as s100 from problemas where categoria='sinalizacao' and status='pendente' \gset
select tests.como(:'a');
select is((select array_agg(x.id order by x.n) from problemas_proximos('buraco', tests.lat(0), tests.lng(), tests.lat(0), tests.lng())
             with ordinality x(id, categoria, status, distancia_m, criado_em, n)),
          array[:'p', :'q']::uuid[], 'buraco: p e q, do mais próximo ao mais distante');
select is((select distancia_m from problemas_proximos('buraco', tests.lat(0), tests.lng(), tests.lat(0), tests.lng()) where id = :'p'),
          0, 'distância em metros');
select is((select array_agg(x.id order by x.n) from problemas_proximos('sinalizacao', tests.lat(0), tests.lng(), tests.lat(0), tests.lng())
             with ordinality x(id, categoria, status, distancia_m, criado_em, n)),
          array[:'s20', :'s100']::uuid[], 'resolvido há até 90 dias e pendente; sem expirado, sem resolvido antigo, sem os de fora do raio');
select throws_ok($$select * from problemas_proximos('buraco', tests.lat(0), tests.lng(), tests.lat(151), tests.lng())$$, 'fora_do_raio');
select tests.como_anon();
select throws_ok($$select * from problemas_proximos('buraco', -23.1857, -46.8978, -23.1857, -46.8978)$$, 'nao_autenticado');
select tests.como_admin_db();

select * from finish();
rollback;
