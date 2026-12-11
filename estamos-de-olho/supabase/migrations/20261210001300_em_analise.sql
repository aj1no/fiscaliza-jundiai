-- Contas em observação: problemas em análise. Quando só contas novas (com base de contas antigas
-- suficiente) fazem um problema atingir o limiar, ele fica em análise até uma conta antiga
-- contribuir ou um admin decidir. A marca nunca aparece para o público.

-- A regra só vale quando já existe base de contas antigas para dar contraponto.
create function app.regra_conta_nova_ativa() returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select app.cfg('obs_conta_nova_dias') > 0
     and (select count(*) from public.perfis pf
           where app.conta_valida(pf.id) and not pf.excluido
             and pf.criado_em <= app.agora() - make_interval(days => app.cfg('obs_conta_nova_dias')::int))
         >= app.cfg('obs_base_contas_antigas')
$$;

-- Todas as contribuições válidas do ciclo atual vêm de contas novas.
create function app.so_contas_novas(p_problema uuid, p_motivo text) returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select not exists (
    select 1
      from public.problemas pr
      join lateral (
        select r.usuario_id from public.relatos r
         where p_motivo = 'publicacao' and r.problema_id = pr.id and r.ciclo = pr.ciclo_atual
        union all
        select c.usuario_id from public.confirmacoes_resolucao c
         where p_motivo = 'resolucao' and c.problema_id = pr.id and c.ciclo = pr.ciclo_atual
           and c.zerada_em is null
      ) x on true
      join public.perfis pf on pf.id = x.usuario_id
     where pr.id = p_problema and app.conta_valida(pf.id)
       and pf.criado_em <= app.agora() - make_interval(days => app.cfg('obs_conta_nova_dias')::int)
  )
$$;

-- Há contribuição válida do ciclo atual feita depois da última recusa?
create function app.contribuicao_apos_recusa(p_problema uuid, p_motivo text) returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.problemas pr
      join lateral (
        select r.usuario_id, r.criado_em from public.relatos r
         where p_motivo = 'publicacao' and r.problema_id = pr.id and r.ciclo = pr.ciclo_atual
        union all
        select c.usuario_id, c.criado_em from public.confirmacoes_resolucao c
         where p_motivo = 'resolucao' and c.problema_id = pr.id and c.ciclo = pr.ciclo_atual
           and c.zerada_em is null
      ) x on true
     where pr.id = p_problema and app.conta_valida(x.usuario_id)
       and x.criado_em > pr.analise_recusada_em
  )
$$;

-- Limiar de publicação atingido: publica, ou põe em análise. O chamador já travou a linha.
create function app.tentar_publicar(p_problema uuid) returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_recusada timestamptz;
begin
  select pr.analise_recusada_em into v_recusada from public.problemas pr where pr.id = p_problema;
  if v_recusada is not null and not app.contribuicao_apos_recusa(p_problema, 'publicacao') then
    return false;
  end if;
  if app.regra_conta_nova_ativa() and app.so_contas_novas(p_problema, 'publicacao') then
    update public.problemas set em_analise = true, analise_motivo = 'publicacao' where id = p_problema;
    return false;
  end if;
  update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;
  perform app.publicar(p_problema);
  return true;
end;
$$;

-- Limiar de resolução atingido: resolve, ou põe em análise. O chamador já travou a linha.
create function app.tentar_resolver(p_problema uuid) returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_recusada timestamptz;
begin
  select pr.analise_recusada_em into v_recusada from public.problemas pr where pr.id = p_problema;
  if v_recusada is not null and not app.contribuicao_apos_recusa(p_problema, 'resolucao') then
    return false;
  end if;
  if app.regra_conta_nova_ativa() and app.so_contas_novas(p_problema, 'resolucao') then
    update public.problemas set em_analise = true, analise_motivo = 'resolucao' where id = p_problema;
    return false;
  end if;
  update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;
  perform app.resolver(p_problema);
  return true;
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

  -- 9.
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
    return 'resolvido'::public.status_problema;
  end if;
  return v_problema.status;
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

  if p_chave = 'relatos_para_publicar' then
    for v_id in
      select pr.id from public.problemas pr
       where pr.status = 'pendente' and app.relatores_validos(pr.id, 1) >= p_valor
       order by pr.criado_em, pr.id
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
       order by pr.criado_em, pr.id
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
create or replace function app.recalcular_problema(p_problema uuid) returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_pr public.problemas%rowtype;
  v_limiar int;
