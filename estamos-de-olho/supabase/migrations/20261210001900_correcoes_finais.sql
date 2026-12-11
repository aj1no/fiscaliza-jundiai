-- Correções finais das contas em observação:
--  * contestação de conta em observação não zera as confirmações dos outros nem cria evento;
--    para ela, o detalhe mostra a contestação como se tivesse valido;
--  * relato de conta em observação não reabre problema resolvido nem ganha +10;
--  * problemas_tocados é lido uma vez só (mesma lista para travar e para recalcular);
--  * recálculos pendentes e admin_definir_limiar em ordem de id de problema;
--  * expirados saem da fila de análise; cron de expiração às 06h20 UTC;
--  * varredura ignora candidato de conta liberada (ou banida) depois da coleta.

-- ===== contestação vista pela própria pessoa em observação =====

-- Instante da última contestação do chamador em observação neste problema e ciclo (null se o
-- chamador não está em observação ou não contestou). A contestação dela não vale, mas para ela
-- tudo deve parecer como se tivesse valido.
create function app.contestacao_observada(p_problema uuid, p_ciclo int) returns timestamptz
language sql stable
set search_path = public, pg_temp
as $$
  select max(ct.criado_em)
    from public.contestacoes ct
   where app.e_observado_chamador()
     and ct.problema_id = p_problema and ct.ciclo = p_ciclo and ct.usuario_id = auth.uid()
$$;

-- Confirmações pendentes como o chamador vê. Para quem está em observação e contestou neste
-- ciclo, só contam as confirmações feitas depois da última contestação dela (como se ela tivesse
-- zerado as anteriores), mais a dela se for posterior.
create or replace function app.confirmacoes_validas_vis(p_problema uuid, p_ciclo int) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select case
    when d.desde is null then
      app.confirmacoes_validas(p_problema, p_ciclo)
      + case when app.e_observado_chamador()
                  and exists (select 1 from public.confirmacoes_resolucao c
                               where c.problema_id = p_problema and c.ciclo = p_ciclo
                                 and c.zerada_em is null and c.usuario_id = auth.uid())
             then 1 else 0 end
    else
      (select count(*)::int from public.confirmacoes_resolucao c
        where c.problema_id = p_problema and c.ciclo = p_ciclo and c.zerada_em is null
          and c.criado_em > d.desde and app.conta_valida(c.usuario_id))
      + case when exists (select 1 from public.confirmacoes_resolucao c
                           where c.problema_id = p_problema and c.ciclo = p_ciclo
                             and c.zerada_em is null and c.usuario_id = auth.uid()
                             and c.criado_em > d.desde)
             then 1 else 0 end
  end
  from (select app.contestacao_observada(p_problema, p_ciclo) as desde) d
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

create or replace function public.detalhe_problema(
  p_id uuid,
  p_user_lat float8 default null,
  p_user_lng float8 default null
) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_pr public.problemas%rowtype;
  v_vis boolean;
  v_pos geography;
  v_pendente boolean;
  v_confirmacoes int;
  v_observado boolean := app.e_observado_chamador();
