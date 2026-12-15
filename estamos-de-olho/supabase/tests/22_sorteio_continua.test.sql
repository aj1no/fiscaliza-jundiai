begin;
\ir _helpers.psql
select plan(68);

update config set valor = 1 where chave = 'validacao_sorteio';
update config set valor = 3 where chave = 'relatos_para_publicar';
update config set valor = 100 where chave = 'sorteio_chance_pct';
select tests.em('2026-12-16 12:00-03');

-- Contas criadas com 1 hora de distância entre si (nenhuma regra de sequência de contas).
create sequence pg_temp.contas_seq;
create function pg_temp.conta() returns uuid language sql as $$
  select tests.criar_usuario('per_' || substr(gen_random_uuid()::text, 1, 8), true,
                             '2026-06-01 12:00-03'::timestamptz
                             + make_interval(hours => nextval('pg_temp.contas_seq')::int))
$$;

-- Aberto em p_norte_m, aberto pela regra antiga por 3 relatores antigos de épocas diferentes.
create function pg_temp.aberto(p_norte_m float8) returns uuid language plpgsql as $$
declare
  v_id uuid;
  v_chave numeric := app.cfg('validacao_sorteio');
begin
  update config set valor = 0 where chave = 'validacao_sorteio';
  v_id := tests.relatar_em(tests.criar_usuario('ra_' || substr(gen_random_uuid()::text, 1, 8), true, '2026-01-01 12:00-03'),
                           'buraco', p_norte_m);
  perform tests.relatar_em(tests.criar_usuario('rb_' || substr(gen_random_uuid()::text, 1, 8), true, '2026-02-01 12:00-03'),
                           'buraco', p_norte_m);
  perform tests.relatar_em(tests.criar_usuario('rc_' || substr(gen_random_uuid()::text, 1, 8), true, '2026-03-01 12:00-03'),
                           'buraco', p_norte_m);
  update config set valor = v_chave where chave = 'validacao_sorteio';
  if (select status from problemas where id = v_id) <> 'aberto' then
    raise exception 'aberto: nao abriu';
  end if;
  return v_id;
end $$;

-- Avança o relógio 1 minuto (as respostas ficam em ordem de respondida_em).
create function pg_temp.tick() returns void language sql as $$
  select tests.em(current_setting('app.agora_teste')::timestamptz + interval '1 minute')
$$;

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

-- Um minuto depois, conta nova sorteada no ponto e já respondendo; devolve o status.
create function pg_temp.resp(p_norte_m float8, p_resposta text) returns text language plpgsql as $$
declare u uuid := pg_temp.conta();
begin
  perform pg_temp.tick();
  return pg_temp.responder(u, pg_temp.sortear(u, p_norte_m), p_resposta, p_norte_m);
end $$;

create function pg_temp.analise(p uuid) returns text language sql as $$
  select case when em_analise then coalesce(analise_motivo, '?') else 'nao' end from problemas where id = p
$$;

create function pg_temp.status(p uuid) returns text language sql as $$
  select status::text from problemas where id = p
$$;

select tests.criar_usuario('adm22', true, '2026-01-01 12:00-03') as adm \gset
update perfis set admin = true where id = :'adm';

-- ---------------------------------------------------------------------------------------------
-- estrutura
select has_column('public', 'problemas', 'verificacao_zerada_em', 'problemas.verificacao_zerada_em existe');
select is((select schedule from cron.job where jobname = 'limpar-sorteios'), '30 6 * * *',
          'limpar-sorteios agendado às 30 6 * * *');

-- ===== chave 0: o sorteio fica todo desligado =====
select pg_temp.aberto(-12500) as p0 \gset
select pg_temp.conta() as k1 \gset
select pg_temp.sortear(:'k1', -12500) as qk1 \gset
update config set valor = 0 where chave = 'validacao_sorteio';
select pg_temp.conta() as k2 \gset
select is(pg_temp.sortear(:'k2', -12500), null, 'chave 0: sortear_pergunta devolve null');
select tests.como(:'k1');
select throws_ok(format('select responder_pergunta(%L, %L, %s, %s)', :'qk1', 'nao', tests.lat(-12500), tests.lng()),
                 'P0001', 'status_invalido', 'chave 0: responder_pergunta é status_invalido');
select tests.como_admin_db();
select is((select resposta from sorteios where id = :'qk1'), null, 'chave 0: a resposta não é gravada');
update config set valor = 1 where chave = 'validacao_sorteio';

