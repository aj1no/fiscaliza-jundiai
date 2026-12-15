begin;
\ir _helpers.psql
select plan(46);

update config set valor = 1 where chave = 'validacao_sorteio';
update config set valor = 3 where chave = 'relatos_para_publicar';
select tests.em('2026-12-16 12:00-03');

-- Pendente com um relator criado em p_relator_criado (longe da conta perguntada, por padrão).
create function pg_temp.pendente(
  p_cat public.categoria, p_norte_m float8,
  p_relator_criado timestamptz default '2026-01-01 12:00-03'
) returns uuid language plpgsql as $$
begin
  return tests.relatar_em(
    tests.criar_usuario('rel_' || substr(gen_random_uuid()::text, 1, 8), true, p_relator_criado),
    p_cat, p_norte_m);
end $$;

-- Conta que será perguntada: criada em 2026-12-01 (15 dias, sem peso dobrado).
create function pg_temp.conta(p_criado timestamptz default '2026-12-01 12:00-03') returns uuid
language sql as $$
  select tests.criar_usuario('per_' || substr(gen_random_uuid()::text, 1, 8), true, p_criado)
$$;

create function pg_temp.sortear(p_u uuid, p_norte_m float8) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform tests.como(p_u);
  v := public.sortear_pergunta(tests.lat(p_norte_m), tests.lng());
  perform tests.como_admin_db();
  return v;
end $$;

create function pg_temp.dispensar(p_u uuid, p_id uuid) returns void language plpgsql as $$
begin
  if p_id is null then
    return;
  end if;
  perform tests.como(p_u);
  perform public.dispensar_pergunta(p_id);
  perform tests.como_admin_db();
end $$;

-- ---------------------------------------------------------------------------------------------
-- aberto perto vira pergunta tipo continua (primeiro: problema_aberto usa contas novas)
update config set valor = 100 where chave = 'sorteio_chance_pct';
select tests.problema_aberto('buraco') as p_ab \gset
select pg_temp.conta() as u_ab \gset
select pg_temp.sortear(:'u_ab', 0) as r_ab \gset
select is((:'r_ab'::jsonb)->>'problema_id', :'p_ab', 'aberto perto vira pergunta');
select is((:'r_ab'::jsonb)->>'tipo', 'continua', 'aberto perto vira pergunta tipo continua');

-- chance 100: pendente perto vira pergunta tipo publicar
select pg_temp.pendente('buraco', 50000) as p1 \gset
select pg_temp.conta() as u1 \gset
select pg_temp.sortear(:'u1', 50000) as r1 \gset
select is((:'r1'::jsonb)->>'problema_id', :'p1', 'chance 100: pendente perto vira pergunta');
select is((:'r1'::jsonb)->>'tipo', 'publicar', 'chance 100: tipo publicar');
select is((:'r1'::jsonb)->>'categoria', 'buraco', 'pergunta traz a categoria');
select is(((:'r1'::jsonb)->>'expira_em')::timestamptz, '2026-12-16 12:10-03'::timestamptz,
          'pergunta vale sorteio_validade_min minutos');

-- chance 0: nada; segunda chamada também nada (não re-sorteia)
update config set valor = 0 where chave = 'sorteio_chance_pct';
select pg_temp.pendente('buraco', 51000) as p2 \gset
select pg_temp.conta() as u2 \gset
select is(pg_temp.sortear(:'u2', 51000), null, 'chance 0: nada');
select is(pg_temp.sortear(:'u2', 51000), null, 'chance 0: segunda chamada também nada');
select is((select count(*)::int from sorteios where usuario_id = :'u2' and problema_id = :'p2' and not sorteada),
          1, 'chance 0: par gravado uma vez como não sorteado');

-- chance 0 e depois 100: par já sorteado como não não muda sem 7 dias nem relato novo
update config set valor = 100 where chave = 'sorteio_chance_pct';
select is(pg_temp.sortear(:'u2', 51000), null, 'chance 0 e depois 100: par já sorteado como não não muda');

-- 7 dias depois (tests.em): par não sorteado é sorteado de novo com 100
update config set valor = 0 where chave = 'sorteio_chance_pct';
select tests.em('2026-12-23 12:01-03');
select is(pg_temp.sortear(:'u2', 51000)->>'problema_id', :'p2',
          '7 dias depois: par não sorteado é sorteado de novo com 100');
select tests.em('2026-12-16 12:00-03');

-- relato novo no pendente libera novo sorteio do par não sorteado
update config set valor = 0 where chave = 'sorteio_chance_pct';
select pg_temp.pendente('lixo_entulho', 52000) as p5 \gset
select pg_temp.conta() as u5 \gset
select is(pg_temp.sortear(:'u5', 52000), null, 'relato novo: antes, chance 0 não sorteia');
update config set valor = 100 where chave = 'sorteio_chance_pct';
select is(pg_temp.sortear(:'u5', 52000), null, 'relato novo: sem relato novo, o par continua não sorteado');
select tests.em('2026-12-16 13:00-03');
select is(pg_temp.pendente('lixo_entulho', 52000), :'p5', 'relato novo entra no mesmo pendente');
select is(pg_temp.sortear(:'u5', 52000)->>'problema_id', :'p5',
          'relato novo no pendente libera novo sorteio do par não sorteado');