begin
  select * into v_pr from public.problemas pr where pr.id = p_id;
  if not found or v_pr.status = 'expirado'
     or (v_pr.status = 'pendente' and not app.pode_ver_pendentes()) then
    raise exception 'nao_encontrado';
  end if;

  v_pendente := v_pr.status = 'pendente';
  v_vis := app.ponto_visivel(v_pr.status, v_pr.ponto, p_user_lat, p_user_lng);
  v_pos := case when v_vis then v_pr.ponto else app.centro_aproximado(v_pr.id, v_pr.ponto) end;
  v_confirmacoes := case when v_pr.status = 'aberto'
                         then app.confirmacoes_validas_vis(v_pr.id, v_pr.ciclo_atual) else 0 end;

  return jsonb_build_object(
    'id', v_pr.id,
    'categoria', v_pr.categoria,
    'status', v_pr.status,
    'bairro', (select b.nome from public.bairros b where b.id = v_pr.bairro_id),
    'lat', ST_Y(v_pos::geometry),
    'lng', ST_X(v_pos::geometry),
    'aproximado', not v_vis,
    'raio_m', case when v_vis then null else app.cfg('raio_area_pendente_m')::int end,
    'criado_em', v_pr.criado_em,
    'publicado_em', v_pr.publicado_em,
    'resolvido_em', v_pr.resolvido_em,
    'dias_aberto', coalesce(app.dias_aberto(v_pr.id), 0),
    'relatores_total', app.relatores_total_vis(v_pr.id),
    'relatores_ciclo', app.relatores_validos_vis(v_pr.id, v_pr.ciclo_atual),
    'limiar_publicacao', case when v_pendente then app.cfg('relatos_para_publicar')::int
                              else v_pr.limiar_publicacao end,
    'limiar_resolucao', case when v_pr.status = 'resolvido'
                             then (select c.limiar_resolucao from public.ciclos c
                                    where c.problema_id = v_pr.id and c.numero = v_pr.ciclo_atual)
                             else app.cfg('confirmacoes_para_resolver')::int end,
    'confirmacoes_pendentes', v_confirmacoes,
    'vistos_total', app.vistos_total_vis(v_pr.id),
    'visto_ultimo', (select max(v.criado_em) from public.vistos v
                      join public.perfis pf on pf.id = v.usuario_id
                     where v.problema_id = v_pr.id and app.visivel_ao_chamador(pf.id)),
    'fotos', case when v_pendente then '[]'::jsonb else
               coalesce((select jsonb_agg(jsonb_build_object('relato_id', r.id, 'path', r.foto_path)
                                          order by r.criado_em, r.ordem)
                           from public.relatos r
                           join public.perfis pf on pf.id = r.usuario_id
                          where r.problema_id = v_pr.id and r.foto_path is not null
                            and not r.oculto and app.visivel_ao_chamador(pf.id)), '[]'::jsonb) end,
    'descricoes', case when v_pendente then '[]'::jsonb else
               coalesce((select jsonb_agg(jsonb_build_object(
                                   'relato_id', r.id,
                                   'texto', r.descricao,
                                   'apelido', case when pf.excluido then 'conta excluída' else pf.apelido::text end,
                                   'criado_em', r.criado_em) order by r.criado_em, r.ordem)
                           from public.relatos r
                           join public.perfis pf on pf.id = r.usuario_id
                          where r.problema_id = v_pr.id and r.descricao is not null
                            and not r.oculto and app.visivel_ao_chamador(pf.id)), '[]'::jsonb) end,
    -- para quem está em observação, as contestações dela que não geraram evento aparecem como
    -- se tivessem gerado (as que valeram já têm o evento, no mesmo instante)
    'linha_do_tempo', coalesce((select jsonb_agg(jsonb_build_object('tipo', t.tipo, 'em', t.em)
                                                 order by t.em, t.origem, t.id)
                                  from (select e.tipo, e.criado_em as em, 0 as origem, e.id
                                          from public.eventos e where e.problema_id = v_pr.id
                                        union all
                                        select 'contestado', ct.criado_em, 1, null
                                          from public.contestacoes ct
                                         where v_observado and ct.problema_id = v_pr.id
                                           and ct.usuario_id = v_uid
                                           and not exists (select 1 from public.eventos e
                                                            where e.problema_id = ct.problema_id
                                                              and e.ciclo = ct.ciclo
                                                              and e.tipo = 'contestado'
                                                              and e.criado_em = ct.criado_em)) t),
                               '[]'::jsonb),
    'ja_relatei_ciclo', v_uid is not null
                        and exists (select 1 from public.relatos r
                                     where r.problema_id = v_pr.id and r.ciclo = v_pr.ciclo_atual
                                       and r.usuario_id = v_uid),
    'ja_confirmei', v_uid is not null
                    and exists (select 1 from public.confirmacoes_resolucao c
                                 where c.problema_id = v_pr.id and c.ciclo = v_pr.ciclo_atual
                                   and c.usuario_id = v_uid and c.zerada_em is null),
    'pode_contestar_hoje', v_uid is not null and v_confirmacoes > 0
                           and not exists (select 1 from public.contestacoes ct
                                            where ct.problema_id = v_pr.id and ct.usuario_id = v_uid
                                              and ct.dia = app.hoje())
  );
end;
$$;

