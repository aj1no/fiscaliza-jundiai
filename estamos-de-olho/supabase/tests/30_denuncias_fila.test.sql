begin;
\ir _helpers.psql
select plan(19);

update config set valor = 1000 where chave in ('obs_rajada_acoes', 'obs_confirmacoes_dia');
update config set valor = 1 where chave = 'relatos_para_publicar';
update config set valor = 1 where chave = 'admin_exige_mfa';
select tests.em('2026-12-16 12:00-03');

select tests.criar_usuario('dn_adm') as adm \gset
update perfis set admin = true where id = :'adm';
select tests.criar_usuario('dn_comum') as comum \gset
select tests.criar_usuario('dn_autor') as autor \gset
select tests.criar_usuario('dn_d1') as d1 \gset
select tests.criar_usuario('dn_d2') as d2 \gset

select tests.relatar_em(:'autor', 'buraco', 100) as p1 \gset
select id as rel from relatos where problema_id = :'p1' \gset

-- permissão
select tests.como(:'comum');
select throws_ok($$ select admin_listar_denuncias() $$, 'P0001', 'sem_permissao', 'comum: listar');
select throws_ok(format($$ select admin_decidir_denuncia(%L, 'ocultar') $$, :'rel'), 'P0001', 'sem_permissao', 'comum: decidir');
select tests.como_aal1(:'adm');
select throws_ok($$ select admin_listar_denuncias() $$, 'P0001', 'mfa_necessario', 'aal1: listar');
select throws_ok(format($$ select admin_decidir_denuncia(%L, 'ocultar') $$, :'rel'), 'P0001', 'mfa_necessario', 'aal1: decidir');

-- duas denúncias no mesmo relato = um item
select tests.como(:'d1');
select denunciar(:'rel', 'ofensivo');
select tests.como(:'d2');
select denunciar(:'rel', 'spam');
select tests.como(:'adm');
select is(jsonb_array_length(admin_listar_denuncias()), 1, 'um item');
select is((admin_listar_denuncias()->0->>'quantidade')::int, 2, 'quantidade 2');
select is(jsonb_array_length(admin_listar_denuncias()->0->'motivos'), 2, 'dois motivos');

-- decisão inválida e relato sem denúncia
select throws_ok(format($$ select admin_decidir_denuncia(%L, 'apagar') $$, :'rel'), 'P0001', 'parametros_invalidos', 'decisão inválida');
select throws_ok(format($$ select admin_decidir_denuncia(%L, 'ocultar') $$, gen_random_uuid()), 'P0001', 'nao_encontrado', 'sem denúncia aberta');

-- dispensar fecha sem ocultar
select admin_decidir_denuncia(:'rel', 'dispensar');
select tests.como_admin_db();
select is((select oculto from relatos where id = :'rel'), false, 'dispensar não oculta');
select is((select count(*)::int from denuncias where relato_id = :'rel' and decidido_por = :'adm'::uuid), 2,
          'decisão registra decidido_por (o admin)');
select is((select count(*)::int from denuncias where relato_id = :'rel' and decidido_em is null), 0,
          'decisão registra decidido_em');
select tests.como(:'adm');
select is(jsonb_array_length(admin_listar_denuncias()), 0, 'dispensar: sai da lista');

-- nova denúncia reabre com quantidade 1; ocultar fecha e oculta
select tests.como(:'d1');
select denunciar(:'rel', 'de novo');
select tests.como(:'adm');
select is((admin_listar_denuncias()->0->>'quantidade')::int, 1, 'reabre com quantidade 1');
select admin_decidir_denuncia(:'rel', 'ocultar');
select tests.como_admin_db();
select is((select oculto from relatos where id = :'rel'), true, 'ocultar oculta');
select is((select count(*) from denuncias where relato_id = :'rel' and decisao is null), 0::bigint, 'todas fechadas');

-- motivos: no máximo 5 com 6 denúncias abertas
select tests.relatar_em(:'autor', 'iluminacao', 900) as p2 \gset
select id as rel2 from relatos where problema_id = :'p2' \gset
select tests.como(:'d1');
select denunciar(:'rel2', 'm' || g) from generate_series(1, 3) g;
select tests.como(:'d2');
select denunciar(:'rel2', 'n' || g) from generate_series(1, 3) g;
select tests.como(:'adm');
select is((select (e->>'quantidade')::int from jsonb_array_elements(admin_listar_denuncias()) e
            where e->>'relato_id' = :'rel2'), 6, 'seis denúncias abertas');
select is((select jsonb_array_length(e->'motivos') from jsonb_array_elements(admin_listar_denuncias()) e
            where e->>'relato_id' = :'rel2'), 5, 'motivos limitados a 5');

-- relato já oculto por outro caminho sai da fila
select tests.como_admin_db();
update relatos set oculto = true where id = :'rel2';
select tests.como(:'adm');
select is((select count(*)::int from jsonb_array_elements(admin_listar_denuncias()) e
            where e->>'relato_id' = :'rel2'), 0, 'relato oculto não aparece na fila');

select * from finish();
rollback;
