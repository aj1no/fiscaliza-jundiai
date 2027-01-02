-- Reversão de migrations/20261222000240_admin_fotos_portao.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Devolve public.foto_legivel à definição de
-- antes (texto de pg_get_functiondef, igual byte a byte): o ramo do painel volta a aceitar perfis.admin.
-- Rode antes das reversões de 230, 220, 210, 200, 110 e 100.

CREATE OR REPLACE FUNCTION public.foto_legivel(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
  select exists (
           select 1
             from public.relatos r
             join public.problemas pr on pr.id = r.problema_id
             join public.perfis pf on pf.id = r.usuario_id
            where r.foto_path = p_name
              and not r.oculto
              and pr.status in ('aberto', 'resolvido')
              and not pf.excluido
              and app.visivel_ao_chamador(r.usuario_id))
      or (auth.uid() is not null
          and exists (select 1 from public.perfis pf
                       where pf.id = auth.uid() and pf.admin and not pf.banido and not pf.excluido)
          and (app.cfg('admin_exige_mfa') = 0 or app.sessao_aal2()))
$function$;
