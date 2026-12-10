-- Contas em observação: base. Colunas, sinais_suspeita, config escondida e app.conta_valida.
-- Conta em observação continua agindo e vendo tudo, mas não conta para publicar/resolver/vistos.

alter table public.perfis
  add column em_observacao boolean not null default false,
  add column observacao_desde timestamptz,
  add column liberada_em timestamptz;

alter table public.problemas
  add column em_analise boolean not null default false,
  add column analise_motivo text check (analise_motivo in ('publicacao', 'resolucao')),
  add column analise_recusada_em timestamptz;

create table public.sinais_suspeita (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.perfis(id),
  regra text not null check (regra in ('rajada', 'confirmacao_em_massa', 'grupinho', 'contas_em_sequencia')),
  detalhe jsonb not null default '{}',
  criado_em timestamptz not null default app.agora()
);
create index sinais_suspeita_usuario_idx on public.sinais_suspeita (usuario_id, criado_em);
alter table public.sinais_suspeita enable row level security;
revoke all on public.sinais_suspeita from anon, authenticated;

create index relatos_usuario_criado_idx on public.relatos (usuario_id, criado_em);
create index vistos_usuario_criado_idx on public.vistos (usuario_id, criado_em);
create index confirmacoes_resolucao_usuario_criado_idx on public.confirmacoes_resolucao (usuario_id, criado_em);
create index contestacoes_usuario_criado_idx on public.contestacoes (usuario_id, criado_em);

insert into public.config (chave, valor) values
  ('obs_rajada_acoes', 5),
  ('obs_rajada_minutos', 3),
  ('obs_confirmacoes_dia', 5),
  ('obs_conta_nova_dias', 7),
  ('obs_base_contas_antigas', 30),
  ('obs_grupo_problemas', 3),
  ('obs_grupo_minutos', 10),
  ('obs_seq_contas', 3),
  ('obs_seq_minutos', 10),
  ('obs_janela_dias', 30);

-- As regras de observação não podem ser lidas pelo cliente (revelariam os limiares).
drop policy config_leitura on public.config;
create policy config_leitura on public.config for select to anon, authenticated
  using (chave not like 'obs\_%');

-- Conta que conta para publicar, resolver e somar vistos.
create function app.conta_valida(p_usuario uuid) returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.perfis pf
                  where pf.id = p_usuario and not pf.banido and not pf.em_observacao)
$$;

-- Usuários distintos com relato no ciclo, só contas válidas.
create or replace function app.relatores_validos(p_problema uuid, p_ciclo int) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select count(distinct r.usuario_id)::int
  from public.relatos r
  join public.perfis pf on pf.id = r.usuario_id
  where r.problema_id = p_problema and r.ciclo = p_ciclo and app.conta_valida(pf.id)
$$;

-- Pendente -> aberto: grava o limiar em vigor, registra o evento e lança os pontos.
create or replace function app.publicar(p_problema uuid) returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_ciclo int;
  v_pioneiro uuid;
begin
  update public.problemas
     set status = 'aberto',
         publicado_em = app.agora(),
         limiar_publicacao = app.cfg('relatos_para_publicar')::int
   where id = p_problema and status = 'pendente'
  returning ciclo_atual into v_ciclo;
  if not found then
    return;
  end if;

  insert into public.eventos (problema_id, ciclo, tipo, criado_em)
  values (p_problema, v_ciclo, 'publicado', app.agora());

  -- +10 por relator válido (uma vez por usuário por problema)
  insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  select r.usuario_id, p_problema, v_ciclo, 'relato', 10, app.agora()
    from public.relatos r
    join public.perfis pf on pf.id = r.usuario_id
   where r.problema_id = p_problema and r.ciclo = v_ciclo and app.conta_valida(pf.id)
     and not exists (select 1 from public.pontos_lancamentos l
                      where l.usuario_id = r.usuario_id and l.problema_id = p_problema and l.tipo = 'relato');

  -- +5 pioneiro: autor do primeiro relato (válido) do problema
  select r.usuario_id into v_pioneiro
    from public.relatos r
    join public.perfis pf on pf.id = r.usuario_id
   where r.problema_id = p_problema and r.ciclo = 1 and app.conta_valida(pf.id)
   order by r.criado_em, r.ordem
   limit 1;
  if v_pioneiro is not null
     and not exists (select 1 from public.pontos_lancamentos l
                      where l.problema_id = p_problema and l.tipo = 'pioneiro') then
    insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
    values (v_pioneiro, p_problema, 1, 'pioneiro', 5, app.agora());
  end if;
end;
$$;

-- Confirmações de resolução ainda em pé no ciclo (não zeradas), só contas válidas.
create or replace function app.confirmacoes_validas(p_problema uuid, p_ciclo int) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select count(*)::int
  from public.confirmacoes_resolucao c
  join public.perfis pf on pf.id = c.usuario_id
  where c.problema_id = p_problema and c.ciclo = p_ciclo
    and c.zerada_em is null and app.conta_valida(pf.id)
$$;

-- Aberto -> resolvido: grava o limiar em vigor, fecha o ciclo, registra o evento e lança +5
-- para cada confirmador válido. O chamador já deve ter travado a linha do problema.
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
end;
$$;


