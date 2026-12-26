-- Inventário das fotos (lote C). Só leitura: roda numa transação read only e termina em rollback.
-- Serve para conferir o banco hospedado antes de decidir o que fazer com as fotos de caminho
-- antigo (<uid-da-conta>/<uuid>.jpg), que carregam o id da conta no nome.
--
-- Local:
--   docker exec -i supabase_db_estamos-de-olho psql -U postgres -d postgres < scripts/fotos/inventario.sql
-- Hospedado: o mesmo arquivo pelo psql com a URL de conexão do projeto (nada é alterado).

begin read only;

-- 1. Objetos do bucket fotos por formato do nome, com quantidade e bytes.
--    antigo: <uid>/<...> (pasta com o id da conta); novo: <uuid>.jpg na raiz; outro: o resto.
select case
         when o.name ~ '^[0-9a-f-]{36}/' then 'antigo'
         when o.name ~ '^[0-9a-f-]{36}\.jpg$' then 'novo'
         else 'outro'
       end as formato,
       count(*) as objetos,
       coalesce(sum((o.metadata ->> 'size')::bigint), 0) as bytes
  from storage.objects o
 where o.bucket_id = 'fotos'
 group by 1
 order by 1;

-- 2. Relatos com foto de caminho antigo, por estado do problema, relato oculto e autor excluído.
select pr.status as status_problema,
       r.oculto,
       pf.excluido as autor_excluido,
       count(*) as relatos
  from public.relatos r
  join public.problemas pr on pr.id = r.problema_id
  join public.perfis pf on pf.id = r.usuario_id
 where r.foto_path ~ '^[0-9a-f-]{36}/'
 group by 1, 2, 3
 order by 1, 2, 3;

-- 3. Relatos cujo foto_path não tem objeto no bucket (arquivo apagado ou nunca enviado).
select r.id as relato_id,
       r.foto_path,
       pr.status as status_problema,
       r.oculto,
       r.criado_em
  from public.relatos r
  join public.problemas pr on pr.id = r.problema_id
 where r.foto_path is not null
   and not exists (select 1 from storage.objects o
                    where o.bucket_id = 'fotos' and o.name = r.foto_path)
 order by r.criado_em, r.id;

rollback;
