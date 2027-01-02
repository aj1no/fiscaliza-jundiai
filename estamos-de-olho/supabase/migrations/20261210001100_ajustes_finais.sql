-- Ajustes finais da revisão: relatar valida o caminho da foto por inteiro.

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
