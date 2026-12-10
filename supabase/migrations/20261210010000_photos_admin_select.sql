-- CHIMITUR fase 2: el admin puede leer (y por lo tanto borrar) objetos del bucket de fotos.
--
-- Storage solo borra los objetos que quien llama puede seleccionar: sin esta política,
-- remove() no da error pero no borra nada y los archivos quedan huérfanos.
-- El público no la necesita: las fotos se sirven por URL pública del bucket, y así
-- tampoco puede listar los archivos del bucket.

create policy photos_admin_select on storage.objects
  for select to authenticated using (bucket_id = 'photos' and public.is_admin());
