begin;
\ir _helpers.psql
select plan(80);

-- estes testes dependem dos limiares: fixamos explicitamente
-- e não tratam de observação: desligam as regras de rajada e de confirmação em massa
update config set valor = 1000 where chave in ('obs_rajada_acoes', 'obs_confirmacoes_dia');
update config set valor = 3 where chave = 'relatos_para_publicar';
update config set valor = 3 where chave = 'confirmacoes_para_resolver';
update config set valor = 300 where chave = 'raio_ponto_exato_m';
update config set valor = 200 where chave = 'raio_area_pendente_m';
update config set valor = 20 where chave = 'limite_vistos_dia';

-- Atenção: tests.lat(m) usa 111320 m/grau; na latitude de Jundiaí o grau de latitude tem ~110760 m,
-- então tests.lat(301) fica a ~299,4 m reais (dentro do raio). Para "fora do raio" usamos 302 (~300,4 m).
select tests.em('2026-03-01 15:00+00');
select tests.criar_usuario('a') as a \gset
select tests.criar_usuario('b') as b \gset
select tests.criar_usuario('c') as c \gset
select tests.criar_usuario('d') as d \gset
select tests.criar_usuario('e') as e \gset

-- fotos de a no bucket (caminho opaco <uuid>.jpg; relatar exige o arquivo e o dono)
insert into storage.objects (bucket_id, name, owner_id) values ('fotos', 'aaaaaaaa-0000-0000-0000-000000000001.jpg', :'a'), ('fotos', 'aaaaaaaa-0000-0000-0000-000000000002.jpg', :'a');
-- pendente p: relatado por a no ponto 0, com descrição e foto
select tests.como(:'a');
select relatar('buraco', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), 'buraco fundo', 'aaaaaaaa-0000-0000-0000-000000000001.jpg', p_precisao_m => 12) as p \gset
-- aberto o: mato_alto a 5 km, relatado por a, b, c
select relatar('mato_alto', tests.lat(5000), tests.lng(), tests.lat(5000), tests.lng(), 'mato na praça', 'aaaaaaaa-0000-0000-0000-000000000002.jpg', p_precisao_m => 12) as o \gset
select tests.como(:'b');
select relatar('mato_alto', tests.lat(5000), tests.lng(), tests.lat(5000), tests.lng(), 'texto ofensivo', p_precisao_m => 12);
select tests.como(:'c');
select relatar('mato_alto', tests.lat(5000), tests.lng(), tests.lat(5000), tests.lng(), 'muito alto', p_precisao_m => 12);
select tests.como_admin_db();
update relatos set oculto = true where problema_id = :'o' and usuario_id = :'b';
-- resolvido r (iluminação a 10 km) e expirado x (lixo a 15 km)
select tests.relatar_em(u, 'iluminacao', -12500) from (values (:'a'::uuid), (:'b'::uuid), (:'c'::uuid)) us(u);
select id as r from problemas where categoria = 'iluminacao' \gset
select tests.confirmar_em(u, :'r') from (values (:'a'::uuid), (:'b'::uuid), (:'c'::uuid)) us(u);
select tests.relatar_em(:'a', 'lixo_entulho', -11500) as x \gset
update problemas set status = 'expirado' where id = :'x';
select is((select status::text from problemas where id=:'p') || (select status::text from problemas where id=:'o')
          || (select status::text from problemas where id=:'r') || (select status::text from problemas where id=:'x'),
          'pendenteabertoresolvidoexpirado', 'pré-condição dos status');

-- ===== funções internas =====
select ok((select bool_and(ST_DWithin(app.centro_aproximado(g.id, pt), pt, 100))
             from (select gen_random_uuid() id, ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(0)),4326)::geography pt
                     from generate_series(1, 500)) g),
          'centro aproximado sempre a até 100 m do ponto real');
select ok((select count(distinct round(ST_Distance(app.centro_aproximado(g.id, pt), pt))) > 50
             from (select gen_random_uuid() id, ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(0)),4326)::geography pt
                     from generate_series(1, 500)) g),
          'distâncias do centro aproximado variam');
select is(ST_AsText(app.centro_aproximado(:'p', (select ponto from problemas where id=:'p'))),
          ST_AsText(app.centro_aproximado(:'p', (select ponto from problemas where id=:'p'))), 'centro aproximado é determinístico');
