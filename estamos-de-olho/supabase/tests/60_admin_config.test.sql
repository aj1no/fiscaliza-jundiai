begin;
\ir _helpers.psql
select plan(226);

-- Configurações (lote 09): as 13 regras e as metas, com faixas, versões e um salvamento que entra inteiro ou não entra.
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave in ('admin_exige_mfa', 'validacao_sorteio');

create function tests.membro(p_uid uuid, p_nome text, p_matriz jsonb) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  select p_uid, u.email, p_nome, 'personalizado', 'vinculado' from auth.users u where u.id = p_uid returning id into v_id;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select v_id, e.key, true, e.value ~ 'W', e.value ~ 'X' from jsonb_each_text(p_matriz) e;
  return v_id;
end; $$;
create function tests.id(p_apelido text) returns uuid language sql stable security definer as $$ select id from public.perfis where apelido = p_apelido::extensions.citext $$;
-- o resultado de uma chamada como alguém: o valor, ou o código do erro com o detalhe
create function tests.chamar(p_quem text, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $$
declare v text; v_det text;
begin
  if p_quem is null then perform tests.como_anon(); else perform tests.como(tests.id(p_quem), p_aal); end if;
  begin
    execute p_sql into v;
  exception when others then
    get stacked diagnostics v_det = pg_exception_detail;
    v := case when sqlstate = 'P0001' then sqlerrm || case when v_det <> '' then ':' || v_det else '' end else sqlstate end;
  end;
  perform tests.como_admin_db();
  return v;
end; $$;
create function tests.versao() returns int language sql volatile security definer as $$ select max(versao) from app.config_versoes $$;
create function tests.salvar(p_valores jsonb, p_metas jsonb default null, p_motivo text default null, p_versao int default tests.versao(), p_op uuid default gen_random_uuid()) returns text language sql as $$
  select tests.chamar('dono60', format('select admin_config_salvar(%L, %L, %L, %L, %L)', p_valores, p_metas, p_motivo, p_versao, p_op))
$$;
create function tests.niveis(p_codigo text, p_niveis text) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('codigo', p_codigo, 'niveis', p_niveis::jsonb))
$$;
-- tudo o que um salvamento pode mudar
create function tests.foto() returns text language sql as $$
  select md5(jsonb_build_object('config', (select jsonb_agg(to_jsonb(c) order by c.chave) from config c), 'hist', (select count(*) from config_historico),
    'metas', app.metas_atuais(), 'versoes', (select count(*) from app.config_versoes), 'aud', (select count(*) from app.admin_auditoria),
    'ops', (select count(*) from app.admin_operacoes), 'prob', (select jsonb_agg(to_jsonb(p) order by p.id) from problemas p), 'pontos', (select count(*) from pontos_lancamentos))::text)
$$;
create function tests.ultima() returns app.admin_auditoria language sql as $$ select * from app.admin_auditoria order by id desc limit 1 $$;

select tests.criar_usuario(x, true, '2026-01-01 12:00-03') from unnest(array['dono60', 'ler60', 'fora60', 'saiu60', 'cida60']) x;
select tests.membro(tests.id('dono60'), 'Quem salva', '{"configuracoes":"RW"}');
select tests.membro(tests.id('ler60'), 'Só lê', '{"configuracoes":"R"}');
select tests.membro(tests.id('fora60'), 'Outras', '{"geral":"RX","mapa":"RX","lista":"RWX","moderacao":"RWX","penalidades":"RWX","comunidade":"RX","estatisticas":"RX","relatorios":"RX"}');
select tests.membro(tests.id('saiu60'), 'Saiu', '{"configuracoes":"RW"}');
update app.admin_equipe set ativo = false where usuario_id = tests.id('saiu60');

-- ===== as migrações do painel não mudaram nenhum valor =====
-- lista fixa, escrita à mão; validacao_sorteio e admin_exige_mfa voltam ao valor da migração (o helper mexeu na primeira)
select results_eq($$ select chave, valor from config order by chave collate "C" $$,
  $$ values ('admin_exige_mfa', 1::numeric), ('confirmacoes_para_resolver', 3), ('confirmacoes_sorteadas_publicar', 2), ('dias_ampliar_sorteio', 7), ('dias_estorno_confirmacao', 30),
     ('dias_expirar_pendente', 60), ('dias_limpar_sorteios', 90), ('dias_reabrir', 90), ('fotos_por_dia', 20), ('idade_max_s', 30), ('limite_relatos_dia', 10), ('limite_vistos_dia', 20),
     ('nao_para_analise', 3), ('nao_para_descartar', 2), ('obs_base_contas_antigas', 30), ('obs_confirmacoes_dia', 5), ('obs_conta_nova_dias', 7), ('obs_grupo_minutos', 10),
     ('obs_grupo_problemas', 3), ('obs_janela_dias', 30), ('obs_rajada_acoes', 5), ('obs_rajada_minutos', 3), ('obs_seq_contas', 3), ('obs_seq_minutos', 10), ('precisao_max_m', 100),
     ('raio_agrupamento_m', 40), ('raio_area_pendente_m', 200), ('raio_ponto_exato_m', 300), ('raio_presenca_m', 150), ('relatos_para_publicar', 3), ('sorteio_chance_max_pct', 75),
     ('sorteio_chance_pct', 50), ('sorteio_max_dia', 5), ('sorteio_validade_min', 10), ('validacao_sorteio', 1), ('verificado_dias', 30), ('verificado_relatos', 20) $$,
  'config: os 37 valores são os de sempre');
