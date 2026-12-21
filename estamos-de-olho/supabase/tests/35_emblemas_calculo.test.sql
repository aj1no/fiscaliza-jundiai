begin;
\ir _helpers.psql
select plan(76);

-- Emblemas calculados no servidor (Tarefa 5): 13 especialidades, metas em app.metas_especialidades,
-- semanas de segunda 00:00 em America/Sao_Paulo (C3) e olhar_atento pela categoria atual.
select tests.em('2026-12-18 12:00-03');

-- Este teste confere o cálculo ao vivo (app.emblemas_de). A cópia guardada (app.emblemas_nivel)
-- e os gatilhos dela têm o teste 37; aqui eles ficam desligados (só nesta transação) para a massa
-- de milhares de contribuições não recalcular a pessoa a cada inserção.
alter table public.pontos_lancamentos disable trigger emblemas_lanc_ins, disable trigger emblemas_lanc_del,
  disable trigger emblemas_lanc_upd;
alter table public.relatos disable trigger emblemas_relato_ins, disable trigger emblemas_relato_del,
  disable trigger emblemas_relato_upd;
alter table public.problemas disable trigger emblemas_problema_upd;
alter table public.perfis disable trigger emblemas_perfil_upd;
alter table app.metas_especialidades disable trigger emblemas_metas;

insert into bairros (nome) values ('Emb A'), ('Emb B');

-- Metas do §7 do MD, escritas aqui à mão para conferir a semente da migração.
create table tests.metas_md (codigo text, nivel int, q int, v int);
insert into tests.metas_md values
  ('primeiro_relato', 1, 1, 0),
  ('cacador_buracos', 1, 3, 0), ('cacador_buracos', 2, 10, 3), ('cacador_buracos', 3, 30, 8),
  ('olho_no_mato', 1, 3, 0), ('olho_no_mato', 2, 10, 3), ('olho_no_mato', 3, 30, 8),
  ('luz_na_rua', 1, 3, 0), ('luz_na_rua', 2, 10, 3), ('luz_na_rua', 3, 30, 8),
  ('rua_limpa', 1, 3, 0), ('rua_limpa', 2, 10, 3), ('rua_limpa', 3, 30, 8),
  ('passo_seguro', 1, 3, 0), ('passo_seguro', 2, 10, 3), ('passo_seguro', 3, 30, 8),
  ('direcao_certa', 1, 3, 0), ('direcao_certa', 2, 10, 3), ('direcao_certa', 3, 30, 8),
  ('guardiao_das_arvores', 1, 2, 0), ('guardiao_das_arvores', 2, 6, 3), ('guardiao_das_arvores', 3, 15, 8),
  ('olho_na_agua', 1, 2, 0), ('olho_na_agua', 2, 6, 3), ('olho_na_agua', 3, 15, 8),
  ('olhar_atento', 1, 3, 0), ('olhar_atento', 2, 10, 3), ('olhar_atento', 3, 30, 8),
  ('fiscal_do_bairro', 1, 5, 0), ('fiscal_do_bairro', 2, 15, 3), ('fiscal_do_bairro', 3, 40, 5),
  ('confirmador', 1, 3, 0), ('confirmador', 2, 10, 3), ('confirmador', 3, 25, 8),
  ('pioneiro', 1, 2, 0), ('pioneiro', 2, 8, 3), ('pioneiro', 3, 20, 6);

create table tests.esp_md (codigo text, ordem int, categoria public.categoria, unica boolean);
insert into tests.esp_md values
  ('cacador_buracos', 1, 'buraco', false), ('olho_no_mato', 2, 'mato_alto', false),
  ('luz_na_rua', 3, 'iluminacao', false), ('primeiro_relato', 4, null, true),
  ('rua_limpa', 5, 'lixo_entulho', false), ('passo_seguro', 6, 'calcada', false),
  ('fiscal_do_bairro', 7, null, false), ('olho_na_agua', 8, 'vazamento_esgoto', false),
  ('guardiao_das_arvores', 9, 'arvore', false), ('confirmador', 10, null, false),
  ('pioneiro', 11, null, false), ('direcao_certa', 12, 'sinalizacao', false),
  ('olhar_atento', 13, 'outros', false);