select isnt(ST_AsText(app.centro_aproximado(:'p', (select ponto from problemas where id=:'p'))),
            (select ST_AsText(ST_Project((select ponto from problemas where id=:'p'),
                     100.0 * ('x00000000' || substr(h, 1, 8))::bit(64)::bigint / 4294967296.0,
                     2 * pi() * ('x00000000' || substr(h, 9, 8))::bit(64)::bigint / 4294967296.0))
               from md5(:'p'::text) h),
            'centro usa sal: não dá para recalcular só com md5(id)');
select is(length((select valor from app.segredos where chave = 'sal_centro_aproximado')), 64, 'sal de 32 bytes aleatórios');
select is((select count(*) from information_schema.role_table_grants
            where table_schema = 'app' and table_name = 'segredos' and grantee in ('anon','authenticated','PUBLIC')),
          0::bigint, 'nenhum grant de cliente nos segredos');
select is(app.ponto_visivel('aberto', (select ponto from problemas where id=:'p'), null, null), true, 'não pendente: sempre visível');
select is(app.ponto_visivel('pendente', (select ponto from problemas where id=:'p'), null, null), false, 'pendente sem posição: não visível');
select is(app.ponto_visivel('pendente', (select ponto from problemas where id=:'p'), tests.lat(300), tests.lng()), true, 'pendente a ~298 m: visível');
select is(app.ponto_visivel('pendente', (select ponto from problemas where id=:'p'), tests.lat(302), tests.lng()), false, 'pendente a ~300,4 m: não visível');

-- ===== mapa, logado (b) =====
select tests.como(:'b');
select is((select aproximado from problemas_no_mapa(tests.lat(302), tests.lng()) where id=:'p'), true);
select isnt((select lat from problemas_no_mapa(tests.lat(302), tests.lng()) where id=:'p'), tests.lat(0));
select is((select lat from problemas_no_mapa(tests.lat(302), tests.lng()) where id=:'p'),
          (select lat from problemas_no_mapa(tests.lat(302), tests.lng()) where id=:'p'), 'centro aproximado é estável');
select ok((select ST_DWithin(ST_SetSRID(ST_MakePoint(lng,lat),4326)::geography, ST_SetSRID(ST_MakePoint(tests.lng(),tests.lat(0)),4326)::geography, 100)
           from problemas_no_mapa(tests.lat(302), tests.lng()) where id=:'p'), 'ponto real dentro do círculo');
select is((select raio_m from problemas_no_mapa(tests.lat(302), tests.lng()) where id=:'p'), 200, 'raio da área pendente');
select is((select aproximado from problemas_no_mapa() where id=:'p'), true, 'sem posição: aproximado');
select is((select aproximado from problemas_no_mapa(tests.lat(300), tests.lng()) where id=:'p'), false);
select is((select lat from problemas_no_mapa(tests.lat(300), tests.lng()) where id=:'p'), tests.lat(0), 'perto: ponto exato');
select is((select raio_m from problemas_no_mapa(tests.lat(300), tests.lng()) where id=:'p'), null::int, 'perto: sem raio');
select is((select relatores from problemas_no_mapa() where id=:'p'), 1, 'pendente: relatores do ciclo');
select is((select relatores from problemas_no_mapa() where id=:'o'), 3, 'aberto: relatores');
select is((select limiar_publicacao from problemas_no_mapa() where id=:'p'), 3, 'limiar do pendente = atual');
select is((select count(*) from problemas_no_mapa() where id=:'x'), 0::bigint, 'expirado nunca aparece');
select is((select array_agg(id order by id) from problemas_no_mapa() where id in (:'p',:'o',:'r',:'x')),
          (select array_agg(u order by u) from unnest(array[:'p',:'o',:'r']::uuid[]) u), 'sem filtro: pendente + aberto + resolvido');
select is((select array_agg(id) from problemas_no_mapa(p_status => 'abertos') where id in (:'p',:'o',:'r')), array[:'o'::uuid], 'filtro abertos');
select is((select array_agg(id) from problemas_no_mapa(p_status => 'resolvidos') where id in (:'p',:'o',:'r')), array[:'r'::uuid], 'filtro resolvidos');
select is((select array_agg(id) from problemas_no_mapa(p_categorias => array['mato_alto']::categoria[]) where id in (:'p',:'o',:'r')),
          array[:'o'::uuid], 'filtro de categoria');
