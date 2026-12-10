-- CHIMITUR fase 2: correcciones de la revisión de código.
-- 1) Registro de cambios de salidas y tarifas (quién y cuándo): mover la fecha de una salida
--    con reservas confirmadas las modifica, y CLAUDE.md exige dejar registro.
-- 2) Publicar exige tarifas y fecha futura, validado en la base (evita carreras entre pestañas).
-- 3) save_outing: no edita salidas canceladas ni pasadas, no acepta fechas pasadas,
--    ni tarifas repetidas, ni una propuesta que no coincide con la salida.
-- 4) outing_confirmed_counts: confirmados por salida para el panel (sin traer reservas).
-- 5) Fotos: alta, reordenamiento y baja atómicos (límite, posición y portada en la base).

-- ---------------------------------------------------------------------------
-- 1) Registro de cambios de salidas y tarifas
-- ---------------------------------------------------------------------------

create table public.outing_audit (
  id bigint generated always as identity primary key,
  outing_id uuid not null,
  table_name text not null,
  action text not null,
  changed_by uuid,
  changed_at timestamptz not null default now(),
  old_data jsonb,
  new_data jsonb
);

create index outing_audit_outing_idx on public.outing_audit (outing_id, changed_at);

create function public.log_outing_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outing uuid;
begin
  if tg_table_name = 'outings' then
    v_outing := coalesce(new.id, old.id);
  else
    v_outing := coalesce(new.outing_id, old.outing_id);
  end if;

  insert into public.outing_audit (outing_id, table_name, action, changed_by, old_data, new_data)
  values (
    v_outing,
    tg_table_name,
    lower(tg_op),
    auth.uid(),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create trigger outings_audit
  after update or delete on public.outings
  for each row execute function public.log_outing_change();

create trigger fares_audit
  after insert or update or delete on public.fares
  for each row execute function public.log_outing_change();

alter table public.outing_audit enable row level security;
create policy outing_audit_admin_read on public.outing_audit
  for select to authenticated using (public.is_admin());
revoke insert, update, delete, truncate on public.outing_audit from anon, authenticated;
revoke execute on function public.log_outing_change() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2) Publicar exige tarifas y fecha futura
-- ---------------------------------------------------------------------------
-- Corre en el mismo UPDATE que cambia el estado, con la fila bloqueada: si otra pestaña
-- quitó las tarifas (save_outing bloquea la misma fila), este chequeo ya lo ve.
create function public.check_outing_publish()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'published' and old.status is distinct from 'published' then
    if not exists (select 1 from public.fares where outing_id = new.id) then
      raise exception 'Cargá al menos una tarifa antes de publicar la salida.';
    end if;
    if new.starts_at <= now() then
      raise exception 'La salida ya pasó: no se puede publicar.';
    end if;
  end if;
  return new;
end;
$$;

create trigger outings_publish_check
  before update of status on public.outings
  for each row execute function public.check_outing_publish();

