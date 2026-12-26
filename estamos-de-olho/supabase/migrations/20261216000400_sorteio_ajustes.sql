-- Validação por sorteio, parte 4: ajustes da revisão final.
--   1. respostas sorteadas contam como contribuição para as regras anti-fraude (independência,
--      grupinho, contas em sequência, rajada) e toda resposta passa pelas regras na hora;
--   2. chance dobrada tem teto escondido; relato novo só re-sorteia o par em condições;
--   3. "era falso" tira os pontos do problema, fecha o ciclo e registra sinal de suspeita;
--   5. "continua lá?" pode perguntar de novo a mesma conta depois de dias_ampliar_sorteio;
--   M3. confirmação de contas novas não tira um aberto da verificação;
--   M4. o recálculo também põe um aberto em verificação;
--   M5. a limpeza apaga respostas antigas de problemas encerrados ou de outro ciclo.
-- Com validacao_sorteio = 0 nada muda (não há respostas sorteadas nem verificação).

-- ===== dados =====

insert into public.config (chave, valor) values ('sorteio_chance_max_pct', 75);

drop policy config_leitura on public.config;
create policy config_leitura on public.config for select to anon, authenticated
  using (chave not like 'obs\_%'
         and chave not in ('sorteio_chance_pct', 'sorteio_max_dia', 'sorteio_validade_min',
                           'nao_para_descartar', 'nao_para_analise', 'dias_ampliar_sorteio',
                           'dias_limpar_sorteios', 'sorteio_chance_max_pct'));

-- Sinal sem observação automática: relatou ou disse Sim num problema que o admin julgou falso.
alter table public.sinais_suspeita drop constraint sinais_suspeita_regra_check;
alter table public.sinais_suspeita add constraint sinais_suspeita_regra_check
  check (regra in ('rajada', 'confirmacao_em_massa', 'grupinho', 'contas_em_sequencia', 'problema_falso'));

-- Publicar: uma linha por (conta, problema, ciclo). "Continua lá?": várias ao longo do tempo
-- (uma nova a cada dias_ampliar_sorteio dias, no máximo); as respondidas nunca mudam.
alter table public.sorteios drop constraint sorteios_usuario_id_problema_id_ciclo_tipo_key;
create unique index sorteios_publicar_unico
  on public.sorteios (usuario_id, problema_id, ciclo, tipo) where tipo = 'publicar';
create index sorteios_usuario_problema_idx on public.sorteios (usuario_id, problema_id, ciclo, tipo, criado_em);

-- ===== 1. independência e regras anti-fraude com as respostas sorteadas =====

-- Duas contas têm sinal de ligação: criadas até obs_seq_minutos uma da outra, ou contribuíram
-- (relato ou resposta sorteada) juntas em obs_grupo_problemas ou mais problemas distintos.
create function app.ligadas(p_a uuid, p_b uuid) returns boolean
language sql stable
set search_path = public, app, pg_temp
as $$
  select exists (select 1 from public.perfis a join public.perfis b on b.id = p_b
                  where a.id = p_a
                    and abs(extract(epoch from a.criado_em - b.criado_em)) <= app.cfg('obs_seq_minutos') * 60)
      or (select count(*)
            from (select r.problema_id from public.relatos r where r.usuario_id = p_a
                  union
                  select s.problema_id from public.sorteios s
                   where s.usuario_id = p_a and s.sorteada and s.resposta is not null) ca
            join (select r.problema_id from public.relatos r where r.usuario_id = p_b
                  union
                  select s.problema_id from public.sorteios s
                   where s.usuario_id = p_b and s.sorteada and s.resposta is not null) cb
              on cb.problema_id = ca.problema_id)
         >= app.cfg('obs_grupo_problemas')
$$;

-- Falso quando a conta tem sinal de ligação com algum relator do ciclo atual do problema.
create or replace function app.independente(p_usuario uuid, p_problema uuid) returns boolean
language sql stable
set search_path = public, app, pg_temp
as $$
  select not exists (
    select 1
      from public.problemas pr
      join public.relatos r on r.problema_id = pr.id and r.ciclo = pr.ciclo_atual
     where pr.id = p_problema
       and r.usuario_id <> p_usuario
       and app.ligadas(p_usuario, r.usuario_id)
  )
$$;

