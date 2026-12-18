begin;
\ir _helpers.psql
select plan(23);

select tests.em('2026-12-10 15:00+00');
update config set valor = 3 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');

select tests.criar_usuario('a') as ua \gset
select tests.criar_usuario('b') as ub \gset
select tests.criar_usuario('c') as uc \gset
select tests.criar_usuario('d') as ud \gset
select app.colocar_em_observacao(:'ua', 'rajada', '{}');

create function pg_temp.relatar_txt(p_u uuid, p_cat public.categoria, p_norte float8, p_txt text, p_foto text default null)
returns uuid language plpgsql as $$
declare v uuid;
begin
  perform tests.como(p_u);
  v := public.relatar(p_cat, tests.lat(p_norte), tests.lng(), tests.lat(p_norte), tests.lng(), p_txt, p_foto, p_precisao_m => 12);
  perform tests.como_admin_db();
  return v;
end $$;

-- ===== pendente: relatores do ciclo =====
select pg_temp.relatar_txt(:'ua', 'buraco', 0, 'relato de a') as p1 \gset
select pg_temp.relatar_txt(:'ub', 'buraco', 0, 'relato de b');
select is((select status::text from problemas where id = :'p1'), 'pendente', 'pendente com a em observação + b');
select tests.como(:'ua');
select is((detalhe_problema(:'p1')->>'relatores_ciclo')::int, 2, 'A vê 2 relatores no ciclo');
select is((detalhe_problema(:'p1')->>'relatores_total')::int, 2, 'A vê 2 relatores no total');
select is(detalhe_problema(:'p1')->>'status', 'pendente', 'status pendente para A');
select tests.como(:'ub');
select is((detalhe_problema(:'p1')->>'relatores_ciclo')::int, 1, 'B vê 1 relator no ciclo');
select is(detalhe_problema(:'p1')->>'status', 'pendente', 'status pendente para B');
select tests.como(:'uc');
select is((detalhe_problema(:'p1')->>'relatores_ciclo')::int, 1, 'C vê 1 relator no ciclo');
select tests.como_admin_db();

-- ===== meus_relatos =====
select tests.como(:'ua');
select is((select count(*)::int from meus_relatos() where problema_id = :'p1'), 1, 'meus_relatos de A mostra o problema');
select tests.como_admin_db();

-- ===== aberto: relatores, descrições, fotos, mapa =====
insert into storage.objects (bucket_id, name, owner_id) values ('fotos', 'aaaaaaaa-0000-0000-0000-000000000001.jpg', :'ua');
select pg_temp.relatar_txt(:'ub', 'mato_alto', 5000, 'texto de b');
select pg_temp.relatar_txt(:'uc', 'mato_alto', 5000, 'texto de c');
select pg_temp.relatar_txt(:'ud', 'mato_alto', 5000, 'texto de d');
select pg_temp.relatar_txt(:'ua', 'mato_alto', 5000, 'texto de a', 'aaaaaaaa-0000-0000-0000-000000000001.jpg') as p2 \gset
select is((select status::text from problemas where id = :'p2'), 'aberto', 'p2 aberto sem contar A');
select tests.como(:'ua');
select is((detalhe_problema(:'p2')->>'relatores_total')::int, 4, 'A vê 4 relatores (inclui ela)');
select ok(detalhe_problema(:'p2')->'descricoes' @> '[{"texto":"texto de a"}]', 'A vê a própria descrição');
select is(jsonb_array_length(detalhe_problema(:'p2')->'fotos'), 1, 'A vê a própria foto');
select is(detalhe_problema(:'p2')->>'status', 'aberto', 'status aberto para A');
select tests.como(:'uc');
select is((detalhe_problema(:'p2')->>'relatores_total')::int, 3, 'C vê 3 relatores');
select ok(not (detalhe_problema(:'p2')->'descricoes' @> '[{"texto":"texto de a"}]'), 'C não vê a descrição de A');
select is(jsonb_array_length(detalhe_problema(:'p2')->'fotos'), 0, 'C não vê a foto de A');
select tests.como_anon();
select is((detalhe_problema(:'p2')->>'relatores_total')::int, 3, 'anon vê 3 relatores');
select tests.como(:'ua');
select is((select relatores from problemas_no_mapa() where id = :'p2'), 3, 'mapa não muda para A');
select tests.como_admin_db();

-- ===== confirmações pendentes =====
select tests.problema_aberto('iluminacao') as p3 \gset
select tests.confirmar_em(:'ua', :'p3');
select tests.como(:'ua');
select is((detalhe_problema(:'p3')->>'confirmacoes_pendentes')::int, 1, 'A vê a própria confirmação');
select tests.como(:'uc');
select is((detalhe_problema(:'p3')->>'confirmacoes_pendentes')::int, 0, 'C não vê a confirmação de A');
select tests.como_admin_db();

-- ===== eu também vi =====
select tests.como(:'ua');
select is(public.eu_tambem_vi(:'p3'), 1, 'eu_tambem_vi de A devolve 1 (o dela)');
select is((detalhe_problema(:'p3')->>'vistos_total')::int, 1, 'A vê 1 visto');
select tests.como(:'uc');
select is((detalhe_problema(:'p3')->>'vistos_total')::int, 0, 'C não vê o visto de A');
select tests.como_admin_db();

select * from finish();
rollback;