select is((select string_agg(m->>'codigo' || ' ' || (select string_agg((n->>'q') || '/' || (n->>'v'), ' ' order by o) from jsonb_array_elements(m->'niveis') with ordinality t(n, o)), ', ' order by i)
             from jsonb_array_elements(app.metas_atuais()) with ordinality x(m, i)),
  'cacador_buracos 3/0 10/3 30/8, olho_no_mato 3/0 10/3 30/8, luz_na_rua 3/0 10/3 30/8, primeiro_relato 1/0, rua_limpa 3/0 10/3 30/8, passo_seguro 3/0 10/3 30/8, '
  || 'fiscal_do_bairro 5/0 15/3 40/5, olho_na_agua 2/0 6/3 15/8, guardiao_das_arvores 2/0 6/3 15/8, confirmador 3/0 10/3 25/8, pioneiro 2/0 8/3 20/6, direcao_certa 3/0 10/3 30/8, olhar_atento 3/0 10/3 30/8',
  'metas: as do contrato');
select is((select jsonb_build_object('v', versao, 'ator', ator, 'nome', ator_nome, 'motivo', motivo, 'mudancas', mudancas) from app.config_versoes), '{"v": 0, "ator": null, "nome": null, "motivo": null, "mudancas": []}'::jsonb,
  'versão 0: uma só, sem autor nem mudança');
select is((select valores from app.config_versoes where versao = 0), app.config_valores(), 'versão 0: os valores de agora');
select is((select metas from app.config_versoes where versao = 0), app.metas_atuais(), 'versão 0: as metas de agora');
select ok((select relrowsecurity from pg_class where oid = 'app.config_versoes'::regclass)
          and not has_table_privilege('authenticated', 'app.config_versoes', 'select') and not has_table_privilege('anon', 'app.config_versoes', 'select'), 'config_versoes: RLS ligada e sem grant');

-- ===== portão =====
create temp table _rpc (n int, letra text, sql text);
insert into _rpc values (1, 'R', 'select admin_config_ler()'), (2, 'R', 'select admin_metas_ler()'), (3, 'R', 'select admin_config_historico(30)'), (4, 'R', 'select admin_config_impacto(''[]'')'), (6, 'R', 'select admin_config_previa_conserto(''2'')'),
  (5, 'W', format('select admin_config_salvar(''{"raio_presenca_m": 180}'', null, null, 0, %L)', gen_random_uuid()));
select tests.foto() as f0 \gset
select is(tests.chamar(null, sql), '42501', 'visitante sem execute: ' || sql) from _rpc order by n;
select is(tests.chamar('cida60', sql), 'sem_permissao', 'cidadão: ' || sql) from _rpc order by n;
select is(tests.chamar('dono60', sql, 'aal1'), 'mfa_necessario', 'aal1: ' || sql) from _rpc order by n;
select is(tests.chamar('saiu60', sql), 'membro_inativo', 'desativado: ' || sql) from _rpc order by n;
select is(tests.chamar('fora60', sql), 'sem_permissao', 'todas as outras áreas: ' || sql) from _rpc order by n;
select is(tests.chamar('ler60', sql), 'sem_permissao', 'só R não salva') from _rpc where letra = 'W';
select is(tests.foto(), :'f0', 'as negativas não mudam nada, nem a auditoria');
select ok(tests.chamar('ler60', sql) ~ '^[{[]', 'R basta: ' || sql) from _rpc where letra = 'R' order by n;
select is(tests.foto(), :'f0', 'ler não muda nada');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_config_ler', 'admin_metas_ler', 'admin_config_historico', 'admin_config_impacto', 'admin_config_previa_conserto', 'admin_config_salvar')
             and p.prosecdef and 'search_path=public, app, extensions, pg_temp' = any (p.proconfig)), 6, 'as seis: security definer com search_path fixo');
select is((select string_agg(p.proname, ' ') from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname ~ '^(config_|metas_|resolver_elegiveis|elegiveis_para|destino_resolucao|recalculo_|refazer_|nivel_antes)'
             and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), null, 'as internas: nenhum cliente executa');
select ok((select bool_and('statement_timeout=5s' = any (proconfig)) from pg_proc where proname in ('admin_config_impacto', 'admin_config_previa_conserto')), 'impacto e prévia: limite de 5 s');

-- ===== leitura =====
select tests.chamar('ler60', 'select admin_config_ler()')::jsonb as l \gset
select is((select array_agg(k order by k) from jsonb_object_keys(:'l'::jsonb) k), '{faixas,relatos_para_publicar,sorteio_ativo,valores,versao}'::text[], 'ler: as chaves do contrato');
select is(:'l'::jsonb->'valores', '{"raio_presenca_m": 150, "precisao_max_m": 100, "idade_max_s": 30, "raio_agrupamento_m": 40, "sorteio_chance_pct": 50, "sorteio_chance_max_pct": 75, "dias_ampliar_sorteio": 7,
  "sorteio_validade_min": 10, "sorteio_max_dia": 5, "confirmacoes_sorteadas_publicar": 2, "nao_para_descartar": 2, "nao_para_analise": 3, "confirmacoes_para_resolver": 3}'::jsonb, 'ler: só as 13 regras');