-- Regras na hora: a rajada passa a contar também as respostas sorteadas.
create or replace function app.checar_regras_na_hora(p_usuario uuid, p_problema_travado uuid default null)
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

  -- rajada: todas as ações (relato, visto, confirmação, contestação, resposta sorteada)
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
       + (select count(*) from public.sorteios x
           where x.usuario_id = p_usuario and x.resposta is not null and x.respondida_em > v_desde
             and x.respondida_em >= app.agora() - make_interval(mins => app.cfg('obs_rajada_minutos')::int))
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

-- Varredura: as respostas sorteadas entram no conjunto de contribuições (grupinho e contas em
-- sequência), no instante em que foram respondidas.
create or replace function app.candidatos_varredura()
returns table (conta uuid, regra text, detalhe jsonb)
language sql stable
set search_path = public, pg_temp
as $$
  with contrib as materialized (
    select x.usuario_id, x.problema_id, x.t, pf.criado_em
      from (
        select r.usuario_id, r.problema_id, r.criado_em as t from public.relatos r
        union all
        select c.usuario_id, c.problema_id, c.criado_em from public.confirmacoes_resolucao c
        union all
        select s.usuario_id, s.problema_id, s.respondida_em from public.sorteios s
         where s.sorteada and s.resposta is not null
      ) x
      join public.perfis pf on pf.id = x.usuario_id
     where app.conta_valida(x.usuario_id)
       and x.t >= app.agora() - make_interval(days => app.cfg('obs_janela_dias')::int)
       and (pf.liberada_em is null or x.t > pf.liberada_em)
  ),
  grupos as (
    select a.usuario_id as ua, b.usuario_id as ub,
           to_jsonb(array_agg(distinct a.problema_id::text order by a.problema_id::text)) as problemas
      from contrib a
      join contrib b
        on a.problema_id = b.problema_id and a.usuario_id < b.usuario_id
       and abs(extract(epoch from a.t - b.t)) < app.cfg('obs_grupo_minutos') * 60
     group by a.usuario_id, b.usuario_id
    having count(distinct a.problema_id) >= app.cfg('obs_grupo_problemas')::int
  ),
  grupinho as (
    select ua as conta, 'grupinho' as regra,
           jsonb_build_object('com', ub, 'problemas', problemas) as detalhe from grupos
    union all
    select ub, 'grupinho', jsonb_build_object('com', ua, 'problemas', problemas) from grupos
  ),
  primeira as (
    select usuario_id, problema_id, criado_em, min(t) as t
      from contrib group by usuario_id, problema_id, criado_em
  ),
  janela_criacao as (
    select p.problema_id, p.usuario_id as ancora, p.criado_em as ancora_criado,
           q.usuario_id as membro, q.t
      from primeira p
      join primeira q
        on q.problema_id = p.problema_id
       and q.criado_em >= p.criado_em
       and q.criado_em <= p.criado_em + make_interval(mins => app.cfg('obs_seq_minutos')::int)
  ),
  subconjuntos as (
    select r.problema_id, r.ancora, r.ancora_criado, r.t as inicio,
           array_agg(m.membro order by m.membro) as contas
      from janela_criacao r
      join janela_criacao m
        on m.problema_id = r.problema_id and m.ancora = r.ancora
       and m.t >= r.t and m.t <= r.t + interval '24 hours'
     group by r.problema_id, r.ancora, r.ancora_criado, r.t
    having count(*) >= app.cfg('obs_seq_contas')::int
  ),
  sequencia as (
    select distinct on (c, s.problema_id)
           c as conta, 'contas_em_sequencia' as regra,
           jsonb_build_object('contas', to_jsonb(s.contas), 'problema', s.problema_id) as detalhe
      from subconjuntos s, unnest(s.contas) as c
     order by c, s.problema_id, s.ancora_criado, s.inicio, s.ancora
  )
  select t.conta, t.regra, t.detalhe
    from (select * from grupinho union all select * from sequencia) t
   order by t.conta, t.regra
$$;

