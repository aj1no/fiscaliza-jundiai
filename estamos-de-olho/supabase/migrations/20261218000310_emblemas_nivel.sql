-- Emblemas, parte 2b: níveis guardados (Tarefa 6 da v5 final, correção 1).
-- perfil_publico calculava app.emblemas_de para cada linha lida: um "select count(*)" ou um filtro
-- de visitante custava um cálculo completo por conta. Agora os níveis >= 1 ficam em
-- app.emblemas_nivel, mantidos por gatilhos, e a leitura pública é uma junção pela chave.
-- meus_emblemas continua ao vivo (precisa de totais, metas e datas).

create table app.emblemas_nivel (
  usuario_id uuid not null references public.perfis (id) on delete cascade,
  codigo text not null references app.especialidades (codigo),
  nivel smallint not null check (nivel between 1 and 3),
  primary key (usuario_id, codigo)
);
alter table app.emblemas_nivel enable row level security;
revoke all on app.emblemas_nivel from public, anon, authenticated;

-- Refaz as linhas de uma pessoa a partir do cálculo ao vivo. Conta banida ou excluída não guarda nada.
-- Concorrência: duas transações recalculando a mesma pessoa (dois lançamentos ao mesmo tempo, ou
-- o admin mudando metas) fariam delete + insert cruzados e uma cairia em 23505. A trava por pessoa
-- (até o fim da transação) põe uma atrás da outra; a segunda, em READ COMMITTED, já lê o que a
-- primeira gravou. Quem recalcula várias pessoas pega as travas em ordem de id.
create function app.recalcular_emblemas(p_usuario uuid) returns void
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('emblemas_nivel:' || p_usuario::text, 0));
  delete from app.emblemas_nivel where usuario_id = p_usuario;
  insert into app.emblemas_nivel (usuario_id, codigo, nivel)
  select p_usuario, e.codigo, e.nivel
    from public.perfis u
   cross join lateral app.emblemas_de(u.id) e
   where u.id = p_usuario and not u.banido and not u.excluido and e.nivel >= 1;
end;
$$;
revoke all on function app.recalcular_emblemas(uuid) from public, anon, authenticated;

-- ===== recálculo na hora do commit =====
-- Os gatilhos de comando não recalculam na hora: anotam quem foi afetado numa fila da própria
-- transação, e o recálculo roda uma vez só, no commit, para todas essas pessoas em ordem de id.
-- Recalcular comando a comando travava as pessoas na ordem dos comandos: duas reaberturas
-- simultâneas com confirmadores cruzados (A trava X e depois Z; B trava Z e depois X) caíam em
-- deadlock (40P01). No commit, cada transação pega as travas de uma vez, em ordem de id, e não
-- espera mais nada enquanto as segura: não há ciclo. A prova com sessões reais é
-- npm run teste:emblemas-reabertura.
-- Quem precisa ler o nível novo antes do commit, na mesma transação, usa
-- "set constraints app.emblemas_drenar immediate" (os testes pgTAP fazem isso em _helpers.psql).
create table app.emblemas_pendentes (
  xid xid8 not null default pg_current_xact_id(),
  usuario_id uuid not null,
  primary key (xid, usuario_id)
);
alter table app.emblemas_pendentes enable row level security;
revoke all on app.emblemas_pendentes from public, anon, authenticated;

create function app.marcar_emblemas(p_usuarios uuid[]) returns void
language sql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
  insert into app.emblemas_pendentes (usuario_id)
  select distinct u from unnest(p_usuarios) u where u is not null
  on conflict do nothing;
$$;
revoke all on function app.marcar_emblemas(uuid[]) from public, anon, authenticated;

-- Dispara por linha da fila (adiado até o commit); a primeira esvazia a fila da transação inteira
-- e as outras não acham mais nada.
create function app.gat_emblemas_drenar() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_xid xid8 := pg_current_xact_id();
  v uuid;
begin
  for v in select p.usuario_id from app.emblemas_pendentes p where p.xid = v_xid order by 1 loop
    perform app.recalcular_emblemas(v);
  end loop;
  delete from app.emblemas_pendentes p where p.xid = v_xid;
  return null;
end;
$$;
create constraint trigger emblemas_drenar after insert on app.emblemas_pendentes
  deferrable initially deferred
  for each row execute function app.gat_emblemas_drenar();

-- ===== gatilhos (por comando: anotam cada pessoa afetada uma vez, não por linha) =====
create function app.gat_emblemas_por_usuario() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  -- "linhas" é a tabela de transição (nova ou velha, conforme o gatilho)
  -- só os tipos que app.contribuicoes lê mexem no nível (os de sorteio e "continua" não)
  perform app.marcar_emblemas(array(
    select usuario_id from linhas where tipo in ('relato', 'pioneiro', 'confirmacao', 'estorno_confirmacao')));
  return null;
