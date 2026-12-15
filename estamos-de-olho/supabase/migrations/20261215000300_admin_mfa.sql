-- Segurança: administradores precisam de verificação em duas etapas (TOTP, nível aal2 no JWT).
-- Quem roubar só a senha de um admin não consegue usar nenhuma função de administração.
-- A chave admin_exige_mfa (1 = exige) permite desligar em caso de emergência, só pelo banco.

insert into public.config (chave, valor) values ('admin_exige_mfa', 1)
on conflict (chave) do nothing;

create or replace function app.sessao_aal2() returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;

create or replace function app.exigir_admin() returns uuid
language plpgsql stable
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  if not exists (select 1 from public.perfis pf
                  where pf.id = v_uid and pf.admin and not pf.banido and not pf.excluido) then
    raise exception 'sem_permissao';
  end if;
  if app.cfg('admin_exige_mfa') <> 0 and not app.sessao_aal2() then
    raise exception 'mfa_necessario';
  end if;
  return v_uid;
end;
$$;

-- Resumo do admin: sem a segunda etapa, avisa que ela falta e não mostra números.
create or replace function public.admin_resumo() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  if not exists (select 1 from public.perfis pf
                  where pf.id = auth.uid() and pf.admin and not pf.banido and not pf.excluido) then
    return null;
  end if;
  if app.cfg('admin_exige_mfa') <> 0 and not app.sessao_aal2() then
    return jsonb_build_object('precisa_mfa', true, 'observacao', 0, 'em_analise', 0);
  end if;
  return jsonb_build_object(
    'precisa_mfa', false,
    'observacao', (select count(*)::int from public.perfis where em_observacao),
    'em_analise', (select count(*)::int from public.problemas
                    where em_analise and status in ('pendente', 'aberto')));
end;
$$;

revoke all on function public.admin_resumo() from public;
grant execute on function public.admin_resumo() to anon, authenticated;
