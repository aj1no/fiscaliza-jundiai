begin;
\ir _helpers.psql
select plan(52);

-- Raios fixos: agrupamento 40, presença 150, reabrir 90 dias. Sem observação, sem sorteio
-- (ligado explicitamente onde importa: aqui nenhum caso depende dele, então fica desligado).
update config set valor = 40 where chave = 'raio_agrupamento_m';
update config set valor = 150 where chave = 'raio_presenca_m';
update config set valor = 90 where chave = 'dias_reabrir';
update config set valor = 1000 where chave in ('obs_rajada_acoes', 'obs_confirmacoes_dia');
update config set valor = 3 where chave = 'relatos_para_publicar';
update config set valor = 3 where chave = 'confirmacoes_para_resolver';
update config set valor = 0 where chave = 'validacao_sorteio';

-- abre um problema da categoria no ponto (norte_m) com três relatores novos
create function tests.abrir_em(p_cat public.categoria, p_norte float8) returns uuid language plpgsql as $$
declare v_id uuid; v_i int := 0;
begin
  while v_id is null or (select status from public.problemas where id = v_id) <> 'aberto' loop
    v_i := v_i + 1;
    if v_i > 10 then raise exception 'abrir_em: nao abriu'; end if;
    v_id := tests.relatar_em(tests.criar_usuario('ab_' || substr(gen_random_uuid()::text, 1, 8)), p_cat, p_norte);
  end loop;
  return v_id;
end $$;
create function tests.resolver_p(p_problema uuid) returns void language plpgsql as $$
begin
  for i in 1..3 loop
    perform tests.confirmar_em(tests.criar_usuario('rs_' || substr(gen_random_uuid()::text, 1, 8)), p_problema);
  end loop;
end $$;
grant execute on all functions in schema tests to anon, authenticated;

select tests.em('2026-12-14 12:00-03');
select tests.abrir_em('buraco', 0) as t01a \gset
select tests.abrir_em('mato_alto', 0) as t02a \gset
select tests.abrir_em('calcada', 0) as c39 \gset
select tests.abrir_em('arvore', 0) as c41 \gset
select tests.abrir_em('sinalizacao', 0) as ps \gset
select tests.abrir_em('iluminacao', 0) as pi \gset
select tests.abrir_em('outros', 0) as po \gset
select tests.abrir_em('lixo_entulho', 0) as la \gset
select tests.abrir_em('lixo_entulho', 60) as lc \gset

select tests.em('2026-12-15 12:00-03');
select tests.resolver_p(:'t01a');
select tests.resolver_p(:'t02a');
select tests.em('2026-12-16 12:00-03');
select is((select status::text from problemas where id = :'t01a'), 'resolvido', 'preparo: T01 resolvido');
select is((select status::text from problemas where id = :'t02a'), 'resolvido', 'preparo: T02 resolvido');

select tests.criar_usuario('rel_b') as b \gset
select tests.criar_usuario('rel_c') as c \gset
select sum(pontos)::int as pts0 from pontos_lancamentos where problema_id = :'t01a' \gset
select ciclo_atual as ciclo0 from problemas where id = :'t01a' \gset

-- T01: recusar um resolvido a 25 m cria um pendente e não toca no recusado
select tests.como(:'b'::uuid);
select public.relatar('buraco', tests.lat(25), tests.lng(), tests.lat(25), tests.lng(), null, null, null, array[:'t01a']::uuid[], p_precisao_m => 12) as nb \gset
select tests.como_admin_db();
select isnt(:'nb'::uuid, :'t01a'::uuid, 'T01: id novo');
select is((select status::text from problemas where id = :'nb'), 'pendente', 'T01: o novo é pendente');
select is((select status::text from problemas where id = :'t01a'), 'resolvido', 'T01: o recusado segue resolvido');
select is((select ciclo_atual from problemas where id = :'t01a'), :ciclo0, 'T01: mesmo ciclo');
select is((select sum(pontos)::int from pontos_lancamentos where problema_id = :'t01a'), :pts0, 'T01: pontos do recusado iguais');
select is((select count(*) from relatos where problema_id = :'t01a' and usuario_id = :'b'), 0::bigint, 'T01: nenhum relato de b no recusado');

