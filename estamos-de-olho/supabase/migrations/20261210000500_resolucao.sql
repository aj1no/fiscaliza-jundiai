-- Confirmar e contestar resolução. Toda a regra de contagem roda aqui.

-- Confirmações de resolução ainda em pé no ciclo (não zeradas), sem contar contas banidas.
create function app.confirmacoes_validas(p_problema uuid, p_ciclo int) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select count(*)::int
  from public.confirmacoes_resolucao c
  join public.perfis pf on pf.id = c.usuario_id
  where c.problema_id = p_problema and c.ciclo = p_ciclo
    and c.zerada_em is null and not pf.banido
$$;

-- Aberto -> resolvido: grava o limiar em vigor, fecha o ciclo, registra o evento e lança +5
-- para cada confirmador válido. O chamador já deve ter travado a linha do problema.
create function app.resolver(p_problema uuid) returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_ciclo int;
begin
  update public.problemas
     set status = 'resolvido', resolvido_em = app.agora()
   where id = p_problema and status = 'aberto'
  returning ciclo_atual into v_ciclo;
  if not found then
    return;
  end if;

  update public.ciclos
     set fim = app.agora(), limiar_resolucao = app.cfg('confirmacoes_para_resolver')::int
   where problema_id = p_problema and numero = v_ciclo;

  insert into public.eventos (problema_id, ciclo, tipo, criado_em)
  values (p_problema, v_ciclo, 'resolvido', app.agora());

  insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  select c.usuario_id, p_problema, v_ciclo, 'confirmacao', 5, app.agora()
    from public.confirmacoes_resolucao c
    join public.perfis pf on pf.id = c.usuario_id
   where c.problema_id = p_problema and c.ciclo = v_ciclo and c.zerada_em is null and not pf.banido
  on conflict do nothing;
end;
$$;

create function public.confirmar_resolucao(p_problema_id uuid, p_user_lat float8, p_user_lng float8)
returns public.status_problema
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_problema public.problemas%rowtype;
begin
  v_uid := app.exigir_usuario_apto();

  -- Trava a linha do problema antes de contar: confirmações e contestações simultâneas
  -- do mesmo problema se serializam aqui.
  select * into v_problema from public.problemas pr where pr.id = p_problema_id for update;
  if v_problema.id is null then
    raise exception 'nao_encontrado';
  end if;
  if v_problema.status <> 'aberto' then
    raise exception 'status_invalido';
  end if;
  perform app.exigir_presenca(v_problema.ponto, p_user_lat, p_user_lng);

  if exists (select 1 from public.confirmacoes_resolucao c
              where c.problema_id = v_problema.id and c.ciclo = v_problema.ciclo_atual
                and c.usuario_id = v_uid and c.zerada_em is null) then
    raise exception 'ja_confirmou';
  end if;

  insert into public.confirmacoes_resolucao (problema_id, ciclo, usuario_id, criado_em)
  values (v_problema.id, v_problema.ciclo_atual, v_uid, app.agora());

  if app.confirmacoes_validas(v_problema.id, v_problema.ciclo_atual) >= app.cfg('confirmacoes_para_resolver') then
    perform app.resolver(v_problema.id);
    return 'resolvido'::public.status_problema;
  end if;
  return v_problema.status;
end;
$$;

create function public.contestar_resolucao(p_problema_id uuid, p_user_lat float8, p_user_lng float8)
returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_problema public.problemas%rowtype;
begin
  v_uid := app.exigir_usuario_apto();

  select * into v_problema from public.problemas pr where pr.id = p_problema_id for update;
  if v_problema.id is null then
    raise exception 'nao_encontrado';
  end if;
  if v_problema.status <> 'aberto' then
    raise exception 'status_invalido';
  end if;
  perform app.exigir_presenca(v_problema.ponto, p_user_lat, p_user_lng);

  if app.confirmacoes_validas(v_problema.id, v_problema.ciclo_atual) = 0 then
    raise exception 'sem_confirmacoes_pendentes';
  end if;
  if exists (select 1 from public.contestacoes c
              where c.problema_id = v_problema.id and c.usuario_id = v_uid and c.dia = app.hoje()) then
    raise exception 'ja_contestou_hoje';
  end if;

  update public.confirmacoes_resolucao
     set zerada_em = app.agora()
   where problema_id = v_problema.id and ciclo = v_problema.ciclo_atual and zerada_em is null;

  insert into public.contestacoes (problema_id, ciclo, usuario_id, dia, criado_em)
  values (v_problema.id, v_problema.ciclo_atual, v_uid, app.hoje(), app.agora());
  insert into public.eventos (problema_id, ciclo, tipo, criado_em)
  values (v_problema.id, v_problema.ciclo_atual, 'contestado', app.agora());
end;
$$;

-- anon também executa, para receber o código nao_autenticado em vez de erro de permissão.
revoke all on function public.confirmar_resolucao(uuid, float8, float8) from public;
grant execute on function public.confirmar_resolucao(uuid, float8, float8) to anon, authenticated;
revoke all on function public.contestar_resolucao(uuid, float8, float8) from public;
grant execute on function public.contestar_resolucao(uuid, float8, float8) to anon, authenticated;
