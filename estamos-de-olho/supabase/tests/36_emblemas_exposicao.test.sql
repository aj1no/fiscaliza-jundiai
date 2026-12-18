begin;
\ir _helpers.psql
select plan(43);

-- Exposição dos emblemas (Tarefa 6): app.selos_usuario passa a ser "nível >= 1" de app.emblemas_de,
-- perfil_publico ganha emblemas [{codigo, nivel}] e o admin lê a distribuição agregada.
select tests.em('2026-12-18 12:00-03');
update config set valor = 1 where chave = 'admin_exige_mfa';

insert into bairros (nome) values ('Exp A'), ('Exp B');

-- Problema publicado, relato e crédito 'relato' de p_u (mesmo formato do 35).
create function tests.contribuir(p_u uuid, p_cat public.categoria, p_quando timestamptz, p_bairro text default null)
returns uuid language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
  v_ponto geography := ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(random() * 100000)), 4326)::geography;
begin
  insert into problemas (id, categoria, ponto, bairro_id, status, criado_em, publicado_em)
  values (v_id, p_cat, v_ponto, (select id from bairros where nome = p_bairro), 'aberto', p_quando, p_quando);
  insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em)
  values (v_id, 1, p_u, p_cat, v_ponto, p_quando);
  insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  values (p_u, v_id, 1, 'relato', 10, p_quando);
  return v_id;
end;
$$;

create function tests.dist() returns jsonb language sql as $$ select public.admin_distribuicao_emblemas() $$;
create function tests.pessoas(p_d jsonb, p_codigo text, p_nivel int) returns int language sql as $$
  select (x->>'pessoas')::int from jsonb_array_elements(p_d->'niveis') x
   where x->>'codigo' = p_codigo and (x->>'nivel')::int = p_nivel
$$;

-- rico: 3 buracos e 1 mato no bairro Exp A (caçador menta, primeiro relato; mato e fiscal em 0)
select tests.criar_usuario('rico') as rico \gset
select tests.contribuir(:'rico', 'buraco', '2026-11-02 12:00-03', 'Exp A');
select tests.contribuir(:'rico', 'buraco', '2026-11-03 12:00-03', 'Exp A');
select tests.contribuir(:'rico', 'buraco', '2026-11-04 12:00-03', 'Exp A');
select tests.contribuir(:'rico', 'mato_alto', '2026-11-05 12:00-03', 'Exp A');
-- pendente de outra categoria no mesmo bairro: não é elegível
insert into problemas (categoria, ponto, bairro_id, status)
values ('arvore', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(500000)), 4326)::geography,
        (select id from bairros where nome = 'Exp A'), 'pendente');

-- antigo: 10 confirmações num problema só (selo pela regra dos 10, nível 0 pela nova = preservado)
select tests.criar_usuario('antigo') as antigo \gset
insert into problemas (id, categoria, ponto, status, criado_em, publicado_em, resolvido_em)
values (gen_random_uuid(), 'calcada', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(600000)), 4326)::geography,
        'resolvido', '2026-03-01 12:00-03', '2026-03-01 12:00-03', '2026-03-01 12:00-03')
returning id as pant \gset
insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
select :'antigo', :'pant', c, 'confirmacao', 3, '2026-03-01 12:00-03'::timestamptz + make_interval(days => c)
  from generate_series(1, 10) c;

select tests.criar_usuario('zero') as zero \gset

select tests.criar_usuario('banido36') as bn \gset
select tests.contribuir(:'bn', 'buraco', '2026-11-02 12:00-03');
select tests.contribuir(:'bn', 'buraco', '2026-11-03 12:00-03');
select tests.contribuir(:'bn', 'buraco', '2026-11-04 12:00-03');
update perfis set banido = true where id = :'bn';

select tests.criar_usuario('adm36') as adm \gset
update perfis set admin = true where id = :'adm';

-- ===== perfil_publico =====
select is((select array_agg(column_name::text order by ordinal_position) from information_schema.columns
            where table_schema = 'public' and table_name = 'perfil_publico'),
          array['id', 'apelido', 'criado_em', 'verificado', 'selos', 'emblemas'],
          'perfil_publico: exatamente as 6 colunas');
select col_type_is('public', 'perfil_publico', 'emblemas', 'jsonb', 'emblemas é jsonb');
select col_type_is('public', 'perfil_publico', 'selos', 'text[]', 'selos continua text[]');
select is((select emblemas from perfil_publico where id = :'rico'),
          '[{"codigo": "cacador_buracos", "nivel": 1}, {"codigo": "primeiro_relato", "nivel": 1}]'::jsonb,
          'emblemas: nível >= 1, na ordem do catálogo');
