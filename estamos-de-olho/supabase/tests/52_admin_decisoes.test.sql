begin;
\ir _helpers.psql
select plan(265);

-- Decisões motivadas (lote 05): objeto certo, motivo, estado esperado, operação repetida, conjunto do D14, caminho
-- inteiro do "Recusado" (D13), conta em observação e fora dela, e o mesmo efeito das funções antigas.
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave = 'admin_exige_mfa';
update config set valor = 3 where chave in ('relatos_para_publicar', 'confirmacoes_para_resolver');

create function tests.membro(p_uid uuid, p_nome text, p_matriz jsonb) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  select p_uid, u.email, p_nome, 'personalizado', 'vinculado' from auth.users u where u.id = p_uid returning id into v_id;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select v_id, e.key, true, e.value ~ 'W', e.value ~ 'X' from jsonb_each_text(p_matriz) e;
  return v_id;
end; $$;
create function tests.ator(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function tests.erro(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return case when sqlstate = 'P0001' then sqlerrm else sqlstate end;
end; $$;
create function tests.erro_como(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $$
declare v text;
begin
  perform tests.como(p_uid, p_aal);
  v := tests.erro(p_sql);
  perform tests.como_admin_db();
  return v;
end; $$;
create function tests.estado(p uuid) returns jsonb language sql as $$ select app.problema_estado(pr) from public.problemas pr where pr.id = p $$;
create function tests.abertas(p uuid) returns jsonb language sql as $$
  select jsonb_build_object('denuncias', coalesce(jsonb_agg(id), '[]')) from public.denuncias where relato_id = p and decisao is null
$$;
create function tests.sit(p uuid) returns text language sql as $$ select app.situacao_painel(pr) from public.problemas pr where pr.id = p $$;
-- decide como quem está na sessão, com o estado de agora
create function tests.decidir(p uuid, p_dec text, p_op uuid default gen_random_uuid(), p_motivo text default 'Motivo de teste') returns jsonb language sql as $$
  select admin_decidir_problema(p, (select analise_motivo from public.problemas where id = p), p_dec, p_motivo, tests.estado(p), p_op)
$$;
create function tests.pendentes(p_uid uuid) returns uuid[] language sql as $$
  select coalesce(array_agg(sinal_id order by sinal_id), '{}') from app.sinais_pendentes() where usuario_id = p_uid
$$;
create function tests.conta_estado(p_uid uuid) returns jsonb language sql as $$ select app.conta_estado(pf) from public.perfis pf where pf.id = p_uid $$;
create function tests.conta(p_uid uuid, p_dec text, p_sinais uuid[] default null, p_op uuid default gen_random_uuid()) returns jsonb language sql as $$
  select admin_decidir_conta(p_uid, p_dec, 'Motivo da conta', coalesce(p_sinais, tests.pendentes(p_uid)),
                             tests.conta_estado(p_uid), p_op)
$$;
create function tests.ultima() returns app.admin_auditoria language sql as $$ select * from app.admin_auditoria order by id desc limit 1 $$;
-- retrato do que o app cidadão usa (sem ids novos): situação, pontos, eventos, níveis, contas, sinais e relatos
create function tests.retrato() returns jsonb language sql as $$
  select jsonb_build_object(
    'problemas', (select jsonb_agg(to_jsonb(x) order by x.id) from public.problemas x),
    'ciclos', (select jsonb_agg(to_jsonb(x) order by x.problema_id, x.numero) from public.ciclos x),
    'eventos', (select jsonb_agg(to_jsonb(x) - 'id' order by x.problema_id, x.criado_em, x.tipo, x.ciclo) from public.eventos x),
    'pontos', (select jsonb_agg(to_jsonb(x) - 'id' order by x.usuario_id, x.problema_id, x.tipo, x.ciclo) from public.pontos_lancamentos x),
    'niveis', (select jsonb_agg(jsonb_build_object('u', x.usuario_id, 'c', x.codigo, 'n', x.nivel) order by x.usuario_id, x.codigo, x.nivel) from app.emblemas_nivel x),
    'contas', (select jsonb_agg(to_jsonb(x) order by x.id) from public.perfis x),
    'sinais', (select jsonb_agg(to_jsonb(x) - 'id' order by x.usuario_id, x.regra, x.criado_em, x.detalhe::text) from public.sinais_suspeita x),
    'relatos', (select jsonb_agg(jsonb_build_object('id', x.id, 'oculto', x.oculto) order by x.id) from public.relatos x),
    'denuncias', (select jsonb_agg(to_jsonb(x) order by x.id) from public.denuncias x),
    'publico', estatisticas('30d'))
$$;

select tests.criar_usuario('d52_mod', true, '2026-01-01') as u_mod \gset
select tests.criar_usuario('d52_mod2', true, '2026-01-01') as u_mod2 \gset
select tests.criar_usuario('d52_ler', true, '2026-01-01') as u_ler \gset
select tests.criar_usuario('d52_lista', true, '2026-01-01') as u_lis \gset
select tests.membro(:'u_mod', 'Moderadora', '{"lista":"RW","moderacao":"RW"}') as m_mod \gset
select tests.membro(:'u_mod2', 'Outro', '{"lista":"RW","moderacao":"RW"}') as m_mod2 \gset
select tests.membro(:'u_ler', 'Só lê', '{"lista":"R","moderacao":"R"}') as m_ler \gset
select tests.membro(:'u_lis', 'Só lista', '{"lista":"RW"}') as m_lis \gset
-- contas antigas bastantes para a regra "só contas novas" valer
select count(tests.criar_usuario('velha' || i, true, '2026-01-01')) from generate_series(1, 30) i;
select tests.criar_usuario('n' || i, true, '2026-12-20') from generate_series(1, 9) i;
select id as n1 from perfis where apelido = 'n1' \gset
select id as n2 from perfis where apelido = 'n2' \gset
select id as n3 from perfis where apelido = 'n3' \gset
select id as n4 from perfis where apelido = 'n4' \gset
select id as n5 from perfis where apelido = 'n5' \gset
select id as n6 from perfis where apelido = 'n6' \gset

-- publicado por três contas antigas (a partir da p_i-ésima)
create function tests.aberto(p_cat public.categoria, p_norte float8, p_i int) returns uuid language plpgsql as $$
declare v uuid;
begin
  for i in p_i..p_i + 2 loop
    v := tests.relatar_em((select id from public.perfis where apelido = 'velha' || i), p_cat, p_norte);
  end loop;
  return v;
end; $$;

-- três contas novas: vai para a análise da publicação
select tests.relatar_em(:'n1', 'buraco', 0) as p1 \gset
select tests.relatar_em(:'n2', 'buraco', 0);
select tests.relatar_em(:'n3', 'buraco', 0);
select tests.relatar_em(:'n1', 'mato_alto', 1000) as p2 \gset
select tests.relatar_em(:'n2', 'mato_alto', 1000);
select tests.relatar_em(:'n3', 'mato_alto', 1000);
select is(tests.estado(:'p1')->>'analise_motivo', 'publicacao', 'cenário: em análise');
select tests.relatar_em(:'n4', 'calcada', 2000) as p_comum \gset

-- ===== portão, grants e pedidos inválidos =====
create table tests.chamadas (n int, sql text);
insert into tests.chamadas values
  (1, format('select admin_decidir_problema(%L, %L, %L, %L, %L, %L)', :'p1', 'publicacao', 'aprovar', 'x', tests.estado(:'p1'), gen_random_uuid())),
  (2, format('select admin_decidir_relato(%L, %L, %L, %L, %L)', gen_random_uuid(), 'ocultar', 'x', '{"denuncias":[]}', gen_random_uuid())),
  (3, format('select admin_decidir_conta(%L, %L, %L, %L, %L, %L)', :'n1', 'liberar', 'x', '{}', '{"em_observacao":false}', gen_random_uuid()));
select max(id) as a0 from app.admin_auditoria \gset
select is(tests.erro_como(:'u_ler', sql), 'sem_permissao', 'moderação R não decide · ' || n) from tests.chamadas;
select is(tests.erro_como(:'u_lis', sql), 'sem_permissao', 'só lista não decide · ' || n) from tests.chamadas;
select is(tests.erro_como(:'n1', sql), 'sem_permissao', 'cidadão não decide · ' || n) from tests.chamadas;
select is(tests.erro_como(:'u_mod', sql, 'aal1'), 'mfa_necessario', 'aal1 não decide · ' || n) from tests.chamadas;
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), 'grants · ' || f)
  from unnest(array['public.admin_decidir_problema(uuid,text,text,text,jsonb,uuid)', 'public.admin_decidir_relato(uuid,text,text,jsonb,uuid)', 'public.admin_decidir_conta(uuid,text,text,uuid[],jsonb,uuid)']) f;
select ok(not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'), 'interna fechada · ' || p.proname)
  from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname like '%\_interna' order by p.proname;

select tests.ator(:'u_mod');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %s, %L, %L)', :'p1', 'publicacao', 'recusar', m, tests.estado(:'p1'), gen_random_uuid())), 'motivo_obrigatorio', 'motivo inválido · ' || left(m, 12))
  from unnest(array['null', $$''$$, $$E' \n\t '$$, $$repeat('é', 501)$$]) m;
select is(tests.erro(format('select admin_decidir_relato(gen_random_uuid(), %L, %L, null, gen_random_uuid())', 'ocultar', ' ')), 'motivo_obrigatorio', 'relato: motivo obrigatório');
select is(tests.erro(format('select admin_decidir_conta(%L, %L, null, %L, %L, gen_random_uuid())', :'n1', 'liberar', '{}', '{"em_observacao":false}')), 'motivo_obrigatorio', 'conta: motivo obrigatório');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, null)', :'p1', 'publicacao', 'recusar', 'x', tests.estado(:'p1'))), 'operacao_obrigatoria', 'operação obrigatória');
select is(tests.erro(format('select admin_decidir_problema(gen_random_uuid(), %L, %L, %L, %L, gen_random_uuid())', 'publicacao', 'recusar', 'x', '{}')), 'nao_encontrado', 'ocorrência inexistente');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, null, gen_random_uuid())', :'p1', 'publicacao', 'recusar', 'x')), 'parametros_invalidos', 'estado esperado obrigatório');

