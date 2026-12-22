-- Painel administrativo (lote 02): permissões por área (R ler, W alterar, X exportar), o portão
-- app.exigir_permissao, a sessão do painel (admin_sessao), admin_resumo por pertencimento à equipe
-- e o espelho de perfis.admin. Apêndice D do levantamento; casos em scripts/admin-v1/fixtures/permissoes.json.
-- Reversão: supabase/reversao/20261222000200_admin_permissoes.sql.

-- ===== matriz =====
-- No servidor a matriz é um objeto {área: "RWX"} com as letras em ordem e só as áreas com acesso.
-- Os clientes também podem mandar {área: {r, w, x}}; app.permissoes_texto converte.

-- W existe só em lista, moderacao, penalidades e configuracoes; X em todas menos configuracoes.
create function app.letra_existe(p_area text, p_letra text) returns boolean
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select coalesce(p_area = any (app.areas_admin()), false)
     and case upper(p_letra)
           when 'R' then true
           when 'W' then p_area in ('lista', 'moderacao', 'penalidades', 'configuracoes')
           when 'X' then p_area <> 'configuracoes'
           else false
         end
$$;

-- Letras em ordem R, W, X, sem repetição.
create function app.letras_ordem(p text) returns text
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case when upper(coalesce(p, '')) like '%R%' then 'R' else '' end
      || case when upper(coalesce(p, '')) like '%W%' then 'W' else '' end
      || case when upper(coalesce(p, '')) like '%X%' then 'X' else '' end
$$;

-- Os perfis prontos (fixtures/permissoes.json → perfis). Nulo para perfil desconhecido.
create function app.permissoes_perfil(p_perfil text) returns jsonb
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case p_perfil
    when 'moderacao' then '{"geral":"R","mapa":"R","lista":"RW","moderacao":"RW","penalidades":"R","comunidade":"R"}'::jsonb
    when 'analise' then '{"geral":"RX","mapa":"RX","lista":"R","estatisticas":"RX","relatorios":"RX"}'::jsonb
    when 'consulta' then '{"geral":"R","mapa":"R","lista":"R","estatisticas":"R"}'::jsonb
    when 'gestao' then '{"geral":"RX","mapa":"RX","lista":"RWX","moderacao":"RWX","penalidades":"RWX","comunidade":"RX","estatisticas":"RX","relatorios":"RX","configuracoes":"RW"}'::jsonb
    when 'personalizado' then '{}'::jsonb
  end
$$;

-- Converte a matriz recebida para {área: "RWX"}: aceita texto ("rw") ou objeto ({r,w,x} booleanos),
-- tira as áreas vazias. Recusa (permissoes_invalidas) o que não é objeto, área desconhecida e letra
-- desconhecida. Não aplica as regras: isso é app.permissoes_normalizar.
create function app.permissoes_texto(p jsonb) returns jsonb
language plpgsql immutable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_res jsonb := '{}';
  v_area text;
  v_val jsonb;
  v_letras text;
