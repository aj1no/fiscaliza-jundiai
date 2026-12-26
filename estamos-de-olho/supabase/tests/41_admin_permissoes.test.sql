begin;
\ir _helpers.psql
select plan(210);

-- Permissões do painel (lote 02): app.exigir_permissao, app.exigir_proprietario, app.membro_tem,
-- admin_sessao, admin_resumo por pertencimento à equipe, espelho de perfis.admin e a matriz R/W/X.
-- Os perfis, os casos das regras 1–7 e as matrizes inválidas são transcritos de
-- scripts/admin-v1/fixtures/permissoes.json (a fonte; o pgTAP não lê JSON do disco). Se a fixture
-- mudar, mude aqui também.
select tests.em('2026-12-22 15:30-03');
update config set valor = 1 where chave = 'admin_exige_mfa';

-- Chama como se fosse de dentro de uma RPC security definer: o papel continua postgres, mas
-- auth.uid() e o nível da sessão passam a ser os do sujeito (nulo = visitante).
create function tests.ator(p_uid uuid, p_aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims',
    case when p_uid is null then json_build_object('role', 'anon')::text
         else json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text end, true)
$$;

-- Letras que app.exigir_permissao concede na área, em ordem R, W, X; outro erro que não
-- sem_permissao aparece no lugar das letras.
create function tests.letras(p_area text) returns text language plpgsql as $$
declare
  v text := '';
  l text;
begin
  foreach l in array array['r', 'w', 'x'] loop
    begin
      perform app.exigir_permissao(p_area, l);
      v := v || upper(l);
    exception when others then
      if sqlerrm <> 'sem_permissao' then
        return sqlerrm;
      end if;
    end;
  end loop;
  return v;
end;
$$;

create function tests.letras_de(p_uid uuid, p_aal text, p_area text) returns text language plpgsql as $$
declare
  v text;
begin
  perform tests.ator(p_uid, p_aal);
  v := tests.letras(p_area);
  perform tests.ator(null);
  return v;
end;
$$;

-- Letras que membro_tem diz que a sessão tem (sem exceção), em todas as áreas.
create function tests.tem_de(p_uid uuid, p_aal text) returns text language plpgsql as $$
declare
  v text;
begin
  perform tests.ator(p_uid, p_aal);
  select string_agg(a || ':' || (case when app.membro_tem(a, 'r') then 'R' else '' end)
                             || (case when app.membro_tem(a, 'w') then 'W' else '' end)
                             || (case when app.membro_tem(a, 'x') then 'X' else '' end), ' ' order by o)
    into v from unnest(app.areas_admin()) with ordinality u(a, o);
  perform tests.ator(null);
  return v;
end;
$$;

create function tests.esperado_todas(p_matriz jsonb) returns text language sql as $$
  select string_agg(a || ':' || coalesce(p_matriz->>a, ''), ' ' order by o)
    from unnest(app.areas_admin()) with ordinality u(a, o)
$$;

-- Membro vinculado à conta, com a matriz dada (texto R/W/X por área), direto nas tabelas.
create function tests.membro(p_uid uuid, p_perfil text, p_matriz jsonb, p_ativo boolean default true,
                             p_proprietario boolean default false) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into app.admin_equipe (usuario_id, email, nome, perfil, ativo, proprietario, convite)
  select p_uid, u.email, 'Membro ' || p_perfil, p_perfil, p_ativo, p_proprietario, 'vinculado'
    from auth.users u where u.id = p_uid
  returning id into v_id;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select v_id, e.key, true, e.value ~ 'W', e.value ~ 'X' from jsonb_each_text(p_matriz) e;
  return v_id;
end;
$$;

-- ===== fixture: perfis prontos (fixtures/permissoes.json → perfis) =====
create table tests.fx_perfis (perfil text primary key, matriz jsonb);
insert into tests.fx_perfis values
  ('moderacao', '{"geral":"R","mapa":"R","lista":"RW","moderacao":"RW","penalidades":"R","comunidade":"R"}'),
  ('analise', '{"geral":"RX","mapa":"RX","lista":"R","estatisticas":"RX","relatorios":"RX"}'),
  ('consulta', '{"geral":"R","mapa":"R","lista":"R","estatisticas":"R"}'),
  ('gestao', '{"geral":"RX","mapa":"RX","lista":"RWX","moderacao":"RWX","penalidades":"RWX","comunidade":"RX","estatisticas":"RX","relatorios":"RX","configuracoes":"RW"}'),
  ('personalizado', '{}');

