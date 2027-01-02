-- Painel administrativo (lote 01): modelo da equipe, permissões por área, auditoria só de acréscimo
-- e operações idempotentes. Nenhuma RPC para o cliente aqui: as tabelas ficam em app, com RLS ligada
-- e sem grant. As RPCs admin_* dos próximos lotes gravam por app.auditar e app.operacao_*.
-- Reversão: supabase/reversao/20261222000100_admin_modelo.sql.

-- ===== áreas do painel =====
create function app.areas_admin() returns text[]
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select '{geral,mapa,lista,moderacao,penalidades,comunidade,estatisticas,relatorios,configuracoes}'::text[]
$$;

-- ===== equipe =====
-- usuario_id fica nulo enquanto o convite está pendente (D19: o vínculo acontece no primeiro login
-- com o mesmo e-mail). criado_por e atualizado_por são ids de auth.users sem chave estrangeira,
-- para que a história sobreviva à exclusão da conta.
create table app.admin_equipe (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid unique null references auth.users on delete set null,
  email extensions.citext unique not null check (char_length(email) <= 150),
  nome text not null check (char_length(btrim(nome)) between 1 and 70),
  perfil text not null check (perfil in ('moderacao','analise','consulta','gestao','personalizado')),
  proprietario boolean not null default false,
  ativo boolean not null default true,
  convite text not null check (convite in ('pendente','vinculado')),
  versao int not null default 1,
  criado_em timestamptz not null default app.agora(),
  criado_por uuid null,
  atualizado_em timestamptz not null default app.agora(),
  atualizado_por uuid null
);

-- ===== permissões: R (ler), W (alterar), X (exportar) por área =====
create table app.admin_permissoes (
  membro_id uuid not null references app.admin_equipe on delete cascade,
  area text not null check (area = any (app.areas_admin())),
  ler boolean not null default false,
  alterar boolean not null default false,
  exportar boolean not null default false,
  primary key (membro_id, area),
  check (not alterar or ler),
  check (not exportar or ler),
  check (not alterar or area in ('lista','moderacao','penalidades','configuracoes')),
  check (not exportar or area <> 'configuracoes')
);

-- ===== auditoria só de acréscimo =====
-- ator nulo = sistema (migração, tarefas agendadas). ator_nome é o nome do membro naquela hora.
create table app.admin_auditoria (
  id bigint generated always as identity primary key,
  operacao_id uuid,
  ator uuid null,
  ator_nome text,
  acao text not null,
  area text,
  objeto_tipo text,
  objeto_id text,
  protocolo bigint null,
  antes jsonb,
  depois jsonb,
  motivo text check (char_length(motivo) <= 500),
  contexto jsonb,
  fase text not null default 'concluida' check (fase in ('tentativa','solicitada','concluida','falhou')),
  criado_em timestamptz not null default app.agora()
);
create index admin_auditoria_criado_em on app.admin_auditoria (criado_em desc);
create index admin_auditoria_ator on app.admin_auditoria (ator, criado_em desc);
create index admin_auditoria_acao on app.admin_auditoria (acao, criado_em desc);
create index admin_auditoria_protocolo on app.admin_auditoria (protocolo);

create function app.auditoria_imutavel() returns trigger
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
begin
  raise exception 'auditoria_imutavel';
end;
$$;
create trigger auditoria_imutavel before update or delete on app.admin_auditoria
  for each row execute function app.auditoria_imutavel();
create trigger auditoria_imutavel_truncate before truncate on app.admin_auditoria
  for each statement execute function app.auditoria_imutavel();

-- ===== operações (idempotência) =====
create table app.admin_operacoes (
  operacao_id uuid primary key,
  ator uuid,
  acao text,
  resultado jsonb,
  criado_em timestamptz not null default app.agora()
);

-- ===== RLS e grants =====
alter table app.admin_equipe enable row level security;
alter table app.admin_permissoes enable row level security;
alter table app.admin_auditoria enable row level security;
alter table app.admin_operacoes enable row level security;
revoke all on app.admin_equipe, app.admin_permissoes, app.admin_auditoria, app.admin_operacoes
  from public, anon, authenticated;
revoke all on sequence app.admin_auditoria_id_seq from public, anon, authenticated;
revoke update, delete, truncate on app.admin_auditoria from public, anon, authenticated, service_role;

-- ===== auditar =====
-- Remove do contexto, em qualquer nível, as chaves que nunca podem ficar guardadas.
create function app.auditoria_limpar(p jsonb) returns jsonb
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case jsonb_typeof(p)
    when 'object' then (
      select coalesce(jsonb_object_agg(k, app.auditoria_limpar(v)), '{}'::jsonb)
        from jsonb_each(p) e(k, v)
       where k <> all (array['token','url','signedUrl','senha','codigo']))
    when 'array' then (
      select coalesce(jsonb_agg(app.auditoria_limpar(v) order by i), '[]'::jsonb)
        from jsonb_array_elements(p) with ordinality a(v, i))
    else p
  end