end;
$$;

-- atualização de lançamento: o dono antigo e o novo, só quando muda o que entra no cálculo
-- (usuario_id, tipo, problema_id, ciclo ou criado_em)
create function app.gat_emblemas_atualizado() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.marcar_emblemas(array(
    select y.usuario_id
      from novas n join velhas o on o.id = n.id
     cross join lateral (values (n.usuario_id), (o.usuario_id)) y(usuario_id)
     where (n.usuario_id, n.tipo, n.problema_id, n.ciclo, n.criado_em)
           is distinct from (o.usuario_id, o.tipo, o.problema_id, o.ciclo, o.criado_em)
       and (n.tipo in ('relato', 'pioneiro', 'confirmacao', 'estorno_confirmacao')
            or o.tipo in ('relato', 'pioneiro', 'confirmacao', 'estorno_confirmacao'))));
  return null;
end;
$$;

-- pontos_lancamentos: inserção, remoção (também em cascata) e mudança de data ou dono
create trigger emblemas_lanc_ins after insert on public.pontos_lancamentos
  referencing new table as linhas for each statement execute function app.gat_emblemas_por_usuario();
create trigger emblemas_lanc_del after delete on public.pontos_lancamentos
  referencing old table as linhas for each statement execute function app.gat_emblemas_por_usuario();
create trigger emblemas_lanc_upd after update on public.pontos_lancamentos
  referencing new table as novas old table as velhas
  for each statement execute function app.gat_emblemas_atualizado();

-- relatos: a data do relato é a data da contribuição (semanas). Só importa a quem já tem crédito
-- no problema: o relato de um pendente (o caso comum de relatar) não recalcula nada.
create function app.gat_emblemas_relato() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.marcar_emblemas(array(
    select l.usuario_id from linhas l
     where exists (select 1 from public.pontos_lancamentos pl
                    where pl.usuario_id = l.usuario_id and pl.problema_id = l.problema_id)));
  return null;
end;
$$;
-- atualização: só quando muda a data, o dono ou o problema (ocultar por denúncia não recalcula)
create function app.gat_emblemas_relato_upd() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.marcar_emblemas(array(
    select y.usuario_id
      from (select n.usuario_id, n.problema_id, o.usuario_id as u_velho, o.problema_id as p_velho
              from novas n join velhas o on o.id = n.id
             where (n.criado_em, n.usuario_id, n.problema_id)
                   is distinct from (o.criado_em, o.usuario_id, o.problema_id)) m
     cross join lateral (values (m.usuario_id, m.problema_id), (m.u_velho, m.p_velho)) y(usuario_id, problema_id)
     where exists (select 1 from public.pontos_lancamentos pl
                    where pl.usuario_id = y.usuario_id and pl.problema_id = y.problema_id)));
  return null;
end;
$$;
create trigger emblemas_relato_ins after insert on public.relatos
  referencing new table as linhas for each statement execute function app.gat_emblemas_relato();
create trigger emblemas_relato_del after delete on public.relatos
  referencing old table as linhas for each statement execute function app.gat_emblemas_relato();
create trigger emblemas_relato_upd after update on public.relatos
  referencing new table as novas old table as velhas
  for each statement execute function app.gat_emblemas_relato_upd();

-- problemas: categoria (especialidade) e bairro (fiscal) mudam o crédito de quem contribuiu
create function app.gat_emblemas_problema() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.marcar_emblemas(array(
    select pl.usuario_id
      from novas n join velhas o on o.id = n.id
      join public.pontos_lancamentos pl on pl.problema_id = n.id
     where n.categoria is distinct from o.categoria
        or n.bairro_id is distinct from o.bairro_id));
  return null;
end;
$$;
create trigger emblemas_problema_upd after update on public.problemas
  referencing new table as novas old table as velhas
  for each statement execute function app.gat_emblemas_problema();

-- perfis: banimento e exclusão tiram (e devolvem) os emblemas guardados
create function app.gat_emblemas_perfil() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.marcar_emblemas(array(
    select n.id from novas n join velhas o on o.id = n.id
     where n.banido is distinct from o.banido or n.excluido is distinct from o.excluido));
  return null;
end;
$$;
create trigger emblemas_perfil_upd after update on public.perfis
  referencing new table as novas old table as velhas
  for each statement execute function app.gat_emblemas_perfil();

-- metas e especialidades: recálculo de quem pode ter emblema. Sem lançamento não há contribuição
-- nem selo antigo (a regra antiga também vem de pontos_lancamentos); quem já tem linha guardada
-- entra para a linha sair se for o caso. Chamada direta (carga, operação) recalcula na hora.
create function app.recalcular_emblemas_todos() returns void
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v uuid;
begin
  for v in
    select usuario_id from public.pontos_lancamentos
    union
    select usuario_id from app.emblemas_nivel
    order by 1
  loop
    perform app.recalcular_emblemas(v);
  end loop;