-- D14: toda combinação fora do conjunto é recusada
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p1', m, d, 'x', tests.estado(:'p1'))), 'decisao_invalida', format('D14: %s em %s', d, m))
  from unnest(array['publicacao', 'resolucao', 'verificacao', 'fraude', 'denuncia']) m, unnest(array['aprovar', 'recusar', 'continua', 'resolvido', 'falso', 'aberto']) d
 where (m, d) not in (('publicacao', 'aprovar'), ('publicacao', 'recusar'), ('resolucao', 'aprovar'), ('resolucao', 'recusar'), ('verificacao', 'continua'), ('verificacao', 'resolvido'), ('verificacao', 'falso'));
select is(tests.erro(format('select admin_decidir_problema(%L, %L, null, %L, %L, gen_random_uuid())', :'p1', 'publicacao', 'x', '{}')), 'decisao_invalida', 'D14: decisão nula');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p_comum', 'publicacao', 'aprovar', 'x', tests.estado(:'p_comum'))), 'nao_elegivel', 'caso comum: o servidor não aceita decidir');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p1', 'resolucao', 'aprovar', 'x', tests.estado(:'p1'))), 'nao_elegivel', 'motivo da fila diferente do real');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p1', 'publicacao', 'aprovar', 'x', tests.estado(:'p1') || e::jsonb)), 'estado_mudou', 'estado diferente · ' || e)
  from unnest(array['{"status":"aberto"}', '{"em_analise":false}', '{"analise_motivo":"resolucao"}', '{"ciclo_atual":2}', '{"status":null}', '{"analise_recusada_em":"2026-12-01T00:00:00.000000Z"}',
         '{"verificacao_zerada_em":"2026-12-01T00:00:00.000000Z"}', '{"contribuicoes":{"relatos":2}}', '{"contribuicoes":null}']) e;
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p1', 'publicacao', 'aprovar', 'x', tests.estado(:'p1') - k)), 'parametros_invalidos', 'estado incompleto · ' || k)
  from jsonb_object_keys(tests.estado(:'p1')) k;
select is((select count(*)::int from app.admin_auditoria where id > :a0), 0, 'nada recusado deixa auditoria');
select is((select count(*)::int from app.admin_operacoes), 0, 'nem operação');

-- ===== aprovar a publicação =====
savepoint aprovar;
select gen_random_uuid() as op1 \gset
select tests.estado(:'p1') as e1 \gset
create temp table r1 as select admin_decidir_problema(:'p1', 'publicacao', 'aprovar', E'  Foto confirma o buraco \n', tests.estado(:'p1'), :'op1') as j;
select is((select j from r1), '{"antes":{"status":"pendente","em_analise":true,"analise_motivo":"publicacao","ciclo_atual":1},"depois":{"status":"aberto","em_analise":false,"analise_motivo":null,"ciclo_atual":1},
  "situacao_painel_antes":"validacao","situacao_painel_depois":"aberto","publicado":true,"resolvido":false}'::jsonb, 'aprovar: resultado');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p1' and tipo = 'relato'), 3, 'aprovar: pontos dos três relatos');
select is(((tests.ultima()).acao, (tests.ultima()).area, (tests.ultima()).objeto_tipo, (tests.ultima()).objeto_id, (tests.ultima()).motivo, (tests.ultima()).operacao_id, (tests.ultima()).ator_nome)::text,
  format('(aprovacao,moderacao,problema,%s,"Foto confirma o buraco",%s,Moderadora)', :'p1', :'op1'), 'aprovar: auditoria com motivo aparado');
select is((tests.ultima()).protocolo, (select protocolo from problemas where id = :'p1'), 'aprovar: auditoria com protocolo');
select is(((tests.ultima()).antes->>'status', (tests.ultima()).depois->>'status', (tests.ultima()).contexto->>'item', (tests.ultima()).contexto->>'rotulo')::text,
  format('(pendente,aberto,problema:%s:publicacao,"Publicação aprovada")', :'p1'), 'aprovar: antes, depois e item');