-- ===== 3 não seguidos: em análise verificacao =====
select pg_temp.aberto(-11500) as p1 \gset
select is(pg_temp.resp(-11500, 'nao'), 'aberto', '1 não: segue aberto');
select pg_temp.resp(-11500, 'nao') is not null as ok \gset
select is(pg_temp.analise(:'p1'), 'nao', '2 não seguidos: ainda não entra em análise');
-- pergunta sorteada antes de o problema entrar em verificação
select pg_temp.conta() as atr \gset
select pg_temp.sortear(:'atr', -11500) as qatr \gset
select is(pg_temp.resp(-11500, 'nao'), 'aberto', '3 não seguidos: continua aberto');
select is(pg_temp.analise(:'p1'), 'verificacao', '3 não seguidos: em análise verificacao');
select is(app.nao_seguidos(:'p1'), 3, 'nao_seguidos = 3');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p1'
            and tipo in ('confirmacao_sorteada', 'verificacao_sorteada')), 0,
          'entrar em análise não dá pontos');

-- em verificação não recebe novas perguntas
select pg_temp.conta() as nova \gset
select is(pg_temp.sortear(:'nova', -11500), null, 'em verificação não recebe novas perguntas');
select tests.como(:'atr');
select throws_ok(format('select responder_pergunta(%L, %L, %s, %s)', :'qatr', 'sim', tests.lat(-11500), tests.lng()),
                 'P0001', 'status_invalido', 'em verificação: pergunta sorteada antes é status_invalido');
select tests.como_admin_db();
select is((select resposta from sorteios where id = :'qatr'), null, 'em verificação: resposta atrasada não é gravada');

-- em verificação ainda pode ser resolvido por 3 confirmações voluntárias
select tests.criar_usuario('cf1', true, '2026-04-01 12:00-03') as cf1 \gset
select tests.criar_usuario('cf2', true, '2026-05-01 12:00-03') as cf2 \gset
select tests.criar_usuario('cf3', true, '2026-06-01 09:00-03') as cf3 \gset
select tests.confirmar_em(:'cf1', :'p1') is not null as ok \gset
select tests.confirmar_em(:'cf2', :'p1') is not null as ok \gset
select is(tests.confirmar_em(:'cf3', :'p1')::text, 'resolvido',
          'em verificação ainda pode ser resolvido por 3 confirmações voluntárias');
select is(pg_temp.analise(:'p1'), 'nao', 'resolvido por confirmações: sai da análise');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p1'
            and tipo = 'verificacao_sorteada' and pontos = 5), 3,
          'resolvido por confirmações: +5 para quem disse não');

-- ===== não, não, sim, não: não entra em análise =====
select pg_temp.aberto(-10500) as p2 \gset
select pg_temp.resp(-10500, 'nao') is not null as ok \gset
select pg_temp.resp(-10500, 'nao') is not null as ok \gset
select pg_temp.resp(-10500, 'sim') is not null as ok \gset
select pg_temp.resp(-10500, 'nao') is not null as ok \gset
select is(pg_temp.analise(:'p2'), 'nao', 'não, não, sim, não: não entra em análise');
select is(app.nao_seguidos(:'p2'), 1, 'não, não, sim, não: nao_seguidos = 1');
select pg_temp.resp(-10500, 'nao') is not null as ok \gset
select pg_temp.resp(-10500, 'nao') is not null as ok \gset
select is(pg_temp.analise(:'p2'), 'verificacao', 'depois do sim, 3 não novos: em análise');

-- ===== nao_sei não quebra a sequência =====
select pg_temp.aberto(-9500) as p3 \gset
select pg_temp.resp(-9500, 'nao') is not null as ok \gset
select pg_temp.resp(-9500, 'nao_sei') is not null as ok \gset
-- pergunta sorteada e não respondida também não quebra
select pg_temp.sortear(pg_temp.conta(), -9500) is not null as ok \gset
select pg_temp.resp(-9500, 'nao') is not null as ok \gset
select is(pg_temp.analise(:'p3'), 'nao', 'não, não sei, não: 2 não, sem análise');
select pg_temp.resp(-9500, 'nao') is not null as ok \gset
select is(pg_temp.analise(:'p3'), 'verificacao', 'nao_sei não quebra a sequência');

