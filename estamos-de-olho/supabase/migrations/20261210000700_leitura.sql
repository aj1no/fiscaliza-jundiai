-- Leitura: mapa, detalhe, "eu também vi" e meus relatos.
-- Privacidade de pendentes (spec §8): o ponto exato de um pendente só sai para quem está logado
-- e informou uma posição a até raio_ponto_exato_m. Para os demais, sai só o centro de uma área
-- aproximada (raio_area_pendente_m), e o detalhe de pendente nunca traz fotos nem descrições.

-- Segredos internos (só o banco lê; schema app não tem usage para anon/authenticated).
create table app.segredos (
  chave text primary key,
  valor text not null
);
revoke all on app.segredos from public, anon, authenticated;
-- sal do centro aproximado: aleatório por banco, gerado uma vez
insert into app.segredos (chave, valor)
values ('sal_centro_aproximado', encode(extensions.gen_random_bytes(32), 'hex'));

-- Centro da área aproximada: o ponto real deslocado d (0 a 100 m) no azimute az (0 a 2π),
-- ambos tirados de md5(sal || id). O sal secreto impede que quem conhece o id (devolvido com o
-- pino) recalcule d e az e volte ao ponto exato. Determinístico por banco (não "pisca" entre
-- chamadas) e, com d < 100 e a área de 200 m de raio, o ponto real sempre cai dentro do círculo.
create function app.centro_aproximado(p_id uuid, p_ponto extensions.geography) returns extensions.geography
language sql stable
set search_path = public, extensions, pg_temp
as $$
  select ST_Project(
           p_ponto,
           100.0 * ('x00000000' || substr(h, 1, 8))::bit(64)::bigint / 4294967296.0,
           2 * pi() * ('x00000000' || substr(h, 9, 8))::bit(64)::bigint / 4294967296.0)
    from (select md5(s.valor || p_id::text) as h
            from app.segredos s where s.chave = 'sal_centro_aproximado') x
$$;

-- O ponto exato pode ser mostrado? Sempre, se não for pendente; para pendente, só com a posição
-- do usuário informada e a até raio_ponto_exato_m (inclusivo). A posição nunca é gravada.
create function app.ponto_visivel(
  p_status public.status_problema,
  p_ponto extensions.geography,
  p_user_lat float8,
  p_user_lng float8
) returns boolean
language sql stable
set search_path = public, extensions, pg_temp
as $$
  select p_status <> 'pendente'
      or coalesce(p_user_lat is not null and p_user_lng is not null
                  and ST_DWithin(p_ponto, app.ponto_de(p_user_lat, p_user_lng), app.cfg('raio_ponto_exato_m')),
                  false)
$$;

-- Pessoas distintas que relataram o problema em qualquer ciclo, sem contar contas banidas.
create function app.relatores_total(p_problema uuid) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select count(distinct r.usuario_id)::int
    from public.relatos r
    join public.perfis pf on pf.id = r.usuario_id
   where r.problema_id = p_problema and not pf.banido
$$;

-- Pessoas distintas que marcaram "eu também vi" (em qualquer dia), sem contar contas banidas.
create function app.vistos_total(p_problema uuid) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select count(distinct v.usuario_id)::int
    from public.vistos v
    join public.perfis pf on pf.id = v.usuario_id
   where v.problema_id = p_problema and not pf.banido
$$;

-- "Eu também vi": não exige presença e não dá pontos. Mesma elegibilidade das outras escritas
-- (app.exigir_usuario_apto). Vale para aberto e pendente.
create function public.eu_tambem_vi(p_problema_id uuid) returns int
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_status public.status_problema;
begin
  v_uid := app.exigir_usuario_apto();
  -- serializa os vistos do usuário: o limite diário não pode ser furado por chamadas simultâneas
  perform pg_advisory_xact_lock(hashtext('eu_tambem_vi:' || v_uid::text));

  select pr.status into v_status from public.problemas pr where pr.id = p_problema_id;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  if v_status not in ('aberto', 'pendente') then
    raise exception 'status_invalido';
  end if;

  if exists (select 1 from public.vistos v
              where v.problema_id = p_problema_id and v.usuario_id = v_uid and v.dia = app.hoje()) then
    raise exception 'ja_viu_hoje';
  end if;
  if (select count(*) from public.vistos v where v.usuario_id = v_uid and v.dia = app.hoje())
     >= app.cfg('limite_vistos_dia') then
    raise exception 'limite_diario';
  end if;

  insert into public.vistos (problema_id, usuario_id, dia, criado_em)
  values (p_problema_id, v_uid, app.hoje(), app.agora());

  return app.vistos_total(p_problema_id);