select ok(not exists (select 1 from app.fila_itens() where problema_id = :'p1'), 'aprovar: sai da fila');
-- repetição
select max(id) as a1 from app.admin_auditoria \gset
create temp table ret as select tests.retrato() as j;
select is(admin_decidir_problema(:'p1', 'publicacao', 'aprovar', 'Foto confirma o buraco', :'e1', :'op1'), (select j from r1), 'repetir: o mesmo resultado');
select is((select max(id) from app.admin_auditoria), :a1::bigint, 'repetir: nenhuma auditoria nova');
select is(tests.retrato(), (select j from ret), 'repetir: nenhum segundo efeito');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, %L)', p, 'publicacao', d, m, :'e1', :'op1')), 'operacao_reutilizada', 'mesma operação com outro pedido · ' || n)
  from (values (:'p2', 'aprovar', 'Foto confirma o buraco', 'ocorrência'), (:'p1', 'recusar', 'Foto confirma o buraco', 'decisão'), (:'p1', 'aprovar', 'outro', 'motivo')) v(p, d, m, n);
select is(tests.erro(format('select admin_decidir_relato(%L, %L, %L, %L, %L)', gen_random_uuid(), 'ocultar', 'x', '{"denuncias":[]}', :'op1')), 'operacao_reutilizada', 'mesma operação em outra RPC');
select tests.ator(:'u_mod2');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, %L)', :'p1', 'publicacao', 'aprovar', 'Foto confirma o buraco', :'e1', :'op1')), 'operacao_reutilizada', 'mesma operação de outra pessoa');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p1', 'publicacao', 'recusar', 'x', :'e1')), 'estado_mudou', 'segunda pessoa com a tela antiga');
select ok(strpos((select string_agg(resultado::text, '') from app.admin_operacoes), 'Foto confirma') = 0, 'a operação guardada não copia o motivo');
rollback to aprovar;

-- aprovar confere de novo, sem forçar
savepoint semforca;
update perfis set banido = true where id = :'n1';
select is((select (j->'publicado')::text || (j->>'situacao_painel_depois') from tests.decidir(:'p1', 'aprovar') j), 'falsevalidacao', 'aprovar sem relatos bastantes: não publica');
select is((tests.ultima()).contexto->>'rotulo', 'Publicação aprovada, sem atingir o mínimo', 'aprovar sem publicar: a auditoria diz');
rollback to semforca;

-- ===== D13: o caminho inteiro do "Recusado" =====
savepoint d13;
select tests.estado(:'p1') as tela_velha \gset
select is(tests.decidir(:'p1', 'recusar')->>'situacao_painel_depois', 'recusado', 'D13: a decisão devolve Recusado');
select is(((tests.ultima()).antes->>'analise_motivo', (tests.ultima()).criado_em = (select analise_recusada_em from problemas where id = :'p1'), (tests.ultima()).acao, (tests.ultima()).depois->>'situacao')::text,
  '(publicacao,t,recusa,recusado)', 'D13: auditoria com o motivo da análise e a hora da recusa');
select is((select status::text from problemas where id = :'p1'), 'pendente', 'D13: segue pendente no aplicativo');
select is(admin_ocorrencia_ficha(:'p1')->>'situacao', 'recusado', 'D13: ficha');
select is((select x->>'situacao' from jsonb_array_elements(admin_ocorrencias_listar('{"aba":"recusado"}', 'registro', -1, 1, 50)->'itens') x where x->>'problema_id' = :'p1'), 'recusado', 'D13: lista, aba Recusadas');
select is((select d->>'motivo' from jsonb_array_elements(admin_ocorrencia_ficha(:'p1')->'linha_do_tempo'->'decisoes') d), 'Motivo de teste', 'D13: a linha do tempo mostra o motivo');
select is(admin_ocorrencia_ficha(:'p1')->'moderacao'->'elegivel', 'false'::jsonb, 'D13: não é mais elegível');
savepoint relato_novo;
select tests.estado(:'p1') as depois_recusa \gset
select tests.em('2026-12-23 10:00-03');
select tests.relatar_em(:'n5', 'buraco', 0);
select tests.ator(:'u_mod');
select is(tests.sit(:'p1') || ' ' || (tests.estado(:'p1')->>'em_analise'), 'validacao true', 'D13: relato novo válido traz de volta à análise');
select ok(exists (select 1 from app.fila_itens() where problema_id = :'p1' and tipo = 'validacao'), 'D13: e à fila');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p1', 'publicacao', d, 'x', :'tela_velha')), 'estado_mudou', 'recusada e de volta: a tela de antes não decide · ' || d) from unnest(array['aprovar', 'recusar']) d;
select tests.estado(:'p1') as sem_ultimo \gset
savepoint chegou;
select tests.relatar_em(:'n6', 'buraco', 0);
select tests.ator(:'u_mod');
select is((tests.estado(:'p1') - 'contribuicoes') = (:'sem_ultimo'::jsonb - 'contribuicoes'), true, 'relato durante a análise: só as contribuições mudam');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p1', 'publicacao', 'recusar', 'x', :'sem_ultimo')), 'estado_mudou', 'relato durante a análise: a tela sem ele não decide');
select is(tests.decidir(:'p1', 'recusar')->>'situacao_painel_depois', 'recusado', 'relato durante a análise: a tela nova decide');
rollback to chegou;
select is(tests.decidir(:'p1', 'recusar')->>'situacao_painel_depois', 'recusado', 'D13: recusar de novo');
select tests.em('2027-02-25 07:00-03');
select app.expirar_pendentes();
select is((select status::text from problemas where id = :'p1'), 'expirado', 'D13: expira aos 60 dias');
select is(tests.sit(:'p1'), 'recusado', 'D13: e continua Recusado');
select is(admin_ocorrencia_ficha(:'p1')->>'situacao', 'recusado', 'D13: também na ficha');
rollback to relato_novo;
select tests.em('2026-12-23 10:00-03');
select app.colocar_em_observacao(:'n5', 'rajada', '{}');
select tests.relatar_em(:'n5', 'buraco', 0);
select is(tests.sit(:'p1'), 'recusado', 'D13: relato de conta que não vale não traz de volta');
select tests.em('2027-02-25 07:00-03');
select app.expirar_pendentes();
select is((select status::text from problemas where id = :'p1') || ' ' || tests.sit(:'p1'), 'expirado recusado', 'D13: 60 dias sem novidade continua Recusado');
rollback to d13;

