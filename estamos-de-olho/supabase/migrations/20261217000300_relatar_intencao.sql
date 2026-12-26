-- Relatar: o relato de um problema conhecido grava o ponto do problema (não o pino enviado) e
-- "Não, é aqui" (p_recusados) nunca reabre o problema recusado. problemas_proximos só sugere o
-- que o envio aceitaria: a até raio_presenca_m da pessoa. Corpos de area_checagens e reabertura.

drop function public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid);

create function public.relatar(
  p_categoria public.categoria,
  p_lat float8,
  p_lng float8,
  p_user_lat float8,
  p_user_lng float8,
  p_descricao text default null,
  p_foto_path text default null,
  p_problema_id uuid default null,
  p_recusados uuid[] default null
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
  -- Com problema conhecido só a pessoa é checada (o problema já está dentro da cidade e o pino
  -- enviado é ignorado); sem ele, o pino e a pessoa.
  if not coalesce(app.dentro_da_area(app.ponto_de(p_user_lat, p_user_lng)), false)
     or (p_problema_id is null and not coalesce(app.dentro_da_area(app.ponto_de(p_lat, p_lng)), false)) then
    raise exception 'fora_da_area';
  end if;
  if p_problema_id is not null and coalesce(cardinality(p_recusados), 0) > 0 then
    raise exception 'parametros_invalidos';
  end if;
  -- Trava por usuário antes de contar: sem ela, N relatos simultâneos do mesmo usuário
  -- (categorias ou lugares diferentes) leem a mesma contagem e todos passam do limite diário.
  -- Ordem fixa em todo caminho: trava do usuário primeiro, depois a da categoria (passo 4).
  perform pg_advisory_xact_lock(hashtext('relatar_usuario:' || v_uid::text));
  if p_problema_id is null then
    v_pino := app.ponto_de(p_lat, p_lng);
    perform app.exigir_presenca(v_pino, p_user_lat, p_user_lng);
  end if;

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
    -- o relato guarda o ponto do problema, nunca o pino enviado nem a posição da pessoa
    v_pino := v_problema.ponto;
  else
    select * into v_problema
      from public.problemas pr
     where pr.categoria = p_categoria
       and app.agrupavel(pr.status, pr.resolvido_em)
       and ST_DWithin(pr.ponto, v_pino, app.cfg('raio_agrupamento_m'))
       -- só candidatos que a pessoa também vê em problemas_proximos (dentro do raio de presença)
       and ST_DWithin(pr.ponto, app.ponto_de(p_user_lat, p_user_lng), app.cfg('raio_presenca_m'))
       and (coalesce(cardinality(p_recusados), 0) = 0 or pr.id <> all(p_recusados))
     order by ST_Distance(pr.ponto, v_pino), pr.criado_em, pr.id
     limit 1
     for update;
    -- "Não, é aqui": nenhum recusado (p_recusados, todos os já recusados no fluxo) é reaberto. Se outro problema parecido apareceu, nada é
    -- gravado: toque repetido (já há relato nele) dá ja_relatou, o resto pede conferência.
    if coalesce(cardinality(p_recusados), 0) > 0 and v_problema.id is not null then
      if exists (select 1 from public.relatos r
                  where r.problema_id = v_problema.id and r.ciclo = v_problema.ciclo_atual
                    and r.usuario_id = v_uid) then
        raise exception 'ja_relatou';
      end if;
      raise exception 'outro_parecido';
    end if;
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

  -- 6b. resolvido há até dias_reabrir (app.agrupavel): um relato válido basta para reabrir.
  -- A linha do problema já está travada (for update) no passo 5. Conta em observação não reabre:
  -- o relato dela fica no ciclo atual e o problema segue resolvido para todos (ela inclusive).
  if v_problema.status = 'resolvido' and app.conta_valida(v_uid) then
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

  -- 8. publicação ou pontos imediatos (reaberto já está aberto: +10 só para quem nunca teve;
  -- conta em observação não ganha pontos novos)
  if v_problema.status = 'pendente' then
    -- pendente está sempre no ciclo 1. Com a validação por sorteio ligada, relatos não publicam:
    -- quem publica é responder_pergunta (app.avaliar_pendente).
    if app.cfg('validacao_sorteio') = 0
       and app.relatores_validos(v_problema.id, v_problema.ciclo_atual) >= app.cfg('relatos_para_publicar') then
      perform app.tentar_publicar(v_problema.id);
    end if;
  elsif v_problema.status = 'aberto' and app.conta_valida(v_uid) then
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

revoke all on function public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid, uuid[]) from public;
grant execute on function public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid, uuid[]) to anon, authenticated;

create or replace function public.problemas_proximos(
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
  v_pessoa geography;
begin
  perform app.exigir_usuario_apto();
  v_pino := app.ponto_de(p_lat, p_lng);
  perform app.exigir_presenca(v_pino, p_user_lat, p_user_lng);
  v_pessoa := app.ponto_de(p_user_lat, p_user_lng);

  return query
    select pr.id, pr.categoria, pr.status, round(ST_Distance(pr.ponto, v_pino))::int, pr.criado_em
      from public.problemas pr
     where pr.categoria = p_categoria
       and app.agrupavel(pr.status, pr.resolvido_em)
       and ST_DWithin(pr.ponto, v_pino, app.cfg('raio_presenca_m'))
       and ST_DWithin(pr.ponto, v_pessoa, app.cfg('raio_presenca_m'))
     order by ST_Distance(pr.ponto, v_pino), pr.criado_em, pr.id;
end;
$$;