select is(app.permissoes_perfil(f.perfil), f.matriz, 'perfil pronto ' || f.perfil || ' igual à fixture')
  from tests.fx_perfis f order by f.perfil;
select ok((select bool_and(app.permissoes_validas(matriz)) from tests.fx_perfis), 'os 5 perfis prontos são válidos');
select is(app.permissoes_perfil('dono'), null, 'perfil desconhecido não tem matriz');

-- ===== fixture: casos das regras 1–7 (fixtures/permissoes.json → casos) =====
create table tests.fx_casos (n int, regra int, descricao text, antes jsonb, area text, letra text, marcado boolean, depois jsonb);
insert into tests.fx_casos values
  (1, 1, 'Marcar W em lista sem R traz o R junto', '{}', 'lista', 'W', true, '{"lista":"RW"}'),
  (2, 1, 'Marcar X em estatisticas sem R traz o R junto', '{"geral":"R","mapa":"R","lista":"R","estatisticas":"R"}',
     'relatorios', 'X', true, '{"geral":"R","mapa":"R","lista":"R","estatisticas":"R","relatorios":"RX"}'),
  (3, 2, 'Tirar R de geral limpa o X junto', '{"geral":"RX","mapa":"RX","lista":"R","estatisticas":"RX","relatorios":"RX"}',
     'geral', 'R', false, '{"mapa":"RX","lista":"R","estatisticas":"RX","relatorios":"RX"}'),
  (4, 2, 'Tirar só o W mantém o R',
     '{"geral":"RX","mapa":"RX","lista":"RWX","moderacao":"RWX","penalidades":"RWX","comunidade":"RX","estatisticas":"RX","relatorios":"RX","configuracoes":"RW"}',
     'configuracoes', 'W', false,
     '{"geral":"RX","mapa":"RX","lista":"RWX","moderacao":"RWX","penalidades":"RWX","comunidade":"RX","estatisticas":"RX","relatorios":"RX","configuracoes":"R"}'),
  (5, 3, 'Penalidades W traz moderacao R e lista R', '{}', 'penalidades', 'W', true,
     '{"lista":"R","moderacao":"R","penalidades":"RW"}'),
  (6, 3, 'Penalidades W não rebaixa moderacao e lista que já têm mais letras',
     '{"geral":"R","mapa":"R","lista":"RW","moderacao":"RW","penalidades":"R","comunidade":"R"}', 'penalidades', 'W', true,
     '{"geral":"R","mapa":"R","lista":"RW","moderacao":"RW","penalidades":"RW","comunidade":"R"}'),
  (7, 4, 'Moderacao R traz lista R', '{}', 'moderacao', 'R', true, '{"lista":"R","moderacao":"R"}'),
  (8, 5, 'Tirar lista tira moderacao; penalidades fica só com R',
     '{"geral":"R","mapa":"R","lista":"RW","moderacao":"RW","penalidades":"R","comunidade":"R"}', 'lista', 'R', false,
     '{"geral":"R","mapa":"R","penalidades":"R","comunidade":"R"}'),
  (9, 6, 'Sem lista e sem moderacao, penalidades perde W e X fica',
     '{"geral":"RX","mapa":"RX","lista":"RWX","moderacao":"RWX","penalidades":"RWX","comunidade":"RX","estatisticas":"RX","relatorios":"RX","configuracoes":"RW"}',
     'lista', 'R', false,
     '{"geral":"RX","mapa":"RX","penalidades":"RX","comunidade":"RX","estatisticas":"RX","relatorios":"RX","configuracoes":"RW"}'),
  (10, 6, 'Tirar moderacao tira o W de penalidades', '{"lista":"R","moderacao":"R","penalidades":"RW"}', 'moderacao', 'R', false,
     '{"lista":"R","penalidades":"R"}'),
  (11, 7, 'Marcar uma letra num perfil pronto vira Personalizado', '{"geral":"R","mapa":"R","lista":"R","estatisticas":"R"}',
     'comunidade', 'R', true, '{"geral":"R","mapa":"R","lista":"R","comunidade":"R","estatisticas":"R"}');

