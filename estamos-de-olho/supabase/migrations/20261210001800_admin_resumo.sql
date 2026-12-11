-- Resumo para a tela de administração: null para quem não é admin (sem erro).
create function public.admin_resumo() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  if not exists (select 1 from public.perfis pf
                  where pf.id = auth.uid() and pf.admin and not pf.banido and not pf.excluido) then
    return null;
  end if;
  return jsonb_build_object(
    'observacao', (select count(*)::int from public.perfis where em_observacao),
    'em_analise', (select count(*)::int from public.problemas where em_analise));
end;
$$;

revoke all on function public.admin_resumo() from public;
grant execute on function public.admin_resumo() to anon, authenticated;
