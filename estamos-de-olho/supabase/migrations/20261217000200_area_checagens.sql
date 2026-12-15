-- Só Jundiaí: as RPCs que recebem posição recusam com fora_da_area quando ela está fora do
-- município (app.dentro_da_area). A checagem vem logo depois de nao_autenticado e antes de
-- qualquer outra. Corpos copiados das definições mais recentes; só a checagem é nova.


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
  if not coalesce(app.dentro_da_area(app.ponto_de(p_lat, p_lng)), false)
     or not coalesce(app.dentro_da_area(app.ponto_de(p_user_lat, p_user_lng)), false) then
    raise exception 'fora_da_area';
  end if;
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
  if not coalesce(app.dentro_da_area(app.ponto_de(p_user_lat, p_user_lng)), false) then
    raise exception 'fora_da_area';
  end if;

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
  if not coalesce(app.dentro_da_area(app.ponto_de(p_user_lat, p_user_lng)), false) then
    raise exception 'fora_da_area';
  end if;

  select * into v_problema from public.problemas pr where pr.id = p_problema_id for update;
  if v_problema.id is null then
    raise exception 'nao_encontrado';
  end if;
  if v_problema.status <> 'aberto' then
    raise exception 'status_invalido';
  end if;
  perform app.exigir_presenca(v_problema.ponto, p_user_lat, p_user_lng);

  -- a contagem que o chamador vê (para quem está em observação, igual à do detalhe)
  if app.confirmacoes_validas_vis(v_problema.id, v_problema.ciclo_atual) = 0 then
    raise exception 'sem_confirmacoes_pendentes';
  end if;
  if exists (select 1 from public.contestacoes c
              where c.problema_id = v_problema.id and c.usuario_id = v_uid and c.dia = app.hoje()) then
    raise exception 'ja_contestou_hoje';
  end if;

  if app.conta_valida(v_uid) then
    update public.confirmacoes_resolucao
       set zerada_em = app.agora()
     where problema_id = v_problema.id and ciclo = v_problema.ciclo_atual and zerada_em is null;

    insert into public.contestacoes (problema_id, ciclo, usuario_id, dia, criado_em)
    values (v_problema.id, v_problema.ciclo_atual, v_uid, app.hoje(), app.agora());
    insert into public.eventos (problema_id, ciclo, tipo, criado_em)
    values (v_problema.id, v_problema.ciclo_atual, 'contestado', app.agora());

    -- sem confirmações não há resolução a analisar
    update public.problemas set em_analise = false, analise_motivo = null
     where id = v_problema.id and analise_motivo = 'resolucao';
  else
    -- Em observação: a contestação fica registrada mas não vale. Só a confirmação dela mesma é
    -- zerada (não contava de todo jeito), para que ela possa confirmar de novo como qualquer um.
    update public.confirmacoes_resolucao
       set zerada_em = app.agora()
     where problema_id = v_problema.id and ciclo = v_problema.ciclo_atual
       and usuario_id = v_uid and zerada_em is null;

    insert into public.contestacoes (problema_id, ciclo, usuario_id, dia, criado_em)
    values (v_problema.id, v_problema.ciclo_atual, v_uid, app.hoje(), app.agora());
  end if;

  -- regras de observação (a ação já foi aceita; a trava deste problema está em mãos)
  perform app.checar_regras_na_hora(v_uid, v_problema.id);
end;
$$;