-- ===== 2. chance com teto =====
-- Pendente parado há dias_ampliar_sorteio dias: 100. Conta com mais de 30 dias e algum relato que
-- rendeu pontos: o dobro, até sorteio_chance_max_pct (nunca menos que a chance normal).
create or replace function app.chance_sorteio(p_usuario uuid, p_problema uuid) returns int
language sql stable
set search_path = public, app, pg_temp
as $$
  select case
    when exists (select 1 from public.problemas pr
                  where pr.id = p_problema and pr.status = 'pendente'
                    and app.agora() - pr.criado_em
                        >= make_interval(days => app.cfg('dias_ampliar_sorteio')::int))
      then 100
    when exists (select 1 from public.perfis pf
                  where pf.id = p_usuario and pf.criado_em < app.agora() - interval '30 days')
     and exists (select 1 from public.pontos_lancamentos l
                  where l.usuario_id = p_usuario and l.tipo = 'relato')
      then greatest(0, least(100, greatest(app.cfg('sorteio_chance_pct')::int,
                                           least(app.cfg('sorteio_chance_max_pct')::int,
                                                 app.cfg('sorteio_chance_pct')::int * 2))))
    else greatest(0, least(100, app.cfg('sorteio_chance_pct')::int))
  end
$$;

-- ===== sortear_pergunta =====
-- Mesmo corpo da parte 3, mais:
--   * pendente não sorteado: relato novo só re-sorteia o par se o autor do relato não tinha
--     linha de sorteio no problema/ciclo e não tem ligação com quem é perguntado;
--   * aberto: olha a linha "continua" mais recente do par; se ela tem dias_ampliar_sorteio dias
--     ou mais (e não é pergunta aberta), o par ganha uma linha nova e um sorteio novo.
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

-- ===== responder_pergunta: toda resposta passa pelas regras na hora =====
-- Mesmo corpo da parte 3; as regras na hora rodam depois de qualquer resposta gravada (a trava
-- do problema está em mãos: p_problema_travado).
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

-- ===== 5. pontos de "continua lá?" pela resposta mais recente de cada conta =====
-- Com várias perguntas à mesma conta no ciclo, vale a última resposta dela depois da última
-- decisão "continua" do admin.
create or replace function app.pontuar_continua(p_problema uuid, p_resposta text) returns void
language sql
set search_path = public, app, pg_temp
as $$
  insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  select u.usuario_id, pr.id, pr.ciclo_atual, 'verificacao_sorteada', 5, app.agora()
    from public.problemas pr
    join lateral (
      select distinct on (s.usuario_id) s.usuario_id, s.resposta
        from public.sorteios s
       where s.problema_id = pr.id and s.ciclo = pr.ciclo_atual and s.tipo = 'continua'
         and s.sorteada and s.resposta is not null
         and s.respondida_em > coalesce(pr.verificacao_zerada_em, '-infinity'::timestamptz)
       order by s.usuario_id, s.respondida_em desc, s.id desc
    ) u on true
   where pr.id = p_problema and u.resposta = p_resposta
     and app.conta_valida(u.usuario_id)
  on conflict do nothing
$$;

-- ===== 3. admin_decidir_verificacao: "era falso" desfaz os ganhos do problema =====
-- Mesmo corpo da parte 3; no falso, além de expirar: fecha o ciclo, tira os pontos de relato,
-- pioneiro e confirmacao_sorteada (como o recálculo ao despublicar) e registra o sinal
-- problema_falso (sem observação automática) para os relatores e os Sim sorteados do ciclo.
create or replace function public.admin_decidir_verificacao(p_problema uuid, p_decisao text)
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
    perform app.pontuar_continua(p_problema, 'sim');
    update public.problemas set verificacao_zerada_em = app.agora() where id = p_problema;
  elsif p_decisao = 'resolvido' then
    perform app.resolver(p_problema);
    update public.ciclos set resolvido_verificacao = true
     where problema_id = p_problema and numero = v_pr.ciclo_atual;
    perform app.pontuar_continua(p_problema, 'nao');
  else
    update public.problemas set status = 'expirado' where id = p_problema;
    update public.ciclos set fim = app.agora()
     where problema_id = p_problema and numero = v_pr.ciclo_atual;
    insert into public.eventos (problema_id, ciclo, tipo, criado_em)
    values (p_problema, v_pr.ciclo_atual, 'expirado', app.agora());
    perform app.pontuar_continua(p_problema, 'nao');
    delete from public.pontos_lancamentos
     where problema_id = p_problema and tipo in ('relato', 'pioneiro', 'confirmacao_sorteada');
    insert into public.sinais_suspeita (usuario_id, regra, detalhe, criado_em)
    select x.usuario_id, 'problema_falso', jsonb_build_object('problema', p_problema), app.agora()
      from (select r.usuario_id from public.relatos r
             where r.problema_id = p_problema and r.ciclo = v_pr.ciclo_atual
            union
            select s.usuario_id from public.sorteios s
             where s.problema_id = p_problema and s.ciclo = v_pr.ciclo_atual
               and s.sorteada and s.resposta = 'sim') x
     order by x.usuario_id;
  end if;

  return (select pr.status from public.problemas pr where pr.id = p_problema);