$$;

create function app.auditar(
  p_operacao uuid,
  p_acao text,
  p_area text,
  p_objeto_tipo text,
  p_objeto_id text,
  p_protocolo bigint,
  p_antes jsonb,
  p_depois jsonb,
  p_motivo text,
  p_contexto jsonb,
  p_fase text default 'concluida'
) returns bigint
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_ator uuid := auth.uid();
  v_id bigint;
begin
  insert into app.admin_auditoria (operacao_id, ator, ator_nome, acao, area, objeto_tipo, objeto_id, protocolo,
                                   antes, depois, motivo, contexto, fase)
  values (p_operacao, v_ator,
          (select e.nome from app.admin_equipe e where e.usuario_id = v_ator and v_ator is not null),
          p_acao, p_area, p_objeto_tipo, p_objeto_id, p_protocolo,
          p_antes, p_depois, p_motivo, app.auditoria_limpar(p_contexto), coalesce(p_fase, 'concluida'))
  returning id into v_id;
  return v_id;
end;
$$;

-- Devolve o resultado guardado quando a mesma operação (mesma ação, mesmo ator) já foi concluída;
-- nulo quando é nova. A trava por operação faz a segunda chamada simultânea esperar a primeira.
create function app.operacao_anterior(p_operacao uuid, p_acao text) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_op app.admin_operacoes;
begin
  if p_operacao is null then
    raise exception 'operacao_obrigatoria';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('admin_operacao:' || p_operacao::text, 0));
  select * into v_op from app.admin_operacoes where operacao_id = p_operacao;
  if not found then
    return null;
  end if;
  if v_op.acao is distinct from p_acao or v_op.ator is distinct from auth.uid() then
    raise exception 'operacao_reutilizada';
  end if;
  return v_op.resultado;
end;
$$;

create function app.operacao_concluir(p_operacao uuid, p_acao text, p_resultado jsonb) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  if p_operacao is null then
    raise exception 'operacao_obrigatoria';
  end if;
  insert into app.admin_operacoes (operacao_id, ator, acao, resultado)
  values (p_operacao, auth.uid(), p_acao, p_resultado);
  return p_resultado;
end;
$$;

-- ===== carga inicial =====
-- Cada perfis.admin vira membro 'gestao', vinculado, com o e-mail de auth.users e as permissões do
-- perfil Gestão (Apêndice D do levantamento). Conta banida ou excluída entra desativada. Quem já é
-- membro (pela conta ou pelo e-mail) fica como está. Grava uma linha migracao_equipe com ator nulo.
create function app.carregar_equipe_de_perfis() returns int
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_ids uuid[];
  v_ignorados int;
begin
  with novos as (
    insert into app.admin_equipe (usuario_id, email, nome, perfil, ativo, convite)
    select u.id, u.email,
           left(coalesce(nullif(btrim(pf.apelido::text), ''), split_part(u.email, '@', 1), u.email), 70),
           'gestao', not (pf.banido or pf.excluido), 'vinculado'
      from public.perfis pf
      join auth.users u on u.id = pf.id
     where pf.admin
       and u.email is not null and char_length(u.email) <= 150
       and not exists (select 1 from app.admin_equipe e where e.usuario_id = u.id or e.email = u.email::extensions.citext)
     order by pf.criado_em, pf.id
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from novos;

  insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select m.id, p.area, true, p.alterar, p.exportar
    from unnest(v_ids) m(id)
   cross join (values ('geral', false, true), ('mapa', false, true), ('lista', true, true),
                      ('moderacao', true, true), ('penalidades', true, true), ('comunidade', false, true),
                      ('estatisticas', false, true), ('relatorios', false, true),
                      ('configuracoes', true, false)) p(area, alterar, exportar);

  select count(*)::int into v_ignorados
    from public.perfis pf join auth.users u on u.id = pf.id
   where pf.admin and (u.email is null or char_length(u.email) > 150);

  perform app.auditar(gen_random_uuid(), 'migracao_equipe', null, 'equipe', null, null, null,
                      jsonb_build_object('membros', to_jsonb(v_ids)), null,
                      jsonb_build_object('membros', cardinality(v_ids), 'sem_email', v_ignorados,
                                         'origem', 'perfis.admin'));
  return cardinality(v_ids);
end;
$$;

revoke all on function app.areas_admin(), app.auditoria_imutavel(), app.auditoria_limpar(jsonb),
  app.auditar(uuid, text, text, text, text, bigint, jsonb, jsonb, text, jsonb, text),
  app.operacao_anterior(uuid, text), app.operacao_concluir(uuid, text, jsonb),
  app.carregar_equipe_de_perfis()
  from public, anon, authenticated;

select app.carregar_equipe_de_perfis();