begin
  if p is null or jsonb_typeof(p) = 'null' then
    return v_res;
  end if;
  if jsonb_typeof(p) <> 'object' then
    raise exception 'permissoes_invalidas';
  end if;
  for v_area, v_val in select key, value from jsonb_each(p) loop
    if v_area <> all (app.areas_admin()) then
      raise exception 'permissoes_invalidas';
    end if;
    case jsonb_typeof(v_val)
      when 'null' then
        v_letras := '';
      when 'string' then
        v_letras := upper(v_val #>> '{}');
        if v_letras !~ '^[RWX]*$' then
          raise exception 'permissoes_invalidas';
        end if;
      when 'object' then
        if exists (select 1 from jsonb_object_keys(v_val) k where k not in ('r', 'w', 'x')) then
          raise exception 'permissoes_invalidas';
        end if;
        v_letras := case when v_val->'r' = 'true'::jsonb then 'R' else '' end
                 || case when v_val->'w' = 'true'::jsonb then 'W' else '' end
                 || case when v_val->'x' = 'true'::jsonb then 'X' else '' end;
      else
        raise exception 'permissoes_invalidas';
    end case;
    v_letras := app.letras_ordem(v_letras);
    if v_letras <> '' then
      v_res := v_res || jsonb_build_object(v_area, v_letras);
    end if;
  end loop;
  return v_res;
end;
$$;

-- Matriz já no formato do servidor e coerente, sem normalizar nada (igual a `valida` em
-- scripts/admin-v1/permissoes.test.js): áreas conhecidas, letras em ordem, W/X com R, W e X só onde existem.
create function app.permissoes_validas(p jsonb) returns boolean
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_typeof(p) = 'object'
     and coalesce((select bool_and(
                     jsonb_typeof(e.value) = 'string'
                     and e.key = any (app.areas_admin())
                     and e.value #>> '{}' ~ '^R?W?X?$' and e.value #>> '{}' <> ''
                     and (e.value #>> '{}' !~ '[WX]' or e.value #>> '{}' ~ 'R')
                     and (e.value #>> '{}' !~ 'W' or app.letra_existe(e.key, 'W'))
                     and (e.value #>> '{}' !~ 'X' or app.letra_existe(e.key, 'X')))
                   from jsonb_each(p) e), true)
$$;

-- Normaliza uma matriz inteira (como chega de admin_equipe_salvar), com as regras do Apêndice D lidas
-- sobre a matriz final:
--   1. W ou X implica R (ganha o R);
--   2. área sem letra sai;
--   5. sem lista, sem moderacao;
--   6. sem moderacao, penalidades perde o W.
-- As regras 3 e 4 ficam valendo por consequência: depois de 5 e 6, moderacao só existe com lista e
-- penalidades W só existe com moderacao. Nada é concedido além do pedido, fora o R do 1. A regra 7
-- (vira Personalizado) é de admin_equipe_salvar. W ou X onde não existem: permissoes_invalidas.
-- O resultado das regras de mudança (app.permissoes_mudar, os casos da fixture) não muda aqui.
create function app.permissoes_normalizar(p jsonb) returns jsonb
language plpgsql immutable
set search_path = public, app, extensions, pg_temp
as $$
declare
  m jsonb := app.permissoes_texto(p);
begin
  -- regra 1
  select coalesce(jsonb_object_agg(e.key, app.letras_ordem('R' || e.value)), '{}') into m
    from jsonb_each_text(m) e;
  if exists (select 1 from jsonb_each_text(m) e
              where (e.value ~ 'W' and not app.letra_existe(e.key, 'W'))
                 or (e.value ~ 'X' and not app.letra_existe(e.key, 'X'))) then
    raise exception 'permissoes_invalidas';
  end if;
  -- regra 5
  if not m ? 'lista' then
    m := m - 'moderacao';
  end if;
  -- regra 6
  if not m ? 'moderacao' and m ? 'penalidades' then
    m := jsonb_set(m, '{penalidades}', to_jsonb(replace(m->>'penalidades', 'W', '')));
  end if;
  return m;
end;
$$;

-- Uma mudança na matriz, como no editor do protótipo (referencia/painel/administradores.js:116-136):
-- marcar uma letra traz o R; tirar o R limpa a área; tirar W ou X tira só a letra; depois as regras
-- 3 a 6; a mudança manual vira Personalizado (7). Devolve {perfil, matriz}. Os casos da fixture
-- (fixtures/permissoes.json → casos) são provados no pgTAP 41.
create function app.permissoes_mudar(p_matriz jsonb, p_area text, p_letra text, p_marcado boolean) returns jsonb
language plpgsql immutable
set search_path = public, app, extensions, pg_temp
as $$
declare
  m jsonb := app.permissoes_texto(p_matriz);
  v_letra text := upper(p_letra);
  l text;
begin
  if not app.letra_existe(p_area, v_letra) or p_marcado is null then
    raise exception 'permissoes_invalidas';
  end if;
  l := coalesce(m->>p_area, '');
  if p_marcado then
    l := l || 'R' || v_letra;
  elsif v_letra = 'R' then
    l := '';
  else
    l := replace(l, v_letra, '');
  end if;
  l := app.letras_ordem(l);
  m := case when l = '' then m - p_area else m || jsonb_build_object(p_area, l) end;
  if p_area = 'penalidades' and l ~ 'W' then
    if not m ? 'moderacao' then m := m || '{"moderacao":"R"}'; end if;
    if not m ? 'lista' then m := m || '{"lista":"R"}'; end if;
  end if;
  if p_area = 'moderacao' and m ? 'moderacao' and not m ? 'lista' then
    m := m || '{"lista":"R"}';
  end if;
  if p_area = 'lista' and not m ? 'lista' then
    m := m - 'moderacao';
  end if;
  if not m ? 'moderacao' and m ? 'penalidades' then
    m := m || jsonb_build_object('penalidades', replace(m->>'penalidades', 'W', ''));
  end if;
  select coalesce(jsonb_object_agg(e.key, e.value), '{}') into m from jsonb_each_text(m) e where e.value <> '';
  return jsonb_build_object('perfil', 'personalizado', 'matriz', m);
end;
$$;

-- Matriz guardada de um membro, no formato do servidor.
create function app.permissoes_matriz(p_membro uuid) returns jsonb
language sql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
  select coalesce(jsonb_object_agg(p.area, app.letras_ordem(case when p.ler then 'R' else '' end
                                                            || case when p.alterar then 'W' else '' end
                                                            || case when p.exportar then 'X' else '' end)), '{}')
    from app.admin_permissoes p
   where p.membro_id = p_membro and p.ler
$$;

-- Troca as permissões guardadas de um membro pela matriz (já normalizada).
create function app.permissoes_gravar(p_membro uuid, p_matriz jsonb) returns void
language sql security definer
set search_path = public, app, extensions, pg_temp
as $$
  delete from app.admin_permissoes where membro_id = p_membro;
  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select p_membro, e.key, true, e.value ~ 'W', e.value ~ 'X'
    from jsonb_each_text(p_matriz) e
   where e.value ~ 'R';
$$;

-- ===== pertencimento e portão =====
-- Pode um membro (pelo id e pela marca de dono) usar a letra na área? O dono tem tudo o que existe.
create function app.membro_pode(p_membro uuid, p_proprietario boolean, p_area text, p_acao text) returns boolean
language sql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
  select case
    when p_membro is null or not app.letra_existe(p_area, p_acao) then false
    when p_proprietario then true
    else exists (select 1 from app.admin_permissoes p
                  where p.membro_id = p_membro and p.area = p_area
                    and case upper(p_acao) when 'R' then p.ler when 'W' then p.alterar else p.exportar end)
  end
$$;

-- As 9 áreas com {r, w, x} do membro.
create function app.permissoes_membro_json(p_membro uuid, p_proprietario boolean) returns jsonb
language sql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_object_agg(a, jsonb_build_object('r', app.membro_pode(p_membro, p_proprietario, a, 'r'),
                                                'w', app.membro_pode(p_membro, p_proprietario, a, 'w'),
                                                'x', app.membro_pode(p_membro, p_proprietario, a, 'x')))
    from unnest(app.areas_admin()) a
$$;

-- Muda a cada mudança de qualquer membro (cada insert ou update soma 1 à versão de alguém).
create function app.versao_equipe() returns int
language sql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
  select coalesce(sum(versao), 0)::int from app.admin_equipe
$$;

-- Membro ativo e vinculado à sessão, com perfil sem banimento nem exclusão; nulo se não houver.
create function app.membro_atual() returns app.admin_equipe
language sql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
  select e.*
    from app.admin_equipe e
    join public.perfis pf on pf.id = e.usuario_id
   where auth.uid() is not null and e.usuario_id = auth.uid()
     and e.ativo and e.convite = 'vinculado'
     and not pf.banido and not pf.excluido
$$;

-- Letras da sessão, sem exceção e sem olhar a segunda etapa (quem barra a sessão é exigir_permissao).
create function app.membro_tem(p_area text, p_acao text) returns boolean
language sql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
  select coalesce((select app.membro_pode(m.id, m.proprietario, p_area, p_acao)
                     from app.membro_atual() m where m.id is not null), false)
$$;

-- Passos comuns do portão, nesta ordem: nao_autenticado; sem_permissao (não é membro, ou o perfil
-- está banido ou excluído); membro_inativo; mfa_necessario (com admin_exige_mfa <> 0 e sessão aal1).
create function app.exigir_membro() returns app.admin_equipe
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_m app.admin_equipe;
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  select e.* into v_m
    from app.admin_equipe e
    join public.perfis pf on pf.id = e.usuario_id
   where e.usuario_id = v_uid and not pf.banido and not pf.excluido;
  if not found then
    raise exception 'sem_permissao';
  end if;
  if not v_m.ativo then
    raise exception 'membro_inativo';
  end if;
  if app.cfg('admin_exige_mfa') <> 0 and not app.sessao_aal2() then
    raise exception 'mfa_necessario';
  end if;
  return v_m;
end;
$$;

-- Portão das RPCs do painel: os passos de app.exigir_membro e, por último, sem_permissao quando falta
-- a letra na área. p_acao em r, w, x (W e X implicam R na matriz guardada). Devolve auth.uid().
create function app.exigir_permissao(p_area text, p_acao text) returns uuid
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_m app.admin_equipe;
begin
  if p_area is null or p_acao is null or p_area <> all (app.areas_admin()) or lower(p_acao) not in ('r', 'w', 'x') then
    raise exception 'parametros_invalidos';
  end if;
  v_m := app.exigir_membro();
  if not app.membro_pode(v_m.id, v_m.proprietario, p_area, p_acao) then
    raise exception 'sem_permissao';
  end if;
  return v_m.usuario_id;
end;
$$;

-- Equipe e auditoria: só o proprietário. Mesmos passos; por último, sem_permissao se não é dono.
create function app.exigir_proprietario() returns uuid
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_m app.admin_equipe := app.exigir_membro();
begin
  if not v_m.proprietario then
    raise exception 'sem_permissao';
  end if;
  return v_m.usuario_id;
end;
$$;

-- Funções antigas até a migração 230: qualquer membro ativo, com a segunda etapa.
create or replace function app.exigir_admin() returns uuid
language plpgsql stable
set search_path = public, pg_temp
as $$
begin
  return (app.exigir_membro()).usuario_id;
end;
$$;

-- ===== espelho de perfis.admin =====
-- perfis.admin continua sendo o jeito antigo de dar o acesso (scripts/teste/criar.mjs, admin-mfa.mjs e
-- os pgTAP 07–22) e é lido por public.foto_legivel. admin = true cria (ou reativa, ou liga pelo e-mail)
-- o membro Gestão da conta; admin = false desativa. As funções da equipe mudam perfis.admin com a
-- marca de sessão app.sincronizando = 1, e aí o espelho não age (sem laço).
create function app.sincronizar_admin_legado() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_m app.admin_equipe;
  v_email text;
  v_id uuid;
  v_rotulo text;
begin
  if coalesce(current_setting('app.sincronizando', true), '') = '1' then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.admin is not distinct from old.admin then
    return null;
  end if;
  if tg_op = 'INSERT' and not new.admin then
    return null;
  end if;

  select * into v_m from app.admin_equipe where usuario_id = new.id for update;
  if new.admin then
    if found then
      if v_m.ativo then
        return null;
      end if;
      update app.admin_equipe
         set ativo = true, versao = versao + 1, atualizado_em = app.agora(), atualizado_por = auth.uid()
       where id = v_m.id;
      v_id := v_m.id;
      v_rotulo := 'Acesso reativado';
    else
      select u.email into v_email from auth.users u where u.id = new.id;
      if v_email is null or char_length(v_email) > 150 then
        return null;
      end if;
      select * into v_m from app.admin_equipe where email = v_email::extensions.citext for update;
      if found then
        if v_m.usuario_id is not null then
          return null;
        end if;
        update app.admin_equipe
           set usuario_id = new.id, convite = 'vinculado', ativo = true, versao = versao + 1,
               atualizado_em = app.agora(), atualizado_por = auth.uid()
         where id = v_m.id;
        v_id := v_m.id;
        v_rotulo := 'Acesso vinculado';
      else
        insert into app.admin_equipe (usuario_id, email, nome, perfil, convite, criado_por, atualizado_por)
        values (new.id, v_email,
                left(coalesce(nullif(btrim(new.apelido::text), ''), nullif(split_part(v_email, '@', 1), ''), v_email), 70),
                'gestao', 'vinculado', auth.uid(), auth.uid())
        returning id into v_id;
        perform app.permissoes_gravar(v_id, app.permissoes_perfil('gestao'));
        v_rotulo := 'Cadastro criado';
      end if;
    end if;
  else
    if not found or not v_m.ativo then
      return null;
    end if;
    -- o dono é recusado pelo gatilho app.garantir_proprietario (migração 210)
    update app.admin_equipe
       set ativo = false, versao = versao + 1, atualizado_em = app.agora(), atualizado_por = auth.uid()
     where id = v_m.id;
    v_id := v_m.id;
    v_rotulo := 'Acesso desativado';
  end if;

  perform app.auditar(gen_random_uuid(), 'equipe', null, 'membro', v_id::text, null, null,
                      jsonb_build_object('ativo', new.admin), null,
                      jsonb_build_object('origem', 'perfis.admin', 'rotulo', v_rotulo,
                                         'alvo', (select e.nome from app.admin_equipe e where e.id = v_id)));
  return null;
end;
$$;

create trigger sincronizar_admin_legado after insert or update of admin on public.perfis
  for each row execute function app.sincronizar_admin_legado();

-- Muda perfis.admin sem acionar o espelho (usada pelas funções da equipe).
create function app.sincronizar_perfil_admin(p_usuario uuid, p_admin boolean) returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_antes text := coalesce(current_setting('app.sincronizando', true), '');
begin
  if p_usuario is null then
    return;
  end if;
  perform set_config('app.sincronizando', '1', true);
  update public.perfis set admin = p_admin where id = p_usuario and admin is distinct from p_admin;
  perform set_config('app.sincronizando', v_antes, true);
end;
$$;

-- ===== sessão do painel =====
-- Não lança erro. Não membro (ou desativado, banido, excluído): nulo. Sessão aal1 com a segunda etapa
-- exigida: {precisa_mfa: true}. Senão: o membro, as permissões das 9 áreas, a versão da equipe e a hora.
create function public.admin_sessao() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_m app.admin_equipe := app.membro_atual();
begin
  if v_m.id is null then
    return null;
  end if;
  if app.cfg('admin_exige_mfa') <> 0 and not app.sessao_aal2() then
    return jsonb_build_object('precisa_mfa', true);
  end if;
  return jsonb_build_object(
    'precisa_mfa', false,
    'membro', jsonb_build_object('id', v_m.id, 'nome', v_m.nome, 'email', v_m.email::text,
                                 'proprietario', v_m.proprietario, 'perfil', v_m.perfil),
    'permissoes', app.permissoes_membro_json(v_m.id, v_m.proprietario),
    'versao_equipe', app.versao_equipe(),
    'agora', app.agora());
end;
$$;

-- Resumo do app cidadão (eu.js): o mesmo contrato, agora por pertencimento à equipe.
create or replace function public.admin_resumo() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  if (app.membro_atual()).id is null then
    return null;
  end if;
  if app.cfg('admin_exige_mfa') <> 0 and not app.sessao_aal2() then
    return jsonb_build_object('precisa_mfa', true, 'observacao', 0, 'em_analise', 0);
  end if;
  return jsonb_build_object(
    'precisa_mfa', false,
    'observacao', (select count(*)::int from public.perfis where em_observacao),
    'em_analise', (select count(*)::int from public.problemas
                    where em_analise and status in ('pendente', 'aberto')));
end;
$$;

-- ===== chave interna fora da leitura pública (R16) =====
-- web/src não lê admin_exige_mfa (conferido no levantamento e de novo neste lote).
alter policy config_leitura on public.config
  using (chave not like 'obs\_%'
         and chave not in ('sorteio_chance_pct', 'sorteio_max_dia', 'sorteio_validade_min',
                           'nao_para_descartar', 'nao_para_analise', 'dias_ampliar_sorteio',
                           'dias_limpar_sorteios', 'sorteio_chance_max_pct', 'admin_exige_mfa'));

-- ===== grants =====
revoke all on function app.letra_existe(text, text), app.letras_ordem(text), app.permissoes_perfil(text),
  app.permissoes_texto(jsonb), app.permissoes_validas(jsonb), app.permissoes_normalizar(jsonb),
  app.permissoes_mudar(jsonb, text, text, boolean), app.permissoes_matriz(uuid), app.permissoes_gravar(uuid, jsonb),
  app.membro_pode(uuid, boolean, text, text), app.permissoes_membro_json(uuid, boolean), app.versao_equipe(),
  app.membro_atual(), app.membro_tem(text, text), app.exigir_membro(), app.exigir_permissao(text, text),
  app.exigir_proprietario(), app.sincronizar_admin_legado(), app.sincronizar_perfil_admin(uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.admin_sessao() from public, anon;
grant execute on function public.admin_sessao() to authenticated;
