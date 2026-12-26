-- Painel administrativo (lote 02): a foto privada no portão novo. public.foto_legivel é a definição
-- efetiva antes desta migração (pg_get_functiondef, vinda de 20261217000500_fotos_privadas.sql) com
-- uma mudança só: o ramo do painel deixa de aceitar qualquer perfis.admin e pede um membro ativo e
-- vinculado com lista R (app.membro_tem), e a segunda etapa quando admin_exige_mfa <> 0. O ramo do
-- cidadão fica igual. O "autor não excluído" para o painel fica para o lote 04. Grants não mudam
-- (create or replace mantém anon e authenticated com execute).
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