-- ===== verificação e conserto =====
select tests.aberto('arvore', 300, 1) as p_ver \gset
select tests.aberto('iluminacao', 600, 4) as p_res \gset
update problemas set em_analise = true, analise_motivo = 'verificacao' where id = :'p_ver';
insert into confirmacoes_resolucao (problema_id, ciclo, usuario_id, criado_em) select :'p_res', 1, u, app.agora() from unnest(array[:'n4', :'n5', :'n6']::uuid[]) u;
update problemas set em_analise = true, analise_motivo = 'resolucao' where id = :'p_res';
select tests.ator(:'u_mod');
select tests.estado(:'p_ver') as e_ver, tests.estado(:'p_res') as e_res \gset
savepoint ver;
select is((select (j->>'situacao_painel_depois') || (j->>'resolvido') from tests.decidir(:'p_ver', 'continua') j), 'abertofalse', 'verificação · continua');
select is((tests.ultima()).acao || ' ' || ((tests.ultima()).contexto->>'rotulo'), 'decisao Verificação: continua aberto', 'verificação · continua: auditoria');
update problemas set em_analise = true, analise_motivo = 'verificacao' where id = :'p_ver';
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p_ver', 'verificacao', d, 'x', :'e_ver')), 'estado_mudou', 'continua e de volta: a tela de antes não decide · ' || d) from unnest(array['continua', 'resolvido', 'falso']) d;
rollback to ver;
insert into sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, resposta, respondida_em) values (:'n4', :'p_ver', 1, 'continua', true, 'sim', app.agora());
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p_ver', 'verificacao', 'falso', 'x', :'e_ver')), 'estado_mudou', 'resposta sorteada durante a análise: a tela de antes não decide');
rollback to ver;
update confirmacoes_resolucao set zerada_em = app.agora() where problema_id = :'p_res' and usuario_id = :'n4';
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p_res', 'resolucao', 'aprovar', 'x', :'e_res')), 'estado_mudou', 'confirmação zerada durante a análise: a tela de antes não decide');
rollback to ver;
select is((select (j->>'situacao_painel_depois') || (j->>'resolvido') from tests.decidir(:'p_ver', 'resolvido') j), 'resolvidotrue', 'verificação · resolvido');
select is((tests.ultima()).acao || ' ' || ((tests.ultima()).contexto->>'rotulo'), 'decisao Verificação: resolvido pela equipe', 'verificação · resolvido: auditoria');
rollback to ver;
select is(tests.decidir(:'p_ver', 'falso')->>'situacao_painel_depois', 'recusado', 'verificação · falso');
select is((tests.ultima()).acao || ' ' || ((tests.ultima()).contexto->>'rotulo'), 'decisao Verificação: marcado como falso', 'verificação · falso: auditoria');
rollback to ver;
select is((select (j->>'situacao_painel_depois') || (j->>'resolvido') from tests.decidir(:'p_res', 'aprovar') j), 'resolvidotrue', 'conserto · aprovar resolve');
rollback to ver;
select is(tests.decidir(:'p_res', 'recusar')->>'situacao_painel_depois', 'aberto', 'conserto · recusar mantém aberto, não Recusado');
rollback to ver;