select ok((:'l'::jsonb->>'sorteio_ativo')::boolean and (:'l'::jsonb->>'relatos_para_publicar')::int = 3 and (:'l'::jsonb->>'versao')::int = 0, 'ler: sorteio ligado, relatos para publicar e versão');
select is((select string_agg(format('%s %s-%s %s', f->>'chave', f->>'minimo', f->>'maximo', f->>'unidade'), ', ' order by o) from jsonb_array_elements(:'l'::jsonb->'faixas') with ordinality t(f, o)),
  'raio_presenca_m 1-500 m, precisao_max_m 1-250 m, idade_max_s 1-180 s, raio_agrupamento_m 1-300 m, sorteio_chance_pct 0-100 %, sorteio_chance_max_pct 0-100 %, dias_ampliar_sorteio 1-60 dias, '
  || 'sorteio_validade_min 1-1440 min, sorteio_max_dia 1-20 vezes, confirmacoes_sorteadas_publicar 1-15 votos, nao_para_descartar 1-15 votos, nao_para_analise 1-15 votos, confirmacoes_para_resolver 2-50 votos',
  'ler: as faixas, na ordem da tela');
select is((select count(*)::int from app.config_faixas() f where app.cfg(f.chave) not between f.minimo and f.maximo), 0, 'todo valor de hoje cabe na faixa');
update config set valor = 0 where chave = 'validacao_sorteio';
select is(tests.chamar('ler60', 'select admin_config_ler()->>''sorteio_ativo'''), 'false', 'ler: sorteio desligado');
update config set valor = 1 where chave = 'validacao_sorteio';
select tests.chamar('ler60', 'select admin_metas_ler()')::jsonb as m \gset
select is(:'m'::jsonb->'versao', '0'::jsonb, 'metas: a versão');
select is(jsonb_array_length(:'m'::jsonb->'metas'), 13, 'metas: 13 emblemas');
select is(:'m'::jsonb->'metas'->6, '{"codigo": "fiscal_do_bairro", "unica": false, "bairro": true, "niveis": [{"q": 5, "v": 0}, {"q": 15, "v": 3}, {"q": 40, "v": 5}]}'::jsonb, 'metas: o Fiscal do bairro');
select is(:'m'::jsonb->'metas'->3, '{"codigo": "primeiro_relato", "unica": true, "bairro": false, "niveis": [{"q": 1, "v": 0}]}'::jsonb, 'metas: o único');

-- ===== recusas: nada muda =====
create temp table _ruim (n serial, erro text, valores jsonb, metas jsonb, oque text);
insert into _ruim (erro, valores, metas, oque) values
  ('chave_invalida:admin_exige_mfa', '{"admin_exige_mfa": 0}', null, 'a segunda etapa'),
  ('chave_invalida:obs_rajada_acoes', '{"obs_rajada_acoes": 9}', null, 'regra de observação'),
  ('chave_invalida:validacao_sorteio', '{"validacao_sorteio": 0}', null, 'a chave do sorteio'),
  ('chave_invalida:relatos_para_publicar', '{"relatos_para_publicar": 4}', null, 'relatos para publicar'),
  ('chave_invalida:inventada', '{"raio_presenca_m": 180, "inventada": 1}', null, 'uma boa e uma inventada'),
  ('valor_invalido:raio_presenca_m', '{"raio_presenca_m": "180"}', null, 'texto'), ('valor_invalido:raio_presenca_m', '{"raio_presenca_m": null}', null, 'nulo'),
  ('valor_invalido:raio_presenca_m', '{"raio_presenca_m": 150.5}', null, 'fração'), ('valor_invalido:raio_presenca_m', '{"raio_presenca_m": 1e300}', null, 'enorme'),
  ('valor_invalido:sorteio_chance_max_pct', '{"sorteio_chance_max_pct": 49}', null, 'teto abaixo da chance'), ('valor_invalido:sorteio_chance_max_pct', '{"sorteio_chance_pct": 76}', null, 'chance acima do teto'),
  ('valor_invalido:sorteio_chance_max_pct', '{"sorteio_chance_pct": 90, "sorteio_chance_max_pct": 89}', null, 'os dois, trocados'),
  ('parametros_invalidos', '[]', null, 'valores em lista'), ('parametros_invalidos', null, '{}', 'metas em objeto'),
  ('nada_mudou', '{}', '[]', 'vazio'), ('nada_mudou', null, null, 'nulo'), ('nada_mudou', '{"raio_presenca_m": 150}', null, 'o mesmo valor'), ('nada_mudou', null, app.metas_atuais(), 'as mesmas metas'),
  ('meta_invalida:primeiro_relato', null, tests.niveis('primeiro_relato', '[{"q": 2, "v": 0}]'), 'o emblema único'),
  ('meta_invalida:inventado', null, tests.niveis('inventado', '[{"q": 2, "v": 0}]'), 'emblema que não existe'),
  ('meta_invalida:luz_na_rua', null, tests.niveis('luz_na_rua', '[{"q": 3, "v": 0}, {"q": 10, "v": 3}]'), 'só dois níveis'),
  ('meta_invalida:luz_na_rua', null, tests.niveis('luz_na_rua', '[{"q": 3, "v": 0}, {"q": 10, "v": 3}, {"q": 30, "v": 8}, {"q": 40, "v": 8}]'), 'quatro níveis'),
  ('meta_invalida:luz_na_rua', null, tests.niveis('luz_na_rua', '[{"q": 0, "v": 0}, {"q": 10, "v": 3}, {"q": 30, "v": 8}]'), 'quantidade zero'),
  ('meta_invalida:luz_na_rua', null, tests.niveis('luz_na_rua', '[{"q": 3, "v": 0}, {"q": 3, "v": 3}, {"q": 30, "v": 8}]'), 'quantidade que não cresce'),
  ('meta_invalida:luz_na_rua', null, tests.niveis('luz_na_rua', '[{"q": 3, "v": 0}, {"q": 10.5, "v": 3}, {"q": 30, "v": 8}]'), 'quantidade com fração'),
  ('meta_invalida:luz_na_rua', null, tests.niveis('luz_na_rua', '[{"q": 3, "v": 0}, {"q": 10, "v": 3}, {"q": 2147483648, "v": 8}]'), 'quantidade que não cabe'),
  ('meta_invalida:luz_na_rua', null, tests.niveis('luz_na_rua', '[{"q": 3, "v": 0}, {"q": "10", "v": 3}, {"q": 30, "v": 8}]'), 'quantidade em texto'),
  ('meta_invalida:luz_na_rua', null, tests.niveis('luz_na_rua', '[{"q": 3, "v": 0}, {"q": 10}, {"q": 30, "v": 8}]'), 'sem variedade'),
  ('meta_invalida:luz_na_rua', null, tests.niveis('luz_na_rua', '[{"q": 3, "v": -1}, {"q": 10, "v": 3}, {"q": 30, "v": 8}]'), 'variedade negativa'),
  ('meta_invalida:luz_na_rua', null, tests.niveis('luz_na_rua', '[{"q": 3, "v": 4}, {"q": 10, "v": 4}, {"q": 30, "v": 8}]'), 'variedade maior que a quantidade'),
  ('meta_invalida:luz_na_rua', null, tests.niveis('luz_na_rua', '[{"q": 3, "v": 2}, {"q": 10, "v": 1}, {"q": 30, "v": 8}]'), 'variedade que diminui'),
  ('meta_invalida:fiscal_do_bairro', null, tests.niveis('fiscal_do_bairro', '[{"q": 5, "v": 0}, {"q": 15, "v": 3}, {"q": 40, "v": 10}]'), 'mais categorias do que existem'),
  ('meta_invalida:luz_na_rua', null, tests.niveis('luz_na_rua', '[{"q": 4, "v": 0}, {"q": 10, "v": 3}, {"q": 30, "v": 8}]') || tests.niveis('luz_na_rua', '[{"q": 5, "v": 0}, {"q": 10, "v": 3}, {"q": 30, "v": 8}]'), 'o mesmo emblema duas vezes'),
  ('meta_invalida:luz_na_rua', '{"raio_presenca_m": 180}', tests.niveis('luz_na_rua', '[{"q": 0, "v": 0}, {"q": 10, "v": 3}, {"q": 30, "v": 8}]'), 'regra boa com meta ruim'),
  ('meta_invalida', null, '[3]', 'meta que não é objeto');