-- Pessoas distintas que relataram o problema em qualquer ciclo, só contas válidas.
create or replace function app.relatores_total(p_problema uuid) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select count(distinct r.usuario_id)::int
    from public.relatos r
    join public.perfis pf on pf.id = r.usuario_id
   where r.problema_id = p_problema and app.conta_valida(pf.id)
$$;

-- Pessoas distintas que marcaram "eu também vi" (em qualquer dia), só contas válidas.
create or replace function app.vistos_total(p_problema uuid) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select count(distinct v.usuario_id)::int
    from public.vistos v
    join public.perfis pf on pf.id = v.usuario_id
   where v.problema_id = p_problema and app.conta_valida(pf.id)
$$;

create or replace function public.problemas_no_mapa(
  p_user_lat float8 default null,
  p_user_lng float8 default null,
  p_categorias public.categoria[] default null,
  p_status text default null
) returns table (
  id uuid,
  categoria public.categoria,
  status public.status_problema,
  lat float8,
  lng float8,
  aproximado boolean,
  raio_m int,
  dias_aberto int,
  relatores int,
  vistos int,
  limiar_publicacao int
)
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_status public.status_problema[];
begin
  if p_status is null then
    v_status := case when not app.pode_ver_pendentes() then array['aberto', 'resolvido']
                     else array['pendente', 'aberto', 'resolvido'] end::public.status_problema[];
  elsif p_status = 'abertos' then
    v_status := array['aberto']::public.status_problema[];
  elsif p_status = 'resolvidos' then
    v_status := array['resolvido']::public.status_problema[];
  else
    raise exception 'status_invalido';
  end if;

  return query
    select pr.id,
           pr.categoria,
           pr.status,
           ST_Y(pos::geometry),
           ST_X(pos::geometry),
           not vis,
           case when vis then null else app.cfg('raio_area_pendente_m')::int end,
           coalesce(app.dias_aberto(pr.id), 0),
           case when pr.status = 'pendente' then app.relatores_validos(pr.id, pr.ciclo_atual)
                else app.relatores_total(pr.id) end,
           app.vistos_total(pr.id),
           case when pr.status = 'pendente' then app.cfg('relatos_para_publicar')::int
                else pr.limiar_publicacao end
      from public.problemas pr
      cross join lateral (select app.ponto_visivel(pr.status, pr.ponto, p_user_lat, p_user_lng) as vis) v
      cross join lateral (select case when v.vis then pr.ponto
                                      else app.centro_aproximado(pr.id, pr.ponto) end as pos) c
     where pr.status = any (v_status)
       and (p_categorias is null or pr.categoria = any (p_categorias));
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
                         then app.confirmacoes_validas(v_pr.id, v_pr.ciclo_atual) else 0 end;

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
    'relatores_total', app.relatores_total(v_pr.id),
    'relatores_ciclo', app.relatores_validos(v_pr.id, v_pr.ciclo_atual),
    'limiar_publicacao', case when v_pendente then app.cfg('relatos_para_publicar')::int
                              else v_pr.limiar_publicacao end,
    'limiar_resolucao', case when v_pr.status = 'resolvido'
                             then (select c.limiar_resolucao from public.ciclos c
                                    where c.problema_id = v_pr.id and c.numero = v_pr.ciclo_atual)
                             else app.cfg('confirmacoes_para_resolver')::int end,
    'confirmacoes_pendentes', v_confirmacoes,
    'vistos_total', app.vistos_total(v_pr.id),
    'visto_ultimo', (select max(v.criado_em) from public.vistos v
                      join public.perfis pf on pf.id = v.usuario_id
                     where v.problema_id = v_pr.id and app.conta_valida(pf.id)),
    'fotos', case when v_pendente then '[]'::jsonb else
               coalesce((select jsonb_agg(jsonb_build_object('relato_id', r.id, 'path', r.foto_path)
                                          order by r.criado_em, r.ordem)
                           from public.relatos r
                           join public.perfis pf on pf.id = r.usuario_id
                          where r.problema_id = v_pr.id and r.foto_path is not null
                            and not r.oculto and app.conta_valida(pf.id)), '[]'::jsonb) end,
    'descricoes', case when v_pendente then '[]'::jsonb else
               coalesce((select jsonb_agg(jsonb_build_object(
                                   'relato_id', r.id,
                                   'texto', r.descricao,
                                   'apelido', case when pf.excluido then 'conta excluída' else pf.apelido::text end,
                                   'criado_em', r.criado_em) order by r.criado_em, r.ordem)
                           from public.relatos r
                           join public.perfis pf on pf.id = r.usuario_id
                          where r.problema_id = v_pr.id and r.descricao is not null
                            and not r.oculto and app.conta_valida(pf.id)), '[]'::jsonb) end,
    'linha_do_tempo', coalesce((select jsonb_agg(jsonb_build_object('tipo', e.tipo, 'em', e.criado_em)
                                                 order by e.criado_em, e.id)
                                  from public.eventos e where e.problema_id = v_pr.id), '[]'::jsonb),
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
