begin;
\ir _helpers.psql
select plan(46);

-- Fila de comemorações (app.conquistas_exibicao): uma linha por (pessoa, código, nível), reservada
-- por 2 minutos quando o app a pede e marcada como exibida depois que a festa fecha.
select tests.em('2026-12-18 12:00-03');

-- buraco publicado pela pessoa (relato + crédito), na data dada e sem bairro (não conta para o fiscal)
create function tests.buraco(p_u uuid, p_quando timestamptz) returns void language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
  v_ponto geography := ST_SetSRID(ST_MakePoint(tests.lng(), tests.lat(random() * 100000)), 4326)::geography;
begin
  insert into problemas (id, categoria, ponto, status, criado_em, publicado_em)
  values (v_id, 'buraco', v_ponto, 'aberto', p_quando, p_quando);
  insert into relatos (problema_id, ciclo, usuario_id, categoria, ponto, criado_em)
  values (v_id, 1, p_u, 'buraco', v_ponto, p_quando);
  insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  values (p_u, v_id, 1, 'relato', 10, p_quando);
end;
$$;
-- n buracos espalhados por s semanas (a partir de 02/11/2026, uma segunda-feira)
create function tests.buracos(p_u uuid, p_n int, p_semanas int, p_inicio timestamptz default '2026-11-02 12:00-03')
returns void language sql as $$
  select tests.buraco(p_u, p_inicio + make_interval(days => 7 * (g % p_semanas), hours => g))
    from generate_series(0, p_n - 1) g
$$;
create function tests.novas() returns text language sql as $$
  select coalesce(string_agg(codigo || ':' || nivel || '/' || anterior || '/' || quantidade || '/' || variedade, ' '), '')
    from public.minhas_conquistas_novas()
$$;
create function tests.fila(p_u uuid) returns text language sql as $$
  select coalesce(string_agg(codigo || ':' || nivel || case when exibido_em is null then '' else '*' end, ' '
                             order by codigo, nivel), '')
    from app.conquistas_exibicao where usuario_id = p_u
$$;

-- ===== tabela e funções =====
select has_table('app', 'conquistas_exibicao', 'app.conquistas_exibicao existe');
select ok((select relrowsecurity from pg_class where oid = 'app.conquistas_exibicao'::regclass)
          and not has_table_privilege('anon', 'app.conquistas_exibicao', 'select')
          and not has_table_privilege('authenticated', 'app.conquistas_exibicao', 'select')
          and not has_table_privilege('authenticated', 'app.conquistas_exibicao', 'update'),
          'app.conquistas_exibicao: RLS ligada e sem grant');
select ok((select bool_and(prosecdef) from pg_proc
            where oid in ('public.minhas_conquistas_novas()'::regprocedure,
                          'public.marcar_conquista_exibida(bigint)'::regprocedure)),
          'as duas RPCs são security definer');
select ok((select bool_and(proconfig @> array['search_path=public, app, extensions, pg_temp']) from pg_proc
            where oid in ('public.minhas_conquistas_novas()'::regprocedure,
                          'public.marcar_conquista_exibida(bigint)'::regprocedure)),
          'as duas RPCs fixam o search_path');
select ok(has_function_privilege('authenticated', 'public.minhas_conquistas_novas()', 'execute')
          and has_function_privilege('authenticated', 'public.marcar_conquista_exibida(bigint)', 'execute')
          and not has_function_privilege('anon', 'public.minhas_conquistas_novas()', 'execute')
          and not has_function_privilege('anon', 'public.marcar_conquista_exibida(bigint)', 'execute')
          and not has_function_privilege('public', 'public.minhas_conquistas_novas()', 'execute')
          and not has_function_privilege('public', 'public.marcar_conquista_exibida(bigint)', 'execute'),
          'grants: só authenticated executa');
select ok(not has_function_privilege('authenticated', 'app.carregar_conquistas_exibidas()', 'execute'),
          'a carga histórica não é chamável pelo cliente');

-- ===== carga histórica (C4): quem já tinha nível na estreia não ganha festa =====
select tests.criar_usuario('festa_a') as a \gset
select tests.buracos(:'a', 10, 3);
select is((select nivel::int from app.emblemas_nivel where usuario_id = :'a' and codigo = 'cacador_buracos'), 2,
          'A chega ao caçador II antes da carga');
select app.carregar_conquistas_exibidas();
select is(tests.fila(:'a'), 'cacador_buracos:1* cacador_buracos:2* primeiro_relato:1*',
          'carga: todo nível alcançado fica marcado como exibido');
select tests.como(:'a');
select is((select count(*)::int from public.minhas_conquistas_novas()), 0, 'carga: A recebe 0 linhas');
select tests.como_admin_db();

-- ===== nível novo =====
select tests.criar_usuario('festa_b') as b \gset
select tests.buracos(:'b', 3, 1);
select tests.como(:'b');
select is(tests.novas(), 'cacador_buracos:1/0/3/0 primeiro_relato:1/0/1/0',
          'B: duas conquistas novas, na ordem das especialidades, com as metas do nível');
