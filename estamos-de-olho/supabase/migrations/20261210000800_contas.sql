-- Contas, moderação e expiração: apelido, exclusão de conta, denúncia, admin (ocultar, banir,
-- limiares) e expiração de pendentes. Toda a regra roda aqui.

-- Conta ativa logada (nem banida nem excluída). Banido e excluído veem o mapa como anon.
create function app.pode_ver_pendentes() returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.perfis pf
                  where pf.id = auth.uid() and not pf.banido and not pf.excluido)
$$;

-- Admin com conta ativa. Devolve o id.
create function app.exigir_admin() returns uuid
language plpgsql stable
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  if not exists (select 1 from public.perfis pf
                  where pf.id = v_uid and pf.admin and not pf.banido and not pf.excluido) then
    raise exception 'sem_permissao';
  end if;
  return v_uid;
end;
$$;

-- ===== apelido =====
-- Só exige login (não exige apelido nem e-mail confirmado): é o passo que dá o apelido.
create function public.definir_apelido(p_apelido text) returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_perfil public.perfis%rowtype;
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  select * into v_perfil from public.perfis where id = v_uid;
  if not found then
    raise exception 'nao_autenticado';
  end if;
  if v_perfil.excluido then
    raise exception 'conta_excluida';
  end if;
  if v_perfil.banido then
    raise exception 'conta_banida';
  end if;
  -- [[:alnum:]] aceita letras acentuadas no locale UTF-8 do banco
  if p_apelido is null or p_apelido !~ '^[[:alnum:]_.-]{3,20}$' then
    raise exception 'apelido_invalido';
  end if;
  begin
    update public.perfis set apelido = p_apelido where id = v_uid;
  exception when unique_violation then
    -- citext unique: "Ana" e "ana" colidem
    raise exception 'apelido_em_uso';
  end;
end;
$$;

-- ===== exclusão de conta =====
-- O perfil vira "conta excluída" (sem apelido) e o usuário some do Auth (e-mail apagado).
-- perfis não tem FK para auth.users: relatos, confirmações e lançamentos ficam e continuam contando.
create function public.excluir_minha_conta() returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  update public.perfis set excluido = true, apelido = null where id = v_uid;
  if not found then
    raise exception 'nao_autenticado';
  end if;
  delete from auth.users where id = v_uid;
end;
$$;
-- precisa ser do postgres para apagar de auth.users
alter function public.excluir_minha_conta() owner to postgres;

-- ===== denúncia =====
alter table public.denuncias add constraint denuncias_motivo_tamanho check (char_length(motivo) <= 300);

create function public.denunciar(p_relato_id uuid, p_motivo text) returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
begin
  v_uid := app.exigir_usuario_apto();
  if not exists (select 1 from public.relatos r where r.id = p_relato_id) then
    raise exception 'nao_encontrado';
  end if;
  insert into public.denuncias (relato_id, usuario_id, motivo, criado_em)
  values (p_relato_id, v_uid, p_motivo, app.agora());
end;
$$;

-- ===== admin: ocultar =====
create function public.admin_ocultar_relato(p_relato_id uuid) returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_admin();
  update public.relatos set oculto = true where id = p_relato_id;
  if not found then
    raise exception 'nao_encontrado';
  end if;
end;
$$;

-- ===== admin: banir =====
-- Refaz status e pontos de um problema depois de um ban. Compara com o limiar GRAVADO
-- (limiar_publicacao / ciclos.limiar_resolucao), não com o atual: subir o limiar depois não
-- desfaz publicações nem resoluções antigas.
-- Primeiro a resolução (resolvido -> aberto); depois a publicação (aberto no ciclo 1 -> pendente).
-- A reabertura (ciclo > 1) causada por um banido não é desfeita.
create function app.recalcular_problema(p_problema uuid) returns void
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
  end if;
end;
$$;

