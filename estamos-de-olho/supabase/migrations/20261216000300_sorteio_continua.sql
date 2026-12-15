-- Validação por sorteio, parte 3: checagem contínua dos abertos ("ainda tem isso aqui?") e limpeza.
-- nao_para_analise respostas Não sorteadas seguidas (sem Sim entre elas) põem o aberto em análise
-- com o motivo verificacao; o admin decide se continua, foi resolvido ou era falso.
-- Com validacao_sorteio = 0 o sorteio fica todo desligado (sortear devolve null, responder recusa).

-- ===== dados =====
alter table public.problemas drop constraint problemas_analise_motivo_check;
alter table public.problemas add constraint problemas_analise_motivo_check
  check (analise_motivo in ('publicacao', 'resolucao', 'verificacao'));

-- Momento da última decisão "continua" do admin: só contam os Não respondidos depois dele.
alter table public.problemas add column verificacao_zerada_em timestamptz;

-- Ciclo resolvido pelo admin numa verificação (sem confirmações): o recálculo não o reabre.
alter table public.ciclos add column resolvido_verificacao boolean not null default false;

-- +5 para a resposta sorteada de "continua lá?" que acompanhou o desfecho. Tipo próprio: não
-- colide com o confirmacao_sorteada de publicar do mesmo ciclo.
alter table public.pontos_lancamentos drop constraint pontos_lancamentos_tipo_check;
alter table public.pontos_lancamentos add constraint pontos_lancamentos_tipo_check
  check (tipo in ('relato', 'pioneiro', 'confirmacao', 'estorno_confirmacao', 'confirmacao_sorteada',
                  'verificacao_sorteada'));
create unique index pontos_lancamentos_verificacao_sorteada
  on public.pontos_lancamentos (usuario_id, problema_id, ciclo) where tipo = 'verificacao_sorteada';

-- +5 para cada resposta sorteada igual a p_resposta no ciclo atual: confirmacao_sorteada nas
-- perguntas de publicar, verificacao_sorteada nas de "continua lá?".
-- Conta em observação não ganha pontos novos (como em relatar).
create or replace function app.pontuar_sorteadas(p_problema uuid, p_resposta text, p_tipo text default 'publicar')
returns void
language sql
set search_path = public, app, pg_temp
as $$
  insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  select distinct s.usuario_id, pr.id, pr.ciclo_atual,
         case when p_tipo = 'continua' then 'verificacao_sorteada' else 'confirmacao_sorteada' end,
         5, app.agora()
    from public.problemas pr
    join public.sorteios s on s.problema_id = pr.id and s.ciclo = pr.ciclo_atual
   where pr.id = p_problema and s.tipo = p_tipo and s.sorteada and s.resposta = p_resposta
     and app.conta_valida(s.usuario_id)
  on conflict do nothing
$$;

-- +5 de verificacao_sorteada para as respostas p_resposta de "continua lá?" do ciclo atual dadas
-- depois da última decisão "continua" do admin: as anteriores já foram julgadas por ela e não
-- acompanham um desfecho posterior (senão responder Não sempre valeria a pena).
create function app.pontuar_continua(p_problema uuid, p_resposta text) returns void
language sql
set search_path = public, app, pg_temp
as $$
  insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  select distinct s.usuario_id, pr.id, pr.ciclo_atual, 'verificacao_sorteada', 5, app.agora()
    from public.problemas pr
    join public.sorteios s on s.problema_id = pr.id and s.ciclo = pr.ciclo_atual
   where pr.id = p_problema and s.tipo = 'continua' and s.sorteada and s.resposta = p_resposta
     and s.respondida_em > coalesce(pr.verificacao_zerada_em, '-infinity'::timestamptz)
     and app.conta_valida(s.usuario_id)
  on conflict do nothing
$$;

-- ===== contagem e desfecho de abertos =====

