-- Perguntas que chegam à tela e são medidas (item 09).
-- * sorteios ganha exibida_em (o app marca quando o cartão abre) e dispensada_em ("Agora não").
-- * sortear_pergunta: a pergunta aberta só volta quando a pessoa está no raio de presença do
--   problema; longe dele devolve null, sem criar outra e sem gastar cota. Ela vence sozinha.
-- * admin_metricas_perguntas: contagens agregadas por estado, sem nenhuma coordenada.

alter table public.sorteios
  add column exibida_em timestamptz,
  add column dispensada_em timestamptz;

-- Marca a pergunta da própria conta como exibida. Idempotente: guarda só a primeira vez.
create function public.marcar_pergunta_exibida(p_sorteio_id uuid) returns void
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  update public.sorteios
     set exibida_em = coalesce(exibida_em, app.agora())
   where id = p_sorteio_id and usuario_id = v_uid and sorteada;
  if not found then
    raise exception 'nao_encontrado';
  end if;
end;
$$;

revoke all on function public.marcar_pergunta_exibida(uuid) from public, anon;
grant execute on function public.marcar_pergunta_exibida(uuid) to authenticated;

-- Fechar a pergunta sem responder: ela vence agora e não volta (a cota do dia já foi gasta).
-- Agora também grava dispensada_em (a primeira vez, e só em pergunta sem resposta).
create or replace function public.dispensar_pergunta(p_sorteio_id uuid) returns void
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  update public.sorteios
     set expira_em = least(coalesce(expira_em, app.agora()), app.agora()),
         dispensada_em = case when resposta is null then coalesce(dispensada_em, app.agora())
                              else dispensada_em end
   where id = p_sorteio_id and usuario_id = v_uid and sorteada;
  if not found then
    raise exception 'nao_encontrado';
  end if;
end;
$$;

-- Copiada de 20261217000200_area_checagens.sql; só o passo 2 mudou.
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

  v_pos := app.ponto_de(p_user_lat, p_user_lng);

  -- 2. pergunta aberta: devolve a mesma, se a pessoa está no raio de presença do problema
  -- (o mesmo de responder_pergunta). Longe dele: null, sem criar outra e sem gastar cota;
  -- a pergunta aberta vence sozinha.
  select * into v_s from public.sorteios s
   where s.usuario_id = v_uid and s.sorteada and s.resposta is null and s.expira_em > app.agora()
   order by s.criado_em desc, s.id
   limit 1;
  if found then
    if not exists (select 1 from public.problemas pr
                    where pr.id = v_s.problema_id
                      and ST_DWithin(pr.ponto, v_pos, app.cfg('raio_presenca_m'))) then
      return null;
    end if;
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

-- Métricas das perguntas sorteadas nos últimos p_dias dias (1 a 365), só para admin com aal2.
-- Vencidas: sem resposta, sem dispensa e com expira_em já passado. "Exibidas" só conta a partir
-- desta versão do app (as anteriores nunca marcam). Nenhuma coordenada sai daqui.
create function public.admin_metricas_perguntas(p_dias int default 30) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_desde timestamptz;
begin
  perform app.exigir_admin();
  if p_dias is null or p_dias < 1 or p_dias > 365 then
    raise exception 'parametros_invalidos';
  end if;
  v_desde := app.agora() - make_interval(days => p_dias);
  return (
    select jsonb_build_object(
             'geradas', count(*)::int,
             'exibidas', count(*) filter (where s.exibida_em is not null)::int,
             'respondidas', count(*) filter (where s.resposta is not null)::int,
             'dispensadas', count(*) filter (where s.dispensada_em is not null)::int,
             'vencidas', count(*) filter (where s.resposta is null and s.dispensada_em is null
                                            and s.expira_em <= app.agora())::int,
             'desde', v_desde)
      from public.sorteios s
     where s.sorteada and s.criado_em >= v_desde);
end;
$$;

revoke all on function public.admin_metricas_perguntas(int) from public, anon;
grant execute on function public.admin_metricas_perguntas(int) to authenticated;
