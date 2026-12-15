-- Validação por sorteio: tabela de sorteios, chaves novas, regras de elegibilidade, independência
-- e chance, e as RPCs sortear_pergunta e dispensar_pergunta.
-- A posição de quem é perguntado só é usada para achar os candidatos; nunca é gravada.

create table public.sorteios (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.perfis (id),
  problema_id uuid not null references public.problemas (id) on delete cascade,
  ciclo int not null,
  tipo text not null check (tipo in ('publicar', 'continua')),
  sorteada boolean not null,
  criado_em timestamptz not null default app.agora(),
  expira_em timestamptz,
  resposta text check (resposta in ('sim', 'nao', 'nao_sei')),
  respondida_em timestamptz,
  -- o ciclo não muda ao publicar: quem viu o pendente ainda pode ser perguntado se continua
  unique (usuario_id, problema_id, ciclo, tipo)
);
create index sorteios_problema_ciclo_idx on public.sorteios (problema_id, ciclo);
create index sorteios_usuario_criado_idx on public.sorteios (usuario_id, criado_em) where sorteada;
alter table public.sorteios enable row level security;
revoke all on public.sorteios from anon, authenticated;

insert into public.config (chave, valor) values
  ('validacao_sorteio', 1),
  ('sorteio_chance_pct', 50),
  ('sorteio_validade_min', 10),
  ('sorteio_max_dia', 5),
  ('confirmacoes_sorteadas_publicar', 2),
  ('nao_para_descartar', 2),
  ('nao_para_analise', 3),
  ('dias_ampliar_sorteio', 7),
  ('dias_limpar_sorteios', 90);

-- As chaves que permitiriam prever o sorteio ficam escondidas, como as de observação.
-- validacao_sorteio e confirmacoes_sorteadas_publicar seguem públicas ("1 de 2").
drop policy config_leitura on public.config;
create policy config_leitura on public.config for select to anon, authenticated
  using (chave not like 'obs\_%'
         and chave not in ('sorteio_chance_pct', 'sorteio_max_dia', 'sorteio_validade_min',
                           'nao_para_descartar', 'nao_para_analise', 'dias_ampliar_sorteio',
                           'dias_limpar_sorteios'));

-- Conta que pode ser sorteada: válida (não banida, não em observação), com apelido (conta
-- excluída perde o apelido) e e-mail confirmado, como exige relatar.
create function app.conta_elegivel_sorteio(p_usuario uuid) returns boolean
language sql stable
set search_path = public, app, pg_temp
as $$
  select app.conta_valida(p_usuario)
     and exists (select 1 from public.perfis pf
                  where pf.id = p_usuario and pf.apelido is not null and not pf.em_observacao)
     and exists (select 1 from auth.users u
                  where u.id = p_usuario and u.email_confirmed_at is not null)
$$;

-- Falso quando a conta tem sinal de ligação com algum relator do ciclo atual do problema:
-- criada até obs_seq_minutos antes ou depois dele, ou relatou junto com ele em
-- obs_grupo_problemas ou mais problemas distintos (em qualquer época).
create function app.independente(p_usuario uuid, p_problema uuid) returns boolean
language sql stable
set search_path = public, app, pg_temp
as $$
  select not exists (
    select 1
      from public.problemas pr
      join public.relatos r on r.problema_id = pr.id and r.ciclo = pr.ciclo_atual
      join public.perfis rel on rel.id = r.usuario_id
      join public.perfis eu on eu.id = p_usuario
     where pr.id = p_problema
       and r.usuario_id <> p_usuario
       and (abs(extract(epoch from eu.criado_em - rel.criado_em))
              <= app.cfg('obs_seq_minutos') * 60
            or (select count(distinct a.problema_id)
                  from public.relatos a
                  join public.relatos b on b.problema_id = a.problema_id
                 where a.usuario_id = p_usuario and b.usuario_id = r.usuario_id)
               >= app.cfg('obs_grupo_problemas'))
  )
$$;

-- Chance (0 a 100) de o par virar pergunta. Pendente parado há dias_ampliar_sorteio dias: 100.
-- Senão sorteio_chance_pct, dobrada (até 100) para conta com mais de 30 dias e algum relato que
-- rendeu pontos (ou seja, num problema publicado).
create function app.chance_sorteio(p_usuario uuid, p_problema uuid) returns int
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
      then least(100, app.cfg('sorteio_chance_pct')::int * 2)
    else greatest(0, least(100, app.cfg('sorteio_chance_pct')::int))
  end
$$;

-- Sorteia, no máximo, uma pergunta para quem está perto. Cada par (conta, problema, ciclo) é
-- sorteado uma única vez; só volta ao sorteio se ficou "não sorteado" e o pendente passou de
-- dias_ampliar_sorteio dias ou recebeu relato novo depois do sorteio.
create function public.sortear_pergunta(p_user_lat float8, p_user_lng float8) returns jsonb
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

-- Fechar a pergunta sem responder: ela vence agora e não volta (a cota do dia já foi gasta).
create function public.dispensar_pergunta(p_sorteio_id uuid) returns void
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
     set expira_em = least(coalesce(expira_em, app.agora()), app.agora())
   where id = p_sorteio_id and usuario_id = v_uid and sorteada;
  if not found then
    raise exception 'nao_encontrado';
  end if;
end;
$$;

revoke all on function public.sortear_pergunta(float8, float8) from public;
grant execute on function public.sortear_pergunta(float8, float8) to anon, authenticated;
revoke all on function public.dispensar_pergunta(uuid) from public;
grant execute on function public.dispensar_pergunta(uuid) to anon, authenticated;