-- Segunda-feira 05/01/2026 12:00 em São Paulo, mais p_semana semanas e p_i minutos.
create function tests.quando(p_semana int, p_i int) returns timestamptz language sql immutable as $$
  select '2026-01-05 12:00-03'::timestamptz + make_interval(days => 7 * p_semana, mins => p_i)
$$;

-- Problema publicado, relato e lançamento 'relato' de p_u em p_quando.
create function tests.contribuir(p_u uuid, p_cat public.categoria, p_quando timestamptz, p_bairro int default null)
returns uuid language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
  v_ponto geography := ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(random() * 100000)), 4326)::geography;
begin
  insert into problemas (id, categoria, ponto, bairro_id, status, criado_em, publicado_em)
  values (v_id, p_cat, v_ponto, p_bairro, 'aberto', p_quando, p_quando);
  insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em)
  values (v_id, 1, p_u, p_cat, v_ponto, p_quando);
  insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  values (p_u, v_id, 1, 'relato', 10, p_quando);
  return v_id;
end;
$$;

-- Problema resolvido com a confirmação de p_u no ciclo 1.
create function tests.confirmar_sint(p_u uuid, p_quando timestamptz) returns uuid language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into problemas (id, categoria, ponto, status, criado_em, publicado_em, resolvido_em)
  values (v_id, 'calcada', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(random() * 100000)), 4326)::geography,
          'resolvido', p_quando, p_quando, p_quando);
  insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  values (p_u, v_id, 1, 'confirmacao', 3, p_quando);
  return v_id;
end;
$$;

-- Primeira pessoa a relatar: relato, crédito 'relato' e crédito 'pioneiro'.
create function tests.pioneirar(p_u uuid, p_quando timestamptz) returns uuid language plpgsql as $$
declare
  v_id uuid := tests.contribuir(p_u, 'buraco', p_quando);
begin
  insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  values (p_u, v_id, 1, 'pioneiro', 5, p_quando);
  return v_id;
end;
$$;

-- p_n contribuições para p_codigo espalhadas por p_v semanas (no fiscal, p_v categorias num bairro).
create function tests.gerar(p_u uuid, p_codigo text, p_n int, p_v int) returns void language plpgsql as $$
declare
  v_cats public.categoria[] := enum_range(null::public.categoria);
  v_cat public.categoria := (select categoria from tests.esp_md where codigo = p_codigo);
  v_k int;
begin
  for i in 0 .. p_n - 1 loop
    v_k := i % greatest(p_v, 1);
    if p_codigo = 'fiscal_do_bairro' then
      perform tests.contribuir(p_u, v_cats[v_k + 1], tests.quando(0, i), (select id from bairros where nome = 'Emb A'));
    elsif p_codigo = 'confirmador' then
      perform tests.confirmar_sint(p_u, tests.quando(v_k, i));
    elsif p_codigo = 'pioneiro' then
      perform tests.pioneirar(p_u, tests.quando(v_k, i));
    else
      perform tests.contribuir(p_u, v_cat, tests.quando(v_k, i));
    end if;
  end loop;
end;
$$;

create type tests.emb_t as (nivel int, total int, variedade int, prox_quantidade int, prox_variedade int);
create function tests.emb(p_u uuid, p_codigo text) returns tests.emb_t language sql as $$
  select e.nivel, e.total, e.variedade, e.prox_quantidade, e.prox_variedade
    from app.emblemas_de(p_u) e where e.codigo = p_codigo
$$;
create function tests.nivel(p_u uuid, p_codigo text) returns int language sql as $$
  select e.nivel from app.emblemas_de(p_u) e where e.codigo = p_codigo
$$;