-- Não sorteados seguidos no ciclo atual: respostas 'nao' (de contas válidas) depois do último
-- 'sim' e depois da última decisão "continua" do admin. 'nao_sei' e perguntas sem resposta não
-- quebram a sequência.
create function app.nao_seguidos(p_problema uuid) returns int
language sql stable
set search_path = public, app, pg_temp
as $$
  with r as (
    select s.resposta, s.respondida_em
      from public.problemas pr
      join public.sorteios s on s.problema_id = pr.id and s.ciclo = pr.ciclo_atual
     where pr.id = p_problema and s.tipo = 'continua' and s.sorteada
       and s.resposta in ('sim', 'nao')
       and s.respondida_em > coalesce(pr.verificacao_zerada_em, '-infinity'::timestamptz)
       and app.conta_valida(s.usuario_id)
  )
  select count(*)::int from r
   where r.resposta = 'nao'
     and r.respondida_em > coalesce((select max(x.respondida_em) from r x where x.resposta = 'sim'),
                                    '-infinity'::timestamptz)
$$;

-- Aberto com nao_para_analise Não seguidos: em análise, motivo verificacao. O chamador já travou
-- a linha. Um problema já em análise (por resolução) não muda de motivo.
create function app.avaliar_aberto(p_problema uuid) returns void
language plpgsql
set search_path = public, app, pg_temp
as $$
declare
  v_pr public.problemas%rowtype;
begin
  select * into v_pr from public.problemas pr where pr.id = p_problema;
  if v_pr.id is null or v_pr.status <> 'aberto' or v_pr.em_analise then
    return;
  end if;
  if app.nao_seguidos(p_problema) >= app.cfg('nao_para_analise') then
    update public.problemas set em_analise = true, analise_motivo = 'verificacao' where id = p_problema;
  end if;
end;
$$;

-- Aberto -> resolvido. Igual à versão anterior; com o sorteio ligado, os Não sorteados do ciclo
-- que fecha (que acompanharam o desfecho) ganham +5.
create or replace function app.resolver(p_problema uuid) returns void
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
   where c.problema_id = p_problema and c.ciclo = v_ciclo and c.zerada_em is null and app.conta_valida(pf.id)
  on conflict do nothing;

  if app.cfg('validacao_sorteio') <> 0 then
    perform app.pontuar_continua(p_problema, 'nao');
  end if;
end;
$$;

-- ===== sortear_pergunta: com validacao_sorteio = 0 o sorteio fica desligado =====
-- Mesmo corpo da parte 1, com a checagem da chave.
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
begin
  if v_uid is null then
    return null;
  end if;
  if app.cfg('validacao_sorteio') = 0 then
    return null;
  end if;
  if p_user_lat is null or p_user_lng is null then
    raise exception 'localizacao_invalida';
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

  -- 4. candidatos, do mais próximo ao mais longe
  v_pos := app.ponto_de(p_user_lat, p_user_lng);
  for v_c in
    select pr.id, pr.categoria, pr.status, pr.ciclo_atual, pr.criado_em,
           s.id as sorteio_id, s.criado_em as sorteio_criado_em
      from public.problemas pr
      left join public.sorteios s
        on s.usuario_id = v_uid and s.problema_id = pr.id and s.ciclo = pr.ciclo_atual
       and s.tipo = case when pr.status = 'pendente' then 'publicar' else 'continua' end
     where ST_DWithin(pr.ponto, v_pos, app.cfg('raio_presenca_m'))
       and ((pr.status = 'pendente' and not pr.em_analise)
            or (pr.status = 'aberto' and pr.analise_motivo is distinct from 'verificacao'))
       and not exists (select 1 from public.relatos r
                        where r.problema_id = pr.id and r.ciclo = pr.ciclo_atual
                          and r.usuario_id = v_uid)
       and not exists (select 1 from public.confirmacoes_resolucao c
                        where c.problema_id = pr.id and c.ciclo = pr.ciclo_atual
                          and c.usuario_id = v_uid)
       and (s.id is null or not s.sorteada)
       and app.independente(v_uid, pr.id)
     order by ST_Distance(pr.ponto, v_pos), pr.id
  loop
    -- 5. par já sorteado como "não": só volta se estiver vencido
    if v_c.sorteio_id is not null
       and not (v_c.status = 'pendente'
                and ((v_c.sorteio_criado_em < v_c.criado_em
                                              + make_interval(days => app.cfg('dias_ampliar_sorteio')::int)
                      and v_c.criado_em + make_interval(days => app.cfg('dias_ampliar_sorteio')::int)
                          <= app.agora())
                     or exists (select 1 from public.relatos r
                                 where r.problema_id = v_c.id and r.ciclo = v_c.ciclo_atual
                                   and r.criado_em > v_c.sorteio_criado_em))) then
      continue;
    end if;

    v_sorteada := random() * 100 < app.chance_sorteio(v_uid, v_c.id);
    v_tipo := case when v_c.status = 'pendente' then 'publicar' else 'continua' end;
    v_expira := case when v_sorteada
                     then app.agora() + make_interval(mins => app.cfg('sorteio_validade_min')::int) end;

    if v_c.sorteio_id is null then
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