-- os dois lados de cada faixa
insert into _ruim (erro, valores, oque)
select 'valor_invalido:' || f.chave, jsonb_build_object(f.chave, x), f.chave || ' = ' || x from app.config_faixas() f cross join lateral (values (f.minimo - 1), (f.maximo + 1)) v(x);
select is(tests.salvar(valores, metas), erro, 'recusa: ' || oque) from _ruim order by n;
select is(tests.salvar('{"raio_presenca_m": 180}', null, repeat('x', 181)), 'motivo_longo', 'recusa: motivo com 181');
select is(tests.salvar('{"raio_presenca_m": 180}', null, null, 1), 'versao_conflito', 'recusa: versão que não é a de agora');
select is(tests.salvar('{"raio_presenca_m": 180}', null, null, null), 'parametros_invalidos', 'recusa: sem versão');
select is(tests.salvar('{"raio_presenca_m": 180}', null, null, 0, null), 'operacao_obrigatoria', 'recusa: sem operação');
select is(tests.foto(), :'f0', 'nenhuma recusa muda config, histórico, metas, versões, auditoria ou operações');

-- falha no último passo (a auditoria): nada fica pela metade
create function tests.quebrar() returns trigger language plpgsql as $$ begin raise exception 'quebrou'; end; $$;
create trigger quebrar before insert on app.admin_auditoria for each row execute function tests.quebrar();
select is(tests.salvar('{"raio_presenca_m": 180}', tests.niveis('luz_na_rua', '[{"q": 4, "v": 0}, {"q": 10, "v": 3}, {"q": 30, "v": 8}]')), 'quebrou', 'falha ao auditar');
drop trigger quebrar on app.admin_auditoria;
select is(tests.foto(), :'f0', 'falha no fim: nada muda');

-- os dois limites de cada faixa são aceitos
create temp table _faixa as select f.chave, x, jsonb_build_object(f.chave, x) || case when f.chave = 'sorteio_chance_pct' then jsonb_build_object('sorteio_chance_max_pct', 100) when f.chave = 'sorteio_chance_max_pct' then jsonb_build_object('sorteio_chance_pct', 0) else '{}' end as valores
  from app.config_faixas() f cross join lateral (values (f.minimo), (f.maximo)) v(x);
savepoint limites;
select ok(tests.salvar(valores) ~ '^\{', format('aceita: %s = %s', chave, x)) from _faixa order by chave, x desc;
rollback to limites;

