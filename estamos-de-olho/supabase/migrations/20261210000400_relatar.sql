-- Relatar: agrupamento, publicação, pontos e limites. Toda a regra roda aqui, nunca no cliente.

-- Ordem de chegada dos relatos: criado_em pode empatar (mesmo app.agora()), e o pioneiro
-- precisa de um desempate estável.
alter table public.relatos add column ordem bigint generated always as identity;
create index relatos_usuario_criado_em on public.relatos (usuario_id, criado_em);

create function app.ponto_de(p_lat float8, p_lng float8) returns extensions.geography
language sql immutable
set search_path = public, extensions, pg_temp
as $$
  select ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography
$$;

-- Usuário logado, com e-mail confirmado, apelido escolhido e conta ativa. Devolve o id.
create function app.exigir_usuario_apto() returns uuid
language plpgsql stable
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_perfil public.perfis%rowtype;
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  select * into v_perfil from public.perfis where id = v_uid;
  if not found then
    raise exception 'nao_autenticado';
  end if;
  if v_perfil.excluido then
    raise exception 'conta_excluida';
  end if;
  if v_perfil.banido then
    raise exception 'conta_banida';
  end if;
  if not exists (select 1 from auth.users u where u.id = v_uid and u.email_confirmed_at is not null) then
    raise exception 'email_nao_confirmado';
  end if;
  if v_perfil.apelido is null then
    raise exception 'sem_apelido';
  end if;
  return v_uid;
end;
$$;

-- A posição do usuário só é usada para esta checagem; nunca é gravada.
create function app.exigir_presenca(p_ponto extensions.geography, p_user_lat float8, p_user_lng float8) returns void
language plpgsql stable
set search_path = public, extensions, pg_temp
as $$
begin
  -- coalesce: posição ou pino ausente (null) também é "fora do raio"
  if not coalesce(ST_DWithin(p_ponto, app.ponto_de(p_user_lat, p_user_lng), app.cfg('raio_presenca_m')), false) then
    raise exception 'fora_do_raio';
  end if;
end;
$$;

-- Status que ainda absorvem relatos novos.
-- A Tarefa 6 substitui esta função para incluir resolvido há até dias_reabrir (reabertura).
create function app.agrupavel(p_status public.status_problema, p_resolvido_em timestamptz) returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select p_status in ('pendente', 'aberto')
$$;

-- Usuários distintos com relato no ciclo, sem contar contas banidas.
create function app.relatores_validos(p_problema uuid, p_ciclo int) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select count(distinct r.usuario_id)::int
  from public.relatos r
  join public.perfis pf on pf.id = r.usuario_id
  where r.problema_id = p_problema and r.ciclo = p_ciclo and not pf.banido
$$;

-- Pendente -> aberto: grava o limiar em vigor, registra o evento e lança os pontos.
create function app.publicar(p_problema uuid) returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_ciclo int;
  v_pioneiro uuid;
begin
  update public.problemas
     set status = 'aberto',
         publicado_em = app.agora(),
         limiar_publicacao = app.cfg('relatos_para_publicar')::int
   where id = p_problema and status = 'pendente'
  returning ciclo_atual into v_ciclo;
  if not found then
    return;
  end if;

  insert into public.eventos (problema_id, ciclo, tipo, criado_em)
  values (p_problema, v_ciclo, 'publicado', app.agora());

  -- +10 por relator válido (uma vez por usuário por problema)
  insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  select r.usuario_id, p_problema, v_ciclo, 'relato', 10, app.agora()
    from public.relatos r
    join public.perfis pf on pf.id = r.usuario_id
   where r.problema_id = p_problema and r.ciclo = v_ciclo and not pf.banido
     and not exists (select 1 from public.pontos_lancamentos l
                      where l.usuario_id = r.usuario_id and l.problema_id = p_problema and l.tipo = 'relato');

  -- +5 pioneiro: autor do primeiro relato (válido) do problema
  select r.usuario_id into v_pioneiro
    from public.relatos r
    join public.perfis pf on pf.id = r.usuario_id
   where r.problema_id = p_problema and r.ciclo = 1 and not pf.banido
   order by r.criado_em, r.ordem
   limit 1;
  if v_pioneiro is not null
     and not exists (select 1 from public.pontos_lancamentos l
                      where l.problema_id = p_problema and l.tipo = 'pioneiro') then
    insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
    values (v_pioneiro, p_problema, 1, 'pioneiro', 5, app.agora());
  end if;
end;
$$;

create function public.relatar(
  p_categoria public.categoria,
  p_lat float8,
  p_lng float8,
  p_user_lat float8,
  p_user_lng float8,
  p_descricao text default null,
  p_foto_path text default null,
  p_problema_id uuid default null
) returns uuid
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_pino geography;
  v_problema public.problemas%rowtype;