end;
$$;
revoke all on function app.recalcular_emblemas_todos() from public, anon, authenticated;

-- O gatilho anota as mesmas pessoas e o recálculo também fica para o commit.
create function app.gat_emblemas_todos() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.marcar_emblemas(array(
    select usuario_id from public.pontos_lancamentos
    union
    select usuario_id from app.emblemas_nivel));
  return null;
end;
$$;
create trigger emblemas_metas after insert or update or delete or truncate on app.metas_especialidades
  for each statement execute function app.gat_emblemas_todos();
create trigger emblemas_especialidades after insert or update or delete or truncate on app.especialidades
  for each statement execute function app.gat_emblemas_todos();

revoke all on function app.gat_emblemas_por_usuario(), app.gat_emblemas_atualizado(), app.gat_emblemas_relato(), app.gat_emblemas_relato_upd(),
  app.gat_emblemas_problema(),
  app.gat_emblemas_perfil(), app.gat_emblemas_todos(), app.gat_emblemas_drenar() from public, anon, authenticated;

-- ===== carga inicial =====
-- Se uma migração futura redefinir app.emblemas_de, app.contribuicoes, app.selos_regra_antiga ou
-- app.semana_local (tudo o que decide o nível), ela precisa rodar de novo esta carga:
-- select app.recalcular_emblemas_todos();
select app.recalcular_emblemas_todos();

-- ===== leitores =====
-- Lê a tabela direto (a visão acessa tabelas com o papel do dono): sem chamada de função por linha.
create or replace view public.perfil_publico as
select u.id,
       u.apelido::text as apelido,
       u.criado_em,
       (   (select count(*) from public.pontos_lancamentos pl
             where pl.usuario_id = u.id and pl.tipo = 'relato') >= app.cfg('verificado_relatos')
       and u.criado_em <= app.agora() - make_interval(days => app.cfg('verificado_dias')::int)
       ) as verificado,
       coalesce((select array_agg(n.codigo order by n.codigo) from app.emblemas_nivel n
                  where n.usuario_id = u.id), '{}'::text[]) as selos,
       coalesce((select jsonb_agg(jsonb_build_object('codigo', n.codigo, 'nivel', n.nivel::int) order by es.ordem)
                   from app.emblemas_nivel n join app.especialidades es on es.codigo = n.codigo
                  where n.usuario_id = u.id), '[]'::jsonb) as emblemas
  from public.perfis u
 where not u.banido and not u.excluido;

-- A função intermediária da 0300 deixou de ter leitor: sai com o grant para anon e authenticated.
drop function app.emblemas_publicos(uuid);

-- Distribuição pela tabela: nível 0 = pessoas ativas sem linha naquele código.
create or replace function public.admin_distribuicao_emblemas() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_ativos bigint;
  v_niveis jsonb;
  v_bairros jsonb;
begin
  perform app.exigir_admin();

  select count(*) into v_ativos from public.perfis u where not u.banido and not u.excluido;

  with contagem as (
    select n.codigo, n.nivel::int as nivel, count(*) as pessoas
      from app.emblemas_nivel n
      join public.perfis u on u.id = n.usuario_id and not u.banido and not u.excluido
     group by n.codigo, n.nivel
  ),
  grade as (
    select es.codigo, es.ordem, g.nivel
      from app.especialidades es
     cross join lateral generate_series(
       0, (select max(mt.nivel) from app.metas_especialidades mt where mt.codigo = es.codigo)) g(nivel)
  )
  select jsonb_agg(jsonb_build_object(
           'codigo', g.codigo,
           'nivel', g.nivel,
           'pessoas', case when g.nivel = 0
                           then v_ativos - coalesce((select sum(c.pessoas) from contagem c where c.codigo = g.codigo), 0)
                           else coalesce((select c.pessoas from contagem c
                                           where c.codigo = g.codigo and c.nivel = g.nivel), 0) end)
         order by g.ordem, g.nivel)
    into v_niveis
    from grade g;

  with cats as (
    select c.bairro_id, count(distinct c.categoria) as n
      from app.contribuicoes c
     where c.codigo = 'fiscal_do_bairro'
     group by c.bairro_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('bairro', b.nome, 'categorias_elegiveis', coalesce(c.n, 0))
                            order by b.nome, b.id), '[]'::jsonb)
    into v_bairros
    from public.bairros b
    left join cats c on c.bairro_id = b.id;

  return jsonb_build_object('niveis', coalesce(v_niveis, '[]'::jsonb), 'bairros', v_bairros);
end;
$$;