-- ===== salvar =====
select gen_random_uuid() as op1 \gset
select tests.salvar('{"raio_presenca_m": 180, "sorteio_validade_min": 1440, "precisao_max_m": 100}', tests.niveis('luz_na_rua', '[{"q": 4, "v": 1}, {"q": 10, "v": 3}, {"q": 30, "v": 8}]'), '  Prédios altos  ', 0, :'op1') as r1 \gset
select is(:'r1'::jsonb - 'recalculo_id', '{"versao": 1, "publicados": 0, "resolvidos": 0, "em_analise": 0}'::jsonb, 'salvar: a resposta');
select is((app.cfg('raio_presenca_m'), app.cfg('sorteio_validade_min'), app.cfg('precisao_max_m'))::text, '(180,1440,100)', 'salvar: config');
select is((select (quantidade, variedade)::text from app.metas_especialidades where codigo = 'luz_na_rua' and nivel = 1), '(4,1)', 'salvar: a meta');
select is((select count(*)::int from app.metas_linhas(app.metas_atuais()) a join app.metas_linhas((select metas from app.config_versoes where versao = 0)) b using (codigo, nivel) where (a.quantidade, a.variedade) <> (b.quantidade, b.variedade)), 1, 'salvar: só aquela meta');
select is((select string_agg(chave || ' ' || valor_antigo || '>' || valor_novo || ' ' || (alterado_por = tests.id('dono60')), ', ' order by id) from config_historico), 'raio_presenca_m 150>180 true, sorteio_validade_min 10>1440 true', 'salvar: config_historico, uma linha por chave que mudou');
select is((select mudancas from app.config_versoes where versao = 1), '[
  {"tipo": "regra", "chave": "raio_presenca_m", "rotulo": "Raio de presença", "unidade": "m", "antes": 150, "depois": 180},
  {"tipo": "regra", "chave": "sorteio_validade_min", "rotulo": "Prazo de resposta", "unidade": "min", "antes": 10, "depois": 1440},
  {"tipo": "meta", "codigo": "luz_na_rua", "nivel": 1, "campo": "quantidade", "rotulo": "Luz na rua · N1 · quantidade", "unidade": null, "antes": 3, "depois": 4},
  {"tipo": "meta", "codigo": "luz_na_rua", "nivel": 1, "campo": "variedade", "rotulo": "Luz na rua · N1 · semanas", "unidade": null, "antes": 0, "depois": 1}]'::jsonb, 'salvar: as mudanças da versão');
select is((select (valores = app.config_valores() and metas = app.metas_atuais(), motivo, ator_nome, ator = tests.id('dono60'), criado_em = app.agora())::text from app.config_versoes where versao = 1), '(t,"Prédios altos","Quem salva",t,t)', 'salvar: a versão guarda como ficou, motivo, autor e hora');
select is(((tests.ultima()).acao, (tests.ultima()).area, (tests.ultima()).objeto_tipo, (tests.ultima()).objeto_id, (tests.ultima()).motivo, (tests.ultima()).operacao_id, (tests.ultima()).ator_nome)::text, format('(configuracao,configuracoes,config,1,"Prédios altos",%s,"Quem salva")', :'op1'), 'auditoria: quem, o quê e por quê');
select is((tests.ultima()).antes, '{"Raio de presença": "150 m", "Prazo de resposta": "10 min", "Luz na rua · N1 · quantidade": "3", "Luz na rua · N1 · semanas": "0"}'::jsonb, 'auditoria: antes, com as unidades');
select is((tests.ultima()).depois, '{"Raio de presença": "180 m", "Prazo de resposta": "1.440 min", "Luz na rua · N1 · quantidade": "4", "Luz na rua · N1 · semanas": "1"}'::jsonb, 'auditoria: depois, com as unidades');
select tests.foto() as f1 \gset
select is(tests.salvar('{"raio_presenca_m": 180, "sorteio_validade_min": 1440, "precisao_max_m": 100}', tests.niveis('luz_na_rua', '[{"q": 4, "v": 1}, {"q": 10, "v": 3}, {"q": 30, "v": 8}]'), '  Prédios altos  ', 0, :'op1')::jsonb, :'r1'::jsonb, 'a mesma operação devolve a mesma resposta');
select is(tests.salvar('{"raio_presenca_m": 181}', null, null, 0, :'op1'), 'operacao_reutilizada', 'a mesma operação com outro pedido é recusada');
select is(tests.salvar('{"raio_presenca_m": 200}', null, null, 0), 'versao_conflito', 'a outra aba, com a versão velha, não sobrescreve');
select is(tests.foto(), :'f1', 'repetir ou perder a corrida não muda nada');
select is(tests.chamar('cida60', format('select relatar(%L, %s, %s, %s, %s, p_precisao_m => 12)::text', 'buraco', tests.lat(0), tests.lng(), tests.lat(175), tests.lng())) ~ '^[0-9a-f-]{36}$', true, 'a regra nova vale na hora: a 175 m a presença é aceita com raio de 180');
select is(tests.salvar('{"raio_presenca_m": 150, "sorteio_validade_min": 10}', tests.niveis('luz_na_rua', '[{"q": 3, "v": 0}, {"q": 10, "v": 3}, {"q": 30, "v": 8}]') || tests.niveis('primeiro_relato', '[{"q": 1, "v": 0}]'))::jsonb->>'versao', '2', 'de volta aos valores de antes');
select is(tests.chamar('cida60', format('select relatar(%L, %s, %s, %s, %s, p_precisao_m => 12)::text', 'lixo_entulho', tests.lat(0), tests.lng(), tests.lat(175), tests.lng())), 'fora_do_raio', 'e a 175 m volta a ser recusada');
select is((select (v.valores = z.valores and v.metas = z.metas)::text from app.config_versoes v, app.config_versoes z where v.versao = 2 and z.versao = 0), 'true', 'restaurar: a versão 2 é igual à 0');
select is(tests.salvar('{"sorteio_chance_pct": 80, "sorteio_chance_max_pct": 80}')::jsonb->>'versao', '3', 'teto igual à chance é aceito');
select is((tests.ultima()).depois, '{"Chance de sorteio": "80%", "Chance ampliada": "80%"}'::jsonb, 'auditoria: a porcentagem');