-- ===== relatar: conta em observação não reabre nem ganha +10 =====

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
    -- pendente está sempre no ciclo 1
    if app.relatores_validos(v_problema.id, v_problema.ciclo_atual) >= app.cfg('relatos_para_publicar') then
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

-- ===== problemas tocados: uma leitura, a mesma lista para travar e recalcular =====

create or replace function app.colocar_em_observacao(
  p_usuario uuid, p_regra text, p_detalhe jsonb, p_problema_travado uuid default null
) returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_mudou boolean;
  v_problemas uuid[];
  v_problema uuid;
  v_outros boolean := false;
begin
  insert into public.sinais_suspeita (usuario_id, regra, detalhe, criado_em)
  values (p_usuario, p_regra, coalesce(p_detalhe, '{}'::jsonb), app.agora());

  if not exists (select 1 from public.perfis pf
                  where pf.id = p_usuario and not pf.em_observacao and not pf.banido) then
    return false;
  end if;

  select coalesce(array_agg(t order by t), '{}') into v_problemas from app.problemas_tocados(p_usuario) t;

  if p_problema_travado is null then
    -- problemas primeiro, depois a conta
    foreach v_problema in array v_problemas loop
      perform 1 from public.problemas pr where pr.id = v_problema for update;
    end loop;
  else
    v_outros := exists (select 1 from unnest(v_problemas) t where t <> p_problema_travado);
  end if;

  update public.perfis
     set em_observacao = true, observacao_desde = app.agora(),
         recalculo_pendente = (p_problema_travado is not null and v_outros)
   where id = p_usuario and not em_observacao and not banido;
  v_mudou := found;
  if not v_mudou then
    return false;
  end if;

  if p_problema_travado is null then
    foreach v_problema in array v_problemas loop
      perform app.recalcular_problema(v_problema);
    end loop;
  else
    perform app.recalcular_problema(p_problema_travado);
  end if;
  return true;
end;
$$;

create or replace function public.admin_liberar(p_usuario uuid) returns int
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_em boolean;
  v_problemas uuid[];
  v_problema uuid;
  v_pr public.problemas%rowtype;
  v_mudou int := 0;
begin
  perform app.exigir_admin();
  select pf.em_observacao into v_em from public.perfis pf where pf.id = p_usuario;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  if not v_em then
    raise exception 'nao_em_observacao';
  end if;

  -- problemas primeiro (por id), depois a conta; a mesma lista é usada depois
  select coalesce(array_agg(t order by t), '{}') into v_problemas from app.problemas_tocados(p_usuario) t;
  foreach v_problema in array v_problemas loop
    perform 1 from public.problemas pr where pr.id = v_problema for update;
  end loop;

  update public.perfis set em_observacao = false, liberada_em = app.agora()
   where id = p_usuario and em_observacao;
  if not found then
    raise exception 'nao_em_observacao';
  end if;

  foreach v_problema in array v_problemas loop
    select * into v_pr from public.problemas pr where pr.id = v_problema;
    if v_pr.status = 'pendente'
       and app.relatores_validos(v_pr.id, v_pr.ciclo_atual) >= app.cfg('relatos_para_publicar') then
      if app.tentar_publicar(v_pr.id) then
        v_mudou := v_mudou + 1;
      end if;
    elsif v_pr.status = 'aberto'
          and app.confirmacoes_validas(v_pr.id, v_pr.ciclo_atual) >= app.cfg('confirmacoes_para_resolver') then
      if app.tentar_resolver(v_pr.id) then
        v_mudou := v_mudou + 1;
      end if;
    end if;
  end loop;
  return v_mudou;
end;
$$;

create or replace function public.admin_banir(p_usuario uuid) returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_problemas uuid[];
  v_problema uuid;
begin
  perform app.exigir_admin();
  if not exists (select 1 from public.perfis pf where pf.id = p_usuario) then
    raise exception 'nao_encontrado';
  end if;
  -- problemas primeiro (por id), depois a conta; a mesma lista é usada depois
  select coalesce(array_agg(t order by t), '{}') into v_problemas from app.problemas_tocados(p_usuario) t;
  foreach v_problema in array v_problemas loop
    perform 1 from public.problemas pr where pr.id = v_problema for update;
  end loop;
  update public.perfis set banido = true, em_observacao = false, recalculo_pendente = false
   where id = p_usuario;
  delete from public.pontos_lancamentos where usuario_id = p_usuario;
  foreach v_problema in array v_problemas loop
    perform app.recalcular_problema(v_problema);
  end loop;
