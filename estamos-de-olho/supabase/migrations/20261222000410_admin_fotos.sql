-- Painel administrativo (lote 04, D9): a foto de conta excluída não abre nem para a equipe. É a definição
-- de 20261222000240_admin_fotos_portao.sql com uma mudança só, no ramo do painel: o arquivo tem de ser de um
-- relato cujo autor não excluiu a conta. Arquivo que não entrou em relato nenhum não tem autor a conferir e
-- também não abre. Relato oculto continua legível para a equipe, porque as denúncias precisam dele.
-- O ramo do cidadão (que já exige autor não excluído) fica igual. Grants não mudam.
-- Reversão: supabase/reversao/20261222000410_admin_fotos.sql.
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
          and (app.cfg('admin_exige_mfa') = 0 or app.sessao_aal2())
          and exists (
            select 1
              from public.relatos r
              join public.perfis pf on pf.id = r.usuario_id
             where r.foto_path = p_name
               and not pf.excluido))
$function$;