select string_agg(app.config_texto(n, u), ', ' order by o) as textos from (values (1, 1, 'votos'), (2, 2, 'votos'), (3, 1, 'dias'), (4, 7, 'dias'), (5, 1, 'vezes'), (6, 5, 'vezes'), (7, 1, 'm'), (8, 1, 's'), (9, 1, 'min'), (10, 1, '%'), (11, 1, null)) x(o, n, u) \gset
select is(:'textos'::text, '1 voto, 2 votos, 1 dia, 7 dias, 1 vez, 5 vezes, 1 m, 1 s, 1 min, 1%, 1', 'auditoria: singular e plural');

-- ===== histórico =====
select tests.chamar('ler60', 'select admin_config_historico()')::jsonb as h \gset
select is((select string_agg(format('%s:%s:%s', x->>'versao', x->>'atual', x->>'inicial'), ' ' order by o) from jsonb_array_elements(:'h'::jsonb->'itens') with ordinality t(x, o)), '3:true:false 2:false:false 1:false:false 0:false:true', 'histórico: da mais nova à inicial');
select is((select array_agg(k order by k) from jsonb_object_keys(:'h'::jsonb->'itens'->2) k), '{ator_nome,atual,criado_em,inicial,metas,motivo,mudancas,valores,versao}'::text[], 'histórico: os campos, sem o número da conta de quem salvou');
select is((:'h'::jsonb->'itens'->2->'valores'->>'raio_presenca_m', :'h'::jsonb->'itens'->2->>'motivo', :'h'::jsonb->'itens'->2->>'ator_nome')::text, '(180,"Prédios altos","Quem salva")', 'histórico: a versão 1 traz os valores com que ficou');
select is((select count(*)::int from generate_series(1, 30) g, lateral (select tests.salvar(jsonb_build_object('raio_presenca_m', 200 + g)) r) s where r ~ '^\{'), 30, 'trinta versões');
select is((select jsonb_array_length(h) || ' ' || (h->0->>'versao') || ' ' || (h->29->>'versao') from (select tests.chamar('ler60', 'select admin_config_historico()->''itens''')::jsonb h) x), '30 33 4', 'histórico: as últimas 30');
select is(tests.chamar('ler60', 'select jsonb_array_length(admin_config_historico(2)->''itens'')'), '2', 'histórico: o limite pedido');
select is(tests.chamar('ler60', format('select admin_config_historico(%s)', x)), 'parametros_invalidos', 'histórico: limite ' || x) from unnest(array['0', '101', 'null']) x;

-- ===== confirmacoes_para_resolver resolve os que já têm confirmações bastantes =====
update config set valor = 100000 where chave in ('obs_rajada_acoes', 'obs_confirmacoes_dia');
update config set valor = 0 where chave = 'obs_base_contas_antigas'; -- a regra das contas novas vale já
create function tests.aberta(p_norte float8, p_antigas int, p_novas int, p_status text default 'aberto') returns uuid language plpgsql as $$
declare v_id uuid; u uuid; i int;
begin
  insert into problemas (categoria, ponto, status, criado_em, publicado_em) values ('calcada', app.ponto_de(tests.lat(p_norte), tests.lng()), p_status::status_problema, '2026-12-01 12:00-03', '2026-12-01 12:00-03') returning id into v_id;
  insert into ciclos (problema_id, numero, inicio) values (v_id, 1, '2026-12-01 12:00-03');
  for i in 1..p_antigas + p_novas loop
    u := tests.criar_usuario('c' || substr(gen_random_uuid()::text, 1, 10), true, case when i <= p_antigas then '2026-01-01 12:00-03' else '2026-12-20 12:00-03' end::timestamptz);
    insert into confirmacoes_resolucao (problema_id, ciclo, usuario_id, criado_em) values (v_id, 1, u, '2026-12-21 12:00-03');
  end loop;
  return v_id;
end; $$;
select tests.aberta(5000, 2, 0) as p2 \gset
select tests.aberta(6000, 1, 1) as p2b \gset
select tests.aberta(7000, 1, 0) as p1 \gset
select tests.aberta(8000, 0, 2) as pn \gset
select tests.aberta(9000, 2, 0, 'pendente') as pp \gset
create function tests.sit(variadic p uuid[]) returns text language sql as $$ select string_agg(pr.status || case when pr.em_analise then '*' else '' end, ' ' order by o) from unnest(p) with ordinality t(x, o) join problemas pr on pr.id = x $$;
select is(tests.salvar('{"confirmacoes_para_resolver": 4}')::jsonb - 'versao' - 'recalculo_id', '{"publicados": 0, "resolvidos": 0, "em_analise": 0}'::jsonb, 'subir o limiar não resolve nada');
select is(tests.salvar('{"raio_presenca_m": 150}')::jsonb - 'versao' - 'recalculo_id', '{"publicados": 0, "resolvidos": 0, "em_analise": 0}'::jsonb, 'outra regra não resolve nada');
select is((tests.ultima()).depois, '{"Raio de presença": "150 m"}'::jsonb, 'auditoria: sem contagem quando a regra não resolve');
select is(tests.sit(:'p2', :'p2b', :'p1', :'pn', :'pp'), 'aberto aberto aberto aberto pendente', 'antes de baixar');
-- mais três com duas confirmações: recusada sem nada depois, recusada com confirmação depois, e uma que já está na análise
select tests.aberta(5200, 2, 0) as pr1 \gset
select tests.aberta(5400, 2, 0) as pr2 \gset
select tests.aberta(5600, 0, 2) as pr3 \gset
update problemas set analise_recusada_em = '2026-12-21 13:00-03' where id = :'pr1';
update problemas set analise_recusada_em = '2026-12-21 11:00-03' where id = :'pr2';
update problemas set em_analise = true, analise_motivo = 'resolucao' where id = :'pr3';
-- a prévia: os mesmos números do salvamento, sobre o mesmo estado, sem gravar
create function tests.previa(p_valor text) returns text language sql volatile as $$ select tests.chamar('ler60', format('select admin_config_previa_conserto(%L)', p_valor)) $$;
create function tests.previa_e_salvamento(p_valor int) returns table (previa jsonb, salvou jsonb) language plpgsql as $$
begin
  previa := tests.previa(p_valor::text);
  begin
    salvou := tests.salvar(jsonb_build_object('confirmacoes_para_resolver', p_valor))::jsonb - 'versao' - 'recalculo_id' - 'publicados';
    raise exception 'desfaz' using errcode = 'P0099';
  exception when sqlstate 'P0099' then null;
  end;
  return next;