-- ===== admin continua: sai da análise e precisa de 3 não novos =====
select pg_temp.aberto(-8500) as p4 \gset
select pg_temp.conta() as sim4 \gset
select pg_temp.tick();
select pg_temp.responder(:'sim4', pg_temp.sortear(:'sim4', -8500), 'sim', -8500) is not null as ok \gset
select pg_temp.resp(-8500, 'nao') is not null as ok \gset
select pg_temp.resp(-8500, 'nao') is not null as ok \gset
select pg_temp.resp(-8500, 'nao') is not null as ok \gset
select is(pg_temp.analise(:'p4'), 'verificacao', 'admin continua: antes, em análise');
select tests.como(:'adm');
select is(admin_decidir_verificacao(:'p4', 'continua')::text, 'aberto', 'admin continua: segue aberto');
select tests.como_admin_db();
select is(pg_temp.analise(:'p4'), 'nao', 'admin continua: sai da análise');
select isnt((select verificacao_zerada_em from problemas where id = :'p4'), null,
            'admin continua: grava verificacao_zerada_em');
select is(app.nao_seguidos(:'p4'), 0, 'admin continua: a contagem zera');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p4' and usuario_id = :'sim4'
            and tipo = 'verificacao_sorteada' and pontos = 5), 1,
          'admin continua: +5 verificacao_sorteada para quem disse sim');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p4' and tipo = 'confirmacao_sorteada'),
          0, 'admin continua: nenhum confirmacao_sorteada');
select pg_temp.resp(-8500, 'nao') is not null as ok \gset
select pg_temp.resp(-8500, 'nao') is not null as ok \gset
select is(pg_temp.analise(:'p4'), 'nao', 'admin continua: 2 não novos não bastam');
select pg_temp.resp(-8500, 'nao') is not null as ok \gset
select is(pg_temp.analise(:'p4'), 'verificacao', 'admin continua: precisa de 3 não novos');

-- ===== admin resolvido: status resolvido e +5 para quem disse não =====
select pg_temp.aberto(-7500) as p5 \gset
select pg_temp.resp(-7500, 'nao') is not null as ok \gset
select pg_temp.resp(-7500, 'nao') is not null as ok \gset
select pg_temp.resp(-7500, 'nao') is not null as ok \gset
select tests.como(:'adm');
select is(admin_decidir_verificacao(:'p5', 'resolvido')::text, 'resolvido', 'admin resolvido: status resolvido');
select tests.como_admin_db();
select is(pg_temp.analise(:'p5'), 'nao', 'admin resolvido: sai da análise');
select is((select count(*)::int from eventos where problema_id = :'p5' and tipo = 'resolvido'), 1,
          'admin resolvido: evento resolvido');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p5'
            and tipo = 'verificacao_sorteada' and pontos = 5), 3,
          'admin resolvido: +5 para quem disse não');
-- o recálculo (relator em observação) não reabre o que o admin resolveu sem confirmações
select app.colocar_em_observacao((select usuario_id from relatos where problema_id = :'p5' order by criado_em limit 1),
                                 'rajada', '{}') is not null as ok \gset
select is(pg_temp.status(:'p5'), 'resolvido', 'admin resolvido: o recálculo não reabre');

-- ===== admin falso: status expirado =====
select pg_temp.aberto(-6500) as p6 \gset
select pg_temp.resp(-6500, 'nao') is not null as ok \gset
select pg_temp.resp(-6500, 'nao') is not null as ok \gset
select pg_temp.resp(-6500, 'nao') is not null as ok \gset
select tests.como(:'adm');
select is(admin_decidir_verificacao(:'p6', 'falso')::text, 'expirado', 'admin falso: status expirado');
select tests.como_admin_db();
select is((select count(*)::int from eventos where problema_id = :'p6' and tipo = 'expirado'), 1,
          'admin falso: evento expirado');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p6'
            and tipo = 'verificacao_sorteada' and pontos = 5), 3,
          'admin falso: +5 para quem disse não');
select is(pg_temp.analise(:'p6'), 'nao', 'admin falso: sai da análise');

-- ===== decisão inválida e não-admin: erro =====
select pg_temp.aberto(-5500) as p7 \gset
select pg_temp.resp(-5500, 'nao') is not null as ok \gset
select pg_temp.resp(-5500, 'nao') is not null as ok \gset
select pg_temp.resp(-5500, 'nao') is not null as ok \gset
select tests.como(:'adm');
select throws_ok(format('select admin_decidir_verificacao(%L, %L)', :'p7', 'talvez'),
                 'P0001', 'decisao_invalida', 'decisão inválida: decisao_invalida');