-- recusado_toque_duplo: o mesmo envio de novo
select tests.como(:'b'::uuid);
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, null, null, null, array[%L]::uuid[], p_precisao_m => 12)',
  'buraco', tests.lat(25), tests.lng(), tests.lat(25), tests.lng(), :'t01a'), 'ja_relatou', 'toque duplo: ja_relatou');
select tests.como_admin_db();
select is((select count(*) from problemas where categoria = 'buraco' and status = 'pendente'), 1::bigint, 'toque duplo: só um pendente');
select is((select status::text from problemas where id = :'t01a'), 'resolvido', 'toque duplo: o recusado segue resolvido');

-- T02: o mesmo caso com p_problema_id reabre uma vez
select tests.como(:'b'::uuid);
select public.relatar('mato_alto', tests.lat(25), tests.lng(), tests.lat(25), tests.lng(), null, null, :'t02a', p_precisao_m => 12) as r2 \gset
select tests.como_admin_db();
select is(:'r2'::uuid, :'t02a'::uuid, 'T02: entra no problema');
select is((select status::text from problemas where id = :'t02a'), 'aberto', 'T02: reaberto');
select is((select ciclo_atual from problemas where id = :'t02a'), 2, 'T02: ciclo 2');
select is((select count(*) from eventos where problema_id = :'t02a' and tipo = 'reaberto'), 1::bigint, 'T02: reaberto uma vez só');
select ok((select ST_Distance(r.ponto, p.ponto) < 0.5 from relatos r join problemas p on p.id = r.problema_id
  where r.problema_id = :'t02a' and r.ciclo = 2 and r.usuario_id = :'b'::uuid), 'T02: o relato de reabertura guarda o ponto do problema');

-- auto_39m / auto_41m: sem parâmetros novos, a regra automática segue igual
select is(tests.relatar_em(:'c', 'calcada', 39), :'c39'::uuid, 'auto_39m: agrupa a 39 m');
select isnt(tests.relatar_em(:'c', 'arvore', 41), :'c41'::uuid, 'auto_41m: cria novo a 41 m');
select is((select count(*) from problemas where categoria = 'arvore'), 2::bigint, 'auto_41m: dois problemas');

-- id_ponto_canonico: a pessoa a 85 m, o pino na posição dela; o relato guarda o ponto do problema
select tests.criar_usuario('rel_d') as d \gset
select tests.como(:'d'::uuid);
select public.relatar('sinalizacao', tests.lat(85), tests.lng(), tests.lat(85), tests.lng(), null, null, :'ps', p_precisao_m => 12) as rd \gset
select tests.como_admin_db();
select is(:'rd'::uuid, :'ps'::uuid, 'id_ponto_canonico: entra no problema');
select ok((select ST_Distance(r.ponto, p.ponto) < 0.5
             from relatos r join problemas p on p.id = r.problema_id
            where r.problema_id = :'ps' and r.usuario_id = :'d'), 'id_ponto_canonico: relato no ponto do problema');

-- id_pino_fora: o pino em Itupeva é ignorado
select tests.criar_usuario('rel_e') as e \gset
select tests.como(:'e'::uuid);
select is(public.relatar('sinalizacao', -23.1530, -47.0580, tests.lat(30), tests.lng(), null, null, :'ps', p_precisao_m => 12), :'ps'::uuid,
  'id_pino_fora: funciona com o pino fora de Jundiaí');
select tests.como_admin_db();
select ok((select ST_Distance(r.ponto, p.ponto) < 0.5
             from relatos r join problemas p on p.id = r.problema_id
            where r.problema_id = :'ps' and r.usuario_id = :'e'), 'id_pino_fora: relato no ponto do problema');

-- id_pessoa_fora: a pessoa fora de Jundiaí
select tests.criar_usuario('rel_f') as f \gset
select tests.como(:'f'::uuid);
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, null, null, %L, p_precisao_m => 12)',
  'sinalizacao', tests.lat(0), tests.lng(), -23.1530, -47.0580, :'ps'), 'fora_da_area', 'id_pessoa_fora: fora_da_area');