select is((select array_agg(id order by id) from problemas_no_mapa(p_categorias => array['mato_alto','buraco']::categoria[]) where id in (:'p',:'o',:'r')),
          (select array_agg(u order by u) from unnest(array[:'p',:'o']::uuid[]) u), 'filtro de várias categorias');
select throws_ok($$select * from problemas_no_mapa(p_status => 'todos')$$, 'status_invalido');

-- limiar sobe: pendente mostra o novo, aberto mantém o gravado
select tests.como_admin_db();
update config set valor = 5 where chave = 'relatos_para_publicar';
select tests.como(:'b');
select is((select limiar_publicacao from problemas_no_mapa() where id=:'p'), 5, 'pendente: limiar novo');
select is((select limiar_publicacao from problemas_no_mapa() where id=:'o'), 3, 'aberto: limiar gravado');
select is((detalhe_problema(:'p'))->>'limiar_publicacao', '5', 'detalhe: limiar como no mapa');

-- ===== detalhe de pendente =====
select is((detalhe_problema(:'p', tests.lat(302), tests.lng()))->>'aproximado', 'true');
select isnt(((detalhe_problema(:'p', tests.lat(302), tests.lng()))->>'lat')::float8, tests.lat(0), 'detalhe longe: sem ponto exato');
select ok(not jsonb_path_exists(detalhe_problema(:'p', tests.lat(302), tests.lng()), '$.** ? (@ == $v)', jsonb_build_object('v', tests.lat(0))),
          'latitude real em nenhum campo');
select ok(not jsonb_path_exists(detalhe_problema(:'p'), '$.** ? (@ == $v)', jsonb_build_object('v', tests.lat(0))),
          'sem posição: latitude real em nenhum campo');
select ok(jsonb_path_exists(detalhe_problema(:'p', tests.lat(0), tests.lng()), '$.** ? (@ == $v)', jsonb_build_object('v', tests.lat(0))),
          'perto: a busca acima acha a latitude real quando ela está lá');
select is((detalhe_problema(:'p', tests.lat(0), tests.lng()))->>'aproximado', 'false');
select is(((detalhe_problema(:'p', tests.lat(0), tests.lng()))->>'lat')::float8, tests.lat(0), 'detalhe perto: ponto exato');
select is(jsonb_array_length(detalhe_problema(:'p', tests.lat(0), tests.lng())->'fotos'), 0, 'pendente sem fotos');
select is(jsonb_array_length(detalhe_problema(:'p', tests.lat(0), tests.lng())->'descricoes'), 0, 'pendente sem descrições');
select is((detalhe_problema(:'p'))->'linha_do_tempo'->0->>'tipo', 'relatado', 'pendente: relatado');
select is((detalhe_problema(:'p'))->>'relatores_ciclo', '1');

-- ===== anon =====
select tests.como_anon();
select is((select count(*) from problemas_no_mapa() where id=:'p'), 0::bigint, 'anon não vê pendente');
select is((select count(*) from problemas_no_mapa(tests.lat(0), tests.lng()) where id=:'p'), 0::bigint, 'anon não vê pendente nem perto');
select throws_ok(format($$select detalhe_problema(%L)$$, :'p'), 'nao_encontrado', 'anon: detalhe de pendente');
select is((select aproximado from problemas_no_mapa() where id=:'o'), false, 'anon vê aberto exato');
select is((select lat from problemas_no_mapa() where id=:'o'), tests.lat(5000));
select throws_ok(format($$select detalhe_problema(%L)$$, :'x'), 'nao_encontrado', 'expirado');
select throws_ok(format($$select detalhe_problema(%L)$$, gen_random_uuid()), 'nao_encontrado', 'inexistente');
select throws_ok(format($$select eu_tambem_vi(%L)$$, :'o'), 'nao_autenticado');
select throws_ok($$select * from meus_relatos()$$, 'nao_autenticado');

-- ===== detalhe de aberto =====
select tests.como_admin_db();
update perfis set excluido = true, apelido = null where id = :'c';
select id as rel_a_o from relatos where problema_id = :'o' and usuario_id = :'a' \gset
select tests.como_anon();
select is((select jsonb_agg(e->>'tipo') from jsonb_array_elements(detalhe_problema(:'o')->'linha_do_tempo') e),
          '["relatado","publicado"]'::jsonb, 'linha do tempo do aberto');