select is(app.permissoes_mudar(c.antes, c.area, c.letra, c.marcado),
          jsonb_build_object('perfil', 'personalizado', 'matriz', c.depois),
          format('regra %s: %s', c.regra, c.descricao))
  from tests.fx_casos c order by c.n;
select ok((select bool_and(app.permissoes_validas(antes) and app.permissoes_validas(depois)) from tests.fx_casos),
          'casos: antes e depois são matrizes válidas');
select ok((select bool_and(app.permissoes_normalizar(depois) = depois) from tests.fx_casos),
          'casos: a normalização do servidor não muda nenhum resultado das regras');
select is((select count(distinct regra)::int from tests.fx_casos), 7, 'casos cobrem as 7 regras');

-- ===== fixture: matrizes inválidas (fixtures/permissoes.json → invalidas) =====
select is(app.permissoes_validas(x.matriz), false, 'inválida: ' || x.descricao)
  from (values ('W fora das áreas que alteram', '{"geral":"RW"}'::jsonb),
               ('X em configuracoes', '{"configuracoes":"RX"}'),
               ('W sem R', '{"lista":"W"}'),
               ('X sem R', '{"relatorios":"X"}'),
               ('Área desconhecida', '{"administradores":"R"}')) x(descricao, matriz);

-- ===== normalização do servidor (matriz inteira, como chega de admin_equipe_salvar) =====
-- Os mesmos casos de fixtures/permissoes.json → normalizar (casos e erros), que web/src/admin-app/permissoes.test.js
-- confere contra normalizar() do painel.
select is(app.permissoes_normalizar('{"lista":"W","relatorios":"X"}'), '{"lista":"RW","relatorios":"RX"}'::jsonb,
          'normalizar regra 1: W ou X sem R ganham o R');
select is(app.permissoes_normalizar('{"geral":"","mapa":null}'), '{}'::jsonb, 'normalizar regra 2: área sem letra sai');
select is(app.permissoes_normalizar('{"moderacao":"RW","penalidades":"RW"}'), '{"penalidades":"R"}'::jsonb,
          'normalizar regras 5 e 6: sem lista não há moderacao, e penalidades perde o W');
select is(app.permissoes_normalizar('{"lista":"R","penalidades":"RWX"}'), '{"lista":"R","penalidades":"RX"}'::jsonb,
          'normalizar regra 6: sem moderacao, penalidades perde o W e fica com o X');
select is(app.permissoes_normalizar('{"lista":{"r":true,"w":true,"x":false},"geral":{"r":true}}'),
          '{"lista":"RW","geral":"R"}'::jsonb, 'normalizar aceita {r,w,x} por área');
select is(app.permissoes_normalizar('{"lista":"wr"}'), '{"lista":"RW"}'::jsonb, 'normalizar põe as letras em ordem');
select is(app.permissoes_normalizar('{"moderacao":"R"}'), '{}'::jsonb,
          'normalizar regra 5: moderacao sozinha some (a matriz fica sem área)');
select throws_ok($$ select app.permissoes_normalizar('{"geral":"RW"}') $$, 'P0001', 'permissoes_invalidas',
                 'normalizar recusa W onde não existe');
select throws_ok($$ select app.permissoes_normalizar('{"configuracoes":"RX"}') $$, 'P0001', 'permissoes_invalidas',
                 'normalizar recusa X em configuracoes');
select throws_ok($$ select app.permissoes_normalizar('{"administradores":"R"}') $$, 'P0001', 'permissoes_invalidas',
                 'normalizar recusa área desconhecida');
select throws_ok($$ select app.permissoes_normalizar('{"lista":"RZ"}') $$, 'P0001', 'permissoes_invalidas',
                 'normalizar recusa letra desconhecida');
select throws_ok($$ select app.permissoes_normalizar('["lista"]') $$, 'P0001', 'permissoes_invalidas',
                 'normalizar recusa o que não é objeto');