-- ===== catálogo, semente e metas =====
select is((select count(*)::int from public.selos), 13, 'selos: 13 códigos (6 antigos + 7 novos)');
select results_eq(
  $$select codigo, nome, descricao from public.selos
     where codigo in ('luz_na_rua','rua_limpa','passo_seguro','direcao_certa','guardiao_das_arvores','olho_na_agua','olhar_atento')
     order by codigo$$,
  $$values
    ('direcao_certa', 'Na direção certa', 'Identifique problemas distintos de sinalização, como placas danificadas ou faixas apagadas. Só valem casos publicados.'),
    ('guardiao_das_arvores', 'Guardião das árvores', 'Relate árvores em risco sem se aproximar do perigo. Só contam ocorrências distintas publicadas.'),
    ('luz_na_rua', 'Luz na rua', 'Identifique pontos de iluminação pública com defeito. Cada problema publicado conta uma vez.'),
    ('olhar_atento', 'Olhar atento', 'Relate problemas que não se encaixam nas demais categorias. Só contam os que permanecerem em “Outro problema” após a revisão.'),
    ('olho_na_agua', 'De olho na água', 'Identifique vazamentos de água ou esgoto. Só contam os casos publicados e distintos.'),
    ('passo_seguro', 'Passo seguro', 'Registre trechos de calçada danificada que atrapalham a passagem. Cada caso publicado conta uma vez.'),
    ('rua_limpa', 'Rua limpa', 'Relate acúmulos de lixo ou entulho em locais diferentes. Só contam os casos publicados.')$$,
  'selos novos: nomes do §7 e descrição da ação de regras.js');
select results_eq(
  $$select codigo, ordem::int, categoria, unica from app.especialidades order by ordem$$,
  $$select codigo, ordem, categoria, unica from tests.esp_md order by ordem$$,
  'especialidades: 13 na ordem da referência, com categoria e única');
select results_eq(
  $$select codigo, nivel::int, quantidade, variedade from app.metas_especialidades order by codigo, nivel$$,
  $$select codigo, nivel, q, v from tests.metas_md order by codigo, nivel$$,
  'metas: as 37 linhas do §7 do MD');
select is((select count(*)::int from app.metas_especialidades), 37, 'metas: 37 linhas');
select throws_ok($$insert into app.metas_especialidades values ('luz_na_rua', 4, 50, 9)$$, '23514', null,
  'metas: nível 4 não existe');
select throws_ok($$insert into app.metas_especialidades values ('pioneiro', 1, 0, 0)$$, '23514', null,
  'metas: quantidade precisa ser positiva');

-- ===== limites de cada uma das 12 linhas de níveis =====
create table tests.casos (ord serial, codigo text, n int, v int, esperado int, u uuid);
insert into tests.casos (codigo, n, v, esperado)
select m.codigo, x.n, x.v, x.esp
  from (select codigo,
               max(q) filter (where nivel = 1) q1,
               max(q) filter (where nivel = 2) q2, max(v) filter (where nivel = 2) v2,
               max(q) filter (where nivel = 3) q3, max(v) filter (where nivel = 3) v3
          from tests.metas_md where codigo <> 'primeiro_relato' group by codigo) m
 cross join lateral (values
   (m.q1 - 1, 1, 0), (m.q1, 1, 1), (m.q1 + 1, 1, 1),
   (m.q2 - 1, m.v2, 1), (m.q2, m.v2 - 1, 1), (m.q2, m.v2, 2), (m.q2 + 1, m.v2 + 1, 2),
   (m.q3 - 1, m.v3, 2), (m.q3, m.v3 - 1, 2), (m.q3, m.v3, 3), (m.q3 + 1, m.v3 + 1, 3)) x(n, v, esp)
 order by m.codigo, x.esp, x.n, x.v;
update tests.casos set u = tests.criar_usuario('caso_' || ord);
do $$ begin perform tests.gerar(u, codigo, n, v) from tests.casos order by ord; end $$;

select is(array_agg(tests.nivel(c.u, c.codigo) order by c.ord), array_agg(c.esperado order by c.ord),
          c.codigo || ': abaixo, na meta e acima em cada nível')
  from tests.casos c group by c.codigo order by c.codigo;

-- ===== exemplos =====
select tests.criar_usuario('ex23') as ex23 \gset
select tests.gerar(:'ex23', 'cacador_buracos', 23, 6);
select is(tests.emb(:'ex23', 'cacador_buracos')::text, '(2,23,6,30,8)',
          '23 buracos em 6 semanas: nível 2, próxima meta 30 e 8 (faltam 7 e 2)');
-- 4 por semana nas semanas 0, 1 e 2: o 10º problema com 3 semanas é i = 8, na semana 2.
select is((select conquistado_em from app.emblemas_de(:'ex23') where codigo = 'cacador_buracos'), tests.quando(2, 8),
          'conquistado_em: a contribuição que fechou o nível 2');