end; $$;
select tests.foto() as f3 \gset
select is(tests.previa('2')::jsonb, '{"resolvidos": 3, "em_analise": 1}'::jsonb, 'prévia de 2: quantas resolve e quantas vão para análise');
select is(previa, salvou, 'prévia igual ao salvamento: ' || x) from unnest(array[2, 3, 5, 50]) x, tests.previa_e_salvamento(x) order by x;
select is(tests.previa('4')::jsonb, '{"resolvidos": 0, "em_analise": 0}'::jsonb, 'prévia do valor de hoje: zero');
select is(tests.previa(x), 'valor_invalido:confirmacoes_para_resolver', 'prévia recusa: ' || x) from unnest(array['1', '51', '2.5', '"2"', 'null', '[2]', '1e300']) x;
select is(tests.chamar('ler60', 'select admin_config_previa_conserto(null)'), 'valor_invalido:confirmacoes_para_resolver', 'prévia recusa: sem valor');
select is(tests.foto(), :'f3', 'a prévia não grava nada');
select is(tests.salvar('{"confirmacoes_para_resolver": 2}')::jsonb - 'versao' - 'recalculo_id', '{"publicados": 0, "resolvidos": 3, "em_analise": 1}'::jsonb, 'baixar para 2: a resposta diz quantas');
select is(tests.sit(:'pr1', :'pr2', :'pr3'), 'aberto resolvido aberto*', 'baixar para 2: a recusada só volta com confirmação nova; a que já estava na análise fica');
select is(tests.sit(:'p2', :'p2b', :'p1', :'pn', :'pp'), 'resolvido resolvido aberto aberto* pendente', 'baixar para 2: só os que já tinham duas; só contas novas vai para análise');
select is((tests.ultima()).depois, '{"Confirmar conserto": "2 votos", "Ocorrências resolvidas": 3, "Ocorrências enviadas para análise": 1}'::jsonb, 'auditoria: quantas');
select is((select count(*)::int from pontos_lancamentos where problema_id = :'p2' and tipo = 'confirmacao'), 2, 'quem confirmou recebe os pontos');
select is((select limiar_resolucao from ciclos where problema_id = :'p2'), 2, 'o ciclo guarda o limiar novo');

-- ===== admin_definir_limiar: também vira versão =====
select tests.versao() as v \gset
select tests.aberta(10000, 3, 0) as p3 \gset
select tests.aberta(10200, 0, 3) as p3n \gset
select is(tests.chamar('dono60', 'select admin_definir_limiar(''confirmacoes_para_resolver'', 3)'), '1', 'limiar antigo: resolve como antes');
select is((tests.ultima()).depois, '{"chave": "confirmacoes_para_resolver", "valor": 3, "problemas_mudaram": 1, "Ocorrências enviadas para análise": 1}'::jsonb, 'limiar antigo: a auditoria diz também quantas foram para análise');
select is((select (versao, mudancas, ator_nome)::text from app.config_versoes order by versao desc limit 1), (:v + 1, '[{"tipo": "regra", "chave": "confirmacoes_para_resolver", "rotulo": "Confirmar conserto", "unidade": "votos", "antes": 2, "depois": 3}]'::jsonb, 'Quem salva')::text, 'limiar antigo: nova versão');
select is(tests.salvar('{"raio_presenca_m": 180}', null, null, :v), 'versao_conflito', 'limiar antigo: quem editava recebe o conflito');
select is(tests.chamar('dono60', 'select admin_definir_limiar(''confirmacoes_para_resolver'', 3)'), '0', 'limiar igual');
select is(tests.versao(), :v + 1, 'limiar igual: nenhuma versão nova');
update config set valor = 0 where chave = 'validacao_sorteio';
update config set valor = 3 where chave = 'relatos_para_publicar';
select tests.relatar_em(tests.criar_usuario('pub60a', true, '2026-01-01 12:00-03'), 'arvore', -3000) as pub \gset
select tests.relatar_em(tests.criar_usuario('pub60b', true, '2026-01-01 12:00-03'), 'arvore', -3000) = :'pub' as ok \gset
select is(tests.sit(:'pub'), 'pendente', 'dois relatos: pendente');
select is(tests.chamar('dono60', 'select admin_definir_limiar(''relatos_para_publicar'', 2)'), '1', 'limiar de relatos: publica os que já têm dois');
select is(tests.sit(:'pub'), 'aberto', 'publicada');
select is((select mudancas->0->>'chave' from app.config_versoes order by versao desc limit 1), 'relatos_para_publicar', 'limiar de relatos: nova versão');