-- ===== as sessões =====
select tests.criar_usuario('p41_moderacao') as u_mod \gset
select tests.criar_usuario('p41_analise') as u_ana \gset
select tests.criar_usuario('p41_consulta') as u_con \gset
select tests.criar_usuario('p41_gestao') as u_ges \gset
select tests.criar_usuario('p41_personalizado') as u_per \gset
select tests.criar_usuario('p41_dono') as u_dono \gset
select tests.criar_usuario('p41_desativado') as u_des \gset
select tests.criar_usuario('p41_cidadao') as u_cid \gset
select tests.membro(:'u_mod', 'moderacao', (select matriz from tests.fx_perfis where perfil = 'moderacao')) as m_mod \gset
select tests.membro(:'u_ana', 'analise', (select matriz from tests.fx_perfis where perfil = 'analise'));
select tests.membro(:'u_con', 'consulta', (select matriz from tests.fx_perfis where perfil = 'consulta'));
select tests.membro(:'u_ges', 'gestao', (select matriz from tests.fx_perfis where perfil = 'gestao')) as m_ges \gset
-- fixtures/permissoes.json → contas_teste.personalizado_teste
select tests.membro(:'u_per', 'personalizado', '{"geral":"R","lista":"R","moderacao":"R","relatorios":"RX"}');
select tests.membro(:'u_dono', 'gestao', (select matriz from tests.fx_perfis where perfil = 'gestao'), true, true) as m_dono \gset
select tests.membro(:'u_des', 'moderacao', (select matriz from tests.fx_perfis where perfil = 'moderacao'), false);

create table tests.sujeitos (n int, nome text, uid uuid, aal text, esperado jsonb, erro text);
insert into tests.sujeitos values
  (1, 'moderacao', :'u_mod', 'aal2', (select matriz from tests.fx_perfis where perfil = 'moderacao'), null),
  (2, 'analise', :'u_ana', 'aal2', (select matriz from tests.fx_perfis where perfil = 'analise'), null),
  (3, 'consulta', :'u_con', 'aal2', (select matriz from tests.fx_perfis where perfil = 'consulta'), null),
  (4, 'gestao', :'u_ges', 'aal2', (select matriz from tests.fx_perfis where perfil = 'gestao'), null),
  (5, 'personalizado', :'u_per', 'aal2', '{"geral":"R","lista":"R","moderacao":"R","relatorios":"RX"}', null),
  -- o dono tem tudo o que existe: o mesmo que Gestão (W só onde existe, X fora de configuracoes)
  (6, 'dono', :'u_dono', 'aal2', (select matriz from tests.fx_perfis where perfil = 'gestao'), null),
  (7, 'desativado', :'u_des', 'aal2', null, 'membro_inativo'),
  (8, 'cidadao', :'u_cid', 'aal2', '{}', null),
  (9, 'anon', null, 'aal1', null, 'nao_autenticado'),
  (10, 'aal1', :'u_mod', 'aal1', null, 'mfa_necessario');

-- 10 sessões × 9 áreas × 3 letras
select is(tests.letras_de(s.uid, s.aal, a.area), coalesce(s.erro, coalesce(s.esperado->>a.area, '')),
          format('%s × %s', s.nome, a.area))
  from tests.sujeitos s cross join unnest(app.areas_admin()) with ordinality a(area, o)
 order by s.n, a.o;

-- membro_tem não lança erro e não olha a segunda etapa
select is(tests.tem_de(s.uid, s.aal), tests.esperado_todas(coalesce(s.esperado, '{}')), 'membro_tem: ' || s.nome)
  from tests.sujeitos s where s.erro is null order by s.n;
select is(tests.tem_de(:'u_des', 'aal2'), tests.esperado_todas('{}'), 'membro_tem: desativado não tem nada');
select is(tests.tem_de(null, 'aal1'), tests.esperado_todas('{}'), 'membro_tem: visitante não tem nada');
select is(tests.tem_de(:'u_mod', 'aal1'), tests.esperado_todas((select matriz from tests.fx_perfis where perfil = 'moderacao')),
          'membro_tem: em aal1 responde pelas letras (quem barra a sessão é exigir_permissao)');