-- recusada e de volta à análise com as mesmas contribuições: só a hora da recusa mudou
select tests.decidir(:'p_res', 'recusar');
update problemas set em_analise = true, analise_motivo = 'resolucao' where id = :'p_res';
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p_res', 'resolucao', d, 'x', :'e_res')), 'estado_mudou', 'recusado e de volta: a tela de antes não decide · ' || d) from unnest(array['aprovar', 'recusar']) d;
rollback to ver;
-- aprovar sem atingir o mínimo e voltar com as mesmas contribuições: só o marcador muda
update config set valor = 9 where chave = 'confirmacoes_para_resolver';
select is(tests.decidir(:'p_res', 'aprovar')->>'resolvido', 'false', 'cenário: aprovado sem atingir o mínimo');
update problemas set em_analise = true, analise_motivo = 'resolucao' where id = :'p_res';
select is(tests.estado(:'p_res') - 'marcador', :'e_res'::jsonb - 'marcador', 'cenário: tudo igual, menos o marcador');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p_res', 'resolucao', 'recusar', 'x', :'e_res')), 'estado_mudou', 'aprovado e de volta: a tela de antes não decide');
rollback to ver;
update config set valor = 9 where chave = 'confirmacoes_para_resolver';
select admin_decidir_analise(:'p_res', true);
update problemas set em_analise = true, analise_motivo = 'resolucao' where id = :'p_res';
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p_res', 'resolucao', 'recusar', 'x', :'e_res')), 'estado_mudou', 'função antiga de análise também muda o marcador');
rollback to ver;
select admin_decidir_verificacao(:'p_ver', 'continua');
select is(tests.estado(:'p_ver')->'marcador' = :'e_ver'::jsonb->'marcador', false, 'função antiga de verificação também muda o marcador');
rollback to ver;
-- a validade das contas
update perfis set em_observacao = true where id = :'n4';
select is((:'e_res'::jsonb->'contribuicoes'->>'validas')::int - (tests.estado(:'p_res')->'contribuicoes'->>'validas')::int, 1, 'autor em observação: uma contribuição válida a menos');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p_res', 'resolucao', 'recusar', 'x', :'e_res')), 'estado_mudou', 'autor em observação durante a análise: a tela de antes não decide');
select tests.estado(:'p_res') as com_n4 \gset
update perfis set em_observacao = (id = :'n5') where id in (:'n4', :'n5');
select is(tests.estado(:'p_res') #>> '{contribuicoes,validas}', :'com_n4'::jsonb #>> '{contribuicoes,validas}', 'cenário: outra conta, mesma quantidade');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p_res', 'resolucao', 'recusar', 'x', :'com_n4')), 'estado_mudou', 'troca de quem vale, com a mesma quantidade: a tela de antes não decide');
rollback to ver;
-- um relato ocultado por outra pessoa durante a análise
select tests.ator(:'u_mod2');
select admin_ocultar_relato((select id from relatos where problema_id = :'p_res' order by id limit 1));
select tests.ator(:'u_mod');
select is(tests.estado(:'p_res') #- '{contribuicoes,impressao}', :'e_res'::jsonb #- '{contribuicoes,impressao}', 'cenário: relato ocultado, e só a impressão pode mostrar');
select is(tests.erro(format('select admin_decidir_problema(%L, %L, %L, %L, %L, gen_random_uuid())', :'p_res', 'resolucao', 'recusar', 'x', :'e_res')), 'estado_mudou', 'relato ocultado durante a análise: a tela de antes não decide');
select is(tests.erro(format('select tests.decidir(%L, %L)', :'p_res', 'recusar')), 'ok', 'relato ocultado durante a análise: a tela recarregada decide');
rollback to ver;
-- conserto em análise de problema que voltou a pendente: dá para encerrar, e aprovar não força
update problemas set status = 'pendente', publicado_em = null where id = :'p_res';
select is(tests.decidir(:'p_res', 'recusar') - 'antes' - 'depois', '{"situacao_painel_antes":"validacao","situacao_painel_depois":"validacao","publicado":false,"resolvido":false}'::jsonb, 'pendente com conserto: recusar encerra');
select ok(not app.contribuicao_apos_recusa(:'p_res', 'publicacao'), 'pendente com conserto: publicar de novo pede relato novo');
select ok(tests.sit(:'p_res') = 'validacao' and not exists (select 1 from app.fila_itens() where problema_id = :'p_res'), 'pendente com conserto: sai da fila e não vira Recusado');
rollback to ver;
update problemas set status = 'pendente', publicado_em = null where id = :'p_res';
select is((select (j->>'situacao_painel_depois') || (j->>'resolvido') from tests.decidir(:'p_res', 'aprovar') j), 'validacaofalse', 'pendente com conserto: aprovar segue a regra e não resolve');
rollback to ver;
update problemas set em_analise = true, analise_motivo = 'publicacao' where id = :'p_ver';
select is(tests.erro(format('select tests.decidir(%L, %L)', :'p_ver', 'recusar')), 'nao_elegivel', 'publicação só se decide em problema pendente');
select ok(not exists (select 1 from app.fila_itens() where problema_id = :'p_ver'), 'e o item não aparece');
rollback to ver;

-- ===== o mesmo efeito das funções antigas =====
create function tests.par(p_antiga text, p_nova text) returns boolean language plpgsql as $$
declare a jsonb; b jsonb;
begin
  begin execute p_antiga; a := tests.retrato(); raise exception 'desfaz'; exception when others then if sqlerrm <> 'desfaz' then raise; end if; end;
  begin execute p_nova; b := tests.retrato(); raise exception 'desfaz'; exception when others then if sqlerrm <> 'desfaz' then raise; end if; end;
  return a = b and a <> tests.retrato();
end; $$;
select ok(tests.par(format('select admin_decidir_analise(%L, %L)', p, d = 'aprovar'), format('select tests.decidir(%L, %L)', p, d)), format('igual à antiga · %s %s', n, d))
  from (values (:'p1', 'publicação'), (:'p_res', 'conserto')) v(p, n), unnest(array['aprovar', 'recusar']) d;
select ok(tests.par(format('select admin_decidir_verificacao(%L, %L)', :'p_ver', d), format('select tests.decidir(%L, %L)', :'p_ver', d)), 'igual à antiga · verificação ' || d)
  from unnest(array['continua', 'resolvido', 'falso']) d;

-- ===== relato =====
select id as rel, problema_id as p_rel from relatos where problema_id = :'p_res' order by criado_em, ordem limit 1 \gset
select id as rel2 from relatos where problema_id = :'p_res' and id <> :'rel' order by criado_em, ordem limit 1 \gset
insert into denuncias (relato_id, usuario_id, motivo) values (:'rel', :'n1', 'um'), (:'rel', :'n2', 'dois'), (:'rel2', :'n1', 'três');
select ok(tests.par(format('select admin_decidir_denuncia(%L, %L)', :'rel', d), format('select admin_decidir_relato(%L, %L, %L, tests.abertas(%L), gen_random_uuid())', :'rel', d, 'x', :'rel')), 'igual à antiga · denúncia ' || d)
  from unnest(array['ocultar', 'dispensar']) d;
select is(tests.erro(format('select admin_decidir_relato(%L, %L, %L, tests.abertas(%L), gen_random_uuid())', :'rel', 'aprovar', 'x', :'rel')), 'decisao_invalida', 'relato: decisão desconhecida');
select is(tests.erro(format('select admin_decidir_relato(%L, %L, %L, %L, gen_random_uuid())', gen_random_uuid(), 'ocultar', 'x', '{"denuncias":[]}')), 'nao_encontrado', 'relato: inexistente');
select is(tests.erro(format('select admin_decidir_relato(%L, %L, %L, %L, gen_random_uuid())', (select id from relatos where problema_id = :'p1' limit 1), 'ocultar', 'x', '{"denuncias":[]}')), 'nao_elegivel', 'relato: sem denúncia');
select is(tests.erro(format('select admin_decidir_relato(%L, %L, %L, %L, gen_random_uuid())', :'rel', 'ocultar', 'x', e)), 'parametros_invalidos', 'relato: estado esperado inválido · ' || coalesce(e, 'nulo')) from unnest(array[null, '{}', '[]', '{"denuncias":2}']) e;
savepoint rel;
select tests.abertas(:'rel') as vistas \gset
insert into denuncias (relato_id, usuario_id, motivo) values (:'rel', :'n3', 'chegou depois');
select is(tests.erro(format('select admin_decidir_relato(%L, %L, %L, %L, gen_random_uuid())', :'rel', d, 'x', :'vistas')), 'estado_mudou', 'relato: denúncia que a tela não mostrou · ' || d) from unnest(array['ocultar', 'dispensar']) d;
select admin_decidir_relato(:'rel', 'dispensar', 'Primeira rodada', tests.abertas(:'rel'), gen_random_uuid());
insert into denuncias (relato_id, usuario_id, motivo) values (:'rel', :'n4', 'nova'), (:'rel', :'n5', 'nova');
select is(tests.erro(format('select admin_decidir_relato(%L, %L, %L, %L, gen_random_uuid())', :'rel', 'dispensar', 'x', :'vistas')), 'estado_mudou', 'relato: dispensada e denunciada de novo, a tela de antes não decide');
select is((select count(*)::int from denuncias where relato_id = :'rel' and decisao is null), 2, 'relato: as novas continuam abertas');
rollback to rel;
create temp table antes as select tests.estado(:'p_res') as p, (select jsonb_agg(to_jsonb(r) order by id) from relatos r where id <> :'rel') as outros;
select gen_random_uuid() as op2 \gset
create temp table r2 as select admin_decidir_relato(:'rel', 'ocultar', 'Texto ofensivo', :'vistas', :'op2') as j;
select is((select j from r2), jsonb_build_object('relato_id', :'rel', 'problema_id', :'p_res', 'decisao', 'ocultado', 'oculto', true, 'denuncias_encerradas', 2), 'relato: resultado');
select is((select string_agg((decisao, decidido_por)::text, ' ') from denuncias where relato_id = :'rel'), format('(ocultado,%s) (ocultado,%s)', :'u_mod', :'u_mod'), 'relato: fecha todas as denúncias dele, com autor');
select ok((select decisao is null from denuncias where relato_id = :'rel2'), 'relato: a denúncia de outro relato continua aberta');
select is((select jsonb_agg(to_jsonb(r) order by id) from relatos r where id <> :'rel'), (select outros from antes), 'relato: nenhum outro relato muda');
select is(tests.estado(:'p_res') #- '{contribuicoes,impressao}', (select p from antes) #- '{contribuicoes,impressao}', 'relato: a ocorrência não muda, só a impressão');
select is(((tests.ultima()).acao, (tests.ultima()).objeto_tipo, (tests.ultima()).objeto_id, (tests.ultima()).motivo, (tests.ultima()).protocolo, (tests.ultima()).antes->>'oculto', (tests.ultima()).depois->>'oculto', (tests.ultima()).contexto->>'item')::text,
  format('(decisao,relato,%s,"Texto ofensivo",%s,false,true,relato:%s)', :'rel', (select protocolo from problemas where id = :'p_res'), :'rel'), 'relato: auditoria');
select max(id) as a2 from app.admin_auditoria \gset
select is(admin_decidir_relato(:'rel', 'ocultar', 'Texto ofensivo', :'vistas', :'op2'), (select j from r2), 'relato: repetir devolve o mesmo');
select is((select max(id) from app.admin_auditoria), :a2::bigint, 'relato: repetir não audita');
select is(tests.erro(format('select admin_decidir_relato(%L, %L, %L, %L, %L)', :'rel', 'dispensar', 'Texto ofensivo', :'vistas', :'op2')), 'operacao_reutilizada', 'relato: mesma operação, outra decisão');
select is(tests.erro(format('select admin_decidir_relato(%L, %L, %L, %L, gen_random_uuid())', :'rel', 'dispensar', 'x', e)), 'estado_mudou', 'relato: segunda decisão') from unnest(array[:'vistas', '{"denuncias":[]}']) e;
rollback to rel;
savepoint relexc;
select usuario_id as u_rel from relatos where id = :'rel' \gset
update perfis set excluido = true, apelido = null where id = :'u_rel';
select ok(admin_sinal_detalhe('relato:' || :'rel')->'relato'->'autor' = '{"excluida":true}'::jsonb, 'relato de conta excluída: aparece sem identificação');
select is(admin_decidir_relato(:'rel', 'dispensar', 'Sem problema', tests.abertas(:'rel'), gen_random_uuid())->>'decisao', 'dispensado', 'relato de conta excluída: dá para decidir');
select ok(strpos(to_jsonb(tests.ultima())::text, :'u_rel') = 0, 'relato de conta excluída: a auditoria não a cita');
rollback to relexc;

-- ===== conta em observação =====
select tests.em('2026-12-22 16:00-03');
select tests.criar_usuario('obs1', true, '2026-01-01') as o1 \gset
select tests.criar_usuario('obs2', true, '2026-01-01') as o2 \gset
select tests.criar_usuario('obs3', true, '2026-01-01') as o3 \gset
select tests.relatar_em(:'o1', 'outros', 1300) as p_o \gset
select tests.relatar_em(:'o2', 'outros', 1300);
select tests.relatar_em(:'o3', 'outros', 1300);
select is((select status::text from problemas where id = :'p_o'), 'aberto', 'cenário: publicado por três contas');
select app.colocar_em_observacao(:'o1', 'rajada', '{"acoes":6,"minutos":3}');
select id as sinal_id from sinais_suspeita where usuario_id = :'o1' \gset
select is((select status::text from problemas where id = :'p_o'), 'pendente', 'cenário: em observação, volta a pendente');
select tests.em('2026-12-22 17:00-03');
select tests.ator(:'u_mod');
select ok(tests.par(format('select admin_liberar(%L)', :'o1'), format('select tests.conta(%L, %L)', :'o1', 'liberar')), 'liberar: igual à antiga, com ocorrência que muda');
select tests.conta_estado(:'o1') as e_o1 \gset
savepoint conta;
select gen_random_uuid() as op3 \gset
create temp table r3 as select admin_decidir_conta(:'o1', 'liberar', 'Engano', array[:'sinal_id']::uuid[], :'e_o1', :'op3') as j;
select is((select j - 'efeito' from r3), jsonb_build_object('conta_id', :'o1', 'decisao', 'liberar', 'caso', 'liberada', 'rotulo', 'Conta liberada', 'em_observacao_antes', true,
  'em_observacao_depois', false, 'sinais_revisados', 1, 'problemas_mudaram', 1), 'liberar: resultado');
select is((select j->>'efeito' from r3), 'A conta foi liberada, e as ações dela voltam a contar. Pela regra automática, 1 problema mudou de situação.', 'liberar: efeito verdadeiro');
select is((select status::text from problemas where id = :'p_o'), 'aberto', 'liberar: a regra automática publica de novo');
select is(((tests.ultima()).acao, (tests.ultima()).objeto_tipo, (tests.ultima()).objeto_id, (tests.ultima()).protocolo, (tests.ultima()).motivo, (tests.ultima()).antes->>'em_observacao', (tests.ultima()).depois->>'em_observacao',
  (tests.ultima()).depois->>'problemas_mudaram', (tests.ultima()).contexto->>'rotulo')::text, format('(decisao,conta,%s,,Engano,true,false,1,"Conta liberada")', :'o1'), 'liberar: auditoria');
select is((select (decisao, ator, motivo)::text from app.sinais_revisao where sinal_id = :'sinal_id'), format('(liberada,%s,Engano)', :'u_mod'), 'liberar: sinal revisado');
select max(id) as a3 from app.admin_auditoria \gset
select is(admin_decidir_conta(:'o1', 'liberar', 'Engano', array[:'sinal_id']::uuid[], :'e_o1', :'op3'), (select j from r3), 'liberar: repetir devolve o mesmo');
select is((select max(id) from app.admin_auditoria), :a3::bigint, 'liberar: repetir não audita');
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, %L)', :'o1', 'manter', 'Engano', array[:'sinal_id'], :'e_o1', :'op3')), 'operacao_reutilizada', 'conta: mesma operação, outra decisão');
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, gen_random_uuid())', :'o1', d, 'x', array[:'sinal_id'], :'e_o1')), 'estado_mudou', 'conta: tela antiga · ' || d) from unnest(array['liberar', 'manter']) d;
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, gen_random_uuid())', :'o1', d, 'x', array[:'sinal_id'], tests.conta_estado(:'o1'))), 'estado_mudou', 'conta: sinal já revisado · ' || d) from unnest(array['liberar', 'manter']) d;
rollback to conta;
-- liberar que não muda nada
update perfis set banido = true where id = :'o2';
select is((select (j->>'problemas_mudaram') || ' ' || (j->>'efeito') from tests.conta(:'o1', 'liberar') j), '0 A conta foi liberada, e as ações dela voltam a contar. Nenhum problema mudou de situação.', 'liberar: sem mudança, o efeito diz');
rollback to conta;
create temp table ret2 as select tests.retrato() as j;
select is((select (j->>'caso') || ' ' || (j->>'problemas_mudaram') || ' ' || (j->>'rotulo') || ' ' || (j->>'em_observacao_depois') from tests.conta(:'o1', 'manter') j), 'mantida 0 Observação mantida true', 'manter: resultado');
select is(tests.retrato(), (select j from ret2), 'manter: nada muda no aplicativo');
select ok(not exists (select 1 from app.fila_itens() where usuario_id = :'o1'), 'manter: sai da fila');
select is(tests.erro(format('select tests.conta(%L, %L)', :'o1', 'manter')), 'nao_elegivel', 'manter: sem sinal pendente');
select ok(admin_contas_em_observacao(1)->'itens' @> jsonb_build_array(jsonb_build_object('conta_id', :'o1')), 'manter: a conta continua ao alcance da equipe');
select is(admin_decidir_conta(:'o1', d->>'decisao', 'Fim', (select coalesce(array_agg(x::uuid), '{}') from jsonb_array_elements_text(d->'sinais') x), c->'estado_esperado', gen_random_uuid())->>'caso', 'liberada', 'liberar depois de manter: com o que o detalhe devolve')
  from (select admin_sinal_detalhe('conta:' || :'o1')->'contas'->0 as c) z, jsonb_array_elements(c->'decisoes_permitidas') d;