revoke execute on function public.check_outing_publish() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) save_outing con las reglas nuevas (misma firma)
-- ---------------------------------------------------------------------------
create or replace function public.save_outing(
  p_outing_id uuid,
  p_proposal_id uuid,
  p_starts_at timestamptz,
  p_capacity integer,
  p_fares jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_outing public.outings%rowtype;
  v_id uuid;
  v_fare jsonb;
  v_fare_id uuid;
  v_position integer := 0;
  v_count integer;
  v_kept uuid[];
  v_used text;
begin
  if not public.is_admin() then
    raise exception 'Solo el admin puede guardar salidas.' using errcode = '42501';
  end if;

  if p_starts_at is null then
    raise exception 'Elegí fecha y hora.';
  end if;
  if p_starts_at <= now() then
    raise exception 'Esa fecha ya pasó: elegí una fecha futura.';
  end if;
  if p_capacity is null or p_capacity < 1 or p_capacity > 10000 then
    raise exception 'El cupo tiene que ser entre 1 y 10.000.';
  end if;
  if p_fares is null or jsonb_typeof(p_fares) <> 'array' then
    raise exception 'Tarifas inválidas.';
  end if;
  v_count := jsonb_array_length(p_fares);
  if v_count > 20 then
    raise exception 'Podés cargar hasta 20 tarifas.';
  end if;

  -- Ids de tarifas que se conservan (los que vienen con id). No pueden repetirse.
  select coalesce(array_agg((f ->> 'id')::uuid), '{}')
  into v_kept
  from jsonb_array_elements(p_fares) as f
  where f ? 'id' and f ->> 'id' is not null;

  if (select count(distinct k) from unnest(v_kept) as k) <> cardinality(v_kept) then
    raise exception 'Tarifas inválidas. Recargá la página y probá de nuevo.';
  end if;

  if p_outing_id is null then
    if not exists (select 1 from public.proposals where id = p_proposal_id) then
      raise exception 'La propuesta no existe.';
    end if;
    if cardinality(v_kept) > 0 then
      raise exception 'Tarifas inválidas.';
    end if;
    insert into public.outings (proposal_id, starts_at, capacity, status)
    values (p_proposal_id, p_starts_at, p_capacity, 'draft')
    returning id into v_id;
  else
    select * into v_outing from public.outings where id = p_outing_id for update;
    if not found then
      raise exception 'La salida ya no existe.';
    end if;
    v_id := v_outing.id;

    if v_outing.proposal_id is distinct from p_proposal_id then
      raise exception 'Pedido inválido. Recargá la página y probá de nuevo.';
    end if;
    if v_outing.status = 'cancelled' then
      raise exception 'Una salida cancelada no se edita. Para reprogramarla, duplicala.';
    end if;
    if v_outing.starts_at <= now() then
      raise exception 'La salida ya pasó: no se edita.';
    end if;

    if v_outing.status in ('published', 'closed') and v_count = 0 then
      raise exception 'Una salida publicada o cerrada tiene que tener al menos una tarifa.';
    end if;

    -- Las tarifas con id tienen que ser de esta salida.
    if exists (
      select 1 from unnest(v_kept) as k(id)
      where not exists (select 1 from public.fares f where f.id = k.id and f.outing_id = v_id)
    ) then
      raise exception 'Tarifas inválidas. Recargá la página y probá de nuevo.';
    end if;

    -- No se quita una tarifa que ya eligió algún participante.
    select f.name into v_used
    from public.fares f
    where f.outing_id = v_id
      and f.id <> all (v_kept)
      and exists (select 1 from public.participants p where p.fare_id = f.id)
    limit 1;
    if v_used is not null then
      raise exception 'La tarifa "%" ya la eligieron participantes: no se puede quitar.', v_used;
    end if;

    delete from public.fares where outing_id = v_id and id <> all (v_kept);

    -- El trigger de cupo valida que no quede por debajo de los confirmados.
    -- El cambio de fecha queda en outing_audit (quién y cuándo).
    update public.outings
    set starts_at = p_starts_at, capacity = p_capacity
    where id = v_id
      and (starts_at is distinct from p_starts_at or capacity is distinct from p_capacity);
  end if;

  for v_fare in select value from jsonb_array_elements(p_fares) loop
    if v_fare ? 'id' and v_fare ->> 'id' is not null then
      v_fare_id := (v_fare ->> 'id')::uuid;
      update public.fares
      set name = v_fare ->> 'name', price = (v_fare ->> 'price')::integer, position = v_position
      where id = v_fare_id
        and (name, price, position) is distinct from
            (v_fare ->> 'name', (v_fare ->> 'price')::integer, v_position::smallint);
    else
      insert into public.fares (outing_id, name, price, position)
      values (v_id, v_fare ->> 'name', (v_fare ->> 'price')::integer, v_position);
    end if;
    v_position := v_position + 1;
  end loop;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4) Confirmados por salida (panel del admin)
-- ---------------------------------------------------------------------------
-- Una fila por salida con reservas confirmadas: no depende del límite de filas de la API
-- como traer todas las reservas.
create function public.outing_confirmed_counts()
returns table (outing_id uuid, confirmed integer)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo el admin.' using errcode = '42501';
  end if;
  return query
    select b.outing_id, count(p.id)::integer
    from public.bookings b
    join public.participants p on p.booking_id = b.id
    where b.status = 'confirmed'
    group by b.outing_id;