select tests.criar_usuario('ex8') as ex8 \gset
select tests.gerar(:'ex8', 'olho_no_mato', 8, 4);
select is(tests.nivel(:'ex8', 'olho_no_mato'), 1, '8 matos em 4 semanas: nível 1');

select tests.criar_usuario('ex2') as ex2 \gset
select tests.gerar(:'ex2', 'luz_na_rua', 2, 1);
select is(tests.emb(:'ex2', 'luz_na_rua')::text, '(0,2,1,3,0)', '2 iluminações: nível 0, próxima meta 3');
select is((select conquistado_em from app.emblemas_de(:'ex2') where codigo = 'luz_na_rua'), null,
          'nível 0 sem conquistado_em');

select tests.criar_usuario('ex10') as ex10 \gset
select tests.gerar(:'ex10', 'cacador_buracos', 10, 1);
select is(tests.emb(:'ex10', 'cacador_buracos')::text, '(1,10,1,10,3)', '10 buracos na mesma semana: nível 1');

select is((select count(*)::int from app.emblemas_de(:'ex23')), 13, 'emblemas_de: 13 linhas');
select is((select array_agg(codigo order by ord) from (select codigo, row_number() over () ord from app.emblemas_de(:'ex23')) x),
          (select array_agg(codigo order by ordem) from tests.esp_md), 'emblemas_de: na ordem da referência');

-- ===== primeiro relato =====
select tests.criar_usuario('pr1') as pr1 \gset
select tests.criar_usuario('pr4') as pr4 \gset
select tests.criar_usuario('pr25') as pr25 \gset
select tests.gerar(:'pr1', 'rua_limpa', 1, 1);
select tests.gerar(:'pr4', 'rua_limpa', 4, 1);
select tests.gerar(:'pr25', 'rua_limpa', 25, 5);
select is(array[tests.nivel(:'pr1', 'primeiro_relato'), tests.nivel(:'pr4', 'primeiro_relato'),
                tests.nivel(:'pr25', 'primeiro_relato')], array[1, 1, 1], 'primeiro relato: 1, 4 e 25 relatos dão nível 1');
select is(tests.emb(:'pr25', 'primeiro_relato')::text, '(1,25,5,,)', 'primeiro relato: nível máximo sem próxima meta');
select tests.criar_usuario('prpend') as prpend \gset
insert into problemas (id, categoria, ponto, status, criado_em)
values ('00000000-0000-4000-8000-000000000001', 'buraco', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(0)), 4326)::geography,
        'pendente', '2026-12-01 10:00-03');
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em)
values ('00000000-0000-4000-8000-000000000001', 1, :'prpend', 'buraco',
        ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(0)), 4326)::geography, '2026-12-01 10:00-03');
select is(tests.emb(:'prpend', 'primeiro_relato')::text, '(0,0,0,1,0)', 'primeiro relato: pendente sem lançamento dá 0');

-- ===== semanas =====
select tests.criar_usuario('alt') as alt \gset
select count(tests.contribuir(:'alt', 'buraco', tests.quando(2 * (i % 3), i))) from generate_series(0, 9) i;
select is(tests.emb(:'alt', 'cacador_buracos')::text, '(2,10,3,30,8)', 'semanas alternadas contam: 10 em 3 semanas dão nível 2');

select is(app.semana_local('2026-12-28 12:00-03'), app.semana_local('2027-01-03 12:00-03'),
          'virada do ano: 28/12/2026 e 03/01/2027 são a mesma semana');
select is(app.semana_local('2026-12-28 00:00-03'), '2026-12-28'::date, 'semana começa na segunda 28/12');
select tests.criar_usuario('ano') as ano \gset
select tests.contribuir(:'ano', 'buraco', '2026-12-28 12:00-03');
select tests.contribuir(:'ano', 'buraco', '2027-01-03 12:00-03');
select is((tests.emb(:'ano', 'cacador_buracos')).variedade, 1, 'virada do ano: uma semana só');