select ok(not exists (select 1 from perfil_publico p, jsonb_array_elements(p.emblemas) e
                       where (e->>'nivel')::int < 1),
          'emblemas não traz o nível 0');
select ok(not exists (select 1 from perfil_publico p, jsonb_array_elements(p.emblemas) e
                       where (select array_agg(k order by k) from jsonb_object_keys(e) k) <> array['codigo', 'nivel']),
          'cada emblema tem só codigo e nivel');
select is((select selos from perfil_publico where id = :'rico'), array['cacador_buracos', 'primeiro_relato'],
          'selos: os códigos com nível >= 1');
select is((select selos from perfil_publico where id = :'rico') @> array['olho_no_mato'], false,
          'selos: 1 mato (nível 0) fica fora');
select is((select selos from perfil_publico where id = :'antigo'), array['confirmador'],
          'selos: inclui o preservado pela regra antiga');
select is((select emblemas from perfil_publico where id = :'antigo'),
          '[{"codigo": "confirmador", "nivel": 1}]'::jsonb, 'emblemas: preservado no nível 1');
select is((select emblemas from perfil_publico where id = :'zero'), '[]'::jsonb, 'sem emblema: lista vazia');
select is((select selos from perfil_publico where id = :'zero'), '{}'::text[], 'sem emblema: selos vazio');
select is((select count(*)::int from perfil_publico where id = :'bn'), 0, 'banido fora do perfil público');

select tests.como_anon();
select is((select emblemas from perfil_publico where id = :'rico'),
          '[{"codigo": "cacador_buracos", "nivel": 1}, {"codigo": "primeiro_relato", "nivel": 1}]'::jsonb,
          'anon lê emblemas no perfil público');
select tests.como_admin_db();
select ok(has_table_privilege('anon', 'public.perfil_publico', 'select')
          and has_table_privilege('authenticated', 'public.perfil_publico', 'select'),
          'perfil_publico: select para anon e authenticated');

-- app.emblemas_publicos: a única porta dos emblemas para quem lê perfil_publico
select ok((select prosecdef from pg_proc where oid = 'app.emblemas_publicos(uuid)'::regprocedure)
          and (select proconfig from pg_proc where oid = 'app.emblemas_publicos(uuid)'::regprocedure)
              = array['search_path=public, app, extensions, pg_temp']
          and not has_function_privilege('public', 'app.emblemas_publicos(uuid)', 'execute'),
          'app.emblemas_publicos: security definer, search_path fixo, sem grant para public');
select is((select array_agg(a order by n) from pg_proc p, unnest(p.proargnames) with ordinality u(a, n)
            where p.oid = 'app.emblemas_publicos(uuid)'::regprocedure),
          array['p_usuario', 'codigo', 'nivel', 'ordem'], 'app.emblemas_publicos: só código, nível e ordem');
select is((select count(*)::int from app.emblemas_publicos(:'bn')), 0, 'app.emblemas_publicos: nada de conta banida');

-- ===== app.selos_usuario =====
select is((select array_agg(column_name::text || ' ' || data_type order by ordinal_position)
             from information_schema.columns where table_schema = 'app' and table_name = 'selos_usuario'),
          array['usuario_id uuid', 'selo text'], 'app.selos_usuario: mesmas colunas');
select is((select array_agg(selo order by selo) from app.selos_usuario where usuario_id = :'rico'),
          (select array_agg(codigo order by codigo) from app.emblemas_de(:'rico') where nivel >= 1),
          'app.selos_usuario = emblemas_de com nível >= 1');
select is((select array_agg(selo) from app.selos_usuario where usuario_id = :'antigo'), array['confirmador'],
          'app.selos_usuario: preservado');
select is((select count(*)::int from app.selos_usuario where usuario_id = :'bn'), 0, 'app.selos_usuario: banido sem selos');
select ok(pg_get_viewdef('app.selos_usuario'::regclass) ~ 'emblemas_de'
          and pg_get_viewdef('app.selos_usuario'::regclass) !~* 'having|pontos_lancamentos',
          'app.selos_usuario não repete a regra dos 10 (ela fica só em app.selos_regra_antiga)');
select ok(not has_table_privilege('anon', 'app.selos_usuario', 'select')
          and not has_table_privilege('authenticated', 'app.selos_usuario', 'select'),
          'app.selos_usuario sem grant');

-- ===== admin_distribuicao_emblemas =====
select tests.como(:'rico');
select throws_ok($$select tests.dist()$$, 'P0001', 'sem_permissao', 'não-admin: sem_permissao');
select tests.como_aal1(:'adm');
select throws_ok($$select tests.dist()$$, 'P0001', 'mfa_necessario', 'admin sem MFA com admin_exige_mfa = 1: mfa_necessario');
select tests.como_admin_db();
select tests.como_anon();
select throws_ok($$select public.admin_distribuicao_emblemas()$$, '42501', null, 'anon não executa a distribuição');
select tests.como_admin_db();