create or replace function public.responder_pergunta(
  p_sorteio_id uuid, p_resposta text, p_user_lat float8, p_user_lng float8
) returns jsonb
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_s public.sorteios%rowtype;
  v_pr public.problemas%rowtype;
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  if not coalesce(app.dentro_da_area(app.ponto_de(p_user_lat, p_user_lng)), false) then
    raise exception 'fora_da_area';
  end if;
  if app.cfg('validacao_sorteio') = 0 then
    raise exception 'status_invalido';
  end if;

  select * into v_s from public.sorteios s
   where s.id = p_sorteio_id and s.usuario_id = v_uid and s.sorteada;
  if v_s.id is null then
    raise exception 'nao_encontrado';
  end if;

  -- a mesma trava de eu_tambem_vi, antes da do problema (mesma ordem): o visto de um Sim
  -- continua não fura o limite diário de vistos
  perform pg_advisory_xact_lock(hashtext('eu_tambem_vi:' || v_uid::text));

  -- trava o problema antes da pergunta (mesma ordem de quem mexe no problema), depois relê a
  -- pergunta travada: duas respostas simultâneas não passam juntas
  select * into v_pr from public.problemas pr where pr.id = v_s.problema_id for update;
  select * into v_s from public.sorteios s where s.id = p_sorteio_id for update;

  if v_s.resposta is not null then
    raise exception 'ja_respondida';
  end if;
  if v_s.expira_em is null or v_s.expira_em <= app.agora() then
    raise exception 'pergunta_expirada';
  end if;
  if p_resposta is null or p_resposta not in ('sim', 'nao', 'nao_sei') then
    raise exception 'resposta_invalida';
  end if;
  perform app.exigir_presenca(v_pr.ponto, p_user_lat, p_user_lng);

  if v_s.tipo = 'publicar'
     and (v_pr.status <> 'pendente' or v_pr.em_analise or v_pr.ciclo_atual <> v_s.ciclo) then
    raise exception 'status_invalido';
  end if;
  if v_s.tipo = 'continua'
     and (v_pr.status <> 'aberto' or v_pr.analise_motivo is not distinct from 'verificacao'
          or v_pr.ciclo_atual <> v_s.ciclo) then
    raise exception 'status_invalido';
  end if;

  update public.sorteios set resposta = p_resposta, respondida_em = app.agora()
   where id = v_s.id;

  if v_s.tipo = 'publicar' then
    perform app.avaliar_pendente(v_pr.id);
  else
    if p_resposta = 'sim'
       and not exists (select 1 from public.vistos v
                        where v.problema_id = v_pr.id and v.usuario_id = v_uid and v.dia = app.hoje())
       and (select count(*) from public.vistos v where v.usuario_id = v_uid and v.dia = app.hoje())
           < app.cfg('limite_vistos_dia') then
      insert into public.vistos (problema_id, usuario_id, dia, criado_em)
      values (v_pr.id, v_uid, app.hoje(), app.agora())
      on conflict do nothing;
    end if;
    perform app.avaliar_aberto(v_pr.id);
  end if;

  -- regras de observação (a resposta já foi aceita; a trava deste problema está em mãos)
  perform app.checar_regras_na_hora(v_uid, v_pr.id);

  return jsonb_build_object('status', (select pr.status from public.problemas pr where pr.id = v_pr.id));
end;
$$;

create or replace function public.sortear_pergunta(p_user_lat float8, p_user_lng float8) returns jsonb
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_pos geography;
  v_s public.sorteios%rowtype;
  v_c record;
  v_sorteada boolean;
  v_tipo text;
  v_expira timestamptz;
  v_novo boolean;
  v_dias interval := make_interval(days => app.cfg('dias_ampliar_sorteio')::int);