select is(app.semana_local('2026-12-20 23:59-03'), '2026-12-14'::date, 'domingo 23:59 em São Paulo fica na semana anterior');
select is(app.semana_local('2026-12-21 00:00-03'), '2026-12-21'::date, 'segunda 00:00 em São Paulo abre semana nova');
select is(app.semana_local('2026-12-21 02:30+00'), '2026-12-14'::date, 'segunda 02:30 UTC ainda é domingo em São Paulo');
select tests.criar_usuario('virada') as virada \gset
select tests.contribuir(:'virada', 'buraco', '2026-12-20 23:59-03');
select tests.contribuir(:'virada', 'buraco', '2026-12-21 00:00-03');
select is((tests.emb(:'virada', 'cacador_buracos')).variedade, 2, 'domingo 23:59 e segunda 00:00: duas semanas');
select is((select provolatile from pg_proc where oid = 'app.semana_local(timestamptz)'::regprocedure), 'i'::"char",
          'semana_local é immutable');

-- ===== dedupe, reabertura e reclassificação =====
select tests.criar_usuario('dup') as dup \gset
select tests.contribuir(:'dup', 'buraco', '2026-11-02 12:00-03') as pdup \gset
select throws_ok(format($$insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos)
                          values (%L, %L, 2, 'relato', 10)$$, :'dup', :'pdup'), '23505', null,
                 'crédito duplicado do mesmo problema é recusado');
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos)
values (:'dup', :'pdup', 1, 'pioneiro', 5);
select is((tests.emb(:'dup', 'cacador_buracos')).total, 1, 'crédito duplicado (relato e pioneiro) conta 1');

-- reaberto: novo ciclo, novo relato da mesma pessoa
update problemas set ciclo_atual = 2 where id = :'pdup';
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em)
values (:'pdup', 2, :'dup', 'buraco', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(0)), 4326)::geography, '2026-12-07 12:00-03');
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
values (:'dup', :'pdup', 2, 'relato', 10, '2026-12-07 12:00-03') on conflict do nothing;
select is(tests.emb(:'dup', 'cacador_buracos')::text, '(0,1,1,3,0)', 'problema reaberto conta 1');
select is((select data from app.contribuicoes where usuario_id = :'dup' and codigo = 'cacador_buracos'),
          '2026-11-02 12:00-03'::timestamptz, 'data é o primeiro relato da pessoa no problema');

select tests.criar_usuario('recl') as recl \gset
select tests.gerar(:'recl', 'cacador_buracos', 3, 1);
select is(array[tests.nivel(:'recl', 'cacador_buracos'), tests.nivel(:'recl', 'olhar_atento')], array[1, 0], 'antes: 3 buracos');
update problemas set categoria = 'outros'
 where id = (select min(problema_id::text)::uuid from pontos_lancamentos where usuario_id = :'recl');
select is(array[(tests.emb(:'recl', 'cacador_buracos')).total, (tests.emb(:'recl', 'olhar_atento')).total], array[2, 1],
          'reclassificar de buraco para outros move o crédito para olhar_atento');

-- ===== confirmador e fiscal =====
select tests.criar_usuario('conf') as conf \gset
select tests.gerar(:'conf', 'confirmador', 3, 1);
select is(tests.nivel(:'conf', 'confirmador'), 1, '3 confirmações: nível 1');
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos)
select :'conf', problema_id, 1, 'estorno_confirmacao', -3
  from pontos_lancamentos where usuario_id = :'conf' and tipo = 'confirmacao' limit 1;
select is(tests.emb(:'conf', 'confirmador')::text, '(0,2,1,3,0)', 'estorno de confirmação tira o problema da conta');
select is((select count(*)::int from app.contribuicoes where usuario_id = :'conf' and codigo = 'confirmador'), 2,
          'contribuicoes: só as confirmações ainda válidas');

select tests.criar_usuario('fisc') as fisc \gset
select count(tests.contribuir(:'fisc', (array['buraco', 'calcada']::public.categoria[])[1 + i % 2], tests.quando(i % 9, i),
                        (select id from bairros where nome = 'Emb A')))
  from generate_series(0, 39) i;
select count(tests.contribuir(:'fisc', (array['buraco', 'calcada', 'arvore', 'lixo_entulho', 'outros']::public.categoria[])[1 + i],
                        tests.quando(i, 100 + i), (select id from bairros where nome = 'Emb B')))
  from generate_series(0, 4) i;