begin
  select * into v_pr from public.problemas where id = p_problema for update;
  if not found then
    return;
  end if;

  if v_pr.status = 'resolvido' then
    select c.limiar_resolucao into v_limiar
      from public.ciclos c where c.problema_id = p_problema and c.numero = v_pr.ciclo_atual;
    if app.confirmacoes_validas(p_problema, v_pr.ciclo_atual) < v_limiar then
      update public.problemas set status = 'aberto', resolvido_em = null where id = p_problema;
      update public.ciclos set fim = null, limiar_resolucao = null
       where problema_id = p_problema and numero = v_pr.ciclo_atual;
      delete from public.pontos_lancamentos
       where problema_id = p_problema and ciclo = v_pr.ciclo_atual and tipo = 'confirmacao';
      delete from public.eventos
       where problema_id = p_problema and ciclo = v_pr.ciclo_atual and tipo = 'resolvido';
      v_pr.status := 'aberto';
    end if;
  end if;

  if v_pr.status = 'aberto' and v_pr.ciclo_atual = 1
     and app.relatores_validos(p_problema, 1) < v_pr.limiar_publicacao then
    update public.problemas set status = 'pendente', publicado_em = null, limiar_publicacao = null
     where id = p_problema;
    delete from public.pontos_lancamentos
     where problema_id = p_problema and tipo in ('relato', 'pioneiro');
    delete from public.eventos where problema_id = p_problema and tipo = 'publicado';
    v_pr.status := 'pendente';
  end if;

  -- Caiu abaixo do limiar: não há mais o que analisar.
  if (v_pr.status = 'pendente'
      and app.relatores_validos(p_problema, v_pr.ciclo_atual) < app.cfg('relatos_para_publicar'))
     or (v_pr.status = 'aberto'
         and app.confirmacoes_validas(p_problema, v_pr.ciclo_atual) < app.cfg('confirmacoes_para_resolver')) then
    update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;
  end if;
end;
$$;

-- ===== admin: fila de análise =====
create function public.admin_listar_em_analise()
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
     where pr.em_analise
     order by pr.criado_em, pr.id;
end;
$$;

-- Aprovar confere o limiar atual e publica/resolve sem a regra; se não atinge mais, só limpa a marca.
-- Recusar limpa a marca e guarda o instante: só uma contribuição nova recoloca em análise.
create function public.admin_decidir_analise(p_problema uuid, p_aprovar boolean)
returns public.status_problema
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_pr public.problemas%rowtype;
begin
  perform app.exigir_admin();
  select * into v_pr from public.problemas pr where pr.id = p_problema for update;
  if v_pr.id is null then
    raise exception 'nao_encontrado';
  end if;
  if not v_pr.em_analise then
    raise exception 'nao_em_analise';
  end if;

  update public.problemas
     set em_analise = false, analise_motivo = null,
         analise_recusada_em = case when p_aprovar then analise_recusada_em else app.agora() end
   where id = p_problema;

  if p_aprovar then
    if v_pr.analise_motivo = 'publicacao' then
      if v_pr.status = 'pendente'
         and app.relatores_validos(v_pr.id, v_pr.ciclo_atual) >= app.cfg('relatos_para_publicar') then
        perform app.publicar(v_pr.id);
      end if;
    elsif v_pr.status = 'aberto'
          and app.confirmacoes_validas(v_pr.id, v_pr.ciclo_atual) >= app.cfg('confirmacoes_para_resolver') then
      perform app.resolver(v_pr.id);
    end if;
  end if;

  return (select pr.status from public.problemas pr where pr.id = p_problema);
end;
$$;

revoke all on function public.admin_listar_em_analise() from public;
grant execute on function public.admin_listar_em_analise() to anon, authenticated;
revoke all on function public.admin_decidir_analise(uuid, boolean) from public;
grant execute on function public.admin_decidir_analise(uuid, boolean) to anon, authenticated;