select tests.ator(:'u_mod');
select is(app.membro_tem('administradores', 'r') or app.membro_tem('lista', 'z'), false,
          'membro_tem: área ou letra desconhecida é falso');
select tests.ator(null);

-- ===== exigir_permissao: ordem dos erros, retorno e parâmetros =====
select tests.ator(:'u_mod');
select is(app.exigir_permissao('lista', 'w'), :'u_mod'::uuid, 'exigir_permissao devolve o id da conta');
select throws_ok($$ select app.exigir_permissao('administradores', 'r') $$, 'P0001', 'parametros_invalidos',
                 'exigir_permissao: área desconhecida');
select throws_ok($$ select app.exigir_permissao('lista', 'd') $$, 'P0001', 'parametros_invalidos',
                 'exigir_permissao: letra desconhecida');
select tests.ator(:'u_des', 'aal1');
select throws_ok($$ select app.exigir_permissao('geral', 'r') $$, 'P0001', 'membro_inativo',
                 'desativado em aal1: membro_inativo vem antes de mfa_necessario');
select tests.ator(:'u_cid', 'aal1');
select throws_ok($$ select app.exigir_permissao('geral', 'r') $$, 'P0001', 'sem_permissao',
                 'cidadão em aal1: sem_permissao vem antes de mfa_necessario');
select tests.ator(:'u_con', 'aal1');
select throws_ok($$ select app.exigir_permissao('moderacao', 'w') $$, 'P0001', 'mfa_necessario',
                 'aal1 sem a letra: mfa_necessario vem antes da letra');
select tests.ator(null);

-- chave de emergência desligada: aal1 passa a valer
update config set valor = 0 where chave = 'admin_exige_mfa';
select is(tests.letras_de(:'u_mod', 'aal1', 'lista'), 'RW', 'admin_exige_mfa = 0: aal1 tem as letras');
update config set valor = 1 where chave = 'admin_exige_mfa';

-- ===== exigir_proprietario =====
select tests.ator(:'u_dono');
select is(app.exigir_proprietario(), :'u_dono'::uuid, 'exigir_proprietario: dono passa e devolve o id');
select tests.ator(:'u_ges');
select throws_ok($$ select app.exigir_proprietario() $$, 'P0001', 'sem_permissao', 'exigir_proprietario: Gestão não é dono');
select tests.ator(:'u_dono', 'aal1');
select throws_ok($$ select app.exigir_proprietario() $$, 'P0001', 'mfa_necessario', 'exigir_proprietario: dono em aal1');
select tests.ator(:'u_des');
select throws_ok($$ select app.exigir_proprietario() $$, 'P0001', 'membro_inativo', 'exigir_proprietario: desativado');
select tests.ator(:'u_cid');
select throws_ok($$ select app.exigir_proprietario() $$, 'P0001', 'sem_permissao', 'exigir_proprietario: cidadão');
select tests.ator(null);
select throws_ok($$ select app.exigir_proprietario() $$, 'P0001', 'nao_autenticado', 'exigir_proprietario: visitante');

-- ===== exigir_admin (funções antigas até o 230): qualquer membro ativo com segunda etapa =====
select tests.ator(:'u_con');
select is(app.exigir_admin(), :'u_con'::uuid, 'exigir_admin: Consulta é membro ativo');
select tests.ator(:'u_des');
select throws_ok($$ select app.exigir_admin() $$, 'P0001', 'membro_inativo', 'exigir_admin: desativado');
select tests.ator(:'u_cid');
select throws_ok($$ select app.exigir_admin() $$, 'P0001', 'sem_permissao', 'exigir_admin: cidadão');
select tests.ator(:'u_con', 'aal1');
select throws_ok($$ select app.exigir_admin() $$, 'P0001', 'mfa_necessario', 'exigir_admin: aal1');
select tests.ator(null);