select tests.em('2026-12-16 12:00-03');

-- quem relatou não é perguntado
select tests.criar_usuario('rel6', true, '2026-01-01 12:00-03') as r6 \gset
select tests.relatar_em(:'r6', 'buraco', 53000) as p6 \gset
select is(pg_temp.sortear(:'r6', 53000), null, 'quem relatou não é perguntado');

-- conta criada a 5 min de um relator não é perguntada
select pg_temp.pendente('buraco', 54000, '2026-06-01 10:00-03') as p7 \gset
select pg_temp.conta('2026-06-01 10:05-03') as u7 \gset
select is(pg_temp.sortear(:'u7', 54000), null, 'conta criada a 5 min de um relator não é perguntada');
select pg_temp.conta('2026-06-01 10:20-03') as u7b \gset
select is(pg_temp.sortear(:'u7b', 54000)->>'problema_id', :'p7', 'conta criada a 20 min do relator é perguntada');

-- conta que relatou junto com um relator em obs_grupo_problemas problemas não é perguntada
select tests.criar_usuario('rel_g', true, '2026-01-01 12:00-03') as rg \gset
select pg_temp.conta() as ug \gset
select tests.em('2026-12-10 12:00-03');
select tests.relatar_em(:'rg', 'buraco', 60000) is not null as ok \gset
select tests.relatar_em(:'ug', 'buraco', 60000) is not null as ok \gset
select tests.em('2026-12-11 12:00-03');
select tests.relatar_em(:'rg', 'buraco', 61000) is not null as ok \gset
select tests.relatar_em(:'ug', 'buraco', 61000) is not null as ok \gset
select tests.em('2026-12-12 12:00-03');
select tests.relatar_em(:'rg', 'buraco', 62000) is not null as ok \gset
select tests.relatar_em(:'ug', 'buraco', 62000) is not null as ok \gset
select tests.em('2026-12-16 12:00-03');
select tests.relatar_em(:'rg', 'buraco', 63000) as pg \gset
select is((select em_observacao from perfis where id = :'ug'), false, 'grupinho: conta segue fora de observação');
select is(pg_temp.sortear(:'ug', 63000), null, 'conta que relatou junto com o relator em 3 problemas não é perguntada');

-- conta em observação, sem apelido ou anônima: null
select pg_temp.pendente('buraco', 55000) as p8 \gset
select pg_temp.conta() as u8obs \gset
update perfis set em_observacao = true, observacao_desde = app.agora() where id = :'u8obs';
select is(pg_temp.sortear(:'u8obs', 55000), null, 'conta em observação: null');
select pg_temp.conta() as u8sem \gset
update perfis set apelido = null where id = :'u8sem';
select is(pg_temp.sortear(:'u8sem', 55000), null, 'conta sem apelido: null');
select tests.criar_usuario('per_semmail', false, '2026-12-01 12:00-03') as u8mail \gset
select is(pg_temp.sortear(:'u8mail', 55000), null, 'conta sem e-mail confirmado: null');
select tests.como_anon();
select is(sortear_pergunta(tests.lat(55000), tests.lng()), null, 'anônima: null');
select tests.como_admin_db();
select pg_temp.conta() as u8 \gset
select tests.como(:'u8');
select throws_ok($$ select sortear_pergunta(null, null) $$, 'P0001', 'localizacao_invalida', 'posição nula: localizacao_invalida');
select tests.como_admin_db();

-- fora do raio (200 m): null
select pg_temp.pendente('buraco', 56000) as p9 \gset
select pg_temp.conta() as u9 \gset
select is(pg_temp.sortear(:'u9', 56200), null, 'fora do raio (200 m): null');

-- devolve o mais próximo e só um
select pg_temp.pendente('buraco', 57100) as p10b \gset
select pg_temp.pendente('lixo_entulho', 57050) as p10a \gset
select pg_temp.conta() as u10 \gset
select pg_temp.sortear(:'u10', 57000) as r10 \gset
select is((:'r10'::jsonb)->>'problema_id', :'p10a', 'devolve o mais próximo');
select is((select count(*)::int from sorteios where usuario_id = :'u10'), 1, 'e só um (o mais longe fica sem sorteio)');

-- pergunta aberta é devolvida de novo na segunda chamada
select is(pg_temp.sortear(:'u10', 57000)->>'id', (:'r10'::jsonb)->>'id', 'pergunta aberta é devolvida de novo na segunda chamada');

-- dispensar faz a próxima chamada não devolver a mesma
select pg_temp.conta() as u_outro \gset
select tests.como(:'u_outro');
select throws_ok(format('select dispensar_pergunta(%L)', (:'r10'::jsonb)->>'id'), 'P0001', 'nao_encontrado',
                 'dispensar: só o dono');
select tests.como_admin_db();
select pg_temp.dispensar(:'u10', ((:'r10'::jsonb)->>'id')::uuid);
select is(pg_temp.sortear(:'u10', 57000)->>'problema_id', :'p10b', 'dispensar faz a próxima chamada não devolver a mesma');