-- ===== responder_pergunta: ramo "continua lá?" =====
-- Mesmo corpo da parte 2, mais: chave 0 recusa (status_invalido); pergunta continua só vale com o
-- problema aberto, no mesmo ciclo e fora da análise por verificação; um Sim continua também vale
-- como "visto" do dia (como eu_tambem_vi, sem erro se já viu hoje ou passou do limite diário).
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

  -- a pergunta pode ter sido sorteada antes de o problema mudar (publicado por outras respostas,
  -- em análise, expirado, resolvido, reaberto em outro ciclo): a resposta não vale mais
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
      -- regras de observação, como em eu_tambem_vi (a trava deste problema está em mãos)
      if found then
        perform app.checar_regras_na_hora(v_uid, v_pr.id);
      end if;
    end if;
    perform app.avaliar_aberto(v_pr.id);
  end if;

  return jsonb_build_object('status', (select pr.status from public.problemas pr where pr.id = v_pr.id));
end;
$$;

-- ===== admin_decidir_verificacao =====
-- Decide um aberto em análise por verificação:
--   continua:  sai da análise, os Não anteriores deixam de contar, +5 para os Sim sorteados;
--   resolvido: sai da análise, resolve (o recálculo não reabre por falta de confirmações), +5 Não;
--   falso:     sai da análise, expirado com evento, +5 para os Não sorteados.
create function public.admin_decidir_verificacao(p_problema uuid, p_decisao text)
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
  if not v_pr.em_analise or v_pr.analise_motivo is distinct from 'verificacao' or v_pr.status <> 'aberto' then
    raise exception 'nao_em_analise';
  end if;
  if p_decisao is null or p_decisao not in ('continua', 'resolvido', 'falso') then
    raise exception 'decisao_invalida';
  end if;

  update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;

  if p_decisao = 'continua' then
    -- paga os Sim desde a decisão anterior, depois zera a contagem
    perform app.pontuar_continua(p_problema, 'sim');
    update public.problemas set verificacao_zerada_em = app.agora() where id = p_problema;
  elsif p_decisao = 'resolvido' then
    -- app.resolver paga os Não (com o sorteio ligado); aqui de novo para valer com a chave em 0
    -- (on conflict: ninguém ganha duas vezes)
    perform app.resolver(p_problema);
    update public.ciclos set resolvido_verificacao = true
     where problema_id = p_problema and numero = v_pr.ciclo_atual;
    perform app.pontuar_continua(p_problema, 'nao');
  else
    update public.problemas set status = 'expirado' where id = p_problema;
    insert into public.eventos (problema_id, ciclo, tipo, criado_em)
    values (p_problema, v_pr.ciclo_atual, 'expirado', app.agora());
    perform app.pontuar_continua(p_problema, 'nao');
  end if;

  return (select pr.status from public.problemas pr where pr.id = p_problema);
end;
$$;

revoke all on function public.admin_decidir_verificacao(uuid, text) from public;
grant execute on function public.admin_decidir_verificacao(uuid, text) to anon, authenticated;

