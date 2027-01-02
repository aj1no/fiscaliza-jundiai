-- Bucket de fotos: público para leitura, só JPEG até 2 MB; envio só na própria pasta (uid/...).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 2097152, '{image/jpeg}')
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists fotos_insert_propria_pasta on storage.objects;
create policy fotos_insert_propria_pasta on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