select is(tests.emb(:'fisc', 'fiscal_do_bairro')::text, '(1,40,2,15,3)',
          'fiscal: 40 relatos em 2 categorias e 5 em 5 categorias não dão ouro (fica o bairro de maior total)');
select is((select count(*)::int from app.contribuicoes where usuario_id = :'fisc' and codigo = 'fiscal_do_bairro'), 45,
          'fiscal: uma contribuição por problema com bairro');

-- desempate: nível maior vence total maior (15 em 3 categorias contra 20 em 1)
select tests.criar_usuario('fisc_niv') as fisc_niv \gset
select count(tests.contribuir(:'fisc_niv', (array['buraco', 'calcada', 'arvore']::public.categoria[])[1 + i % 3],
                              tests.quando(0, i), (select id from bairros where nome = 'Emb A')))
  from generate_series(0, 14) i;
select count(tests.contribuir(:'fisc_niv', 'buraco', tests.quando(0, 100 + i), (select id from bairros where nome = 'Emb B')))
  from generate_series(0, 19) i;
select is(tests.emb(:'fisc_niv', 'fiscal_do_bairro')::text, '(2,15,3,40,5)',
          'fiscal: nível 2 com 15 relatos vence nível 1 com 20');

-- desempate: com o mesmo total, vence a variedade maior (6 em 2 categorias contra 6 em 3)
select tests.criar_usuario('fisc_var') as fisc_var \gset
select count(tests.contribuir(:'fisc_var', (array['buraco', 'calcada']::public.categoria[])[1 + i % 2],
                              tests.quando(0, i), (select id from bairros where nome = 'Emb A')))
  from generate_series(0, 5) i;
select count(tests.contribuir(:'fisc_var', (array['buraco', 'calcada', 'arvore']::public.categoria[])[1 + i % 3],
                              tests.quando(0, 100 + i), (select id from bairros where nome = 'Emb B')))
  from generate_series(0, 5) i;
select is(tests.emb(:'fisc_var', 'fiscal_do_bairro')::text, '(1,6,3,15,3)',
          'fiscal: mesmo nível e mesmo total, vence a variedade maior');

-- ===== usuários =====
select tests.criar_usuario('ban') as ban \gset
select tests.gerar(:'ban', 'cacador_buracos', 12, 4);
select tests.gerar(:'ban', 'confirmador', 4, 1);
update perfis set banido = true where id = :'ban';
select is((select array[count(*), sum(nivel), sum(total), sum(variedade)]::int[] from app.emblemas_de(:'ban')),
          array[13, 0, 0, 0], 'banido: 13 linhas, tudo 0');

-- selo antigo: 10 confirmações pela regra antiga (9 ciclos de X, 1 de Y, 2 de Z estornados), 2 válidas pela nova
select tests.criar_usuario('antigo') as antigo \gset
select tests.confirmar_sint(:'antigo', '2026-03-01 12:00-03') as px \gset
select tests.confirmar_sint(:'antigo', '2026-04-01 12:00-03') as py \gset
select tests.confirmar_sint(:'antigo', '2026-05-01 12:00-03') as pz \gset
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select :'antigo', :'px', c, 'confirmacao', 3, '2026-03-01 12:00-03'::timestamptz + make_interval(days => c)
  from generate_series(2, 9) c;
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em) values
  (:'antigo', :'pz', 2, 'confirmacao', 3, '2026-05-02 12:00-03'),
  (:'antigo', :'pz', 1, 'estorno_confirmacao', -3, '2026-05-03 12:00-03'),
  (:'antigo', :'pz', 2, 'estorno_confirmacao', -3, '2026-05-03 12:00-03');
select ok(exists(select 1 from app.selos_regra_antiga where usuario_id = :'antigo' and selo = 'confirmador'),
          'regra antiga: 10 confirmações dão o selo');
select is((tests.emb(:'antigo', 'confirmador')).total, 2, 'regra nova: 2 confirmações válidas');
select ok(tests.nivel(:'antigo', 'confirmador') >= 1, 'selo antigo preservado: nível >= 1');
select is((select conquistado_em from app.emblemas_de(:'antigo') where codigo = 'confirmador'),
          '2026-04-01 12:00-03'::timestamptz, 'preservado: conquistado_em é a contribuição mais recente');