-- ===== a remoção vale na chamada seguinte =====
select tests.ator(:'u_ges');
select lives_ok($$ select app.exigir_permissao('penalidades', 'w') $$, 'Gestão altera penalidades');
select tests.ator(null);
update app.admin_permissoes set alterar = false where membro_id = :'m_ges' and area = 'penalidades';
select tests.ator(:'u_ges');
select throws_ok($$ select app.exigir_permissao('penalidades', 'w') $$, 'P0001', 'sem_permissao',
                 'tirar o W vale na chamada seguinte');
select lives_ok($$ select app.exigir_permissao('penalidades', 'r') $$, 'o R continua');
select tests.ator(null);
delete from app.admin_permissoes where membro_id = :'m_ges' and area = 'relatorios';
select is(tests.letras_de(:'u_ges', 'aal2', 'relatorios'), '', 'tirar a área vale na chamada seguinte');
update app.admin_equipe set ativo = false where id = :'m_ges';
select is(tests.letras_de(:'u_ges', 'aal2', 'geral'), 'membro_inativo', 'desativar vale na chamada seguinte');
update app.admin_equipe set ativo = true where id = :'m_ges';
select is(tests.letras_de(:'u_ges', 'aal2', 'geral'), 'RX', 'reativar devolve as permissões guardadas');

-- ===== membro banido ou excluído é negado =====
update perfis set banido = true where id = :'u_ges';
select is(tests.letras_de(:'u_ges', 'aal2', 'geral'), '', 'membro banido: sem_permissao em tudo');
select tests.ator(:'u_ges');
select throws_ok($$ select app.exigir_permissao('geral', 'r') $$, 'P0001', 'sem_permissao', 'membro banido: sem_permissao');
select is(admin_sessao(), null, 'membro banido: admin_sessao nulo');
select tests.ator(null);
update perfis set banido = false where id = :'u_ges';
update perfis set excluido = true where id = :'u_ana';
select is(tests.letras_de(:'u_ana', 'aal2', 'geral'), '', 'membro com conta excluída: sem_permissao');
update perfis set excluido = false where id = :'u_ana';

-- ===== membro_atual =====
select tests.ator(:'u_mod');
select is((app.membro_atual()).id, :'m_mod'::uuid, 'membro_atual: o membro da sessão');
select tests.ator(:'u_des');
select is((app.membro_atual()).id, null, 'membro_atual: desativado é nulo');
select tests.ator(:'u_cid');
select is((app.membro_atual()).id, null, 'membro_atual: cidadão é nulo');
select tests.ator(null);

-- ===== admin_sessao =====
select tests.como(:'u_cid');
select is(admin_sessao(), null, 'admin_sessao: cidadão recebe nulo');
select tests.como(:'u_des');
select is(admin_sessao(), null, 'admin_sessao: desativado recebe nulo');
select tests.como_aal1(:'u_mod');
select is(admin_sessao(), '{"precisa_mfa": true}'::jsonb, 'admin_sessao: aal1 só avisa a segunda etapa');
select tests.como(:'u_mod');
select is(admin_sessao()->'membro',
          jsonb_build_object('id', :'m_mod'::uuid, 'nome', 'Membro moderacao', 'email', 'p41_moderacao@teste.local',
                             'proprietario', false, 'perfil', 'moderacao'),
          'admin_sessao: o membro');
select is(admin_sessao()->'permissoes'->'lista', '{"r": true, "w": true, "x": false}'::jsonb,
          'admin_sessao: permissões por área com r, w e x');
select is((select count(*)::int from jsonb_object_keys(admin_sessao()->'permissoes')), 9, 'admin_sessao: as 9 áreas');
select is(admin_sessao()->'permissoes'->'estatisticas', '{"r": false, "w": false, "x": false}'::jsonb,
          'admin_sessao: área sem acesso vem toda falsa');
select is((admin_sessao()->>'agora')::timestamptz, '2026-12-22 15:30-03'::timestamptz, 'admin_sessao: agora do servidor');
select ok(jsonb_typeof(admin_sessao()->'versao_equipe') = 'number', 'admin_sessao: versao_equipe numérica');
select is(admin_sessao()->>'precisa_mfa', 'false', 'admin_sessao: precisa_mfa falso');
select tests.como(:'u_dono');
select is((admin_sessao()->'membro'->>'proprietario')::boolean, true, 'admin_sessao: o dono aparece como proprietário');
select is(admin_sessao()->'permissoes'->'configuracoes', '{"r": true, "w": true, "x": false}'::jsonb,
          'admin_sessao: o dono tem o que existe (sem X em configurações)');