end;
$$;

-- Pinos do mapa.
-- p_status: 'abertos', 'resolvidos' ou null (abertos + resolvidos + pendentes; pendentes só para
-- logados). Expirado nunca aparece.
-- relatores: para pendente, relatores válidos do ciclo atual (o n do selo "n/L"); para os demais,
-- total de pessoas distintas (válidas) que relataram em qualquer ciclo.
-- limiar_publicacao: o atual (config) para pendente; o gravado na publicação para os demais.
create function public.problemas_no_mapa(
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
    v_status := case when auth.uid() is null then array['aberto', 'resolvido']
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

-- Detalhe de um problema. nao_encontrado para expirado, inexistente e pendente visto por anon.
-- Pendente: fotos e descrições sempre vazias; ponto exato só como em app.ponto_visivel.
-- Relatos ocultos e de contas banidas nunca aparecem; conta excluída aparece como "conta excluída".
-- limiar_resolucao: o atual (config) enquanto o ciclo está em aberto; o gravado no ciclo se resolvido.
create function public.detalhe_problema(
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
  if not found or v_pr.status = 'expirado' or (v_pr.status = 'pendente' and v_uid is null) then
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
                     where v.problema_id = v_pr.id and not pf.banido),
    'fotos', case when v_pendente then '[]'::jsonb else
               coalesce((select jsonb_agg(r.foto_path order by r.criado_em, r.ordem)
                           from public.relatos r
                           join public.perfis pf on pf.id = r.usuario_id
                          where r.problema_id = v_pr.id and r.foto_path is not null
                            and not r.oculto and not pf.banido), '[]'::jsonb) end,
    'descricoes', case when v_pendente then '[]'::jsonb else
               coalesce((select jsonb_agg(jsonb_build_object(
                                   'texto', r.descricao,
                                   'apelido', case when pf.excluido then 'conta excluída' else pf.apelido::text end,
                                   'criado_em', r.criado_em) order by r.criado_em, r.ordem)
                           from public.relatos r
                           join public.perfis pf on pf.id = r.usuario_id
                          where r.problema_id = v_pr.id and r.descricao is not null
                            and not r.oculto and not pf.banido), '[]'::jsonb) end,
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

-- Relatos do usuário logado, do mais recente para o mais antigo (inclui expirados, para o
-- usuário ver o que aconteceu com eles).
create function public.meus_relatos() returns table (
  problema_id uuid,
  categoria public.categoria,
  status public.status_problema,
  relatado_em timestamptz,
  ciclo int
)
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  return query
    select r.problema_id, pr.categoria, pr.status, r.criado_em, r.ciclo
      from public.relatos r
      join public.problemas pr on pr.id = r.problema_id
     where r.usuario_id = v_uid
     order by r.criado_em desc, r.ordem desc;
end;
$$;

revoke all on function public.problemas_no_mapa(float8, float8, public.categoria[], text) from public;
grant execute on function public.problemas_no_mapa(float8, float8, public.categoria[], text) to anon, authenticated;
revoke all on function public.detalhe_problema(uuid, float8, float8) from public;
grant execute on function public.detalhe_problema(uuid, float8, float8) to anon, authenticated;
-- anon também executa, para receber o código nao_autenticado em vez de erro de permissão.
revoke all on function public.eu_tambem_vi(uuid) from public;
grant execute on function public.eu_tambem_vi(uuid) to anon, authenticated;
revoke all on function public.meus_relatos() from public;
grant execute on function public.meus_relatos() to anon, authenticated;