-- reserva: a segunda chamada dentro de 2 minutos não devolve nada (outra aba, outro aparelho)
select is((select count(*)::int from public.minhas_conquistas_novas()), 0, 'reserva: segunda chamada devolve 0 linhas');
select tests.em('2026-12-18 12:01:59-03');
select is((select count(*)::int from public.minhas_conquistas_novas()), 0, 'reserva: ainda vale com 1 min 59 s');
select tests.em('2026-12-18 12:03-03');
select is((select count(*)::int from public.minhas_conquistas_novas()), 2, 'reserva vencida (3 min): devolve de novo');
-- exibição
select tests.como_admin_db();
select x.id as b_primeiro from app.conquistas_exibicao x where x.usuario_id = :'b' and x.codigo = 'primeiro_relato' \gset
select x.id as b_cacador from app.conquistas_exibicao x where x.usuario_id = :'b' and x.codigo = 'cacador_buracos' \gset
select tests.como(:'b');
select public.marcar_conquista_exibida(:'b_primeiro');
select public.marcar_conquista_exibida(:'b_primeiro');
select tests.como_admin_db();
select is(tests.fila(:'b'), 'cacador_buracos:1 primeiro_relato:1*', 'marcar é idempotente e só marca aquele código');
select tests.como(:'b');
select tests.em('2026-12-18 12:10-03');
select is(tests.novas(), 'cacador_buracos:1/0/3/0', 'o que foi marcado não volta');
select public.marcar_conquista_exibida(:'b_cacador');
select tests.em('2026-12-18 12:20-03');
select is((select count(*)::int from public.minhas_conquistas_novas()), 0, 'tudo exibido: 0 linhas');
select tests.em('2026-12-19 12:20-03');
select is((select count(*)::int from public.minhas_conquistas_novas()), 0, 'tudo exibido: 0 linhas no dia seguinte');
-- caçador II: a linha nova tem anterior = 1
select tests.como_admin_db();
select tests.buracos(:'b', 7, 3, '2026-11-09 12:00-03');
select tests.como(:'b');
select is(tests.novas(), 'cacador_buracos:2/1/10/3', 'nível novo: uma linha, anterior 1, meta 10 em 3 semanas');
select tests.como_admin_db();

-- ===== salto: de 0 para 2 =====
select tests.em('2026-12-18 12:00-03');
select tests.criar_usuario('festa_c') as c \gset
select tests.buracos(:'c', 10, 3);
select tests.como(:'c');
select is(tests.novas(), 'cacador_buracos:2/0/10/3 primeiro_relato:1/0/1/0',
          'salto 0 → 2: uma linha só do caçador, nível 2 e anterior 0');
select tests.como_admin_db();
select is(tests.fila(:'c'), 'cacador_buracos:1 cacador_buracos:2 primeiro_relato:1', 'o nível 1 do salto também está na fila');
select x.id as c_cacador from app.conquistas_exibicao x
 where x.usuario_id = :'c' and x.codigo = 'cacador_buracos' and x.nivel = 2 \gset
select x.id as c_primeiro from app.conquistas_exibicao x
 where x.usuario_id = :'c' and x.codigo = 'primeiro_relato' \gset
select tests.como(:'c');
select public.marcar_conquista_exibida(:'c_cacador');
select tests.como_admin_db();
select is(tests.fila(:'c'), 'cacador_buracos:1* cacador_buracos:2* primeiro_relato:1',
          'marcar o nível 2 marca o nível 1 do mesmo código');

-- ===== contas =====
select tests.como(:'b');
select throws_ok(format('select public.marcar_conquista_exibida(%s)', :'c_primeiro'), 'P0001', 'nao_encontrado',
                 'B não marca a linha de C');
select throws_ok('select public.marcar_conquista_exibida(-1)', 'P0001', 'nao_encontrado', 'id inexistente: nao_encontrado');
select tests.em('2026-12-18 12:30-03');
select is((select count(*)::int from public.minhas_conquistas_novas() where id = :'c_primeiro'), 0,
          'B não recebe as linhas de C');
select tests.como(:'c');
select is(tests.novas(), 'primeiro_relato:1/0/1/0', 'a linha de C continua para C');
select tests.como_admin_db();
select is((select exibido_em from app.conquistas_exibicao where id = :'c_primeiro'), null,
          'a tentativa de B não marcou nada');

-- ===== oscilação: nivel_que_volta_nao_comemora_de_novo =====
-- A está no caçador II, já exibido. O admin sobe a meta da prata: A cai para I; a meta volta: A
-- volta para II, sem linha nova na fila.
update app.metas_especialidades set quantidade = 11 where codigo = 'cacador_buracos' and nivel = 2;
select is((select nivel::int from app.emblemas_nivel where usuario_id = :'a' and codigo = 'cacador_buracos'), 1,
          'meta maior: A cai para o caçador I');
select tests.como(:'a');
select is((select count(*)::int from public.minhas_conquistas_novas()), 0, 'nível que cai não gera linha');
select tests.como_admin_db();
update app.metas_especialidades set quantidade = 10 where codigo = 'cacador_buracos' and nivel = 2;
select is((select nivel::int from app.emblemas_nivel where usuario_id = :'a' and codigo = 'cacador_buracos'), 2,
          'meta de volta: A volta ao caçador II');