begin
  if v_uid is null then
    return null;
  end if;
  -- validação desligada antes da área: o resultado é o mesmo (null), então a ordem não importa
  if app.cfg('validacao_sorteio') = 0 then
    return null;
  end if;
  if p_user_lat is null or p_user_lng is null then
    raise exception 'localizacao_invalida';
  end if;
  -- fora de Jundiaí: sem pergunta, sem erro
  if not coalesce(app.dentro_da_area(app.ponto_de(p_user_lat, p_user_lng)), false) then
    return null;
  end if;

  -- 1. conta elegível
  if not app.conta_elegivel_sorteio(v_uid) then
    return null;
  end if;

  -- uma chamada por vez por conta: evita duas perguntas abertas e furar a cota do dia
  perform pg_advisory_xact_lock(hashtext('sortear_pergunta:' || v_uid::text));

  -- 2. pergunta aberta: devolve a mesma
  select * into v_s from public.sorteios s
   where s.usuario_id = v_uid and s.sorteada and s.resposta is null and s.expira_em > app.agora()
   order by s.criado_em desc, s.id
   limit 1;
  if found then
    return jsonb_build_object(
      'id', v_s.id, 'problema_id', v_s.problema_id,
      'categoria', (select pr.categoria from public.problemas pr where pr.id = v_s.problema_id),
      'tipo', v_s.tipo, 'expira_em', v_s.expira_em);
  end if;

  -- 3. cota do dia
  if (select count(*) from public.sorteios s
       where s.usuario_id = v_uid and s.sorteada
         and s.criado_em > app.agora() - interval '24 hours')
     >= app.cfg('sorteio_max_dia') then
    return null;
  end if;

  -- 4. candidatos, do mais próximo ao mais longe (com a linha mais recente do par, se houver)
  v_pos := app.ponto_de(p_user_lat, p_user_lng);
  for v_c in
    select pr.id, pr.categoria, pr.status, pr.ciclo_atual, pr.criado_em,
           s.id as sorteio_id, s.criado_em as sorteio_criado_em, s.sorteada as sorteio_sorteada,
           s.resposta as sorteio_resposta, s.expira_em as sorteio_expira_em
      from public.problemas pr
      left join lateral (
        select x.* from public.sorteios x
         where x.usuario_id = v_uid and x.problema_id = pr.id and x.ciclo = pr.ciclo_atual
           and x.tipo = case when pr.status = 'pendente' then 'publicar' else 'continua' end
         order by x.criado_em desc, x.id desc
         limit 1) s on true
     where ST_DWithin(pr.ponto, v_pos, app.cfg('raio_presenca_m'))
       and ((pr.status = 'pendente' and not pr.em_analise)
            or (pr.status = 'aberto' and pr.analise_motivo is distinct from 'verificacao'))
       and not exists (select 1 from public.relatos r
                        where r.problema_id = pr.id and r.ciclo = pr.ciclo_atual
                          and r.usuario_id = v_uid)
       and not exists (select 1 from public.confirmacoes_resolucao c
                        where c.problema_id = pr.id and c.ciclo = pr.ciclo_atual
                          and c.usuario_id = v_uid)
       and (s.id is null or not s.sorteada or pr.status = 'aberto')
       and app.independente(v_uid, pr.id)
     order by ST_Distance(pr.ponto, v_pos), pr.id
  loop
    v_novo := v_c.sorteio_id is null;

    -- 5. par já visto
    if v_c.sorteio_id is not null then
      if v_c.status = 'pendente' then
        -- sorteado como "não": só volta se estiver vencido
        if not ((v_c.sorteio_criado_em < v_c.criado_em + v_dias
                 and v_c.criado_em + v_dias <= app.agora())
                or exists (select 1 from public.relatos r
                            where r.problema_id = v_c.id and r.ciclo = v_c.ciclo_atual
                              and r.criado_em > v_c.sorteio_criado_em
                              and not exists (select 1 from public.sorteios s2
                                               where s2.usuario_id = r.usuario_id
                                                 and s2.problema_id = v_c.id and s2.ciclo = v_c.ciclo_atual)
                              and not app.ligadas(v_uid, r.usuario_id))) then
          continue;
        end if;
      else
        -- continua: nova linha só depois de dias_ampliar_sorteio dias da última, sem pergunta aberta
        if v_c.sorteio_criado_em > app.agora() - v_dias
           or (v_c.sorteio_sorteada and v_c.sorteio_resposta is null
               and v_c.sorteio_expira_em > app.agora()) then
          continue;
        end if;
        v_novo := true;
      end if;
    end if;

    v_sorteada := random() * 100 < app.chance_sorteio(v_uid, v_c.id);
    v_tipo := case when v_c.status = 'pendente' then 'publicar' else 'continua' end;
    v_expira := case when v_sorteada
                     then app.agora() + make_interval(mins => app.cfg('sorteio_validade_min')::int) end;

    if v_novo then
      insert into public.sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, criado_em, expira_em)
      values (v_uid, v_c.id, v_c.ciclo_atual, v_tipo, v_sorteada, app.agora(), v_expira)
      returning * into v_s;
    else
      update public.sorteios
         set sorteada = v_sorteada, criado_em = app.agora(), expira_em = v_expira
       where id = v_c.sorteio_id
      returning * into v_s;
    end if;

    if v_sorteada then
      return jsonb_build_object(
        'id', v_s.id, 'problema_id', v_s.problema_id, 'categoria', v_c.categoria,
        'tipo', v_s.tipo, 'expira_em', v_s.expira_em);
    end if;
  end loop;

  return null;
end;
$$;
