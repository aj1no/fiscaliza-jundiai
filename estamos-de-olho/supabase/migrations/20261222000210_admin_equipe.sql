-- Painel administrativo (lote 02): a equipe (tela J). O proprietário é definido por um comando de
-- implantação (D10) e fica protegido; o dono cadastra, edita, desativa e reativa membros; o vínculo
-- acontece no primeiro login com o mesmo e-mail confirmado (D19), sem envio de e-mail.
-- Reversão: supabase/reversao/20261222000210_admin_equipe.sql.

-- ===== dono protegido =====
-- Nenhum update ou delete deixa zero proprietários ativos; o proprietário não é desativado nem tem o
-- perfil trocado. Erro: dono_protegido. Manutenção da pilha descartável (scripts/admin-v1/contas.mjs,
-- que apaga e recria as contas de teste) pode apagar o dono com app.manutencao_equipe = 1, só numa
-- conexão direta como postgres (nunca pela API, que entra como authenticator).
create function app.garantir_proprietario() returns trigger
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
begin
  if not (old.proprietario and old.ativo) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    if coalesce(current_setting('app.manutencao_equipe', true), '') = '1'
       and session_user in ('postgres', 'supabase_admin') then
      return old;
    end if;
    if not exists (select 1 from app.admin_equipe e where e.id <> old.id and e.usuario_id is not null and e.proprietario and e.ativo) then
      raise exception 'dono_protegido';
    end if;
    return old;
  end if;
  if not new.ativo or new.perfil is distinct from old.perfil then
    raise exception 'dono_protegido';
  end if;
  if not new.proprietario
     and not exists (select 1 from app.admin_equipe e where e.id <> old.id and e.usuario_id is not null and e.proprietario and e.ativo) then
    raise exception 'dono_protegido';
  end if;
  return new;
end;
$$;

create trigger garantir_proprietario before update or delete on app.admin_equipe
  for each row execute function app.garantir_proprietario();

-- ===== o membro em JSON (lista e respostas) =====
create function app.membro_json(p_membro uuid) returns jsonb
language sql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object('id', e.id, 'nome', e.nome, 'email', e.email::text, 'perfil', e.perfil,
                            'proprietario', e.proprietario, 'ativo', e.ativo, 'convite', e.convite,
                            'permissoes', app.permissoes_membro_json(e.id, e.proprietario),
                            'versao', e.versao, 'criado_em', e.criado_em)
    from app.admin_equipe e
   where e.id = p_membro
$$;

-- ===== comando de implantação (D10) =====
-- Torna proprietária a conta com este e-mail (precisa existir em auth.users). Se ela ainda não é
-- membro, cria o membro Gestão vinculado; se é, liga a conta, reativa e põe o perfil Gestão.
-- Repetir não muda nada. Só postgres executa. Descrito em docs/admin-v1/implantacao.md.
create function app.definir_proprietario(p_email extensions.citext) returns uuid
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_m app.admin_equipe;
  v_id uuid;
begin
  if p_email is null or btrim(p_email::text) = '' then
    raise exception 'parametros_invalidos';
  end if;
  select u.id into v_uid from auth.users u where lower(u.email) = lower(btrim(p_email::text));
  if v_uid is null then
    raise exception 'nao_encontrado';
  end if;
  select * into v_m from app.admin_equipe e
   where e.usuario_id = v_uid or e.email = btrim(p_email::text)::extensions.citext
   order by (e.usuario_id = v_uid) desc nulls last
   limit 1
   for update;
  if found and v_m.proprietario and v_m.ativo and v_m.usuario_id = v_uid then
    return v_m.id;
  end if;
  if found then
    update app.admin_equipe
       set usuario_id = v_uid, convite = 'vinculado', ativo = true, perfil = 'gestao', proprietario = true,
           versao = versao + 1, atualizado_em = app.agora(), atualizado_por = auth.uid()
     where id = v_m.id;
    v_id := v_m.id;
  else
    insert into app.admin_equipe (usuario_id, email, nome, perfil, proprietario, convite, criado_por, atualizado_por)
    select v_uid, u.email,
           left(coalesce(nullif(btrim(pf.apelido::text), ''), nullif(split_part(u.email, '@', 1), ''), u.email), 70),
           'gestao', true, 'vinculado', auth.uid(), auth.uid()
      from auth.users u left join public.perfis pf on pf.id = u.id
     where u.id = v_uid
    returning id into v_id;
  end if;
  perform app.permissoes_gravar(v_id, app.permissoes_perfil('gestao'));
  perform app.sincronizar_perfil_admin(v_uid, true);
  perform app.auditar(gen_random_uuid(), 'equipe', null, 'membro', v_id::text, null, null,
                      jsonb_build_object('proprietario', true), null,
                      jsonb_build_object('origem', 'implantacao', 'rotulo', 'Proprietário definido',
                                         'alvo', (select e.nome from app.admin_equipe e where e.id = v_id)));
  return v_id;
