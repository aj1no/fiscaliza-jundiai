-- Pontos deixam de ser públicos: perfil_publico sem a coluna pontos.
-- Impede reconstruir ranking via /rest/v1/perfil_publico?order=pontos.desc.
-- Os pontos continuam em pontos_lancamentos (alimentam selos e "verificado").
drop view public.perfil_publico;

create view public.perfil_publico as
select u.id,
       u.apelido::text as apelido,
       u.criado_em,
       (   (select count(*) from public.pontos_lancamentos pl
             where pl.usuario_id = u.id and pl.tipo = 'relato') >= app.cfg('verificado_relatos')
       and u.criado_em <= app.agora() - make_interval(days => app.cfg('verificado_dias')::int)
       ) as verificado,
       coalesce((select array_agg(s.selo order by s.selo) from app.selos_usuario s where s.usuario_id = u.id),
                '{}'::text[]) as selos
  from public.perfis u
 where not u.banido and not u.excluido;

grant select on public.perfil_publico to anon, authenticated;