select tests.como_admin_db();
select pg_temp.conta() as comum \gset
select tests.como(:'comum');
select throws_ok(format('select admin_decidir_verificacao(%L, %L)', :'p7', 'continua'),
                 'P0001', 'sem_permissao', 'não-admin: sem_permissao');
select tests.como_admin_db();
select is(pg_temp.analise(:'p7'), 'verificacao', 'erros não mexem na análise');

-- fora de análise por verificação: nao_em_analise
select pg_temp.aberto(-5000) as p8 \gset
select tests.como(:'adm');
select throws_ok(format('select admin_decidir_verificacao(%L, %L)', :'p8', 'continua'),
                 'P0001', 'nao_em_analise', 'aberto fora de análise: nao_em_analise');
select tests.como_admin_db();
update problemas set em_analise = true, analise_motivo = 'resolucao' where id = :'p8';
select tests.como(:'adm');
select throws_ok(format('select admin_decidir_verificacao(%L, %L)', :'p8', 'continua'),
                 'P0001', 'nao_em_analise', 'em análise por resolucao: nao_em_analise');
-- admin_decidir_analise não decide verificação (a recusa marcaria analise_recusada_em)
select throws_ok(format('select admin_decidir_analise(%L, false)', :'p7'),
                 'P0001', 'motivo_invalido', 'admin_decidir_analise com motivo verificacao: motivo_invalido');
select tests.como_admin_db();

-- admin_listar_em_analise traz o motivo verificacao com os não seguidos
select tests.como(:'adm');
select is((select motivo || ':' || contribuicoes from admin_listar_em_analise() where problema_id = :'p7'),
          'verificacao:3', 'admin_listar_em_analise: motivo verificacao, contribuicoes = nao_seguidos');
select tests.como_admin_db();

-- ===== detalhe mostra em_verificacao só para esse motivo =====
select pg_temp.conta() as leitor \gset
select tests.como(:'leitor');
select is((detalhe_problema(:'p7')->>'em_verificacao')::boolean, true, 'detalhe: em_verificacao no motivo verificacao');
select is((detalhe_problema(:'p8')->>'em_verificacao')::boolean, false, 'detalhe: em análise por resolucao não aparece');
select is((detalhe_problema(:'p0')->>'em_verificacao')::boolean, false, 'detalhe: fora de análise, false');
select tests.como_admin_db();

-- ===== sim continua conta como visto =====
select pg_temp.aberto(-4500) as p9 \gset
select pg_temp.conta() as v1 \gset
select pg_temp.tick();
select is(pg_temp.responder(:'v1', pg_temp.sortear(:'v1', -4500), 'sim', -4500), 'aberto', 'sim continua: segue aberto');
select is((select count(*)::int from vistos where problema_id = :'p9' and usuario_id = :'v1' and dia = app.hoje()), 1,
          'sim continua conta como visto');
-- já viu hoje: sem erro e sem visto a mais
select pg_temp.conta() as v2 \gset
select tests.como(:'v2');
select eu_tambem_vi(:'p9') is not null as ok \gset
select tests.como_admin_db();
select pg_temp.tick();
select is(pg_temp.responder(:'v2', pg_temp.sortear(:'v2', -4500), 'sim', -4500), 'aberto',
          'sim continua de quem já viu hoje: sem erro');
select is((select count(*)::int from vistos where problema_id = :'p9' and usuario_id = :'v2'), 1,
          'sim continua de quem já viu hoje: um visto só');
-- no limite diário de vistos: sem erro, a resposta vale e não há visto
update config set valor = 0 where chave = 'limite_vistos_dia';
select pg_temp.conta() as v3 \gset
select pg_temp.tick();
select pg_temp.sortear(:'v3', -4500) as qv3 \gset
select is(pg_temp.responder(:'v3', :'qv3', 'sim', -4500), 'aberto', 'sim continua no limite de vistos: sem erro');
select is((select count(*)::int from vistos where problema_id = :'p9' and usuario_id = :'v3'), 0,
          'sim continua no limite de vistos: não grava visto');