-- id_151m: a pessoa a 151 m do problema
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, null, null, %L, p_precisao_m => 12)',
  'iluminacao', tests.lat(151), tests.lng(), tests.lat(151), tests.lng(), :'pi'), 'fora_do_raio', 'id_151m: fora_do_raio');
select tests.como_admin_db();
select is((select count(*) from relatos where problema_id = :'pi' and usuario_id = :'f'), 0::bigint, 'id_151m: nada gravado');

-- outro_parecido: dois abertos a 30 m do pino, o recusado é um deles
select tests.criar_usuario('rel_g') as g \gset
select tests.como(:'g'::uuid);
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, null, null, null, array[%L]::uuid[], p_precisao_m => 12)',
  'lixo_entulho', tests.lat(30), tests.lng(), tests.lat(30), tests.lng(), :'la'), 'outro_parecido', 'outro_parecido: pede conferência');
select tests.como_admin_db();
select is((select count(*) from problemas where categoria = 'lixo_entulho'), 2::bigint, 'outro_parecido: nenhum problema novo');
select is((select count(*) from relatos where usuario_id = :'g'), 0::bigint, 'outro_parecido: nenhum relato');

-- outro_parecido com o toque repetido: já relatou no candidato, dá ja_relatou
select tests.relatar_em(:'g', 'lixo_entulho', 60) as _ \gset
select tests.como(:'g'::uuid);
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, null, null, null, array[%L]::uuid[], p_precisao_m => 12)',
  'lixo_entulho', tests.lat(30), tests.lng(), tests.lat(30), tests.lng(), :'la'), 'ja_relatou', 'ja_relatou antes de outro_parecido');

-- ambos
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, null, null, %L, array[%L]::uuid[], p_precisao_m => 12)',
  'lixo_entulho', tests.lat(30), tests.lng(), tests.lat(30), tests.lng(), :'lc', :'la'), 'parametros_invalidos', 'ambos: parametros_invalidos');

-- proximos_pela_pessoa: pino a 140 m do problema, pessoa a 200 m dele e a 60 m do pino
select tests.como(:'f'::uuid);
select is((select count(*) from problemas_proximos('outros', tests.lat(-140), tests.lng(), tests.lat(-200), tests.lng()) where id = :'po'),
  0::bigint, 'proximos_pela_pessoa: a 200 m da pessoa não aparece');
select is((select count(*) from problemas_proximos('outros', tests.lat(-140), tests.lng(), tests.lat(-100), tests.lng()) where id = :'po'),
  1::bigint, 'proximos_pela_pessoa: a 100 m da pessoa aparece');
select is((select distancia_m from problemas_proximos('outros', tests.lat(-140), tests.lng(), tests.lat(-100), tests.lng()) where id = :'po'),
  139, 'proximos_pela_pessoa: a distância é a do pino (139 m, arredondado)');

-- recusados: A e C abertos a 30 m do pino, os dois recusados em sequência -> pendente novo,
-- e nenhum dos dois muda
select tests.como_admin_db();
select tests.criar_usuario('rel_h') as h \gset
select count(*) as nla0 from relatos where problema_id = :'la' \gset
select count(*) as nlc0 from relatos where problema_id = :'lc' \gset
select sum(pontos)::int as pla0 from pontos_lancamentos where problema_id = :'la' \gset
select tests.como(:'h'::uuid);
select throws_ok(format('select public.relatar(%L, %s, %s, %s, %s, null, null, null, array[%L]::uuid[], p_precisao_m => 12)',
  'lixo_entulho', tests.lat(30), tests.lng(), tests.lat(30), tests.lng(), :'la'), 'outro_parecido', 'recusados [A]: C aparece');
select public.relatar('lixo_entulho', tests.lat(30), tests.lng(), tests.lat(30), tests.lng(), null, null, null,
  array[:'la', :'lc']::uuid[], p_precisao_m => 12) as nh \gset