-- ===== admin_decidir_analise: o motivo verificacao é decidido por admin_decidir_verificacao =====
-- Mesmo corpo da parte 2; recusar aqui marcaria analise_recusada_em e travaria a resolução.
create or replace function public.admin_decidir_analise(p_problema uuid, p_aprovar boolean)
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
  if v_pr.analise_motivo = 'verificacao' then
    raise exception 'motivo_invalido';
  end if;

  update public.problemas
     set em_analise = false, analise_motivo = null,
         analise_recusada_em = case when p_aprovar then analise_recusada_em else app.agora() end
   where id = p_problema;

  if p_aprovar then
    if v_pr.analise_motivo = 'publicacao' then
      if app.cfg('validacao_sorteio') <> 0 then
        if v_pr.status = 'pendente'
           and app.relatores_validos(v_pr.id, v_pr.ciclo_atual) >= 1
           and app.sorteadas(v_pr.id, v_pr.ciclo_atual, 'sim') >= app.cfg('confirmacoes_sorteadas_publicar') then
          perform app.publicar(v_pr.id);
          update public.problemas
             set publicado_sorteio_limiar = app.cfg('confirmacoes_sorteadas_publicar')::int,
                 publicado_sorteio_admin = true
           where id = v_pr.id;
          perform app.pontuar_sorteadas(v_pr.id, 'sim');
        end if;
      elsif v_pr.status = 'pendente'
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

-- ===== admin_listar_em_analise: motivo verificacao, com os Não seguidos =====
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
             when 'verificacao' then app.nao_seguidos(pr.id)
             else app.confirmacoes_validas(pr.id, pr.ciclo_atual) end,
           pr.criado_em
      from public.problemas pr
     where pr.em_analise and pr.status in ('pendente', 'aberto')
     order by pr.criado_em, pr.id;
end;
$$;

-- ===== recálculo (observação, ban, varredura) com a verificação =====
-- Mesmo corpo da parte 2, mais: ciclo resolvido pelo admin numa verificação não reabre; reabrir
-- tira os +5 dos Não sorteados do ciclo; a análise por verificação segue os Não seguidos válidos.
create or replace function app.recalcular_problema(p_problema uuid) returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_pr public.problemas%rowtype;
  v_limiar int;
  v_por_verificacao boolean;