end;
$$;

-- ===== M3. tentar_resolver: a verificação tem precedência sobre a análise por contas novas =====
-- Mesmo corpo de 20261210001300. Um aberto em verificação que receberia a análise de resolução
-- (só contas novas) segue em verificação: o admin decide (e pode decidir "resolvido").
create or replace function app.tentar_resolver(p_problema uuid) returns boolean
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
    update public.problemas set em_analise = true, analise_motivo = 'resolucao'
     where id = p_problema and analise_motivo is distinct from 'verificacao';
    return false;
  end if;
  update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;
  perform app.resolver(p_problema);
  return true;
end;
$$;

-- ===== M4. recálculo: também põe o aberto em verificação =====
-- Mesmo corpo da parte 3, mais: no fim, com o sorteio ligado, um aberto fora de análise é
-- reavaliado (uma resposta Sim que deixou de contar pode completar os Não seguidos).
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
    if not v_por_verificacao
       and app.confirmacoes_validas(p_problema, v_pr.ciclo_atual) < v_limiar then
      update public.problemas set status = 'aberto', resolvido_em = null where id = p_problema;
      update public.ciclos set fim = null, limiar_resolucao = null
       where problema_id = p_problema and numero = v_pr.ciclo_atual;
      delete from public.pontos_lancamentos
       where problema_id = p_problema and ciclo = v_pr.ciclo_atual and tipo = 'confirmacao';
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
    update public.problemas set em_analise = false, analise_motivo = null
     where id = p_problema and analise_motivo = 'verificacao';
    v_pr.status := 'pendente';
  end if;

  if (v_pr.status = 'pendente'
      and (case when app.cfg('validacao_sorteio') = 0
                then app.relatores_validos(p_problema, v_pr.ciclo_atual) < app.cfg('relatos_para_publicar')
                else not app.analise_sorteio_vale(p_problema, v_pr.ciclo_atual) end))
     or (v_pr.status = 'aberto' and v_pr.analise_motivo is distinct from 'verificacao'
         and app.confirmacoes_validas(p_problema, v_pr.ciclo_atual) < app.cfg('confirmacoes_para_resolver')) then
    update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;
  end if;

  if v_pr.status = 'aberto' and v_pr.analise_motivo = 'verificacao'
     and app.nao_seguidos(p_problema) < app.cfg('nao_para_analise') then
    update public.problemas set em_analise = false, analise_motivo = null
     where id = p_problema and analise_motivo = 'verificacao';
  end if;

  -- aberto fora de análise: os Não seguidos válidos podem ter chegado ao limiar
  if v_pr.status = 'aberto' and app.cfg('validacao_sorteio') <> 0 then
    perform app.avaliar_aberto(p_problema);
  end if;
end;
$$;

-- ===== M5. limpeza =====
-- Apaga: rastros antigos de quem passou perto e não foi sorteado; e respostas antigas de
-- problemas expirados, de ciclos que já não são o atual ou de problemas resolvidos. Ficam as
-- sorteadas sem resposta (a dispensada não volta), as respostas de pendentes e abertos no ciclo
-- atual e as de publicar que sustentam uma publicação pelo sorteio (o recálculo as relê).
create or replace function app.limpar_sorteios() returns int
language plpgsql
set search_path = public, app, pg_temp
as $$
declare
  v_limite timestamptz := app.agora() - make_interval(days => app.cfg('dias_limpar_sorteios')::int);
  v_n int;
begin
  delete from public.sorteios s
   where (not s.sorteada and s.resposta is null and s.criado_em < v_limite)
      or (s.resposta is not null and s.respondida_em < v_limite
          and exists (select 1 from public.problemas pr
                       where pr.id = s.problema_id
                         and (pr.status = 'expirado'
                              or s.ciclo <> pr.ciclo_atual
                              or (pr.status = 'resolvido'
                                  and not (s.tipo = 'publicar' and s.ciclo = 1
                                           and pr.publicado_sorteio_limiar is not null)))));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