select tests.como_admin_db();
-- a versão da equipe muda com qualquer mudança de membro
select tests.ator(:'u_mod');
select (admin_sessao()->>'versao_equipe')::int as v0 \gset
select tests.ator(null);
update app.admin_equipe set nome = 'Membro moderacao 2', versao = versao + 1 where id = :'m_mod';
select tests.ator(:'u_mod');
select ok((admin_sessao()->>'versao_equipe')::int > :v0, 'admin_sessao: versao_equipe sobe quando um membro muda');
select tests.ator(null);

-- ===== admin_resumo: por pertencimento à equipe (contrato do eu.js) =====
select tests.como_anon();
select is(admin_resumo(), null, 'admin_resumo: visitante nulo');
select tests.como(:'u_cid');
select is(admin_resumo(), null, 'admin_resumo: cidadão nulo');
select tests.como(:'u_des');
select is(admin_resumo(), null, 'admin_resumo: desativado nulo');
select tests.como_aal1(:'u_con');
select is(admin_resumo()->>'precisa_mfa', 'true', 'admin_resumo: aal1 pede a segunda etapa');
select tests.como(:'u_con');
select is(admin_resumo()->>'precisa_mfa', 'false', 'admin_resumo: qualquer membro ativo (Consulta) vê o resumo');
select ok(admin_resumo() ? 'observacao' and admin_resumo() ? 'em_analise', 'admin_resumo: as duas contagens');
select tests.como_admin_db();

-- ===== espelho de perfis.admin =====
select tests.criar_usuario('p41_legado') as u_leg \gset
update perfis set admin = true where id = :'u_leg';
select is((select (perfil, convite, ativo, proprietario, email::text)::text from app.admin_equipe where usuario_id = :'u_leg'),
          '(gestao,vinculado,t,f,p41_legado@teste.local)', 'espelho: admin = true cria o membro Gestão vinculado');
select is((select string_agg(area || ':' || case when ler then 'R' else '' end || case when alterar then 'W' else '' end
                             || case when exportar then 'X' else '' end, ' ' order by array_position(app.areas_admin(), area))
             from app.admin_permissoes p join app.admin_equipe e on e.id = p.membro_id where e.usuario_id = :'u_leg'),
          'geral:RX mapa:RX lista:RWX moderacao:RWX penalidades:RWX comunidade:RX estatisticas:RX relatorios:RX configuracoes:RW',
          'espelho: com as permissões de Gestão');
select is(tests.letras_de(:'u_leg', 'aal2', 'penalidades'), 'RWX', 'espelho: o admin antigo usa o painel na hora');
select is((select count(*)::int from app.admin_auditoria a join app.admin_equipe e on a.objeto_id = e.id::text
            where e.usuario_id = :'u_leg' and a.acao = 'equipe' and a.contexto->>'origem' = 'perfis.admin'), 1,
          'espelho: grava a auditoria da equipe');
update perfis set admin = false where id = :'u_leg';
select is((select ativo from app.admin_equipe where usuario_id = :'u_leg'), false, 'espelho: admin = false desativa');
select is((select count(*)::int from app.admin_permissoes p join app.admin_equipe e on e.id = p.membro_id
            where e.usuario_id = :'u_leg'), 9, 'espelho: desativar guarda as permissões');
update perfis set admin = true where id = :'u_leg';
select is((select ativo from app.admin_equipe where usuario_id = :'u_leg'), true, 'espelho: admin = true reativa');
select is((select count(*)::int from app.admin_equipe where usuario_id = :'u_leg'), 1, 'espelho: não duplica o membro');
update perfis set apelido = 'p41_legado_x' where id = :'u_leg';
select is((select count(*)::int from app.admin_equipe where usuario_id = :'u_leg'), 1,
          'espelho: só reage a mudanças de admin');
