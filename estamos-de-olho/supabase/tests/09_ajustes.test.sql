begin;
\ir _helpers.psql
select plan(6);

select tests.em('2026-12-10 15:00+00');
select tests.criar_usuario('a') as a \gset
select tests.criar_usuario('b') as b \gset

-- relatar: o caminho da foto precisa ser <uid>/<uuid>.jpg
select tests.como(:'a');
select throws_ok(format($$select relatar('arvore', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, %L)$$, :'a' || '/../x.jpg'),
                 'foto_invalida', 'path traversal rejeitado');
select throws_ok(format($$select relatar('arvore', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, %L)$$, :'a' || '/x.jpg'),
                 'foto_invalida', 'nome que não é uuid rejeitado');
select throws_ok(format($$select relatar('arvore', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, %L)$$, :'a' || '/sub/11111111-2222-3333-4444-555555555555.jpg'),
                 'foto_invalida', 'subpasta rejeitada');
select throws_ok(format($$select relatar('arvore', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, %L)$$, :'a' || '/11111111-2222-3333-4444-555555555555.png'),
                 'foto_invalida', 'extensão diferente de .jpg rejeitada');
select throws_ok(format($$select relatar('arvore', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, %L)$$, :'b' || '/11111111-2222-3333-4444-555555555555.jpg'),
                 'foto_invalida', 'pasta de outro usuário rejeitada');
select lives_ok(format($$select relatar('arvore', tests.lat(0), tests.lng(), tests.lat(0), tests.lng(), null, %L)$$, :'a' || '/' || gen_random_uuid()::text || '.jpg'),
                'caminho válido <uid>/<uuid>.jpg aceito');

select * from finish();
rollback;
