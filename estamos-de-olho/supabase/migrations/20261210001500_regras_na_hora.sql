-- Regras na hora: rajada de ações e confirmação em massa colocam a conta em observação.
-- Chamada no fim de cada ação aceita; a ação nunca falha por isso (a pessoa não vê diferença).

-- p_problema_travado: problema cuja linha o chamador já trava (for update), ou null se não trava
-- nenhum; repassado a app.colocar_em_observacao (ver o contrato lá).
create function app.checar_regras_na_hora(p_usuario uuid, p_problema_travado uuid default null)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_desde timestamptz;
  v_acoes int;
  v_confirmacoes int;
begin
  select coalesce(pf.liberada_em, '-infinity'::timestamptz) into v_desde
    from public.perfis pf
   where pf.id = p_usuario and not pf.em_observacao and not pf.banido;
  if not found then
    return;
  end if;

  -- rajada: todas as ações (relato, visto, confirmação, contestação) na janela curta
  select (select count(*) from public.relatos x
           where x.usuario_id = p_usuario and x.criado_em > v_desde
             and x.criado_em >= app.agora() - make_interval(mins => app.cfg('obs_rajada_minutos')::int))
       + (select count(*) from public.vistos x
           where x.usuario_id = p_usuario and x.criado_em > v_desde
             and x.criado_em >= app.agora() - make_interval(mins => app.cfg('obs_rajada_minutos')::int))
       + (select count(*) from public.confirmacoes_resolucao x
           where x.usuario_id = p_usuario and x.criado_em > v_desde
             and x.criado_em >= app.agora() - make_interval(mins => app.cfg('obs_rajada_minutos')::int))
       + (select count(*) from public.contestacoes x
           where x.usuario_id = p_usuario and x.criado_em > v_desde
             and x.criado_em >= app.agora() - make_interval(mins => app.cfg('obs_rajada_minutos')::int))
    into v_acoes;
  if v_acoes >= app.cfg('obs_rajada_acoes') then
    perform app.colocar_em_observacao(
      p_usuario, 'rajada',
      jsonb_build_object('acoes', v_acoes, 'minutos', app.cfg('obs_rajada_minutos')::int),
      p_problema_travado);
    return;
  end if;

  -- confirmação em massa: confirmações do dia (de São Paulo), inclusive as zeradas
  select count(*) into v_confirmacoes
    from public.confirmacoes_resolucao c
   where c.usuario_id = p_usuario and c.criado_em > v_desde
     and (c.criado_em at time zone 'America/Sao_Paulo')::date = app.hoje();
  if v_confirmacoes >= app.cfg('obs_confirmacoes_dia') then
    perform app.colocar_em_observacao(
      p_usuario, 'confirmacao_em_massa',
      jsonb_build_object('confirmacoes', v_confirmacoes),
      p_problema_travado);
  end if;
end;
$$;

create or replace function public.relatar(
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

  -- 3. a foto precisa ser <uid>/<uuid>.jpg do próprio usuário (sem "..", subpastas ou outro formato)
  if p_foto_path is not null and p_foto_path !~ ('^' || v_uid::text || '/[0-9a-f-]{36}\.jpg$') then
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

  -- 6b. resolvido há até dias_reabrir (app.agrupavel): um relato basta para reabrir.
  -- A linha do problema já está travada (for update) no passo 5.
  if v_problema.status = 'resolvido' then
    perform app.reabrir(v_problema.id);
    select * into v_problema from public.problemas pr where pr.id = v_problema.id;
  end if;

  -- 7. um relato por usuário por ciclo
  if exists (select 1 from public.relatos r
              where r.problema_id = v_problema.id and r.ciclo = v_problema.ciclo_atual and r.usuario_id = v_uid) then
    raise exception 'ja_relatou';
  end if;
  insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, foto_path, criado_em)
  values (v_problema.id, v_problema.ciclo_atual, v_uid, p_categoria, v_pino,
          nullif(btrim(p_descricao), ''), p_foto_path, app.agora());

  -- 8. publicação ou pontos imediatos (reaberto já está aberto: +10 só para quem nunca teve)
  if v_problema.status = 'pendente' then
    -- pendente está sempre no ciclo 1
    if app.relatores_validos(v_problema.id, v_problema.ciclo_atual) >= app.cfg('relatos_para_publicar') then
      perform app.tentar_publicar(v_problema.id);
    end if;
  elsif v_problema.status = 'aberto' then
    insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
    select v_uid, v_problema.id, v_problema.ciclo_atual, 'relato', 10, app.agora()
     where not exists (select 1 from public.pontos_lancamentos l
                        where l.usuario_id = v_uid and l.problema_id = v_problema.id and l.tipo = 'relato');
  end if;

  -- 9. regras de observação (a ação já foi aceita; a trava deste problema está em mãos)
  perform app.checar_regras_na_hora(v_uid, v_problema.id);

  return v_problema.id;
end;
$$;

create or replace function public.confirmar_resolucao(p_problema_id uuid, p_user_lat float8, p_user_lng float8)
returns public.status_problema
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_problema public.problemas%rowtype;
  v_resultado public.status_problema;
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

  if app.confirmacoes_validas(v_problema.id, v_problema.ciclo_atual) >= app.cfg('confirmacoes_para_resolver')
     and app.tentar_resolver(v_problema.id) then
    v_resultado := 'resolvido'::public.status_problema;
  else
    v_resultado := v_problema.status;
  end if;

  -- regras de observação (a ação já foi aceita; a trava deste problema está em mãos)
  perform app.checar_regras_na_hora(v_uid, v_problema.id);
  return v_resultado;
end;
$$;

create or replace function public.contestar_resolucao(p_problema_id uuid, p_user_lat float8, p_user_lng float8)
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

  -- regras de observação (a ação já foi aceita; a trava deste problema está em mãos)
  perform app.checar_regras_na_hora(v_uid, v_problema.id);
end;
$$;

create or replace function public.eu_tambem_vi(p_problema_id uuid) returns int
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_status public.status_problema;
begin
  v_uid := app.exigir_usuario_apto();
  -- serializa os vistos do usuário: o limite diário não pode ser furado por chamadas simultâneas
  perform pg_advisory_xact_lock(hashtext('eu_tambem_vi:' || v_uid::text));

  -- trava a linha do problema (mesma ordem de trava das outras ações; a conta que entrar em
  -- observação recalcula este problema com a trava já em mãos)
  select pr.status into v_status from public.problemas pr where pr.id = p_problema_id for update;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  if v_status not in ('aberto', 'pendente') then
    raise exception 'status_invalido';
  end if;

  if exists (select 1 from public.vistos v
              where v.problema_id = p_problema_id and v.usuario_id = v_uid and v.dia = app.hoje()) then
    raise exception 'ja_viu_hoje';
  end if;
  if (select count(*) from public.vistos v where v.usuario_id = v_uid and v.dia = app.hoje())
     >= app.cfg('limite_vistos_dia') then
    raise exception 'limite_diario';
  end if;

  insert into public.vistos (problema_id, usuario_id, dia, criado_em)
  values (p_problema_id, v_uid, app.hoje(), app.agora());

  -- regras de observação (a ação já foi aceita; a trava deste problema está em mãos)
  perform app.checar_regras_na_hora(v_uid, p_problema_id);

  return app.vistos_total(p_problema_id);
end;
$$;