begin
  select * into v_pr from public.problemas where id = p_problema for update;
  if not found then
    return;
  end if;

  if v_pr.status = 'resolvido' then
    select c.limiar_resolucao, c.resolvido_verificacao into v_limiar, v_por_verificacao
      from public.ciclos c where c.problema_id = p_problema and c.numero = v_pr.ciclo_atual;
    -- resolvido pelo admin numa verificação não depende de confirmações
    if not v_por_verificacao
       and app.confirmacoes_validas(p_problema, v_pr.ciclo_atual) < v_limiar then
      update public.problemas set status = 'aberto', resolvido_em = null where id = p_problema;
      update public.ciclos set fim = null, limiar_resolucao = null
       where problema_id = p_problema and numero = v_pr.ciclo_atual;
      delete from public.pontos_lancamentos
       where problema_id = p_problema and ciclo = v_pr.ciclo_atual and tipo = 'confirmacao';
      -- os Não sorteados do ciclo não acompanharam uma resolução que não vale mais
      delete from public.pontos_lancamentos l
       where l.problema_id = p_problema and l.ciclo = v_pr.ciclo_atual and l.tipo = 'verificacao_sorteada'
         and exists (select 1 from public.sorteios s
                      where s.problema_id = p_problema and s.ciclo = v_pr.ciclo_atual
                        and s.tipo = 'continua' and s.usuario_id = l.usuario_id and s.resposta = 'nao');
      delete from public.eventos
       where problema_id = p_problema and ciclo = v_pr.ciclo_atual and tipo = 'resolvido';
      v_pr.status := 'aberto';
    end if;
  end if;

  -- publicado por relatos (regra antiga) segue o limiar de relatos gravado; publicado pelo
  -- sorteio segue a regra do sorteio (ver app.publicacao_sorteada_vale)
  if v_pr.status = 'aberto' and v_pr.ciclo_atual = 1
     and (case when v_pr.publicado_sorteio_limiar is null
               then app.relatores_validos(p_problema, 1) < v_pr.limiar_publicacao
               else not app.publicacao_sorteada_vale(p_problema, v_pr.publicado_sorteio_limiar,
                                                    v_pr.publicado_sorteio_admin) end) then
    update public.problemas set status = 'pendente', publicado_em = null, limiar_publicacao = null,
                                publicado_sorteio_limiar = null, publicado_sorteio_admin = false
     where id = p_problema;
    delete from public.pontos_lancamentos
     where problema_id = p_problema and tipo in ('relato', 'pioneiro');
    if v_pr.publicado_sorteio_limiar is not null then
      delete from public.pontos_lancamentos
       where problema_id = p_problema and ciclo = 1 and tipo = 'confirmacao_sorteada';
    end if;
    delete from public.eventos where problema_id = p_problema and tipo = 'publicado';
    -- pendente não tem verificação de "continua lá?"
    update public.problemas set em_analise = false, analise_motivo = null
     where id = p_problema and analise_motivo = 'verificacao';
    v_pr.status := 'pendente';
  end if;

  -- Caiu abaixo do limiar: não há mais o que analisar. Com o sorteio ligado, o limiar de um
  -- pendente é o das respostas sorteadas (publicar ou empate), não o de relatos.
  if (v_pr.status = 'pendente'
      and (case when app.cfg('validacao_sorteio') = 0
                then app.relatores_validos(p_problema, v_pr.ciclo_atual) < app.cfg('relatos_para_publicar')
                else not app.analise_sorteio_vale(p_problema, v_pr.ciclo_atual) end))
     or (v_pr.status = 'aberto' and v_pr.analise_motivo is distinct from 'verificacao'
         and app.confirmacoes_validas(p_problema, v_pr.ciclo_atual) < app.cfg('confirmacoes_para_resolver')) then
    update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;
  end if;

  -- em verificação: segue em análise só enquanto os Não seguidos válidos atingem o limiar
  if v_pr.status = 'aberto' and v_pr.analise_motivo = 'verificacao'
     and app.nao_seguidos(p_problema) < app.cfg('nao_para_analise') then
    update public.problemas set em_analise = false, analise_motivo = null
     where id = p_problema and analise_motivo = 'verificacao';
  end if;
end;
$$;

-- ===== detalhe_problema: em_verificacao ("moradores disseram que talvez não esteja mais aqui") =====
-- Mesmo corpo da parte 2. Só o motivo verificacao aparece; os outros motivos seguem escondidos.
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
    -- validação por sorteio: "S de limiar" confirmações sorteadas (null com a regra antiga)
    'sorteadas_sim', case when app.cfg('validacao_sorteio') <> 0
                          then app.sorteadas_vis(v_pr.id, v_pr.ciclo_atual) end,
    'limiar_sorteado', case when app.cfg('validacao_sorteio') <> 0
                            then app.cfg('confirmacoes_sorteadas_publicar')::int end,
    -- em análise por verificação: o problema segue no mapa, com o aviso
    'em_verificacao', v_pr.em_analise and coalesce(v_pr.analise_motivo = 'verificacao', false),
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

-- ===== limpeza: rastros de quem passou perto e não foi sorteado (sorteadas ficam: a dispensada não volta) =====
create function app.limpar_sorteios() returns int
language plpgsql
set search_path = public, app, pg_temp
as $$
declare
  v_n int;
begin
  delete from public.sorteios s
   where not s.sorteada and s.resposta is null
     and s.criado_em < app.agora() - make_interval(days => app.cfg('dias_limpar_sorteios')::int);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- pg_cron roda em UTC: 06h30 UTC = 03h30 em São Paulo. Idempotente para db reset repetido.
select cron.unschedule(jobid) from cron.job where jobname = 'limpar-sorteios';
select cron.schedule('limpar-sorteios', '30 6 * * *', 'select app.limpar_sorteios()');