select is((select resposta from sorteios where id = :'qv3'), 'sim', 'sim continua no limite de vistos: a resposta vale');
update config set valor = 20 where chave = 'limite_vistos_dia';
-- não não vira visto
select pg_temp.conta() as v4 \gset
select pg_temp.tick();
select pg_temp.responder(:'v4', pg_temp.sortear(:'v4', -4500), 'nao', -4500) is not null as ok \gset
select is((select count(*)::int from vistos where usuario_id = :'v4'), 0, 'não continua não conta como visto');
-- o visto de um sim continua passa pelas regras na hora, como eu_tambem_vi (rajada com 1 ação)
update config set valor = 1 where chave = 'obs_rajada_acoes';
select pg_temp.conta() as v5 \gset
select pg_temp.tick();
select pg_temp.responder(:'v5', pg_temp.sortear(:'v5', -4500), 'sim', -4500) is not null as ok \gset
select is((select em_observacao from perfis where id = :'v5'), true, 'sim continua: o visto passa pelas regras na hora');
update config set valor = 5 where chave = 'obs_rajada_acoes';

-- ===== não anteriores ao "continua" do admin não ganham pontos na resolução =====
create function pg_temp.resp_u(p_norte_m float8, p_resposta text) returns uuid language plpgsql as $$
declare u uuid := pg_temp.conta();
begin
  perform pg_temp.tick();
  perform pg_temp.responder(u, pg_temp.sortear(u, p_norte_m), p_resposta, p_norte_m);
  return u;
end $$;
select pg_temp.aberto(-3500) as p10 \gset
select pg_temp.resp_u(-3500, 'nao') as z1 \gset
select pg_temp.resp_u(-3500, 'nao') as z2 \gset
select pg_temp.resp_u(-3500, 'nao') as z3 \gset
select tests.como(:'adm');
select is(admin_decidir_verificacao(:'p10', 'continua')::text, 'aberto', 'continua antes da resolução');
select tests.como_admin_db();
select pg_temp.resp_u(-3500, 'nao') as z4 \gset
select tests.criar_usuario('cf4', true, '2026-04-15 12:00-03') as cf4 \gset
select tests.criar_usuario('cf5', true, '2026-05-15 12:00-03') as cf5 \gset
select tests.criar_usuario('cf6', true, '2026-06-01 06:00-03') as cf6 \gset
select tests.confirmar_em(:'cf4', :'p10') is not null as ok \gset
select tests.confirmar_em(:'cf5', :'p10') is not null as ok \gset
select is(tests.confirmar_em(:'cf6', :'p10')::text, 'resolvido', 'resolvido por confirmações depois do continua');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p10' and tipo = 'verificacao_sorteada'
            and usuario_id in (:'z1', :'z2', :'z3')), 0,
          'não anteriores ao continua do admin não ganham +5 na resolução');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p10' and tipo = 'verificacao_sorteada'
            and usuario_id = :'z4' and pontos = 5), 1,
          'não posterior ao continua do admin ganha +5 na resolução');

-- ===== recálculo (observação) com a verificação =====
-- (sem confirmações de resolução: antes, o recálculo de um aberto tirava qualquer análise)
select app.recalcular_problema(:'p7');
select is(pg_temp.analise(:'p7'), 'verificacao', 'recálculo: 3 não válidos seguem em verificação');
select app.colocar_em_observacao((select usuario_id from sorteios where problema_id = :'p7' and resposta = 'nao'
                                   order by respondida_em limit 1),
                                 'rajada', '{}') is not null as ok \gset
select is(app.nao_seguidos(:'p7'), 2, 'recálculo: não de conta em observação não conta');
select is(pg_temp.analise(:'p7'), 'nao', 'recálculo: com 2 não válidos sai da verificação');

-- ===== limpar_sorteios apaga só as antigas não sorteadas =====
select pg_temp.conta() as lu \gset
insert into sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, criado_em, expira_em, resposta, respondida_em) values
  (:'lu', :'p0', 1, 'continua', false, '2026-09-01 12:00-03', null, null, null),
  (:'lu', :'p1', 1, 'continua', true, '2026-09-01 12:00-03', '2026-09-01 12:10-03', null, null),
  (:'lu', :'p2', 1, 'continua', true, '2026-09-01 12:00-03', '2026-09-01 12:10-03', 'sim', '2026-09-01 12:05-03'),
  (:'lu', :'p3', 1, 'continua', false, '2026-12-10 12:00-03', null, null, null);
select is(app.limpar_sorteios(), 1, 'limpar_sorteios apaga só as antigas não sorteadas');
select is((select string_agg(problema_id::text, ',' order by problema_id) from sorteios where usuario_id = :'lu'),
          (select string_agg(x::text, ',' order by x) from unnest(array[:'p1', :'p2', :'p3']::uuid[]) x),
          'limpar_sorteios mantém a sorteada sem resposta (dispensada não volta), a respondida e a recente');

select * from finish();
rollback;
