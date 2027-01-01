-- Reversão de migrations/20261222000910_metas_recalculo.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Devolve o recálculo das metas ao commit de quem muda.
-- Se havia um recálculo no meio, ele é terminado aqui, de uma vez: sem ele, parte das contas ficaria com a meta velha.
-- Rode antes da reversão da 0900.

select cron.unschedule(jobid) from cron.job where jobname = 'recalcular-metas';
do $$
begin
  while app.recalcular_metas_lote(1000000) loop end loop;
  if exists (select 1 from app.recalculos_metas r where r.concluido_em is null) then
    raise exception 'recalculo_inacabado';
  end if;
end $$;
drop procedure app.processar_recalculo_metas(int);

create or replace function app.recalcular_emblemas(p_usuario uuid) returns void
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

drop trigger emblemas_metas on app.metas_especialidades;
create trigger emblemas_metas after insert or update or delete or truncate on app.metas_especialidades
  for each statement execute function app.gat_emblemas_todos();

create or replace function app.metas_mudaram(p_versao int) returns bigint
language sql volatile
set search_path = public, app, extensions, pg_temp
as $$ select null::bigint $$;

drop function public.admin_recalculo_situacao(bigint);
drop function app.recalcular_metas_lote(int);
drop function app.refazer_emblemas(uuid, timestamptz);
drop function app.nivel_antes_de(uuid, text, timestamptz);
drop function app.recalculo_ativo();
drop table app.recalculos_metas;
