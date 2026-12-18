-- Emblemas, parte 2: a exposição (Tarefa 6 da v5 final).
-- Selo passa a ser "emblema com nível >= 1". A regra antiga (a dos 10) fica só em
-- app.selos_regra_antiga, lida por app.emblemas_de para preservar quem já tinha o selo.

-- ===== app.selos_usuario: derivada dos níveis =====
-- "create or replace" com as mesmas colunas (usuario_id uuid, selo text): perfil_publico e o
-- 08_rankings continuam lendo pelo mesmo nome.
create or replace view app.selos_usuario as
select u.id as usuario_id, e.codigo as selo
  from public.perfis u
 cross join lateral app.emblemas_de(u.id) e
 where e.nivel >= 1 and not u.banido;
revoke all on app.selos_usuario from public, anon, authenticated;

-- ===== a parte pública dos emblemas =====
-- A visão perfil_publico roda com o papel de quem lê, e a execução de função é conferida para
-- esse papel: anon e authenticated não executam app.emblemas_de (que tem totais, metas e datas).
-- Esta função devolve só código, nível (>= 1) e a ordem do catálogo, e nada de conta banida ou
-- excluída. O esquema app não é exposto pela API, então ela não vira RPC.
create function app.emblemas_publicos(p_usuario uuid)
returns table (codigo text, nivel int, ordem smallint)
language sql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
  select e.codigo, e.nivel, es.ordem
    from public.perfis u
   cross join lateral app.emblemas_de(u.id) e
    join app.especialidades es on es.codigo = e.codigo
   where u.id = p_usuario and not u.banido and not u.excluido and e.nivel >= 1
$$;
revoke all on function app.emblemas_publicos(uuid) from public, anon, authenticated;
grant execute on function app.emblemas_publicos(uuid) to anon, authenticated;

-- ===== perfil_publico: as 5 colunas de 20261215000200 e mais emblemas =====
-- emblemas = [{codigo, nivel}] com nível >= 1, na ordem do catálogo (app.especialidades.ordem).
-- Nada de progresso, totais, datas nem bairro. selos continua a lista de códigos em ordem
-- alfabética, como antes. Uma leitura dos emblemas por pessoa alimenta as duas colunas.
create or replace view public.perfil_publico as
select u.id,
       u.apelido::text as apelido,
       u.criado_em,
       (   (select count(*) from public.pontos_lancamentos pl
             where pl.usuario_id = u.id and pl.tipo = 'relato') >= app.cfg('verificado_relatos')
       and u.criado_em <= app.agora() - make_interval(days => app.cfg('verificado_dias')::int)
       ) as verificado,
       coalesce(em.selos, '{}'::text[]) as selos,
       coalesce(em.emblemas, '[]'::jsonb) as emblemas
  from public.perfis u
  cross join lateral (
    select array_agg(e.codigo order by e.codigo) as selos,
           jsonb_agg(jsonb_build_object('codigo', e.codigo, 'nivel', e.nivel) order by e.ordem) as emblemas
      from app.emblemas_publicos(u.id) e
  ) em
 where not u.banido and not u.excluido;

grant select on public.perfil_publico to anon, authenticated;

-- ===== distribuição para o admin =====
-- Agregada: por código e nível (0 até o máximo), quantas pessoas ativas; por bairro, quantas
-- categorias distintas têm problemas elegíveis (os que geram crédito de fiscal: publicados).
-- Serve para o dono medir as metas na produção. Nenhum id nem apelido sai daqui.
create function public.admin_distribuicao_emblemas() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_niveis jsonb;
  v_bairros jsonb;
begin
  perform app.exigir_admin();

  with pessoas as (
    select e.codigo, e.nivel
      from public.perfis u
     cross join lateral app.emblemas_de(u.id) e
     where not u.banido and not u.excluido
  ),
  grade as (
    select es.codigo, es.ordem, n.nivel
      from app.especialidades es
     cross join lateral generate_series(
       0, (select max(mt.nivel) from app.metas_especialidades mt where mt.codigo = es.codigo)) n(nivel)
  )
  select jsonb_agg(jsonb_build_object(
           'codigo', g.codigo,
           'nivel', g.nivel,
           'pessoas', (select count(*) from pessoas p where p.codigo = g.codigo and p.nivel = g.nivel))
         order by g.ordem, g.nivel)
    into v_niveis
    from grade g;

  select coalesce(jsonb_agg(jsonb_build_object(
           'bairro', b.nome,
           'categorias_elegiveis', (select count(distinct c.categoria) from app.contribuicoes c
                                     where c.codigo = 'fiscal_do_bairro' and c.bairro_id = b.id))
         order by b.nome, b.id), '[]'::jsonb)
    into v_bairros
    from public.bairros b;

  return jsonb_build_object('niveis', coalesce(v_niveis, '[]'::jsonb), 'bairros', v_bairros);
end;
$$;
revoke all on function public.admin_distribuicao_emblemas() from public, anon;
grant execute on function public.admin_distribuicao_emblemas() to authenticated;