select ok(exists(select 1 from app.selos_usuario where usuario_id = :'antigo' and selo = 'confirmador'),
          'app.selos_usuario (nível >= 1) inclui o selo preservado');

-- ===== metas ajustáveis =====
select is(tests.nivel(:'ex2', 'luz_na_rua'), 0, 'metas: 2 iluminações antes da mudança dão 0');
update app.metas_especialidades set quantidade = 2 where codigo = 'luz_na_rua' and nivel = 1;
select is(tests.emb(:'ex2', 'luz_na_rua')::text, '(1,2,1,10,3)', 'metas_alteradas_mudam_nivel: meta 2 sobe 2 iluminações para nível 1');
update app.metas_especialidades set quantidade = 3 where codigo = 'luz_na_rua' and nivel = 1;

-- ===== meus_emblemas e permissões =====
select string_agg(e::text, ';' order by e.codigo) as esp_ex23 from app.emblemas_de(:'ex23') e \gset
select tests.como(:'ex23');
-- (as 7 colunas de emblemas_de; a 8ª, metas, é testada em 38_meus_emblemas_metas)
select is((select string_agg((m.codigo, m.nivel, m.total, m.variedade, m.prox_quantidade, m.prox_variedade, m.conquistado_em)::text, ';' order by m.codigo) from public.meus_emblemas() m), :'esp_ex23',
          'meus_emblemas: as mesmas linhas de app.emblemas_de para auth.uid()');
select throws_ok($$select * from app.especialidades$$, '42501', null, 'authenticated não lê app.especialidades');
select throws_ok($$select * from app.emblemas_de(gen_random_uuid())$$, '42501', null, 'authenticated não chama app.emblemas_de');
select tests.como_admin_db();

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
select throws_ok($$select * from public.meus_emblemas()$$, 'nao_autenticado', 'sem sessão: nao_autenticado');
select tests.como_admin_db();

select tests.como_anon();
select throws_ok($$select * from public.meus_emblemas()$$, '42501', null, 'anon não executa meus_emblemas');
select throws_ok($$select * from app.metas_especialidades$$, '42501', null, 'anon não lê app.metas_especialidades');
select tests.como_admin_db();

select ok(not has_table_privilege('authenticated', 'app.especialidades', 'select')
          and not has_table_privilege('anon', 'app.metas_especialidades', 'select')
          and not has_table_privilege('authenticated', 'app.metas_especialidades', 'update')
          and not has_table_privilege('authenticated', 'app.contribuicoes', 'select')
          and not has_table_privilege('authenticated', 'app.selos_regra_antiga', 'select'),
          'tabelas e visões internas sem grant');
select ok(not has_function_privilege('public', 'public.meus_emblemas()', 'execute')
          and not has_function_privilege('anon', 'public.meus_emblemas()', 'execute')
          and has_function_privilege('authenticated', 'public.meus_emblemas()', 'execute'),
          'meus_emblemas: só authenticated executa');
select ok((select prosecdef from pg_proc where oid = 'public.meus_emblemas()'::regprocedure),
          'meus_emblemas é security definer');
select is((select proconfig from pg_proc where oid = 'public.meus_emblemas()'::regprocedure),
          array['search_path=public, app, extensions, pg_temp'], 'meus_emblemas: search_path fixo');
select is((select array_agg(a order by a) from pg_proc p, unnest(p.proargnames) a
            where p.oid = 'public.meus_emblemas()'::regprocedure and a ~ 'bairro'), null,
          'meus_emblemas não tem coluna de bairro');
select is((select array_agg(a order by n) from pg_proc p, unnest(p.proargnames) with ordinality u(a, n)
            where p.oid = 'public.meus_emblemas()'::regprocedure),
          array['codigo', 'nivel', 'total', 'variedade', 'prox_quantidade', 'prox_variedade', 'conquistado_em', 'metas'],
          'meus_emblemas: colunas do contrato');

