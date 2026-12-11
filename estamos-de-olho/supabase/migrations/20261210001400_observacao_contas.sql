-- Contas em observação: entrar, liberar e listar. A pessoa observada continua agindo normalmente;
-- só deixa de contar para publicar/resolver enquanto durar a observação.

alter table public.perfis add column recalculo_pendente boolean not null default false;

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

-- Ordem de travas em todo o sistema: linhas de problemas primeiro (por id), depois perfis.
-- Contrato de chamada de app.colocar_em_observacao:
--  * p_problema_travado não nulo: o chamador (relatar, confirmar_resolucao) já segura a trava
--    desse problema. Só ele é recalculado aqui; os demais problemas tocados ficam marcados em
--    perfis.recalculo_pendente e são recalculados por app.processar_recalculos_pendentes()
--    (chamada pelo cron, sem travas externas), para não travar problemas fora de ordem.
--  * p_problema_travado nulo (varredura, admin): sem travas externas; recalcula todos os
--    problemas tocados em ordem de id e não deixa pendência.
-- Registra o sinal sempre; na primeira vez marca a conta (nunca uma banida).
-- Devolve true se mudou o estado da conta.
create function app.colocar_em_observacao(
  p_usuario uuid, p_regra text, p_detalhe jsonb, p_problema_travado uuid default null
) returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_mudou boolean;
  v_problema uuid;
  v_outros boolean := false;
begin
  insert into public.sinais_suspeita (usuario_id, regra, detalhe, criado_em)
  values (p_usuario, p_regra, coalesce(p_detalhe, '{}'::jsonb), app.agora());

  if not exists (select 1 from public.perfis pf
                  where pf.id = p_usuario and not pf.em_observacao and not pf.banido) then
    return false;
  end if;

  if p_problema_travado is null then
    -- problemas primeiro, depois a conta
    for v_problema in select app.problemas_tocados(p_usuario) loop
      perform 1 from public.problemas pr where pr.id = v_problema for update;
    end loop;
  else
    select exists (select 1 from app.problemas_tocados(p_usuario) t where t <> p_problema_travado)
      into v_outros;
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
    for v_problema in select app.problemas_tocados(p_usuario) loop
      perform app.recalcular_problema(v_problema);
    end loop;
  else
    perform app.recalcular_problema(p_problema_travado);
  end if;
  return true;
end;
$$;

-- Recalcula os problemas das contas marcadas com recalculo_pendente. Sem travas externas.
create function app.processar_recalculos_pendentes() returns int
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_contas uuid[];
  v_conta uuid;
  v_problema uuid;
begin
  select coalesce(array_agg(pf.id order by pf.id), '{}') into v_contas
    from public.perfis pf where pf.recalculo_pendente;
  foreach v_conta in array v_contas loop
    for v_problema in select app.problemas_tocados(v_conta) loop
      perform app.recalcular_problema(v_problema);
    end loop;
    update public.perfis set recalculo_pendente = false where id = v_conta;
  end loop;
  return coalesce(array_length(v_contas, 1), 0);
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
  select pf.em_observacao into v_em from public.perfis pf where pf.id = p_usuario;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  if not v_em then
    raise exception 'nao_em_observacao';
  end if;

  -- problemas primeiro (por id), depois a conta
  for v_problema in select app.problemas_tocados(p_usuario) loop
    perform 1 from public.problemas pr where pr.id = v_problema for update;
  end loop;

  update public.perfis set em_observacao = false, liberada_em = app.agora()
   where id = p_usuario and em_observacao;
  if not found then
    raise exception 'nao_em_observacao';
  end if;

  for v_problema in select app.problemas_tocados(p_usuario) loop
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
  if not exists (select 1 from public.perfis pf where pf.id = p_usuario) then
    raise exception 'nao_encontrado';
  end if;
  -- problemas primeiro (por id), depois a conta
  for v_problema in select app.problemas_tocados(p_usuario) loop
    perform 1 from public.problemas pr where pr.id = v_problema for update;
  end loop;
  update public.perfis set banido = true, em_observacao = false, recalculo_pendente = false
   where id = p_usuario;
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