-- a conta é apagada e criada de novo com o mesmo e-mail (como scripts/teste/admin-mfa.mjs faz)
select id as m_leg from app.admin_equipe where usuario_id = :'u_leg' \gset
delete from perfis where id = :'u_leg';
delete from auth.users where id = :'u_leg';
select is((select usuario_id from app.admin_equipe where id = :'m_leg'), null, 'apagar a conta solta o vínculo');
select tests.criar_usuario('p41_legado') as u_leg2 \gset
update perfis set admin = true where id = :'u_leg2';
select is((select (id, ativo, convite)::text from app.admin_equipe where usuario_id = :'u_leg2'),
          format('(%s,t,vinculado)', :'m_leg'), 'espelho: conta nova com o mesmo e-mail volta ao mesmo membro');
-- convite pendente com o mesmo e-mail também é ligado pelo espelho
insert into app.admin_equipe (email, nome, perfil, convite) values ('p41_conv@teste.local', 'Convite', 'consulta', 'pendente');
select tests.criar_usuario('p41_conv') as u_conv \gset
update perfis set admin = true where id = :'u_conv';
select is((select (perfil, convite)::text from app.admin_equipe where usuario_id = :'u_conv'), '(consulta,vinculado)',
          'espelho: liga o convite pendente do mesmo e-mail sem trocar o perfil');
-- com a marca de sessão, o espelho não age (as funções da equipe usam a marca)
select tests.criar_usuario('p41_marca') as u_marca \gset
select set_config('app.sincronizando', '1', true);
update perfis set admin = true where id = :'u_marca';
select set_config('app.sincronizando', '', true);
select is((select count(*)::int from app.admin_equipe where usuario_id = :'u_marca'), 0,
          'espelho: app.sincronizando = 1 não cria membro');
-- o dono não é desativado pelo espelho
update perfis set admin = true where id = :'u_dono';
select throws_ok(format('update perfis set admin = false where id = %L', :'u_dono'), 'P0001', 'dono_protegido',
                 'espelho: admin = false no dono é recusado');

-- ===== config_leitura esconde admin_exige_mfa =====
select tests.como_anon();
select is((select count(*)::int from config where chave = 'admin_exige_mfa'), 0, 'visitante não lê admin_exige_mfa');
select is((select count(*)::int from config where chave = 'raio_presenca_m'), 1, 'visitante continua lendo raio_presenca_m');
select tests.como(:'u_cid');
select is((select count(*)::int from config where chave = 'admin_exige_mfa'), 0, 'conta logada não lê admin_exige_mfa');
select tests.como_admin_db();

-- ===== grants e definição =====
select ok(not exists (
            select 1 from (values ('app.membro_atual()'), ('app.membro_tem(text,text)'), ('app.exigir_permissao(text,text)'),
                                  ('app.exigir_proprietario()'), ('app.exigir_membro()'), ('app.sincronizar_admin_legado()'),
                                  ('app.permissoes_normalizar(jsonb)'), ('app.permissoes_mudar(jsonb,text,text,boolean)'),
                                  ('app.permissoes_validas(jsonb)'), ('app.permissoes_perfil(text)'),
                                  ('app.permissoes_gravar(uuid,jsonb)'), ('app.sincronizar_perfil_admin(uuid,boolean)')) f(sig)
              cross join (values ('public'), ('anon'), ('authenticated')) r(papel)
             where has_function_privilege(r.papel, f.sig, 'execute')),
          'funções internas sem execute para public, anon e authenticated');
select ok(has_function_privilege('authenticated', 'public.admin_sessao()', 'execute')
          and not has_function_privilege('anon', 'public.admin_sessao()', 'execute')
          and not has_function_privilege('public', 'public.admin_sessao()', 'execute'),
          'admin_sessao: só authenticated executa');
select ok((select prosecdef and 'search_path=public, app, extensions, pg_temp' = any(proconfig)
             from pg_proc where oid = 'public.admin_sessao()'::regprocedure),
          'admin_sessao: security definer com search_path fixo');
select ok(has_function_privilege('anon', 'public.admin_resumo()', 'execute'),
          'admin_resumo: o visitante continua chamando (recebe nulo)');
select has_trigger('public', 'perfis', 'sincronizar_admin_legado', 'gatilho do espelho em perfis');

select * from finish();
rollback;