end;
$$;

-- ===== recálculos em ordem de id de problema =====

-- Uma lista única (sem repetição, por id) dos problemas de todas as contas marcadas.
create or replace function app.processar_recalculos_pendentes() returns int
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_contas uuid[];
  v_problemas uuid[];
  v_problema uuid;
begin
  select coalesce(array_agg(pf.id order by pf.id), '{}') into v_contas
    from public.perfis pf where pf.recalculo_pendente;
  select coalesce(array_agg(distinct t order by t), '{}') into v_problemas
    from unnest(v_contas) c, app.problemas_tocados(c) t;
  foreach v_problema in array v_problemas loop
    perform app.recalcular_problema(v_problema);
  end loop;
  update public.perfis set recalculo_pendente = false where id = any (v_contas);
  return coalesce(array_length(v_contas, 1), 0);
end;
$$;

create or replace function public.admin_definir_limiar(p_chave text, p_valor int) returns int
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_antigo numeric;
  v_id uuid;
  v_mudou int := 0;
begin
  v_uid := app.exigir_admin();
  if p_chave is null or p_chave not in ('relatos_para_publicar', 'confirmacoes_para_resolver')
     or p_valor is null or p_valor not between 2 and 50 then
    raise exception 'config_invalida';
  end if;

  -- uma mudança de limiar por vez
  perform pg_advisory_xact_lock(hashtext('admin_limiar'));

  select c.valor into v_antigo from public.config c where c.chave = p_chave for update;
  update public.config set valor = p_valor where chave = p_chave;
  insert into public.config_historico (chave, valor_antigo, valor_novo, alterado_por, alterado_em)
  values (p_chave, v_antigo, p_valor, v_uid, app.agora());

  -- ordem de id: a mesma ordem de travas de problemas do resto do sistema
  if p_chave = 'relatos_para_publicar' then
    for v_id in
      select pr.id from public.problemas pr
       where pr.status = 'pendente' and app.relatores_validos(pr.id, 1) >= p_valor
       order by pr.id
    loop
      -- trava e confere de novo: um relato concorrente pode ter publicado antes
      perform 1 from public.problemas pr where pr.id = v_id and pr.status = 'pendente' for update;
      if found and app.relatores_validos(v_id, 1) >= p_valor then
        if app.tentar_publicar(v_id) then
          v_mudou := v_mudou + 1;
        end if;
      end if;
    end loop;
  else
    for v_id in
      select pr.id from public.problemas pr
       where pr.status = 'aberto' and app.confirmacoes_validas(pr.id, pr.ciclo_atual) >= p_valor
       order by pr.id
    loop
      perform 1 from public.problemas pr where pr.id = v_id and pr.status = 'aberto' for update;
      if found and app.confirmacoes_validas(v_id, (select ciclo_atual from public.problemas where id = v_id)) >= p_valor then
        if app.tentar_resolver(v_id) then
          v_mudou := v_mudou + 1;
        end if;
      end if;
    end loop;
  end if;

  return v_mudou;
end;
$$;

-- ===== expirados saem da fila de análise =====

create or replace function app.expirar_pendentes() returns int
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_n int;
begin
  with exp as (
    update public.problemas
       set status = 'expirado', em_analise = false, analise_motivo = null
     where status = 'pendente'
       and criado_em < app.agora() - make_interval(days => app.cfg('dias_expirar_pendente')::int)
    returning id, ciclo_atual
  ), ev as (
    insert into public.eventos (problema_id, ciclo, tipo, criado_em)
    select id, ciclo_atual, 'expirado', app.agora() from exp
  )
  select count(*)::int into v_n from exp;
  return v_n;
end;
$$;