select is((admin_contas_em_observacao(1)->>'total')::int, 0, 'liberada: sai da leitura de observação');
rollback to conta;
select app.colocar_em_observacao(:'o1', 'confirmacao_em_massa', '{"confirmacoes":9}');
select is(tests.erro(format('select tests.conta(%L, %L, %L)', :'o1', d, array[:'sinal_id'])), 'estado_mudou', 'sinal novo que a tela não mostrou · ' || d) from unnest(array['liberar', 'manter']) d;
rollback to conta;
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, gen_random_uuid())', :'o1', 'banir', 'x', '{}', '{"em_observacao":true}')), 'decisao_invalida', 'conta: decisão desconhecida');
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, gen_random_uuid())', :'o1', 'liberar', 'x', '{}', e)), 'parametros_invalidos', 'conta: estado esperado inválido · ' || e) from unnest(array['{}', '{"em_observacao":"sim"}', '[]']) e;
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, gen_random_uuid())', :'o3', 'liberar', 'x', array[:'sinal_id'], tests.conta_estado(:'o3'))), 'parametros_invalidos', 'conta: sinal de outra conta');
select is(tests.erro(format('select admin_decidir_conta(gen_random_uuid(), %L, %L, %L, %L, gen_random_uuid())', 'liberar', 'x', '{}', '{"em_observacao":false}')), 'nao_encontrado', 'conta: inexistente');
update perfis set excluido = true where id = :'o1';
select is(tests.erro(format('select tests.conta(%L, %L)', :'o1', 'liberar')), 'nao_encontrado', 'conta excluída: não se decide');
rollback to conta;