-- ===== impacto =====
-- Confere com a conta pessoa a pessoa: muda as metas de verdade num savepoint e compara app.emblemas_de antes e depois.
create function tests.contribuir(p_u uuid, p_cat categoria, p_quando timestamptz, p_bairro int, p_tipo text) returns void language plpgsql as $$
declare v_id uuid;
begin
  insert into problemas (categoria, ponto, bairro_id, status, criado_em, publicado_em) values (p_cat, app.ponto_de(tests.lat(0), tests.lng()), p_bairro, 'aberto', p_quando, p_quando) returning id into v_id;
  insert into pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em) values (p_u, v_id, 1, p_tipo, 5, p_quando);
end; $$;
select tests.criar_usuario('imp' || g, true, '2026-01-01 12:00-03') from generate_series(0, 13) g;
select count(tests.contribuir(tests.id('imp' || g), case when i % 3 = 0 then 'buraco' else 'iluminacao' end::categoria, '2026-06-01 12:00-03'::timestamptz + make_interval(days => i * (g % 4) * 3), (select min(id) from bairros) + i % 2, 'relato')) as feito from generate_series(1, 13) g, generate_series(1, g) i \gset
select count(tests.contribuir(tests.id('imp' || g), 'calcada', '2026-06-01 12:00-03'::timestamptz + make_interval(days => i * 4), null, 'confirmacao')) as feito from generate_series(1, 13, 2) g, generate_series(1, g) i \gset
update perfis set banido = true where id = tests.id('imp12');
update perfis set excluido = true where id = tests.id('imp11');
create function tests.nivel_de() returns table (usuario_id uuid, codigo text, nivel int) language sql as $$
  select p.id, e.codigo, e.nivel from perfis p cross join lateral app.emblemas_de(p.id) e where not p.banido and not p.excluido
$$;
create function tests.impacto_um_a_um(p_metas jsonb) returns jsonb language plpgsql as $$
declare v jsonb; v_novas jsonb := app.metas_resultantes(p_metas);
begin
  create temp table _de on commit drop as select * from tests.nivel_de();
  begin
    perform set_config('app.metas_em_lotes', '1', true);
    update app.metas_especialidades m set quantidade = n.quantidade, variedade = n.variedade from app.metas_linhas(v_novas) n where (n.codigo, n.nivel) = (m.codigo, m.nivel);
    select jsonb_agg(jsonb_build_object('codigo', m.codigo, 'nivel', m.nivel, 'ganham', (select count(*) from _de a join tests.nivel_de() d using (usuario_id, codigo) where a.codigo = m.codigo and a.nivel < m.nivel and d.nivel >= m.nivel),
             'perdem', (select count(*) from _de a join tests.nivel_de() d using (usuario_id, codigo) where a.codigo = m.codigo and a.nivel >= m.nivel and d.nivel < m.nivel)) order by e.ordem, m.nivel)
      into v from app.metas_especialidades m join app.especialidades e using (codigo) where m.codigo in (select x->>'codigo' from jsonb_array_elements(p_metas) x);
    raise exception 'desfaz' using errcode = 'P0099';
  exception when sqlstate 'P0099' then null;
  end;
  drop table _de;
  return v;
end; $$;
create temp table _imp (n serial, oque text, metas jsonb);
insert into _imp (oque, metas) values
  ('baixar a luz', tests.niveis('luz_na_rua', '[{"q": 1, "v": 0}, {"q": 4, "v": 1}, {"q": 7, "v": 3}]')),
  ('subir a luz', tests.niveis('luz_na_rua', '[{"q": 6, "v": 0}, {"q": 50, "v": 3}, {"q": 60, "v": 8}]')),
  ('só a variedade', tests.niveis('luz_na_rua', '[{"q": 3, "v": 3}, {"q": 10, "v": 3}, {"q": 30, "v": 8}]')),
  ('fiscal do bairro', tests.niveis('fiscal_do_bairro', '[{"q": 2, "v": 2}, {"q": 3, "v": 2}, {"q": 6, "v": 2}]')),
  ('confirmador acima da regra antiga, que segura o nível 1', tests.niveis('confirmador', '[{"q": 90, "v": 0}, {"q": 91, "v": 3}, {"q": 92, "v": 8}]')),
  ('três de uma vez', tests.niveis('cacador_buracos', '[{"q": 1, "v": 1}, {"q": 2, "v": 2}, {"q": 4, "v": 2}]') || tests.niveis('confirmador', '[{"q": 1, "v": 0}, {"q": 2, "v": 0}, {"q": 3, "v": 0}]') || tests.niveis('luz_na_rua', '[{"q": 2, "v": 0}, {"q": 3, "v": 0}, {"q": 9, "v": 0}]'));
select tests.foto() as f2 \gset
select is(tests.chamar('ler60', format('select admin_config_impacto(%L)', metas))::jsonb, tests.impacto_um_a_um(metas), 'impacto igual à conta um a um: ' || oque) from _imp order by n;
select ok((select bool_and(exists (select 1 from jsonb_array_elements(tests.impacto_um_a_um(metas)) x where (x->>'ganham')::int + (x->>'perdem')::int > 0)) from _imp), 'em todos os casos alguém ganha ou perde');
select is(tests.foto(), :'f2', 'o impacto não grava nada');
select is(tests.chamar('ler60', format('select admin_config_impacto(%L)', app.metas_atuais())), '[]', 'impacto: as mesmas metas, nada');
select is(tests.chamar('ler60', format('select admin_config_impacto(%L)', tests.niveis('luz_na_rua', '[{"q": 0, "v": 0}, {"q": 10, "v": 3}, {"q": 30, "v": 8}]'))), 'meta_invalida:luz_na_rua', 'impacto: meta inválida');

select * from finish();
rollback;
