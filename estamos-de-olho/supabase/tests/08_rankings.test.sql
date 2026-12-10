begin;
\ir _helpers.psql
select plan(38);

update config set valor = 3 where chave = 'relatos_para_publicar';
update config set valor = 20 where chave = 'verificado_relatos';
update config set valor = 30 where chave = 'verificado_dias';
select tests.em('2026-12-10 15:00+00');

insert into bairros (nome) values ('Teste'), ('Pool');

create function tests.mk_problema(p_cat public.categoria, p_bairro text, p_status public.status_problema default 'aberto')
returns uuid language plpgsql as $$
declare v_id uuid := gen_random_uuid();
begin
  insert into problemas (id, categoria, ponto, bairro_id, status, criado_em)
  values (v_id, p_cat, ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(random() * 100000)), 4326)::geography,
          (select id from bairros where nome = p_bairro), p_status, app.agora());
  return v_id;
end;
$$;

-- lança p_n lançamentos do tipo p_tipo para p_uid, nos primeiros p_n problemas do pool
create table tests.pool (n serial, id uuid);
insert into tests.pool (id) select tests.mk_problema('buraco', 'Pool') from generate_series(1, 20);
create function tests.lancar(p_uid uuid, p_tipo text, p_n int, p_pontos int default 10, p_em timestamptz default null)
returns void language sql as $$
  insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  select p_uid, id, 1, p_tipo, p_pontos, coalesce(p_em, app.agora()) from tests.pool where n <= p_n
$$;

-- ===== tempo de resolução por ciclo =====
select tests.mk_problema('calcada', 'Teste', 'resolvido') as pa \gset
insert into ciclos (problema_id, numero, inicio, fim) values
  (:'pa', 1, '2026-01-01 12:00+00', '2026-01-11 12:00+00'),
  (:'pa', 2, '2026-02-01 12:00+00', '2026-02-05 12:00+00');
select tests.mk_problema('calcada', 'Teste', 'aberto') as pb \gset
insert into ciclos (problema_id, numero, inicio) values (:'pb', 1, '2026-12-01 12:00+00');
-- pendente não conta
select tests.mk_problema('calcada', 'Teste', 'pendente');
-- sem bairro
insert into problemas (categoria, ponto, bairro_id, status)
values ('arvore', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(0)), 4326)::geography, null, 'aberto');

select is((select tempo_medio_resolucao_dias from ranking_bairros where bairro = 'Teste'), 7.0::numeric(6,1), 'tempo médio por ciclo');
select is((select ciclos_resolvidos from ranking_bairros where bairro = 'Teste'), 2, 'ciclos resolvidos');
select is((select abertos from ranking_bairros where bairro = 'Teste'), 1, 'abertos (pendente fora)');
select is((select mais_antigo_dias from ranking_bairros where bairro = 'Teste'), 9, 'mais antigo');
select is((select abertos from ranking_bairros where bairro = 'Sem bairro'), 1, 'sem bairro agrupado');
select is((select tempo_medio_resolucao_dias from ranking_bairros where bairro = 'Sem bairro'), null, 'sem ciclos fechados: nulo');
select is((select ciclos_resolvidos from ranking_categorias where categoria = 'calcada'), 2, 'categoria: ciclos resolvidos');
select is((select tempo_medio_resolucao_dias from ranking_categorias where categoria = 'calcada'), 7.0::numeric(6,1), 'categoria: tempo médio');
select is((select abertos from ranking_categorias where categoria = 'calcada'), 1, 'categoria: abertos');
select is((select mais_antigo_dias from ranking_categorias where categoria = 'calcada'), 9, 'categoria: mais antigo');
select is((select count(*)::int from ranking_categorias where categoria = 'iluminacao'), 0, 'categoria sem problemas não aparece');

-- ===== pontos reais: pioneiro com 15 =====
select tests.criar_usuario('pion') as u1 \gset
select tests.criar_usuario('seg') as u2 \gset
select tests.criar_usuario('terc') as u3 \gset
select tests.relatar_em(:'u1', 'lixo_entulho', 5000);
select tests.relatar_em(:'u2', 'lixo_entulho', 5000);
select tests.relatar_em(:'u3', 'lixo_entulho', 5000);
select is((select pontos_total from ranking_cidadaos where id = :'u1'), 15, 'pioneiro: 15 pontos');
select is((select pontos_mes from ranking_cidadaos where id = :'u1'), 15, 'pontos do mês');
select is((select pontos from perfil_publico where id = :'u1'), 15, 'perfil: pontos');
select tests.em('2027-01-05 15:00+00');
select is((select pontos_mes from ranking_cidadaos where id = :'u1'), 0, 'mês seguinte: pontos_mes 0');
select is((select pontos_total from ranking_cidadaos where id = :'u1'), 15, 'mês seguinte: total 15');
select tests.em('2026-12-10 15:00+00');