-- ===== a conta volta ao mesmo ponto: a tela antiga não decide =====
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, gen_random_uuid())', :'o1', 'liberar', 'x', array[:'sinal_id'], tests.conta_estado(:'o1') - k)), 'parametros_invalidos', 'conta: estado incompleto · ' || k)
  from jsonb_object_keys(tests.conta_estado(:'o1')) k;
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, null, gen_random_uuid())', :'o1', 'liberar', 'x', array[:'sinal_id'])), 'parametros_invalidos', 'conta: estado nulo');
select tests.conta(:'o1', 'manter');
select admin_sinal_detalhe('conta:' || :'o1')->'contas'->0->'estado_esperado' as tela1 \gset
savepoint volta;
-- sinal novo, revisado por outra pessoa: a lista de pendentes fica vazia de novo, na mesma hora
insert into sinais_suspeita (usuario_id, regra, detalhe) values (:'o1', 'problema_falso', '{}');
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, gen_random_uuid())', :'o1', 'liberar', 'x', '{}', :'tela1')), 'estado_mudou', 'conta: sinal novo pendente');
select tests.ator(:'u_mod2');
select is(tests.conta(:'o1', 'manter')->>'caso', 'mantida', 'conta: outra pessoa revisa e mantém');
select tests.ator(:'u_mod');
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, gen_random_uuid())', :'o1', 'liberar', 'x', '{}', :'tela1')), 'estado_mudou', 'conta: a tela de antes não libera contra a decisão que não viu');
select is(tests.conta(:'o1', 'liberar')->>'caso', 'liberada', 'conta: a tela nova libera');
rollback to volta;
-- liberada sem sinal pendente e colocada de novo em observação
select tests.conta(:'o1', 'liberar');
select is(tests.conta_estado(:'o1')->'marcador' = :'tela1'::jsonb->'marcador', false, 'liberar sem sinal pendente muda o marcador');
select is(app.conta_ultima_revisao(:'o1')->>'decisao', 'liberada', 'última revisão: a liberação sem sinal pendente');
insert into sinais_suspeita (usuario_id, regra, detalhe, criado_em) values (:'o1', 'problema_falso', '{}', app.agora() + interval '1 second');
select tests.ator(:'u_mod2');
select is(tests.conta(:'o1', 'manter')->>'caso', 'colocada', 'conta: outra pessoa a coloca de novo em observação');
select tests.ator(:'u_mod');
select is(tests.conta_estado(:'o1')->'em_observacao', :'tela1'::jsonb->'em_observacao', 'cenário: em observação e sem pendente, como na tela antiga');
select is(tests.pendentes(:'o1'), '{}'::uuid[], 'cenário: nenhum sinal pendente');
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, gen_random_uuid())', :'o1', 'liberar', 'x', '{}', :'tela1')), 'estado_mudou', 'conta: liberada e colocada de novo, a tela de antes não libera');
rollback to volta;
-- a função antiga também muda o marcador, e a varredura muda o total de sinais
select admin_liberar(:'o1');
select is(tests.conta_estado(:'o1')->'marcador' = :'tela1'::jsonb->'marcador', false, 'função antiga de liberar muda o marcador');
select is(app.conta_ultima_revisao(:'o1') - 'criado_em', '{"decisao":"liberada","rotulo":"Conta liberada da observação","motivo":null}'::jsonb, 'última revisão: a liberação pela função antiga');
rollback to volta;
-- consultar a conta não é decidir sobre ela
select tests.ator(:'u_mod2');
select admin_registrar_acesso('moderacao', 'conta', :'o1');
select app.auditar(null, a, 'penalidades', 'conta', :'o1', null, null, null, null, '{}') from unnest(array['consulta', 'nota', 'exportacao']) a;
select tests.ator(:'u_mod');
select is(tests.conta_estado(:'o1'), :'tela1'::jsonb, 'consulta de outra pessoa não muda o estado da conta');
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, gen_random_uuid())', :'o1', 'liberar', 'x', '{}', :'tela1')), 'ok', 'conta: consulta de outra pessoa não impede a decisão');
rollback to volta;
-- cada ação que decide sobre a conta muda o marcador
create function tests.marca(p_uid uuid, p_acao text) returns boolean language plpgsql as $$
declare v_id bigint;
begin
  v_id := app.auditar(null, p_acao, 'penalidades', 'conta', p_uid::text, null, null, null, null, '{}');
  return app.conta_marcador(p_uid) = v_id;
end; $$;
select ok(tests.marca(:'o1', a), 'muda o marcador da conta: ' || a) from unnest(array['decisao', 'suspensao', 'banimento', 'reversao', 'expiracao']) a;
rollback to volta;
update app.admin_permissoes set ler = true, alterar = true where area = 'penalidades' and membro_id = (select id from app.admin_equipe where usuario_id = :'u_mod2');
insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar) select id, 'penalidades', true, true, false from app.admin_equipe where usuario_id = :'u_mod2' on conflict do nothing;
select tests.ator(:'u_mod2');
select admin_banir(:'o1');
select is(tests.conta_estado(:'o1')->'marcador' = :'tela1'::jsonb->'marcador', false, 'função antiga de banir muda o marcador');
rollback to volta;
select app.colocar_em_observacao(:'o1', 'rajada', '{}');
select is((tests.conta_estado(:'o1')->>'sinais')::int, (:'tela1'::jsonb->>'sinais')::int + 1, 'a varredura muda o total de sinais');
rollback to conta;

-- a situação do painel muda sem mudar o status: Recusado volta a Em validação
select tests.criar_usuario('obs4', true, '2026-12-20') as o4 \gset
select tests.decidir(:'p1', 'recusar');
select tests.em('2026-12-22 17:10-03');
select app.colocar_em_observacao(:'o4', 'rajada', '{}');
select tests.relatar_em(:'o4', 'buraco', 0);
select is(tests.sit(:'p1'), 'recusado', 'cenário: relato de conta em observação não tira de Recusado');
select tests.em('2026-12-22 17:20-03');
select tests.ator(:'u_mod');
create temp table r5 as select tests.conta(:'o4', 'liberar') as j;
select is(tests.sit(:'p1'), 'validacao', 'liberar: o relato novo passa a valer');
select is((select (j->>'problemas_mudaram') || ' ' || (j->>'efeito') from r5), '1 A conta foi liberada, e as ações dela voltam a contar. Pela regra automática, 1 problema mudou de situação.', 'liberar: conta a mudança de situação do painel');
rollback to conta;

