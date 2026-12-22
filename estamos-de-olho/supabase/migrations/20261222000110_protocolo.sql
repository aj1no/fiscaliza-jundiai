-- Protocolo sequencial dos problemas (D5 a): número fixo guardado no banco, visível só para a equipe.
-- Os problemas que já existem recebem números pela ordem de criação (criado_em, id). Os números
-- nunca são reaproveitados nem mudam. Nenhuma RPC cidadã passa a devolver o protocolo.
-- Reversão: supabase/reversao/20261222000110_protocolo.sql.

create sequence public.problemas_protocolo_seq as bigint;
revoke all on sequence public.problemas_protocolo_seq from public, anon, authenticated;

alter table public.problemas add column protocolo bigint;

-- O preenchimento só toca a coluna nova; o gatilho de emblemas (emblemas_problema_upd) só age quando
-- categoria ou bairro mudam.
update public.problemas p
   set protocolo = o.n
  from (select id, row_number() over (order by criado_em, id) as n from public.problemas) o
 where o.id = p.id;

select setval('public.problemas_protocolo_seq',
              coalesce((select max(protocolo) from public.problemas), 0) + 1, false);

alter table public.problemas
  alter column protocolo set not null,
  alter column protocolo set default nextval('public.problemas_protocolo_seq'),
  add constraint problemas_protocolo_key unique (protocolo);
alter sequence public.problemas_protocolo_seq owned by public.problemas.protocolo;

create function app.protocolo_imutavel() returns trigger
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
begin
  raise exception 'protocolo_imutavel';
end;
$$;
create trigger protocolo_imutavel before update of protocolo on public.problemas
  for each row when (new.protocolo is distinct from old.protocolo)
  execute function app.protocolo_imutavel();

create function app.protocolo_texto(p bigint) returns text
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  -- lpad sozinho cortaria números com mais de 5 dígitos (lpad('123456', 5) = '12345').
  select 'JO-' || lpad(p::text, greatest(5, char_length(p::text)), '0')
$$;

revoke all on function app.protocolo_imutavel(), app.protocolo_texto(bigint) from public, anon, authenticated;
