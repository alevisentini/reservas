-- CHIMITUR fase 3: clean_line y clean_text son de uso interno de create_booking.
-- Supabase da permiso de ejecución a anon y authenticated sobre las funciones nuevas del
-- esquema public (no solo a "public"): hay que sacárselo a cada uno para que no queden
-- expuestas en la API. create_booking es security definer y las sigue pudiendo usar.
revoke execute on function public.clean_line(text) from anon, authenticated;
revoke execute on function public.clean_text(text) from anon, authenticated;