select tests.como_admin_db();
select isnt(:'nh'::uuid, :'la'::uuid, 'recusados [A,C]: não é A');
select isnt(:'nh'::uuid, :'lc'::uuid, 'recusados [A,C]: não é C');
select is((select status::text from problemas where id = :'nh'), 'pendente', 'recusados [A,C]: pendente novo');
select is((select count(*) from relatos where problema_id = :'la'), :nla0::bigint, 'recusados [A,C]: relatores de A iguais');
select is((select count(*) from relatos where problema_id = :'lc'), :nlc0::bigint, 'recusados [A,C]: relatores de C iguais');
select is((select sum(pontos)::int from pontos_lancamentos where problema_id = :'la'), :pla0, 'recusados [A,C]: pontos de A iguais');
select is((select status::text from problemas where id = :'la'), 'aberto', 'recusados [A,C]: A segue aberto');

-- recusado aberto (não resolvido), sozinho a 10 m: o relato não entra nele
select count(*) as npi0 from relatos where problema_id = :'pi' \gset
select tests.como(:'h'::uuid);
select public.relatar('iluminacao', tests.lat(10), tests.lng(), tests.lat(10), tests.lng(), null, null, null,
  array[:'pi']::uuid[], p_precisao_m => 12) as ni \gset
select tests.como_admin_db();
select isnt(:'ni'::uuid, :'pi'::uuid, 'recusado aberto: o relato não entra nele');
select is((select count(*) from relatos where problema_id = :'pi'), :npi0::bigint, 'recusado aberto: relatores iguais');

-- array vazio e p_problema_id: vazio é ignorado; não vazio com id é inválido
select tests.como_admin_db();
select tests.criar_usuario('rel_i') as i \gset
select tests.como(:'i'::uuid);
select is(public.relatar('sinalizacao', tests.lat(10), tests.lng(), tests.lat(10), tests.lng(), null, null, null, '{}'::uuid[], p_precisao_m => 12), :'ps'::uuid,
  'array vazio: agrupa como antes');

-- I1: candidato a 30 m do pino mas a 170 m da pessoa (fora do raio de presença): o automático não o vê
select tests.como_admin_db();
select tests.abrir_em('calcada', 200) as fa \gset
select tests.criar_usuario('rel_j') as j \gset
select ok(ST_Distance(ponto, app.ponto_de(tests.lat(170), tests.lng())) < 40 and ST_Distance(ponto, app.ponto_de(tests.lat(30), tests.lng())) > 150,
  'I1: sanidade A: candidato a <40 m do pino e >150 m da pessoa') from problemas where id = :'fa';
select count(*) as nfa0 from relatos where problema_id = :'fa' \gset
select tests.como(:'j'::uuid);
select public.relatar('calcada', tests.lat(170), tests.lng(), tests.lat(30), tests.lng(), null, null, null,
  array[:'c39']::uuid[], p_precisao_m => 12) as nj \gset
select tests.como_admin_db();
select isnt(:'nj'::uuid, :'fa'::uuid, 'I1: com recusados, candidato fora do raio de presença não dá outro_parecido');
select is((select status::text from problemas where id = :'nj'), 'pendente', 'I1: com recusados, pendente novo');
select is((select count(*) from relatos where problema_id = :'fa'), :nfa0::bigint, 'I1: relatores do distante iguais');
select tests.abrir_em('calcada', 400) as fb \gset
select tests.criar_usuario('rel_k') as k \gset
select ok(ST_Distance(ponto, app.ponto_de(tests.lat(370), tests.lng())) < 40 and ST_Distance(ponto, app.ponto_de(tests.lat(230), tests.lng())) > 150,
  'I1: sanidade B: candidato a <40 m do pino e >150 m da pessoa') from problemas where id = :'fb';
select tests.como(:'k'::uuid);
select public.relatar('calcada', tests.lat(370), tests.lng(), tests.lat(230), tests.lng(), null, null, null, p_precisao_m => 12) as nk \gset
select tests.como_admin_db();
select isnt(:'nk'::uuid, :'fb'::uuid, 'I1: sem recusados, também não agrupa no distante');
select is((select status::text from problemas where id = :'nk'), 'pendente', 'I1: sem recusados, pendente novo');

select * from finish();
rollback;
