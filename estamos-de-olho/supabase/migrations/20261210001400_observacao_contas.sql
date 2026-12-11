-- Contas em observação: entrar, liberar e listar. A pessoa observada continua agindo normalmente;
-- só deixa de contar para publicar/resolver enquanto durar a observação.

-- Problemas em que a conta relatou ou confirmou, em ordem de id (ordem fixa de travas).
create function app.problemas_tocados(p_usuario uuid) returns setof uuid
language sql stable
set search_path = public, pg_temp
as $$
  select x.problema_id from (
    select r.problema_id from public.relatos r where r.usuario_id = p_usuario
    union
    select c.problema_id from public.confirmacoes_resolucao c where c.usuario_id = p_usuario
  ) x
  order by x.problema_id
$$;

-- Registra o sinal sempre; na primeira vez marca a conta e recalcula os problemas que ela tocou.
-- Devolve true se mudou o estado da conta.
create function app.colocar_em_observacao(p_usuario uuid, p_regra text, p_detalhe jsonb) returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_mudou boolean;
  v_problema uuid;
begin
  insert into public.sinais_suspeita (usuario_id, regra, detalhe, criado_em)
  values (p_usuario, p_regra, coalesce(p_detalhe, '{}'::jsonb), app.agora());

  update public.perfis set em_observacao = true, observacao_desde = app.agora()
   where id = p_usuario and not em_observacao;
  v_mudou := found;

  if v_mudou then
    for v_problema in select app.problemas_tocados(p_usuario) loop
      perform app.recalcular_problema(v_problema);
    end loop;
  end if;
  return v_mudou;
end;
$$;

create function public.admin_liberar(p_usuario uuid) returns int
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_em boolean;
  v_problema uuid;
  v_pr public.problemas%rowtype;
  v_mudou int := 0;
begin
  perform app.exigir_admin();
  select pf.em_observacao into v_em from public.perfis pf where pf.id = p_usuario for update;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  if not v_em then
    raise exception 'nao_em_observacao';
  end if;

  update public.perfis set em_observacao = false, liberada_em = app.agora() where id = p_usuario;

  for v_problema in select app.problemas_tocados(p_usuario) loop
    select * into v_pr from public.problemas pr where pr.id = v_problema for update;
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

create function public.admin_listar_observacao()
returns table (usuario_id uuid, apelido text, conta_criada_em timestamptz,
               observacao_desde timestamptz, sinais jsonb)
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_admin();
  return query
    select pf.id, pf.apelido::text, pf.criado_em, pf.observacao_desde,
           coalesce((select jsonb_agg(jsonb_build_object('regra', s.regra, 'criado_em', s.criado_em,
                                                         'detalhe', s.detalhe)
                                      order by s.criado_em desc, s.id)
                       from public.sinais_suspeita s where s.usuario_id = pf.id), '[]'::jsonb)
      from public.perfis pf
     where pf.em_observacao
     order by pf.observacao_desde, pf.id;
end;
$$;

-- Banir também encerra a observação.
create or replace function public.admin_banir(p_usuario uuid) returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_problema uuid;
begin
  perform app.exigir_admin();
  update public.perfis set banido = true, em_observacao = false where id = p_usuario;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  delete from public.pontos_lancamentos where usuario_id = p_usuario;
  -- ordem fixa (por id) para travar as linhas dos problemas sempre na mesma sequência
  for v_problema in select app.problemas_tocados(p_usuario) loop
    perform app.recalcular_problema(v_problema);
  end loop;
end;
$$;

revoke all on function public.admin_liberar(uuid) from public;
grant execute on function public.admin_liberar(uuid) to anon, authenticated;
revoke all on function public.admin_listar_observacao() from public;
grant execute on function public.admin_listar_observacao() to anon, authenticated;
