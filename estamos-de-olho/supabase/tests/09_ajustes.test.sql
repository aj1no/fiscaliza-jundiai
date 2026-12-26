begin;
\ir _helpers.psql
select plan(6);

select tests.em('2026-12-10 15:00+00');
select tests.criar_usuario('a') as a \gset
select tests.criar_usuario('b') as b \gset

-- relatar: o caminho da foto precisa ser <uuid>.jpg, um arquivo da própria conta; o formato
-- antigo <uid>/<uuid>.jpg e variações são rejeitados
select gen_random_uuid()::text || '.jpg' as nova \gset
insert into storage.objects (bucket_id, name, owner_id) values ('fotos', :'nova', :'a');
select tests.como(:'a');
select throws_ok(format($$select relatar('arvore', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, %L, p_precisao_m => 12)$$, :'a' || '/../x.jpg'),
                 'foto_invalida', 'path traversal rejeitado');
select throws_ok(format($$select relatar('arvore', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, %L, p_precisao_m => 12)$$, :'a' || '/x.jpg'),
                 'foto_invalida', 'nome que não é uuid rejeitado');
select throws_ok(format($$select relatar('arvore', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, %L, p_precisao_m => 12)$$, :'a' || '/sub/11111111-2222-3333-4444-555555555555.jpg'),
                 'foto_invalida', 'subpasta rejeitada');
select throws_ok(format($$select relatar('arvore', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, %L, p_precisao_m => 12)$$, :'a' || '/11111111-2222-3333-4444-555555555555.png'),
                 'foto_invalida', 'extensão diferente de .jpg rejeitada');
select throws_ok(format($$select relatar('arvore', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, %L, p_precisao_m => 12)$$, :'b' || '/11111111-2222-3333-4444-555555555555.jpg'),
                 'foto_invalida', 'pasta de outro usuário rejeitada');
select lives_ok(format($$select relatar('arvore', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, %L, p_precisao_m => 12)$$, :'nova'),
                'caminho opaco <uuid>.jpg da própria conta aceito');

select * from finish();
rollback;