-- limite de 5 por dia
select pg_temp.pendente('buraco', 58000) is not null as ok \gset
select pg_temp.pendente('mato_alto', 58000) is not null as ok \gset
select pg_temp.pendente('iluminacao', 58000) is not null as ok \gset
select pg_temp.pendente('lixo_entulho', 58000) is not null as ok \gset
select pg_temp.pendente('calcada', 58000) is not null as ok \gset
select pg_temp.pendente('sinalizacao', 58000) is not null as ok \gset
select pg_temp.conta() as u12 \gset
create function pg_temp.cinco(p_u uuid) returns int language plpgsql as $$
declare
  v jsonb;
  n int := 0;
begin
  for i in 1..5 loop
    v := pg_temp.sortear(p_u, 58000);
    if v is not null then
      n := n + 1;
      perform pg_temp.dispensar(p_u, (v->>'id')::uuid);
    end if;
  end loop;
  return n;
end $$;
select is(pg_temp.cinco(:'u12'), 5, 'limite: as 5 primeiras viram pergunta');
select is(pg_temp.sortear(:'u12', 58000), null, 'limite de 5 por dia');

-- pendente visto (não sorteado) e depois publicado no mesmo ciclo: pergunta continua, uma vez
update config set valor = 0 where chave = 'sorteio_chance_pct';
select pg_temp.pendente('buraco', 64000) as pt \gset
select pg_temp.conta() as ut \gset
select is(pg_temp.sortear(:'ut', 64000), null, 'tipo: pendente, chance 0, par publicar não sorteado');
update problemas set status = 'aberto', publicado_em = app.agora() where id = :'pt';
update config set valor = 100 where chave = 'sorteio_chance_pct';
select coalesce(pg_temp.sortear(:'ut', 64000), 'null') as rt \gset
select is((:'rt'::jsonb)->>'problema_id', :'pt', 'tipo: depois de aberto, o mesmo par recebe pergunta');
select is((:'rt'::jsonb)->>'tipo', 'continua', 'tipo: a pergunta é do tipo continua');
select pg_temp.dispensar(:'ut', ((:'rt'::jsonb)->>'id')::uuid);
select is(pg_temp.sortear(:'ut', 64000), null, 'tipo: continua só uma vez no ciclo');
select is((select count(*)::int from sorteios where usuario_id = :'ut' and problema_id = :'pt'), 2,
          'tipo: uma linha publicar e uma continua');

-- pendente sorteado (publicar) e depois publicado: também recebe continua
select pg_temp.pendente('mato_alto', 65000) as pt2 \gset
select pg_temp.conta() as ut2 \gset
select coalesce(pg_temp.sortear(:'ut2', 65000), 'null') as rt2 \gset
select is((:'rt2'::jsonb)->>'tipo', 'publicar', 'tipo: pendente sorteado vira publicar');
select pg_temp.dispensar(:'ut2', ((:'rt2'::jsonb)->>'id')::uuid);
update problemas set status = 'aberto', publicado_em = app.agora() where id = :'pt2';
select is(pg_temp.sortear(:'ut2', 65000)->>'tipo', 'continua', 'tipo: sorteado como publicar recebe continua depois de aberto');

-- chance_sorteio: 50 normal, 100 conta antiga com relato, 100 pendente com 7 dias
update config set valor = 50 where chave = 'sorteio_chance_pct';
select pg_temp.pendente('buraco', 59000) as p14 \gset
select pg_temp.conta() as u14 \gset
select is(app.chance_sorteio(:'u14', :'p14'), 50, 'chance_sorteio: 50 normal');
select pg_temp.conta('2026-01-01 12:00-03') as u14old \gset
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos)
values (:'u14old', :'p_ab', 1, 'relato', 10);
select is(app.chance_sorteio(:'u14old', :'p14'), 75, 'chance_sorteio: dobrada até o teto (75) para conta antiga com relato');
select tests.em('2026-12-23 12:01-03');
select is(app.chance_sorteio(:'u14', :'p14'), 100, 'chance_sorteio: 100 pendente com 7 dias');
select tests.em('2026-12-16 12:00-03');

-- sorteios sem grant para anon/authenticated
select ok(not has_table_privilege('anon', 'public.sorteios', 'select,insert,update,delete')
          and not has_table_privilege('authenticated', 'public.sorteios', 'select,insert,update,delete'),
          'sorteios sem grant para anon/authenticated');

-- anon não lê sorteio_chance_pct em config, mas lê confirmacoes_sorteadas_publicar
select tests.como_anon();
select is((select count(*)::int from config where chave in ('sorteio_chance_pct', 'sorteio_max_dia',
             'sorteio_validade_min', 'nao_para_descartar', 'nao_para_analise', 'dias_ampliar_sorteio',
             'dias_limpar_sorteios')), 0, 'anon não lê as chaves do sorteio');
select is((select valor from config where chave = 'confirmacoes_sorteadas_publicar'), 2::numeric,
          'anon lê confirmacoes_sorteadas_publicar');
select tests.como_admin_db();

select * from finish();
rollback;