select tests.como(:'adm');
select tests.dist() as d1 \gset
select tests.como_admin_db();
select is((select array_agg(k order by k) from jsonb_object_keys(:'d1'::jsonb) k), array['bairros', 'niveis'],
          'distribuição: chaves niveis e bairros');
select ok(:'d1'::jsonb::text !~ 'usuario_id', 'distribuição sem chave usuario_id');
select ok(:'d1'::jsonb::text !~ 'apelido' and :'d1'::jsonb::text !~ 'rico'
          and :'d1'::jsonb::text !~ :'rico' and :'d1'::jsonb::text !~ :'antigo',
          'distribuição sem apelido nem id');
select ok(not exists (select 1 from jsonb_array_elements(:'d1'::jsonb->'niveis') x
                       where (select array_agg(k order by k) from jsonb_object_keys(x) k) <> array['codigo', 'nivel', 'pessoas']),
          'niveis: só codigo, nivel e pessoas');
select is((select count(*)::int from jsonb_array_elements(:'d1'::jsonb->'niveis')),
          (select count(*)::int + 13 from app.metas_especialidades), 'niveis: cada código do nível 0 ao máximo');
select is((select sum((x->>'pessoas')::int)::int from jsonb_array_elements(:'d1'::jsonb->'niveis') x
            where x->>'codigo' = 'cacador_buracos'),
          (select count(*)::int from perfis where not banido and not excluido),
          'niveis: cada pessoa ativa em um nível por código (banido fora)');
select ok(not exists (select 1 from jsonb_array_elements(:'d1'::jsonb->'bairros') x
                       where (select array_agg(k order by k) from jsonb_object_keys(x) k) <> array['bairro', 'categorias_elegiveis']),
          'bairros: só bairro e categorias_elegiveis');
select is((select (x->>'categorias_elegiveis')::int from jsonb_array_elements(:'d1'::jsonb->'bairros') x
            where x->>'bairro' = 'Exp A'), 2, 'bairros: Exp A com 2 categorias elegíveis (pendente fora)');
select is((select (x->>'categorias_elegiveis')::int from jsonb_array_elements(:'d1'::jsonb->'bairros') x
            where x->>'bairro' = 'Exp B'), 0, 'bairros: Exp B sem categorias');

-- uma pessoa nova sobe para o caçador menta: a contagem muda em 1; banida, volta
select tests.criar_usuario('novo36') as novo \gset
select tests.contribuir(:'novo', 'buraco', '2026-11-02 12:00-03');
select tests.contribuir(:'novo', 'buraco', '2026-11-03 12:00-03');
select tests.contribuir(:'novo', 'buraco', '2026-11-04 12:00-03');
select tests.como(:'adm');
select tests.dist() as d2 \gset
select tests.como_admin_db();
select is(tests.pessoas(:'d2', 'cacador_buracos', 1) - tests.pessoas(:'d1', 'cacador_buracos', 1), 1,
          'niveis: +1 pessoa no caçador nível 1');
update perfis set banido = true where id = :'novo';
select tests.como(:'adm');
select is(tests.pessoas(tests.dist(), 'cacador_buracos', 1), tests.pessoas(:'d1', 'cacador_buracos', 1),
          'niveis: banida sai da contagem');
select tests.como_admin_db();

-- ===== grants e security definer =====
select ok(not has_function_privilege('public', 'public.admin_distribuicao_emblemas()', 'execute')
          and not has_function_privilege('anon', 'public.admin_distribuicao_emblemas()', 'execute')
          and has_function_privilege('authenticated', 'public.admin_distribuicao_emblemas()', 'execute'),
          'admin_distribuicao_emblemas: só authenticated executa');
select ok((select prosecdef from pg_proc where oid = 'public.admin_distribuicao_emblemas()'::regprocedure),
          'admin_distribuicao_emblemas é security definer');
select is((select proconfig from pg_proc where oid = 'public.admin_distribuicao_emblemas()'::regprocedure),
          array['search_path=public, app, extensions, pg_temp'], 'admin_distribuicao_emblemas: search_path fixo');
select ok((select prosecdef from pg_proc where oid = 'public.meus_emblemas()'::regprocedure),
          'meus_emblemas continua security definer');
select is((select (prorettype::regtype)::text from pg_proc where oid = 'public.admin_distribuicao_emblemas()'::regprocedure),
          'jsonb', 'admin_distribuicao_emblemas devolve jsonb');

select * from finish();
rollback;