begin
  -- 1. quem e onde
  v_uid := app.exigir_usuario_apto();
  -- Trava por usuário antes de contar: sem ela, N relatos simultâneos do mesmo usuário
  -- (categorias ou lugares diferentes) leem a mesma contagem e todos passam do limite diário.
  -- Ordem fixa em todo caminho: trava do usuário primeiro, depois a da categoria (passo 4).
  perform pg_advisory_xact_lock(hashtext('relatar_usuario:' || v_uid::text));
  v_pino := app.ponto_de(p_lat, p_lng);
  perform app.exigir_presenca(v_pino, p_user_lat, p_user_lng);

  -- 2. limite diário (dia de São Paulo)
  if (select count(*) from public.relatos r
       where r.usuario_id = v_uid
         and (r.criado_em at time zone 'America/Sao_Paulo')::date = app.hoje())
     >= app.cfg('limite_relatos_dia') then
    raise exception 'limite_diario';
  end if;

  -- 3. a foto precisa estar na pasta do próprio usuário
  if p_foto_path is not null and not starts_with(p_foto_path, v_uid::text || '/') then
    raise exception 'foto_invalida';
  end if;

  -- 4. serializa relatos da mesma categoria para não criar duplicados
  perform pg_advisory_xact_lock(hashtext('relatar:' || p_categoria::text));

  -- 5. escolha do problema
  if p_problema_id is not null then
    select * into v_problema from public.problemas pr where pr.id = p_problema_id for update;
    if v_problema.id is null then
      raise exception 'nao_encontrado';
    end if;
    if v_problema.categoria <> p_categoria
       or not app.agrupavel(v_problema.status, v_problema.resolvido_em) then
      raise exception 'problema_incompativel';
    end if;
    if not ST_DWithin(v_problema.ponto, app.ponto_de(p_user_lat, p_user_lng), app.cfg('raio_presenca_m')) then
      raise exception 'fora_do_raio';
    end if;
  else
    select * into v_problema
      from public.problemas pr
     where pr.categoria = p_categoria
       and app.agrupavel(pr.status, pr.resolvido_em)
       and ST_DWithin(pr.ponto, v_pino, app.cfg('raio_agrupamento_m'))
     order by ST_Distance(pr.ponto, v_pino), pr.criado_em, pr.id
     limit 1
     for update;
  end if;

  -- 6. nenhum: problema novo, pendente, com o ponto deste relato
  if v_problema.id is null then
    insert into public.problemas (categoria, ponto, bairro_id, status, criado_em)
    values (p_categoria, v_pino, app.bairro_de(v_pino), 'pendente', app.agora())
    returning * into v_problema;
    insert into public.ciclos (problema_id, numero, inicio)
    values (v_problema.id, 1, app.agora());
    insert into public.eventos (problema_id, ciclo, tipo, criado_em)
    values (v_problema.id, 1, 'relatado', app.agora());
  end if;

  -- 7. um relato por usuário por ciclo
  if exists (select 1 from public.relatos r
              where r.problema_id = v_problema.id and r.ciclo = v_problema.ciclo_atual and r.usuario_id = v_uid) then
    raise exception 'ja_relatou';
  end if;
  insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, foto_path, criado_em)
  values (v_problema.id, v_problema.ciclo_atual, v_uid, p_categoria, v_pino,
          nullif(btrim(p_descricao), ''), p_foto_path, app.agora());

  -- 8. publicação ou pontos imediatos
  if v_problema.status = 'pendente' then
    -- pendente está sempre no ciclo 1
    if app.relatores_validos(v_problema.id, v_problema.ciclo_atual) >= app.cfg('relatos_para_publicar') then
      perform app.publicar(v_problema.id);
    end if;
  elsif v_problema.status = 'aberto' then
    insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
    select v_uid, v_problema.id, v_problema.ciclo_atual, 'relato', 10, app.agora()
     where not exists (select 1 from public.pontos_lancamentos l
                        where l.usuario_id = v_uid and l.problema_id = v_problema.id and l.tipo = 'relato');
  end if;

  -- 9.
  return v_problema.id;
end;
$$;

-- Problemas que o usuário pode "relatar este também": mesma categoria, até raio_presenca_m do pino.
create function public.problemas_proximos(
  p_categoria public.categoria,
  p_lat float8,
  p_lng float8,
  p_user_lat float8,
  p_user_lng float8
) returns table (id uuid, categoria public.categoria, status public.status_problema, distancia_m int, criado_em timestamptz)
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_pino geography;
begin
  perform app.exigir_usuario_apto();
  v_pino := app.ponto_de(p_lat, p_lng);
  perform app.exigir_presenca(v_pino, p_user_lat, p_user_lng);

  return query
    select pr.id, pr.categoria, pr.status, round(ST_Distance(pr.ponto, v_pino))::int, pr.criado_em
      from public.problemas pr
     where pr.categoria = p_categoria
       and (pr.status in ('pendente', 'aberto')
            or (pr.status = 'resolvido'
                and pr.resolvido_em >= app.agora() - make_interval(days => app.cfg('dias_reabrir')::int)))
       and ST_DWithin(pr.ponto, v_pino, app.cfg('raio_presenca_m'))
     order by ST_Distance(pr.ponto, v_pino), pr.criado_em, pr.id;
end;
$$;

-- anon também executa, para receber o código nao_autenticado em vez de erro de permissão.
revoke all on function public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid) from public;
grant execute on function public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid) to anon, authenticated;
revoke all on function public.problemas_proximos(public.categoria, float8, float8, float8, float8) from public;
grant execute on function public.problemas_proximos(public.categoria, float8, float8, float8, float8) to anon, authenticated;