-- ===== conta fora de observação e item de fraude =====
select tests.em('2026-12-22 18:00-03');
select tests.aberto('sinalizacao', 900, 7) as p_f \gset
update problemas set em_analise = true, analise_motivo = 'verificacao' where id = :'p_f';
select tests.ator(:'u_mod');
select is(tests.decidir(:'p_f', 'falso')->>'situacao_painel_depois', 'recusado', 'fraude: marcar como falso');
select tests.em('2026-12-22 19:00-03');
select is((select string_agg(item, ',') from app.fila_itens() where problema_id = :'p_f'), 'fraude:' || :'p_f', 'fraude: o falso abre o item');
create temp table autores as select row_number() over (order by usuario_id) as i, usuario_id as u from relatos where problema_id = :'p_f';
select u as f1 from autores where i = 1 \gset
select u as f2 from autores where i = 2 \gset
select u as f3 from autores where i = 3 \gset
create temp table ret3 as select tests.retrato() as j;
select is((select (j->>'caso') || '|' || (j->>'rotulo') || '|' || (j->>'problemas_mudaram') || '|' || (j->>'em_observacao_depois') || '|' || (j->>'efeito') from tests.conta(:'f1', 'liberar') j),
  'sem_restricao|Sinal revisado, sem restrição|0|false|Os sinais foram revisados. A conta e os problemas não mudaram.', 'sem restrição: resultado');
select is(tests.retrato(), (select j from ret3), 'sem restrição: conta e ocorrências iguais');
select is(((tests.ultima()).contexto->>'rotulo', (tests.ultima()).antes->>'em_observacao', (tests.ultima()).depois->>'em_observacao', (tests.ultima()).contexto->>'tipo', (tests.ultima()).contexto ? 'item')::text,
  '("Sinal revisado, sem restrição",false,false,fraude,f)', 'sem restrição: auditoria');
select ok(exists (select 1 from app.fila_itens() where item = 'fraude:' || :'p_f'), 'fraude: continua enquanto houver sinal sem revisão');
select is(tests.erro(format('select tests.conta(%L, %L, %L)', :'f2', d, '{}')), e, 'fora de observação sem sinais · ' || d) from (values ('liberar', 'nao_elegivel'), ('manter', 'estado_mudou')) v(d, e);
-- colocar em observação, com uma ocorrência que depende da conta
select tests.relatar_em(:'f2', 'lixo_entulho', 1600) as p_dep \gset
select tests.relatar_em(:'o2', 'lixo_entulho', 1600);
select tests.relatar_em(:'o3', 'lixo_entulho', 1600);
select tests.ator(:'u_mod');
select tests.conta_estado(:'f2') as e_f2 \gset
savepoint colocar;
create temp table r4 as select tests.conta(:'f2', 'manter') as j;
select is((select (j->>'caso') || '|' || (j->>'rotulo') || '|' || (j->>'em_observacao_antes') || '|' || (j->>'em_observacao_depois') || '|' || (j->>'problemas_mudaram') from r4),
  'colocada|Conta colocada em observação|false|true|1', 'colocar: resultado');
select is((select j->>'efeito' from r4), 'A conta está em observação, e as ações dela deixam de contar até a equipe liberar. Pela regra automática, 1 problema mudou de situação.', 'colocar: efeito verdadeiro');
select is((select status::text from problemas where id = :'p_dep'), 'pendente', 'colocar: o efeito da função interna vale');
select is((select (em_observacao, observacao_desde = app.agora())::text from perfis where id = :'f2'), '(t,t)', 'colocar: estado da conta');
select is(((tests.ultima()).contexto->>'rotulo', (tests.ultima()).antes->>'em_observacao', (tests.ultima()).depois->>'em_observacao')::text, '("Conta colocada em observação",false,true)', 'colocar: auditoria com antes e depois');
select ok(not exists (select 1 from app.fila_itens() where usuario_id = :'f2'), 'colocar: não volta para a fila');
select is((select count(*)::int from sinais_suspeita where usuario_id = :'f2' and regra = 'decisao_equipe'), 1, 'colocar: o sinal da função interna diz que foi a equipe');
select is(tests.erro(format('select admin_decidir_conta(%L, %L, %L, %L, %L, gen_random_uuid())', :'f2', 'manter', 'x', '{}', :'e_f2')), 'estado_mudou', 'colocar: segunda decisão com a tela antiga');
-- um sinal novo depois disso volta a pedir revisão
select tests.em('2026-12-22 20:00-03');
select app.colocar_em_observacao(:'f2', 'rajada', '{}');
select ok(exists (select 1 from app.fila_itens() where usuario_id = :'f2'), 'colocar: sinal novo volta à fila');
rollback to colocar;
select tests.membro(:'f2', 'Da equipe', '{"lista":"R"}');
select is(tests.erro(format('select tests.conta(%L, %L)', :'f2', 'manter')), 'alvo_da_equipe', 'membro ativo: ninguém o coloca em observação pelo painel');
update app.admin_equipe set ativo = false where usuario_id = :'f2';
select is(tests.conta(:'f2', 'manter')->>'caso', 'colocada', 'membro desativado: pode');
select is(tests.conta(:'f3', 'liberar')->>'caso', 'sem_restricao', 'fraude: a última conta');
select ok(not exists (select 1 from app.fila_itens() where item = 'fraude:' || :'p_f'), 'fraude: sai quando todos os sinais foram revisados');

-- ===== privacidade da auditoria =====
update relatos set foto_path = 'd52-secreta.jpg' where problema_id = :'p2';
select tests.decidir(:'p2', 'recusar');
select ok(bool_and(to_jsonb(a)::text !~ '@|\.jpg|"lat|"lng|"ponto') , 'auditoria: sem e-mail, foto nem ponto exato') from app.admin_auditoria a where a.id > :a0;
select ok((select bool_and(a.motivo is not null and a.antes is not null and a.depois is not null and a.operacao_id is not null) from app.admin_auditoria a
            where a.id > :a0 and a.contexto->>'origem' = 'painel' and a.area = 'moderacao'), 'auditoria: toda decisão com motivo, antes e depois');

-- ===== histórico da fila =====
select is((select x->>'rotulo' from jsonb_array_elements(admin_fila_listar('{}', 'historico', 'fraude', 'antigas', 1)->'itens') x limit 1), 'Sinal revisado, sem restrição', 'histórico: decisão de fraude no cartão certo');
select is((select (x->>'motivo') || ' ' || (x->>'causa_rotulo') || ' ' || (x->'problema'->>'situacao') from jsonb_array_elements(admin_fila_listar('{}', 'historico', 'validacao', 'recentes', 1)->'itens') x limit 1),
  'Motivo de teste Publicação em análise recusado', 'histórico: recusa com motivo e situação');

select * from finish();
rollback;