select is((select jsonb_agg(e->>'texto' order by e->>'texto') from jsonb_array_elements(detalhe_problema(:'o')->'descricoes') e),
          '["mato na praça","muito alto"]'::jsonb, 'relato oculto não aparece');
select is((select e->>'apelido' from jsonb_array_elements(detalhe_problema(:'o')->'descricoes') e where e->>'texto' = 'muito alto'),
          'conta excluída');
select is((select e->>'apelido' from jsonb_array_elements(detalhe_problema(:'o')->'descricoes') e where e->>'texto' = 'mato na praça'), 'a');
select is(detalhe_problema(:'o')->'fotos',
          jsonb_build_array(jsonb_build_object('relato_id', :'rel_a_o'::uuid,
                                               'path', 'aaaaaaaa-0000-0000-0000-000000000002.jpg')),
          'fotos do aberto: {relato_id, path}');
select is((detalhe_problema(:'o'))->>'relatores_total', '3');
select is((detalhe_problema(:'o'))->>'ja_relatei_ciclo', 'false', 'anon: não relatou');

select tests.como(:'a');
select is((detalhe_problema(:'o'))->>'ja_relatei_ciclo', 'true', 'a relatou');
select tests.como_admin_db();
select tests.confirmar_em(:'d', :'o');
select tests.como(:'d');
select is((detalhe_problema(:'o'))->>'ja_confirmei', 'true');
select is((detalhe_problema(:'o'))->>'confirmacoes_pendentes', '1');
select is((detalhe_problema(:'o'))->>'limiar_resolucao', (select valor::int::text from config where chave='confirmacoes_para_resolver'));
select tests.como(:'b');
select is((detalhe_problema(:'o'))->>'pode_contestar_hoje', 'true', 'b pode contestar');
select tests.como_admin_db();
select tests.contestar_em(:'b', :'o');
select tests.como(:'b');
select is((detalhe_problema(:'o'))->>'pode_contestar_hoje', 'false', 'sem confirmações pendentes');

-- ===== eu também vi =====
select tests.em('2026-03-02 02:30+00'); -- 01/03, 23h30 em São Paulo
select tests.como(:'b');
select is(eu_tambem_vi(:'o'), 1);
select tests.como(:'d');
select is(eu_tambem_vi(:'o'), 2);
select tests.como(:'b');
select throws_ok(format($$select eu_tambem_vi(%L)$$, :'o'), 'ja_viu_hoje');
select throws_ok(format($$select eu_tambem_vi(%L)$$, :'r'), 'status_invalido', 'resolvido não');
select is(eu_tambem_vi(:'p'), 1, 'pendente, logado');
select tests.em('2026-03-02 03:30+00'); -- 02/03 em São Paulo
select is(eu_tambem_vi(:'o'), 2, 'outro dia: conta pessoas distintas');
select is((select vistos from problemas_no_mapa() where id=:'o'), 2);
select is((detalhe_problema(:'o'))->>'vistos_total', '2');
select is(((detalhe_problema(:'o'))->>'visto_ultimo')::timestamptz, '2026-03-02 03:30+00'::timestamptz);

-- limite diário: e vê 20 problemas abertos; o 21º falha
select tests.como_admin_db();
insert into problemas (categoria, ponto, status)
select 'outros', ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(-10500 + i * 100)),4326)::geography, 'aberto'
  from generate_series(1, 21) i;
select array_agg(id order by id) filter (where n <= 20) as vinte, (array_agg(id order by id))[21] as ultimo
  from (select id, row_number() over (order by id) n from problemas where categoria = 'outros') t \gset
select tests.como(:'e');
select is((select count(eu_tambem_vi(u)) from unnest(:'vinte'::uuid[]) u), 20::bigint, '20 vistos no dia');
select throws_ok(format($$select eu_tambem_vi(%L)$$, :'ultimo'), 'limite_diario', '21º visto do dia');

-- ===== meus relatos =====
select tests.como(:'a');
select is((select array_agg(problema_id order by problema_id) from meus_relatos()),
          (select array_agg(u order by u) from unnest(array[:'p',:'o',:'r',:'x']::uuid[]) u), 'todos os relatos de a');
select is((select status::text from meus_relatos() where problema_id = :'p'), 'pendente');
select is((select relatado_em from meus_relatos() where problema_id = :'p'), '2026-03-01 15:00+00'::timestamptz);

select * from finish();
rollback;
