-- Selos, perfil público e rankings. Views com dono postgres (sem security_invoker),
-- então leem as tabelas protegidas; o acesso é só de leitura e só das colunas expostas.

-- As views de ranking chamam app.dias_aberto como o papel do cliente (anon/authenticated),
-- que não tem acesso ao schema app: a função passa a executar com os direitos do dono.
alter function app.dias_aberto(uuid) security definer;

-- Selos derivados dos lançamentos de usuários não banidos (interna: sem grant).
create view app.selos_usuario as
with l as (
  select pl.usuario_id, pl.tipo, p.categoria, p.bairro_id
    from public.pontos_lancamentos pl
    join public.perfis u on u.id = pl.usuario_id and not u.banido
    left join public.problemas p on p.id = pl.problema_id
)
select usuario_id, 'primeiro_relato'::text as selo
  from l where tipo = 'relato' group by usuario_id
union all
select usuario_id, 'cacador_buracos'
  from l where tipo = 'relato' and categoria = 'buraco'
 group by usuario_id having count(*) >= 10
union all
select usuario_id, 'olho_no_mato'
  from l where tipo = 'relato' and categoria = 'mato_alto'
 group by usuario_id having count(*) >= 10
union all
select usuario_id, 'fiscal_do_bairro'
  from (select usuario_id, bairro_id, count(*) n
          from l where tipo = 'relato' and bairro_id is not null
         group by usuario_id, bairro_id) b
 group by usuario_id having max(n) >= 10
union all
select usuario_id, 'confirmador'
  from l where tipo in ('confirmacao', 'estorno_confirmacao')
 group by usuario_id
having count(*) filter (where tipo = 'confirmacao')
     - count(*) filter (where tipo = 'estorno_confirmacao') >= 10
union all
select usuario_id, 'pioneiro'
  from l where tipo = 'pioneiro' group by usuario_id having count(*) >= 10;

-- Perfil público: nunca expõe bairro nem e-mail.
create view public.perfil_publico as
select u.id,
       u.apelido::text as apelido,
       u.criado_em,
       coalesce((select sum(pl.pontos) from public.pontos_lancamentos pl where pl.usuario_id = u.id), 0)::int as pontos,
       (   (select count(*) from public.pontos_lancamentos pl
             where pl.usuario_id = u.id and pl.tipo = 'relato') >= app.cfg('verificado_relatos')
       and u.criado_em <= app.agora() - make_interval(days => app.cfg('verificado_dias')::int)
       ) as verificado,
       coalesce((select array_agg(s.selo order by s.selo) from app.selos_usuario s where s.usuario_id = u.id),
                '{}'::text[]) as selos
  from public.perfis u
 where not u.banido and not u.excluido;

create view public.ranking_cidadaos as
select u.id,
       u.apelido::text as apelido,
       coalesce(sum(pl.pontos), 0)::int as pontos_total,
       coalesce(sum(pl.pontos) filter (
         where date_trunc('month', pl.criado_em at time zone 'America/Sao_Paulo')
             = date_trunc('month', app.agora() at time zone 'America/Sao_Paulo')
       ), 0)::int as pontos_mes,
       ((select count(*) from public.pontos_lancamentos r
          where r.usuario_id = u.id and r.tipo = 'relato') >= app.cfg('verificado_relatos')
        and u.criado_em <= app.agora() - make_interval(days => app.cfg('verificado_dias')::int)
       ) as verificado
  from public.perfis u
  left join public.pontos_lancamentos pl on pl.usuario_id = u.id
 where u.apelido is not null and not u.banido and not u.excluido
 group by u.id, u.apelido, u.criado_em
 order by pontos_total desc, apelido;

-- Tempo de resolução por ciclo fechado (spec 6.3): cada ciclo com fim conta uma vez.
create view public.ranking_bairros as
with base as (
  select coalesce(b.nome, 'Sem bairro') as bairro, p.id, p.status
    from public.problemas p
    left join public.bairros b on b.id = p.bairro_id
   where p.status in ('aberto', 'resolvido')
)
select base.bairro,
       count(*) filter (where base.status = 'aberto')::int as abertos,
       coalesce(max(app.dias_aberto(base.id)) filter (where base.status = 'aberto'), 0)::int as mais_antigo_dias,
       (select round(avg(extract(epoch from c.fim - c.inicio) / 86400)::numeric, 1)
          from public.ciclos c join base b2 on b2.id = c.problema_id
         where b2.bairro = base.bairro and c.fim is not null)::numeric(6,1) as tempo_medio_resolucao_dias,
       (select count(*) from public.ciclos c join base b2 on b2.id = c.problema_id
         where b2.bairro = base.bairro and c.fim is not null)::int as ciclos_resolvidos
  from base
 group by base.bairro
 order by abertos desc, base.bairro;

create view public.ranking_categorias as
with base as (
  select p.categoria, p.id, p.status
    from public.problemas p
   where p.status in ('aberto', 'resolvido')
)
select base.categoria,
       count(*) filter (where base.status = 'aberto')::int as abertos,
       coalesce(max(app.dias_aberto(base.id)) filter (where base.status = 'aberto'), 0)::int as mais_antigo_dias,
       (select round(avg(extract(epoch from c.fim - c.inicio) / 86400)::numeric, 1)
          from public.ciclos c join base b2 on b2.id = c.problema_id
         where b2.categoria = base.categoria and c.fim is not null)::numeric(6,1) as tempo_medio_resolucao_dias,
       (select count(*) from public.ciclos c join base b2 on b2.id = c.problema_id
         where b2.categoria = base.categoria and c.fim is not null)::int as ciclos_resolvidos
  from base
 group by base.categoria
 order by abertos desc, base.categoria;

grant select on public.perfil_publico, public.ranking_cidadaos,
                public.ranking_bairros, public.ranking_categorias to anon, authenticated;
