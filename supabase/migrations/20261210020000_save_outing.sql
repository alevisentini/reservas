-- CHIMITUR fase 2: editor de salidas.
-- 1) El cupo nunca puede quedar por debajo de los participantes confirmados (regla en la base).
-- 2) save_outing: crea o actualiza una salida con sus tarifas en una sola transacción.

-- ---------------------------------------------------------------------------
-- Cupo >= confirmados
-- ---------------------------------------------------------------------------
-- Corre al bajar el cupo. La fila de la salida ya está bloqueada por el UPDATE, así que
-- una aprobación de reserva (fase 4) que bloquee la misma fila no puede colarse en el medio.
create function public.check_outing_capacity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_confirmed integer;
begin
  if new.capacity < old.capacity then
    select count(*) into v_confirmed
    from public.participants p
    join public.bookings b on b.id = p.booking_id
    where b.outing_id = new.id and b.status = 'confirmed';

    if new.capacity < v_confirmed then
      raise exception 'Ya hay % lugares confirmados: el cupo no puede ser menor.', v_confirmed;
    end if;
  end if;
  return new;
end;
$$;

create trigger outings_capacity_check
  before update of capacity on public.outings
  for each row execute function public.check_outing_capacity();

revoke execute on function public.check_outing_capacity() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- save_outing
-- ---------------------------------------------------------------------------
-- p_outing_id null = salida nueva (nace en borrador). p_fares: [{ "id"?: uuid, "name": text, "price": int }]
-- en el orden en que se muestran. Las tarifas existentes que no vienen en la lista se quitan,
-- salvo que algún participante ya las haya elegido. Los mensajes de error son para el admin.
create function public.save_outing(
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

  -- Ids de tarifas que se conservan (los que vienen con id).
  select coalesce(array_agg((f ->> 'id')::uuid), '{}')
  into v_kept
  from jsonb_array_elements(p_fares) as f
  where f ? 'id' and f ->> 'id' is not null;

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
    update public.outings
    set starts_at = p_starts_at, capacity = p_capacity
    where id = v_id;
  end if;

  for v_fare in select value from jsonb_array_elements(p_fares) loop
    if v_fare ? 'id' and v_fare ->> 'id' is not null then
      v_fare_id := (v_fare ->> 'id')::uuid;
      update public.fares
      set name = v_fare ->> 'name', price = (v_fare ->> 'price')::integer, position = v_position
      where id = v_fare_id;
    else
      insert into public.fares (outing_id, name, price, position)
      values (v_id, v_fare ->> 'name', (v_fare ->> 'price')::integer, v_position);
    end if;
    v_position := v_position + 1;
  end loop;

  return v_id;
end;
$$;

revoke execute on function public.save_outing(uuid, uuid, timestamptz, integer, jsonb) from public, anon;
grant execute on function public.save_outing(uuid, uuid, timestamptz, integer, jsonb) to authenticated;