end;
$$;

revoke execute on function public.outing_confirmed_counts() from public, anon;
grant execute on function public.outing_confirmed_counts() to authenticated;

-- ---------------------------------------------------------------------------
-- 5) Fotos de propuestas
-- ---------------------------------------------------------------------------
-- Alta: bloquea la propuesta, así dos subidas a la vez no pasan el límite (12, igual que
-- MAX_PHOTOS_PER_PROPOSAL) ni repiten posición. Si no tenía portada, esta pasa a serlo.
create function public.add_proposal_photo(p_proposal_id uuid, p_path text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_cover text;
begin
  if not public.is_admin() then
    raise exception 'Solo el admin.' using errcode = '42501';
  end if;
  if p_path is null or p_path not like 'proposals/' || p_proposal_id::text || '/%' then
    raise exception 'Pedido inválido.';
  end if;

  select cover_photo_path into v_cover from public.proposals where id = p_proposal_id for update;
  if not found then
    raise exception 'La propuesta ya no existe.';
  end if;
  if (select count(*) from public.proposal_photos where proposal_id = p_proposal_id) >= 12 then
    raise exception 'Ya tiene 12 fotos, que es el máximo. Borrá alguna.';
  end if;

  insert into public.proposal_photos (proposal_id, path, position)
  values (
    p_proposal_id,
    p_path,
    coalesce((select max(position) + 1 from public.proposal_photos where proposal_id = p_proposal_id), 0)
  );

  if v_cover is null then
    update public.proposals set cover_photo_path = p_path where id = p_proposal_id;
  end if;
end;
$$;

-- Reordenamiento: recibe todos los ids de la galería en el orden nuevo, en una sola transacción.
create function public.reorder_proposal_photos(p_proposal_id uuid, p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo el admin.' using errcode = '42501';
  end if;
  perform 1 from public.proposals where id = p_proposal_id for update;
  if not found then
    raise exception 'La propuesta ya no existe.';
  end if;
  if p_ids is null
     or (select count(distinct i) from unnest(p_ids) as i) <> cardinality(p_ids)
     or (select array_agg(id order by id) from public.proposal_photos where proposal_id = p_proposal_id)
        is distinct from (select array_agg(i order by i) from unnest(p_ids) as i) then
    raise exception 'Las fotos cambiaron mientras tanto. Recargá la página.';
  end if;

  update public.proposal_photos ph
  set position = (o.ord - 1)::smallint
  from unnest(p_ids) with ordinality as o(id, ord)
  where ph.id = o.id;
end;
$$;

-- Baja: borra la fila y, si era la portada, pasa la portada a la primera que quede.
-- Devuelve la ruta del archivo para sacarlo del bucket.
create function public.delete_proposal_photo(p_photo_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_photo public.proposal_photos%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Solo el admin.' using errcode = '42501';
  end if;
  select * into v_photo from public.proposal_photos where id = p_photo_id;
  if not found then
    raise exception 'La foto ya no existe.';
  end if;
  perform 1 from public.proposals where id = v_photo.proposal_id for update;

  delete from public.proposal_photos where id = p_photo_id;

  update public.proposals
  set cover_photo_path = (
    select path from public.proposal_photos
    where proposal_id = v_photo.proposal_id
    order by position, created_at
    limit 1
  )
  where id = v_photo.proposal_id and cover_photo_path = v_photo.path;

  return v_photo.path;
end;
$$;

revoke execute on function public.add_proposal_photo(uuid, text) from public, anon;
revoke execute on function public.reorder_proposal_photos(uuid, uuid[]) from public, anon;
revoke execute on function public.delete_proposal_photo(uuid) from public, anon;
grant execute on function public.add_proposal_photo(uuid, text) to authenticated;
grant execute on function public.reorder_proposal_photos(uuid, uuid[]) to authenticated;
grant execute on function public.delete_proposal_photo(uuid) to authenticated;