select tests.como(:'a');
select is((select count(*)::int from public.minhas_conquistas_novas()), 0, 'nivel_que_volta_nao_comemora_de_novo');
select tests.como_admin_db();
select is(tests.fila(:'a'), 'cacador_buracos:1* cacador_buracos:2* primeiro_relato:1*', 'a fila de A não mudou');

-- ===== sessão =====
select tests.como_anon();
select throws_ok('select * from public.minhas_conquistas_novas()', '42501', null, 'anon não executa minhas_conquistas_novas');
select throws_ok('select public.marcar_conquista_exibida(1)', '42501', null, 'anon não executa marcar_conquista_exibida');
select tests.como_admin_db();
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
select throws_ok('select * from public.minhas_conquistas_novas()', 'P0001', 'nao_autenticado',
                 'sem sessão: nao_autenticado');
select throws_ok('select public.marcar_conquista_exibida(1)', 'P0001', 'nao_autenticado',
                 'sem sessão: nao_autenticado ao marcar');
select tests.como_admin_db();

-- ===== conta banida não recebe =====
select tests.criar_usuario('festa_d') as d \gset
select tests.buracos(:'d', 3, 1);
update perfis set banido = true where id = :'d';
select tests.como(:'d');
select is((select count(*)::int from public.minhas_conquistas_novas()), 0, 'conta banida: sem níveis, sem festa');
select tests.como_admin_db();

-- ===== nível que caiu antes de ser exibido não comemora =====
select tests.em('2026-12-20 12:00-03');
select tests.criar_usuario('festa_e') as e \gset
select tests.buracos(:'e', 3, 1);
select tests.como(:'e');
select is(tests.novas(), 'cacador_buracos:1/0/3/0 primeiro_relato:1/0/1/0', 'E: caçador I e primeiro relato na fila');
select tests.como_admin_db();
select x.id as e_cacador from app.conquistas_exibicao x where x.usuario_id = :'e' and x.codigo = 'cacador_buracos' \gset
select x.id as e_primeiro from app.conquistas_exibicao x where x.usuario_id = :'e' and x.codigo = 'primeiro_relato' \gset
delete from pontos_lancamentos
 where id = (select id from pontos_lancamentos where usuario_id = :'e' order by criado_em limit 1);
select is((select count(*)::int from app.emblemas_nivel where usuario_id = :'e' and codigo = 'cacador_buracos'), 0,
          'estorno: E perde o caçador I');
select tests.em('2026-12-20 12:05-03');
select tests.como(:'e');
select public.marcar_conquista_exibida(:'e_primeiro');
select is((select count(*)::int from public.minhas_conquistas_novas()), 0, 'nível que caiu antes da festa: 0 linhas');
select tests.como_admin_db();

-- ===== renovar_conquista: a festa aberta segura a reserva =====
select tests.criar_usuario('festa_f') as f \gset
select tests.buracos(:'f', 3, 1);
select tests.em('2026-12-20 13:00-03');
select tests.como(:'f');
select is((select count(*)::int from public.minhas_conquistas_novas()), 2, 'F: duas conquistas reservadas');
select tests.como_admin_db();
select x.id as f_cacador from app.conquistas_exibicao x where x.usuario_id = :'f' and x.codigo = 'cacador_buracos' \gset
select x.id as f_primeiro from app.conquistas_exibicao x where x.usuario_id = :'f' and x.codigo = 'primeiro_relato' \gset
select tests.em('2026-12-20 13:01:30-03');
select tests.como(:'f');
select public.renovar_conquista(:'f_cacador');
select tests.em('2026-12-20 13:02:30-03');
select is(tests.novas(), 'primeiro_relato:1/0/1/0', 'renovada: o caçador segue reservado; o primeiro relato venceu e volta');
select tests.em('2026-12-20 13:03:31-03');
select is(tests.novas(), 'cacador_buracos:1/0/3/0', 'a reserva renovada vence 2 min depois da renovação');
select tests.como(:'b');
select throws_ok(format('select public.renovar_conquista(%s)', :'f_cacador'), 'P0001', 'nao_encontrado', 'B não renova a linha de F');
select tests.como(:'f');
select public.marcar_conquista_exibida(:'f_cacador');
select throws_ok(format('select public.renovar_conquista(%s)', :'f_cacador'), 'P0001', 'nao_encontrado', 'linha já exibida não é renovada');
select tests.como_anon();
select throws_ok('select public.renovar_conquista(1)', '42501', null, 'anon não executa renovar_conquista');
select tests.como_admin_db();
select ok((select prosecdef and proconfig @> array['search_path=public, app, extensions, pg_temp'] from pg_proc
            where oid = 'public.renovar_conquista(bigint)'::regprocedure)
          and has_function_privilege('authenticated', 'public.renovar_conquista(bigint)', 'execute')
          and not has_function_privilege('public', 'public.renovar_conquista(bigint)', 'execute'),
          'renovar_conquista: security definer, search_path fixo e só authenticated');

select * from finish();
rollback;