create or replace function public.admin_listar_em_analise()
returns table (problema_id uuid, categoria public.categoria, bairro text, motivo text,
               contribuicoes int, criado_em timestamptz)
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_admin();
  return query
    select pr.id, pr.categoria,
           (select b.nome from public.bairros b where b.id = pr.bairro_id),
           pr.analise_motivo,
           case pr.analise_motivo
             when 'publicacao' then app.relatores_validos(pr.id, pr.ciclo_atual)
             else app.confirmacoes_validas(pr.id, pr.ciclo_atual) end,
           pr.criado_em
      from public.problemas pr
     where pr.em_analise and pr.status in ('pendente', 'aberto')
     order by pr.criado_em, pr.id;
end;
$$;

create or replace function public.admin_resumo() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  if not exists (select 1 from public.perfis pf
                  where pf.id = auth.uid() and pf.admin and not pf.banido and not pf.excluido) then
    return null;
  end if;
  return jsonb_build_object(
    'observacao', (select count(*)::int from public.perfis where em_observacao),
    'em_analise', (select count(*)::int from public.problemas
                    where em_analise and status in ('pendente', 'aberto')));
end;
$$;

-- pg_cron roda em UTC: 06h20 UTC = 03h20 em São Paulo (fora do minuto da varredura de 15 min).
select cron.unschedule(jobid) from cron.job where jobname = 'expirar-pendentes';
select cron.schedule('expirar-pendentes', '20 6 * * *', 'select app.expirar_pendentes()');

-- ===== varredura: candidato velho não repesca conta liberada depois da coleta =====

drop function app.aplicar_candidato(jsonb);

-- Aplica um candidato, a menos que: a conta tenha sido banida, ou liberada depois de
-- p_coletado (instante da coleta dos candidatos); ou a mesma regra já tenha sinal para a mesma
-- conta e o mesmo problema(s). Devolve true se a conta entrou em observação agora.
create function app.aplicar_candidato(p_candidato jsonb, p_coletado timestamptz default null)
returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_conta uuid := (p_candidato->>'conta')::uuid;
  v_chave text := case p_candidato->>'regra' when 'grupinho' then 'problemas' else 'problema' end;
begin
  if exists (select 1 from public.perfis pf
              where pf.id = v_conta
                and (pf.banido or (p_coletado is not null and pf.liberada_em > p_coletado))) then
    return false;
  end if;
  if exists (select 1 from public.sinais_suspeita s
              where s.usuario_id = v_conta and s.regra = p_candidato->>'regra'
                and s.detalhe -> v_chave = p_candidato->'detalhe' -> v_chave) then
    return false;
  end if;
  return app.colocar_em_observacao(v_conta, p_candidato->>'regra', p_candidato->'detalhe');
end;
$$;

-- Devolve quantas contas entraram em observação. Tudo na mesma transação (usado nos testes).
create or replace function app.varrer_suspeitas() returns int
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_coletado timestamptz := app.agora();
  v_candidatos jsonb;
  v_c jsonb;
  v_entraram int := 0;
begin
  select coalesce(jsonb_agg(to_jsonb(c)), '[]') into v_candidatos from app.candidatos_varredura() c;
  for v_c in select e from jsonb_array_elements(v_candidatos) e loop
    if app.aplicar_candidato(v_c, v_coletado) then
      v_entraram := v_entraram + 1;
    end if;
  end loop;
  return v_entraram;
end;
$$;

-- Entrada do cron: mesma varredura, mas com um COMMIT por conta, para soltar as travas de
-- problemas a cada conta (nenhuma conta espera por travas de outra).
-- Sem cláusula SET (um procedimento com SET não pode fazer COMMIT): o search_path é fixado
-- logo no início, para a sessão do cron, e tudo aqui é qualificado.
create or replace procedure app.rodar_varredura()
language plpgsql
as $$
declare
  v_coletado timestamptz;
  v_candidatos jsonb;
  v_c jsonb;
begin
  perform pg_catalog.set_config('search_path', 'pg_catalog, public, pg_temp', false);
  perform app.processar_recalculos_pendentes();
  commit;
  v_coletado := app.agora();
  select coalesce(jsonb_agg(to_jsonb(c)), '[]') into v_candidatos from app.candidatos_varredura() c;
  for v_c in select e from jsonb_array_elements(v_candidatos) e loop
    perform app.aplicar_candidato(v_c, v_coletado);
    commit;
  end loop;
end;
$$;