end;
$$;

-- ===== listar (só o dono) =====
create function public.admin_equipe_listar() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_proprietario();
  return jsonb_build_object(
    'membros', coalesce((select jsonb_agg(app.membro_json(e.id) order by e.proprietario desc, lower(e.nome), e.criado_em, e.id)
                           from app.admin_equipe e), '[]'::jsonb),
    'versao', app.versao_equipe());
end;
$$;

-- ===== salvar (só o dono) =====
-- p_membro nulo cria o membro com convite pendente (sem efeito até o vínculo). Valida o nome (1–70),
-- o e-mail (formato, até 150, minúsculo, email_em_uso), o perfil e ao menos uma área (sem_area) depois
-- de app.permissoes_normalizar. Matriz nula com perfil pronto usa a do perfil; matriz diferente da do
-- perfil vira Personalizado (regra 7). Editar pede a versão do membro (versao_conflito); o dono não
-- muda de perfil nem de permissões (dono_protegido); o e-mail de quem já vinculou não muda
-- (email_vinculado). p_operacao repetida devolve o mesmo resultado sem gravar de novo.
create function public.admin_equipe_salvar(p_membro uuid, p_nome text, p_email text, p_perfil text,
                                           p_permissoes jsonb, p_versao int, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_prev jsonb;
  v_nome text;
  v_email text;
  v_perfil text;
  v_matriz jsonb;
  v_m app.admin_equipe;
  v_id uuid;
  v_antes jsonb;
  v_depois jsonb;
  v_mudancas text[] := '{}';
begin
  v_uid := app.exigir_proprietario();
  v_prev := app.operacao_anterior(p_operacao, 'equipe_salvar');
  if v_prev is not null then
    return v_prev;
  end if;

  v_nome := btrim(coalesce(p_nome, ''));
  if char_length(v_nome) not between 1 and 70 then
    raise exception 'nome_invalido';
  end if;
  v_email := lower(btrim(coalesce(p_email, '')));
  if char_length(v_email) > 150 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'email_invalido';
  end if;
  if p_perfil is null or p_perfil not in ('moderacao', 'analise', 'consulta', 'gestao', 'personalizado') then
    raise exception 'perfil_invalido';
  end if;
  v_matriz := app.permissoes_normalizar(coalesce(p_permissoes, app.permissoes_perfil(p_perfil)));
  if v_matriz = '{}'::jsonb then
    raise exception 'sem_area';
  end if;
  v_perfil := case when p_perfil <> 'personalizado' and v_matriz <> app.permissoes_perfil(p_perfil)
                   then 'personalizado' else p_perfil end;

  if p_membro is null then
    if exists (select 1 from app.admin_equipe e where e.email = v_email::extensions.citext) then
      raise exception 'email_em_uso';
    end if;
    insert into app.admin_equipe (email, nome, perfil, convite, criado_por, atualizado_por)
    values (v_email, v_nome, v_perfil, 'pendente', v_uid, v_uid)
    returning id into v_id;
    perform app.permissoes_gravar(v_id, v_matriz);
    v_depois := jsonb_build_object('nome', v_nome, 'email', v_email, 'perfil', v_perfil, 'permissoes', v_matriz);
    perform app.auditar(p_operacao, 'equipe', null, 'membro', v_id::text, null, null, v_depois, null,
                        jsonb_build_object('origem', 'painel', 'rotulo', 'Cadastro criado', 'alvo', v_nome,
                                           'mudancas', to_jsonb(array['nome', 'email', 'perfil', 'permissoes'])));
  else
    select * into v_m from app.admin_equipe e where e.id = p_membro for update;
    if not found then
      raise exception 'nao_encontrado';
    end if;
    if p_versao is distinct from v_m.versao then
      raise exception 'versao_conflito';
    end if;
    v_id := v_m.id;
    v_antes := jsonb_build_object('nome', v_m.nome, 'email', v_m.email::text, 'perfil', v_m.perfil,
                                  'permissoes', app.permissoes_matriz(v_m.id));
    if v_m.proprietario and (v_perfil <> v_m.perfil or v_matriz <> v_antes->'permissoes') then
      raise exception 'dono_protegido';
    end if;
    if v_email::extensions.citext <> v_m.email then
      if v_m.convite = 'vinculado' then
        raise exception 'email_vinculado';
      end if;
      if exists (select 1 from app.admin_equipe e where e.email = v_email::extensions.citext and e.id <> v_m.id) then
        raise exception 'email_em_uso';
      end if;
      v_mudancas := v_mudancas || 'email'::text;
    end if;
    if v_nome <> v_m.nome then
      v_mudancas := array_prepend('nome', v_mudancas);
    end if;
    if v_perfil <> v_m.perfil then
      v_mudancas := v_mudancas || 'perfil'::text;
    end if;
    if v_matriz <> v_antes->'permissoes' then
      v_mudancas := v_mudancas || 'permissoes'::text;
    end if;
    if cardinality(v_mudancas) > 0 then
      update app.admin_equipe
         set nome = v_nome, email = v_email, perfil = v_perfil, versao = versao + 1,
             atualizado_em = app.agora(), atualizado_por = v_uid
       where id = v_m.id;
      if 'permissoes' = any (v_mudancas) then
        perform app.permissoes_gravar(v_m.id, v_matriz);
      end if;
      v_depois := jsonb_build_object('nome', v_nome, 'email', v_email, 'perfil', v_perfil, 'permissoes', v_matriz);
      perform app.auditar(p_operacao, 'equipe', null, 'membro', v_m.id::text, null,
                          (select coalesce(jsonb_object_agg(k, v_antes->k), '{}') from unnest(v_mudancas) k),
                          (select coalesce(jsonb_object_agg(k, v_depois->k), '{}') from unnest(v_mudancas) k), null,
                          jsonb_build_object('origem', 'painel', 'rotulo', 'Cadastro atualizado', 'alvo', v_nome,
                                             'mudancas', to_jsonb(v_mudancas)));
    end if;
  end if;

  return app.operacao_concluir(p_operacao, 'equipe_salvar',
                               jsonb_build_object('membro', app.membro_json(v_id), 'versao', app.versao_equipe()));
end;
$$;

-- ===== desativar e reativar (só o dono), preservando as permissões =====
create function public.admin_equipe_ativar(p_membro uuid, p_ativo boolean, p_versao int, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_prev jsonb;
  v_m app.admin_equipe;
begin
  v_uid := app.exigir_proprietario();
  v_prev := app.operacao_anterior(p_operacao, 'equipe_ativar');
  if v_prev is not null then
    return v_prev;
  end if;
  if p_ativo is null then
    raise exception 'parametros_invalidos';
  end if;
  select * into v_m from app.admin_equipe e where e.id = p_membro for update;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  if p_versao is distinct from v_m.versao then
    raise exception 'versao_conflito';
  end if;
  if v_m.proprietario and not p_ativo then
    raise exception 'dono_protegido';
  end if;
  if v_m.ativo <> p_ativo then
    update app.admin_equipe
       set ativo = p_ativo, versao = versao + 1, atualizado_em = app.agora(), atualizado_por = v_uid
     where id = v_m.id;
    if v_m.convite = 'vinculado' then
      perform app.sincronizar_perfil_admin(v_m.usuario_id, p_ativo);
    end if;
    perform app.auditar(p_operacao, 'equipe', null, 'membro', v_m.id::text, null,
                        jsonb_build_object('ativo', v_m.ativo), jsonb_build_object('ativo', p_ativo), null,
                        jsonb_build_object('origem', 'painel',
                                           'rotulo', case when p_ativo then 'Acesso reativado' else 'Acesso desativado' end,
                                           'alvo', v_m.nome));
  end if;
  return app.operacao_concluir(p_operacao, 'equipe_ativar',
                               jsonb_build_object('membro', app.membro_json(v_m.id), 'versao', app.versao_equipe()));
end;
$$;

-- ===== vínculo no primeiro login (D19) =====
-- Qualquer conta logada. Com e-mail confirmado e um convite pendente com o mesmo e-mail, liga a conta
-- ao membro e marca vinculado. Não envia e-mail. Devolve {vinculado: true|false}; não lança erro por
-- falta de convite.
create function public.admin_equipe_vincular() returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_m app.admin_equipe;
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  if exists (select 1 from app.admin_equipe e where e.usuario_id = v_uid) then
    return jsonb_build_object('vinculado', true);
  end if;
  select u.email into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null then
    return jsonb_build_object('vinculado', false);
  end if;
  select * into v_m from app.admin_equipe e
   where e.email = v_email::extensions.citext and e.usuario_id is null and e.convite = 'pendente'
   for update;
  if not found then
    return jsonb_build_object('vinculado', false);
  end if;
  update app.admin_equipe
     set usuario_id = v_uid, convite = 'vinculado', versao = versao + 1, atualizado_em = app.agora(), atualizado_por = v_uid
   where id = v_m.id;
  perform app.sincronizar_perfil_admin(v_uid, v_m.ativo);
  perform app.auditar(gen_random_uuid(), 'equipe', null, 'membro', v_m.id::text, null,
                      jsonb_build_object('convite', 'pendente'), jsonb_build_object('convite', 'vinculado'), null,
                      jsonb_build_object('origem', 'primeiro_login', 'rotulo', 'Acesso vinculado', 'alvo', v_m.nome));
  return jsonb_build_object('vinculado', true);
end;
$$;

-- ===== excluir a própria conta: o único dono não exclui (D10) =====
-- Corpo efetivo de 20261210000800_contas.sql com a checagem dono_unico antes de tudo.
create or replace function public.excluir_minha_conta()
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  -- D10: "Transfira a função de proprietário antes de excluir a conta." Só conta dono com conta
  -- ligada: a linha de quem já excluiu a conta fica sem usuario_id e não é mais dono de ninguém.
  if exists (select 1 from app.admin_equipe e where e.usuario_id = v_uid and e.proprietario and e.ativo)
     and not exists (select 1 from app.admin_equipe e
                      where e.usuario_id is not null and e.usuario_id <> v_uid
                        and e.proprietario and e.ativo) then
    raise exception 'dono_unico';
  end if;
  -- Dono que não é o único: deixa de ser dono na mesma transação, para a linha órfã (usuario_id
  -- vira null ao apagar auth.users) não contar como "outro dono ativo".
  update app.admin_equipe set proprietario = false where usuario_id = v_uid and proprietario;
  update public.perfis set excluido = true, apelido = null where id = v_uid;
  if not found then
    raise exception 'nao_autenticado';
  end if;
  delete from auth.users where id = v_uid;
end;
$function$;

-- ===== grants =====
revoke all on function app.garantir_proprietario(), app.membro_json(uuid) from public, anon, authenticated;
revoke all on function app.definir_proprietario(extensions.citext) from public, anon, authenticated, service_role;
revoke all on function public.admin_equipe_listar(),
  public.admin_equipe_salvar(uuid, text, text, text, jsonb, int, uuid),
  public.admin_equipe_ativar(uuid, boolean, int, uuid),
  public.admin_equipe_vincular()
  from public, anon;
grant execute on function public.admin_equipe_listar(),
  public.admin_equipe_salvar(uuid, text, text, text, jsonb, int, uuid),
  public.admin_equipe_ativar(uuid, boolean, int, uuid),
  public.admin_equipe_vincular()
  to authenticated;