create function public.admin_banir(p_usuario uuid) returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_problema uuid;
begin
  perform app.exigir_admin();
  update public.perfis set banido = true where id = p_usuario;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  delete from public.pontos_lancamentos where usuario_id = p_usuario;
  -- ordem fixa (por id) para travar as linhas dos problemas sempre na mesma sequência
  for v_problema in
    select r.problema_id from public.relatos r where r.usuario_id = p_usuario
    union
    select c.problema_id from public.confirmacoes_resolucao c where c.usuario_id = p_usuario
    order by 1
  loop
    perform app.recalcular_problema(v_problema);
  end loop;
end;
$$;

-- ===== admin: limiares (spec §6.3.1) =====
-- Só para a frente: abertos e resolvidos nunca voltam atrás. Ao baixar, pendentes e resoluções em
-- andamento que já atingem o novo valor mudam na hora, pelo mesmo caminho do fluxo normal
-- (app.publicar / app.resolver), que grava eventos, pontos e o limiar em vigor.
-- Devolve quantos problemas mudaram de status.
create function public.admin_definir_limiar(p_chave text, p_valor int) returns int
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
        perform app.publicar(v_id);
        v_mudou := v_mudou + 1;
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
        perform app.resolver(v_id);
        v_mudou := v_mudou + 1;
      end if;
    end loop;
  end if;

  return v_mudou;
end;
$$;

-- ===== expiração =====
-- Pendentes criados há mais de dias_expirar_pendente viram expirado (somem do mapa e não
-- absorvem relatos). Devolve quantos expirou.
create function app.expirar_pendentes() returns int
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_n int;
begin
  with exp as (
    update public.problemas
       set status = 'expirado'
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

-- pg_cron roda em UTC: 06h15 UTC = 03h15 em São Paulo. Idempotente para db reset repetido.
select cron.unschedule(jobid) from cron.job where jobname = 'expirar-pendentes';
select cron.schedule('expirar-pendentes', '15 6 * * *', 'select app.expirar_pendentes()');

-- ===== leitura: banido e excluído não veem pendentes (como anon) =====
-- Mesmo corpo da Tarefa 7, trocando "auth.uid() is null" por "not app.pode_ver_pendentes()".
-- detalhe_problema também passa a devolver relato_id em fotos ({relato_id, path}) e em cada
-- descrição, para o botão "denunciar" (spec §9).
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
                     where v.problema_id = v_pr.id and not pf.banido),
    'fotos', case when v_pendente then '[]'::jsonb else
               coalesce((select jsonb_agg(jsonb_build_object('relato_id', r.id, 'path', r.foto_path)
                                          order by r.criado_em, r.ordem)
                           from public.relatos r
                           join public.perfis pf on pf.id = r.usuario_id
                          where r.problema_id = v_pr.id and r.foto_path is not null
                            and not r.oculto and not pf.banido), '[]'::jsonb) end,
    'descricoes', case when v_pendente then '[]'::jsonb else
               coalesce((select jsonb_agg(jsonb_build_object(
                                   'relato_id', r.id,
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

-- anon também executa, para receber o código nao_autenticado em vez de erro de permissão.
revoke all on function public.definir_apelido(text) from public;
grant execute on function public.definir_apelido(text) to anon, authenticated;
revoke all on function public.excluir_minha_conta() from public;
grant execute on function public.excluir_minha_conta() to anon, authenticated;
revoke all on function public.denunciar(uuid, text) from public;
grant execute on function public.denunciar(uuid, text) to anon, authenticated;
revoke all on function public.admin_ocultar_relato(uuid) from public;
grant execute on function public.admin_ocultar_relato(uuid) to anon, authenticated;
revoke all on function public.admin_banir(uuid) from public;
grant execute on function public.admin_banir(uuid) to anon, authenticated;
revoke all on function public.admin_definir_limiar(text, int) from public;
grant execute on function public.admin_definir_limiar(text, int) to anon, authenticated;
