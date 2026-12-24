-- Reversão de migrations/20261222000410_admin_fotos.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Devolve public.foto_legivel à definição de
-- 20261222000240_admin_fotos_portao.sql: a equipe volta a ler também a foto de conta excluída.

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
          and app.membro_tem('lista', 'r')
          and (app.cfg('admin_exige_mfa') = 0 or app.sessao_aal2()))
$function$;