-- ===== desempenho: 10 mil lançamentos sintéticos =====
-- 9 mil problemas e 10 mil lançamentos no banco. A pessoa lida é a mais ativa: 1000 lançamentos
-- (900 relatos em 9 categorias e 5 bairros, mais 100 de pioneiro e confirmação), mais de 3 vezes o
-- necessário para o ouro em tudo. Os outros 9 mil ficam com 50 pessoas.
select tests.criar_usuario('pesado') as pesado \gset
create table tests.outros_u as select tests.criar_usuario('outro_' || g) id, g from generate_series(1, 50) g;
create table tests.massa as
select gen_random_uuid() id, s.g,
       (enum_range(null::public.categoria))[1 + s.g % 9] cat,
       '2025-01-06 12:00-03'::timestamptz + make_interval(hours => s.g * 3) quando,
       case when s.g <= 900 then :'pesado'::uuid else o.id end u
  from generate_series(1, 9000) s(g)
  join tests.outros_u o on o.g = 1 + s.g % 50;
insert into problemas (id, categoria, ponto, bairro_id, status, criado_em, publicado_em)
select id, cat, ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(g)), 4326)::geography,
       (select min(id) from bairros) + g % 5, 'aberto', quando, quando from tests.massa;
insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em)
select id, 1, u, cat, ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(g)), 4326)::geography, quando from tests.massa;
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select u, id, 1, 'relato', 10, quando from tests.massa;
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select u, id, 1, case when g % 2 = 0 then 'pioneiro' else 'confirmacao' end, 5, quando from tests.massa where g % 9 = 0;
analyze problemas; analyze relatos; analyze pontos_lancamentos;
select is((select count(*)::int from pontos_lancamentos where problema_id in (select id from tests.massa)), 10000,
          'desempenho: 10 mil lançamentos sintéticos');
-- Segunda pessoa, com níveis mistos: ouro, prata, menta, um 0 com selo antigo (confirmador, pela
-- regra dos 10 num problema só) e várias especialidades em 0 que passam por app.tem_selo_antigo.
select tests.criar_usuario('misto') as misto \gset
select tests.gerar(:'misto', 'cacador_buracos', 31, 8);
select tests.gerar(:'misto', 'olho_no_mato', 12, 3);
select tests.gerar(:'misto', 'rua_limpa', 3, 1);
select tests.gerar(:'misto', 'guardiao_das_arvores', 1, 1);
select tests.confirmar_sint(:'misto', '2026-02-01 12:00-03') as pmisto \gset
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select :'misto', :'pmisto', c, 'confirmacao', 3, '2026-02-01 12:00-03'::timestamptz + make_interval(days => c)
  from generate_series(2, 10) c;
analyze pontos_lancamentos;
select is((select string_agg(codigo || ':' || nivel, ' ' order by codigo) from app.emblemas_de(:'misto')),
          'cacador_buracos:3 confirmador:1 direcao_certa:0 fiscal_do_bairro:0 guardiao_das_arvores:0 luz_na_rua:0 '
          'olhar_atento:0 olho_na_agua:0 olho_no_mato:2 passo_seguro:0 pioneiro:0 primeiro_relato:1 rua_limpa:1',
          'desempenho: a pessoa de níveis mistos tem ouro, prata, menta, selo antigo e zeros');

-- 5 leituras de cada pessoa (uma de aquecimento antes); vale o mínimo, cada amostra sai no diag.
create table tests.amostras (quem text, n int, ms numeric);
do $$
declare
  v_t0 timestamptz;
  v_u uuid;
  v_quem text;
begin
  foreach v_quem in array array['pesado', 'misto'] loop
    select id into v_u from perfis where apelido = v_quem;
    perform count(*) from app.emblemas_de(v_u);
    for i in 1 .. 5 loop
      v_t0 := clock_timestamp();
      perform count(*) from app.emblemas_de(v_u);
      insert into tests.amostras values (v_quem, i, extract(epoch from clock_timestamp() - v_t0) * 1000);
    end loop;
  end loop;
end;
$$;
select diag('emblemas_de (' || quem || ', 10 mil lançamentos no banco) amostra ' || n || ': ' || round(ms, 3) || ' ms')
  from tests.amostras order by quem desc, n;
select ok((select min(ms) from tests.amostras where quem = 'pesado') < 50,
          'desempenho: pessoa mais ativa (1000 lançamentos), mínimo de 5 leituras abaixo de 50 ms');
select ok((select min(ms) from tests.amostras where quem = 'misto') < 50,
          'desempenho: pessoa de níveis mistos, mínimo de 5 leituras abaixo de 50 ms');

select * from finish();
rollback;
