-- Comemoração automática (Tarefa 9 da v5 final, §8 do MD): fila de exibição por pessoa, código e nível.
-- Cada (pessoa, código, nível) alcançado vira uma linha única. O app pede as novas, a linha fica
-- reservada por 2 minutos (outra aba ou outro aparelho não recebe a mesma) e é marcada como
-- exibida quando a festa fecha. Recarregar, abrir em duas abas ou trocar de aparelho não repete
-- a festa; um nível que cai (meta alterada) e volta encontra a linha já exibida.
-- A fonte dos níveis é app.emblemas_nivel (mantida pelos gatilhos da Tarefa 6).

create table app.conquistas_exibicao (
  id bigserial primary key,
  usuario_id uuid not null references public.perfis (id) on delete cascade,
  codigo text not null references app.especialidades (codigo),
  nivel smallint not null check (nivel between 1 and 3),
  concedido_em timestamptz not null default app.agora(), -- a primeira vez que o servidor viu o nível (detecção preguiçosa)
  reservado_ate timestamptz null,
  exibido_em timestamptz null,
  unique (usuario_id, codigo, nivel)
);
alter table app.conquistas_exibicao enable row level security;
revoke all on app.conquistas_exibicao from public, anon, authenticated;
revoke all on sequence app.conquistas_exibicao_id_seq from public, anon, authenticated;

-- ===== carga histórica (decisão C4) =====
-- Na estreia, todo nível já alcançado entra como exibido: ninguém recebe uma festa em massa.
create function app.carregar_conquistas_exibidas() returns void
language sql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
  insert into app.conquistas_exibicao (usuario_id, codigo, nivel, exibido_em)
  select n.usuario_id, n.codigo, k, app.agora()
    from app.emblemas_nivel n
   cross join lateral generate_series(1, n.nivel) k
  on conflict (usuario_id, codigo, nivel) do update
     set exibido_em = coalesce(app.conquistas_exibicao.exibido_em, excluded.exibido_em),
         reservado_ate = null;
$$;
revoke all on function app.carregar_conquistas_exibidas() from public, anon, authenticated;

select app.carregar_conquistas_exibidas();

-- ===== consumo =====
-- Devolve, por código, a conquista não exibida de maior nível (um salto de 0 para 2 é uma festa só),
-- e reserva por 2 minutos todas as linhas pendentes desse código. anterior = maior nível já exibido.
-- Concorrência: a trava por pessoa põe duas chamadas simultâneas (duas abas) uma atrás da outra; a
-- segunda já lê a reserva da primeira. skip locked protege de qualquer outro escritor da linha.
create function public.minhas_conquistas_novas()
returns table (id bigint, codigo text, nivel int, anterior int, quantidade int, variedade int)
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_ids bigint[];
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('conquistas_exibicao:' || v_uid::text, 0));

  -- 1. os níveis alcançados que ainda não estão na fila
  insert into app.conquistas_exibicao (usuario_id, codigo, nivel)
  select n.usuario_id, n.codigo, k
    from app.emblemas_nivel n
   cross join lateral generate_series(1, n.nivel) k
   where n.usuario_id = v_uid
  on conflict (usuario_id, codigo, nivel) do nothing;

  -- 2 e 3. reserva tudo o que está pendente e livre
  with livres as (
    select x.id from app.conquistas_exibicao x
     where x.usuario_id = v_uid and x.exibido_em is null
       and (x.reservado_ate is null or x.reservado_ate <= app.agora())
       -- nível que caiu (meta alterada, estorno) antes de ser exibido não comemora
       and exists (select 1 from app.emblemas_nivel n
                    where n.usuario_id = x.usuario_id and n.codigo = x.codigo and n.nivel >= x.nivel)
     for update skip locked
  ), reservadas as (
    update app.conquistas_exibicao x
       set reservado_ate = app.agora() + interval '2 minutes'
      from livres l
     where x.id = l.id
    returning x.id
  )
  select coalesce(array_agg(r.id), '{}') into v_ids from reservadas r;

  -- 4 e 5. a de maior nível de cada código, com o anterior e a meta do nível
  return query
    select t.id, t.codigo, t.nivel::int,
           coalesce((select max(y.nivel)::int from app.conquistas_exibicao y
                      where y.usuario_id = v_uid and y.codigo = t.codigo and y.exibido_em is not null), 0),
           m.quantidade, m.variedade
      from (select distinct on (x.codigo) x.id, x.codigo, x.nivel, x.concedido_em
              from app.conquistas_exibicao x
             where x.id = any (v_ids)
             order by x.codigo, x.nivel desc) t
      join app.especialidades es on es.codigo = t.codigo
      left join app.metas_especialidades m on m.codigo = t.codigo and m.nivel = t.nivel
     order by t.concedido_em, es.ordem;
end;
$$;
revoke all on function public.minhas_conquistas_novas() from public, anon;
grant execute on function public.minhas_conquistas_novas() to authenticated;

-- Marca a linha (da própria conta) e os níveis menores do mesmo código. Idempotente.
create function public.marcar_conquista_exibida(p_id bigint) returns void
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_codigo text;
  v_nivel smallint;
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  select x.codigo, x.nivel into v_codigo, v_nivel
    from app.conquistas_exibicao x
   where x.id = p_id and x.usuario_id = v_uid;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  update app.conquistas_exibicao x
     set exibido_em = app.agora(), reservado_ate = null
   where x.usuario_id = v_uid and x.codigo = v_codigo and x.nivel <= v_nivel and x.exibido_em is null;
end;
$$;
revoke all on function public.marcar_conquista_exibida(bigint) from public, anon;
grant execute on function public.marcar_conquista_exibida(bigint) to authenticated;

-- Festa aberta por mais de 2 minutos (a pessoa ficou olhando): o app renova a reserva da linha que está
-- mostrando, para outra aba não receber a mesma. Só a da própria conta e só enquanto não foi exibida.
create function public.renovar_conquista(p_id bigint) returns void
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  update app.conquistas_exibicao x
     set reservado_ate = app.agora() + interval '2 minutes'
   where x.id = p_id and x.usuario_id = v_uid and x.exibido_em is null;
  if not found then
    raise exception 'nao_encontrado';
  end if;
end;
$$;
revoke all on function public.renovar_conquista(bigint) from public, anon;
grant execute on function public.renovar_conquista(bigint) to authenticated;