-- mês em horário de SP: 2026-12-01 02:00Z ainda é 30/11 em SP
select tests.criar_usuario('fuso') as uf \gset
select tests.lancar(:'uf', 'relato', 1, 7, '2026-12-01 02:00+00');
select tests.criar_usuario('fuso2') as uf2 \gset
select tests.lancar(:'uf2', 'relato', 1, 7, '2026-12-01 04:00+00');
select is((select pontos_mes from ranking_cidadaos where id = :'uf'), 0, 'fuso: 30/11 em SP fica fora do mês');
select is((select pontos_mes from ranking_cidadaos where id = :'uf2'), 7, 'fuso: 01/12 em SP entra no mês');

-- ===== verificado =====
select tests.criar_usuario('v29', true, '2026-11-11 15:00+00') as v29 \gset
select tests.criar_usuario('v30', true, '2026-11-10 15:00+00') as v30 \gset
select tests.criar_usuario('v30poucos', true, '2026-11-10 15:00+00') as vp \gset
select tests.lancar(:'v29', 'relato', 20);
select tests.lancar(:'v30', 'relato', 20);
select tests.lancar(:'vp', 'relato', 19);
select is((select verificado from perfil_publico where id = :'v29'), false, '20 relatos, conta de 29 dias: não');
select is((select verificado from perfil_publico where id = :'v30'), true, '20 relatos, conta de 30 dias: sim');
select is((select verificado from perfil_publico where id = :'vp'), false, '19 relatos: não');
select is((select verificado from ranking_cidadaos where id = :'v30'), true, 'ranking: verificado');

-- ===== selos =====
select tests.criar_usuario('s10') as s10 \gset
select tests.criar_usuario('s9') as s9 \gset
select tests.lancar(:'s10', 'relato', 10);
select tests.lancar(:'s9', 'relato', 9);
select ok((select selos from perfil_publico where id = :'s10') @> array['cacador_buracos', 'fiscal_do_bairro', 'primeiro_relato'], '10 buracos: caçador, fiscal, primeiro relato');
select ok(not (select selos from perfil_publico where id = :'s9') @> array['cacador_buracos'] and not (select selos from perfil_publico where id = :'s9') @> array['fiscal_do_bairro'], '9: sem caçador nem fiscal');

select tests.criar_usuario('conf10') as c10 \gset
select tests.criar_usuario('conf10e') as c10e \gset
select tests.lancar(:'c10', 'confirmacao', 10, 3);
select tests.lancar(:'c10e', 'confirmacao', 10, 3);
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos)
select :'c10e', id, 1, 'estorno_confirmacao', -3 from tests.pool where n = 1;
select ok((select selos from perfil_publico where id = :'c10') @> array['confirmador'], '10 confirmações: confirmador');
select ok(not (select selos from perfil_publico where id = :'c10e') @> array['confirmador'], '10 confirmações e 1 estorno: sem selo');

-- ===== banido e excluído =====
select tests.criar_usuario('banido1') as bn \gset
select tests.criar_usuario('excl1') as ex \gset
select tests.lancar(:'bn', 'relato', 2);
select tests.lancar(:'ex', 'relato', 2);
update perfis set banido = true where id = :'bn';
update perfis set excluido = true where id = :'ex';
select is((select count(*)::int from ranking_cidadaos where id in (:'bn', :'ex')), 0, 'banido e excluído fora do ranking');
select is((select count(*)::int from perfil_publico where id in (:'bn', :'ex')), 0, 'banido e excluído sem perfil público');
select is((select count(*)::int from app.selos_usuario where usuario_id = :'bn'), 0, 'banido sem selos');
select tests.criar_usuario(null) as semapelido \gset
select tests.lancar(:'semapelido', 'relato', 1);
select is((select count(*)::int from ranking_cidadaos where id = :'semapelido'), 0, 'sem apelido fora do ranking');

-- ===== privacidade e permissões =====
select is((select count(*)::int from information_schema.columns
            where table_schema = 'public' and table_name = 'perfil_publico' and column_name ~ 'bairro|email'), 0, 'perfil_publico sem bairro nem e-mail');
select tests.como_anon();
select lives_ok($$select * from ranking_bairros$$, 'anon lê ranking_bairros');
select lives_ok($$select * from perfil_publico$$, 'anon lê perfil_publico');
select throws_ok($$select * from app.selos_usuario$$, '42501', null, 'anon não lê app.selos_usuario');
select tests.como_admin_db();

-- ===== storage =====
select ok(exists(select 1 from storage.buckets where id = 'fotos' and public and file_size_limit = 2097152
                  and allowed_mime_types = '{image/jpeg}'), 'bucket fotos público, 2 MB, jpeg');
select tests.como(:'u1');
select lives_ok(format($$insert into storage.objects (bucket_id, name, owner_id) values ('fotos', %L, %L)$$, :'u1' || '/a.jpg', :'u1'),
                'upload na própria pasta');
select throws_ok(format($$insert into storage.objects (bucket_id, name, owner_id) values ('fotos', %L, %L)$$, :'u2' || '/a.jpg', :'u1'),
                 '42501', null, 'upload na pasta de outro: negado');
select throws_ok(format($$insert into storage.objects (bucket_id, name, owner_id) values ('outro', %L, %L)$$, :'u1' || '/a.jpg', :'u1'),
                 null, null, 'outro bucket: negado');
select tests.como_admin_db();

select * from finish();
rollback;
