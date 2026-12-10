-- CHIMITUR fase 3: lo que necesita el público para ver la cartelera y reservar.
-- 1) app_config.bookings_enabled: interruptor de reservas. Arranca cerrado: la fase 3 se publica
--    antes que el pago (fase 4), y create_booking se puede llamar con la clave pública.
-- 2) upcoming_outings(): próximas salidas visibles con sus lugares libres y si aceptan reservas.
--    Solo conteos, nunca datos de personas.
-- 3) create_booking(): única forma de crear una reserva desde el público. Valida todo de nuevo
--    en la base, calcula el total con los precios de la base y devuelve el código secreto de la
--    reserva (en la base se guarda solo su hash).

-- ---------------------------------------------------------------------------
-- 1) Interruptor de reservas
-- ---------------------------------------------------------------------------
alter table public.app_config
  add column bookings_enabled boolean not null default false;

comment on column public.app_config.bookings_enabled is
  'Si el público puede reservar. Cerrado hasta que exista el pago (fase 4).';

-- ---------------------------------------------------------------------------
-- 2) Próximas salidas
-- ---------------------------------------------------------------------------
-- Publicadas o cerradas, con fecha futura. bookable = acepta reservas según la salida
-- (publicada y con lugar); el interruptor general se lee aparte en app_config.
-- Misma regla que usa create_booking.
create function public.upcoming_outings(p_proposal_id uuid default null)
returns table (
  outing_id uuid,
  proposal_id uuid,
  starts_at timestamptz,
  status public.outing_status,
  available integer,
  bookable boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    o.id,
    o.proposal_id,
    o.starts_at,
    o.status,
    a.available,
    o.status = 'published' and a.available > 0
  from public.outings o
  join public.outing_availability() a on a.outing_id = o.id
  where o.status in ('published', 'closed')
    and o.starts_at > now()
    and (p_proposal_id is null or o.proposal_id = p_proposal_id)
  order by o.starts_at;
$$;

revoke execute on function public.upcoming_outings(uuid) from public;
grant execute on function public.upcoming_outings(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) Crear una reserva
-- ---------------------------------------------------------------------------
-- p_participants: [{ "full_name", "dni", "fare_id", "birth_date" (AAAA-MM-DD), "notes"? }]
-- La app ya normaliza (espacios, DNI y teléfono solo con números); acá se valida de nuevo.
-- Es menor quien no cumplió 18 el día de la salida (en hora de Argentina). Si hay menores,
-- p_guardian_dni es obligatorio: el DNI de un participante mayor o de un adulto aparte.
-- Los errores de validación usan el código 22023 y su mensaje es para mostrar al público.
-- Devuelve { booking_id, access_token, total_amount }. El código no se puede recuperar después.
create function public.create_booking(
  p_outing_id uuid,
  p_contact_name text,
  p_contact_phone text,
  p_contact_email text,
  p_participants jsonb,
  p_guardian_dni text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_outing public.outings%rowtype;
  v_outing_date date;
  v_available integer;
  v_count integer;
  v_name text := btrim(coalesce(p_contact_name, ''));
  v_phone text := coalesce(p_contact_phone, '');
  v_email text := nullif(lower(btrim(coalesce(p_contact_email, ''))), '');
  v_guardian text := nullif(btrim(coalesce(p_guardian_dni, '')), '');
  v_item jsonb;
  v_index integer;
  v_full_name text;
  v_dni text;
  v_fare_id uuid;
  v_birth date;
  v_notes text;
  v_price integer;
  v_total integer := 0;
  v_has_minor boolean := false;
  v_dnis text[] := '{}';
  v_minor_dnis text[] := '{}';
  v_token text;
  v_booking_id uuid;
begin
  if not (select bookings_enabled from public.app_config where id = 1) then
    raise exception 'Las reservas todavía no están abiertas.' using errcode = '22023';
  end if;

  -- Salida: publicada y futura.
  select * into v_outing from public.outings where id = p_outing_id;
  if not found or v_outing.status not in ('published', 'closed') then
    raise exception 'No encontramos esa salida.' using errcode = '22023';
  end if;
  if v_outing.starts_at <= now() then
    raise exception 'Esa salida ya empezó: no se puede reservar.' using errcode = '22023';
  end if;
  if v_outing.status <> 'published' then
    raise exception 'La inscripción para esta salida está cerrada.' using errcode = '22023';
  end if;
  v_outing_date := (v_outing.starts_at at time zone 'America/Argentina/Buenos_Aires')::date;

  -- Contacto.
  if char_length(v_name) < 1 or char_length(v_name) > 120 then
    raise exception 'Escribí tu nombre y apellido (hasta 120 caracteres).' using errcode = '22023';
  end if;
  if v_phone !~ '^[0-9]{8,15}$' then
    raise exception 'Revisá el teléfono: tiene que tener entre 8 y 15 números.' using errcode = '22023';
  end if;
  if v_email is not null
     and (char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Revisá el email.' using errcode = '22023';
  end if;

  -- Participantes.
  if p_participants is null or jsonb_typeof(p_participants) <> 'array' then
    raise exception 'Agregá al menos un participante.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_participants);
  if v_count < 1 then
    raise exception 'Agregá al menos un participante.' using errcode = '22023';
  end if;
  if v_count > 20 then
    raise exception 'Podés reservar hasta 20 lugares por vez.' using errcode = '22023';
  end if;

  select a.available into v_available
  from public.outing_availability() a
  where a.outing_id = v_outing.id;
  if coalesce(v_available, 0) < 1 then
    raise exception 'No quedan lugares para esta salida.' using errcode = '22023';
  end if;
  if v_count > v_available then
    raise exception '% para esta salida: no alcanzan para % personas.',
      case when v_available = 1 then 'Queda 1 lugar' else 'Quedan ' || v_available || ' lugares' end,
      v_count using errcode = '22023';
  end if;

  -- Primera pasada: validar y calcular el total, sin escribir nada.
  for v_item, v_index in
    select value, ordinality from jsonb_array_elements(p_participants) with ordinality
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Participante %: datos inválidos.', v_index using errcode = '22023';
    end if;

    v_full_name := btrim(coalesce(v_item ->> 'full_name', ''));
    if char_length(v_full_name) < 1 or char_length(v_full_name) > 120 then
      raise exception 'Participante %: escribí nombre y apellido (hasta 120 caracteres).',
        v_index using errcode = '22023';
    end if;

    v_dni := coalesce(v_item ->> 'dni', '');
    if v_dni !~ '^[0-9]{7,8}$' then
      raise exception 'Participante %: el DNI tiene que tener 7 u 8 números.',
        v_index using errcode = '22023';
    end if;
    if v_dni = any (v_dnis) then
      raise exception 'El DNI % está repetido en la reserva.', v_dni using errcode = '22023';
    end if;
    v_dnis := v_dnis || v_dni;

    begin
      v_fare_id := (v_item ->> 'fare_id')::uuid;
      v_birth := (v_item ->> 'birth_date')::date;
    exception when others then
      raise exception 'Participante %: datos inválidos.', v_index using errcode = '22023';
    end;

    select f.price into v_price
    from public.fares f
    where f.id = v_fare_id and f.outing_id = v_outing.id;
    if not found then
      raise exception 'Participante %: elegí una tarifa de esta salida.', v_index using errcode = '22023';
    end if;
    v_total := v_total + v_price;

    if v_birth is null or v_birth <= date '1900-01-01'
       or v_birth > (now() at time zone 'America/Argentina/Buenos_Aires')::date then
      raise exception 'Participante %: revisá la fecha de nacimiento.', v_index using errcode = '22023';
    end if;
    -- Cumple 18 después del día de la salida → es menor ese día.
    if (v_birth + interval '18 years')::date > v_outing_date then
      v_has_minor := true;
      v_minor_dnis := v_minor_dnis || v_dni;
    end if;

    v_notes := coalesce(v_item ->> 'notes', '');
    if char_length(v_notes) > 1000 then
      raise exception 'Participante %: las aclaraciones pueden tener hasta 1000 caracteres.',
        v_index using errcode = '22023';
    end if;
  end loop;

  -- Adulto responsable: solo si hay menores (si no, no se guarda ese dato).
  if not v_has_minor then
    v_guardian := null;
  else
    if v_guardian is null then
      raise exception 'Como va un menor, necesitamos el DNI de un adulto responsable.'
        using errcode = '22023';
    end if;
    if v_guardian !~ '^[0-9]{7,8}$' then
      raise exception 'El DNI del adulto responsable tiene que tener 7 u 8 números.'
        using errcode = '22023';
    end if;
    if v_guardian = any (v_minor_dnis) then
      raise exception 'El adulto responsable tiene que ser mayor de 18 el día de la salida.'
        using errcode = '22023';
    end if;
  end if;

  -- Código secreto para subir el comprobante (fase 4). Se guarda solo su hash.
  v_token := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.bookings (
    outing_id, contact_name, contact_phone, contact_email,
    status, total_amount, guardian_dni, access_token_hash
  )
  values (
    v_outing.id, v_name, v_phone, v_email,
    'pending', v_total, v_guardian, encode(sha256(convert_to(v_token, 'UTF8')), 'hex')
  )
  returning id into v_booking_id;

  insert into public.participants (booking_id, full_name, dni, fare_id, birth_date, notes)
  select
    v_booking_id,
    btrim(e ->> 'full_name'),
    e ->> 'dni',
    (e ->> 'fare_id')::uuid,
    (e ->> 'birth_date')::date,
    coalesce(e ->> 'notes', '')
  from jsonb_array_elements(p_participants) with ordinality as t(e, ord)
  order by ord;

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'access_token', v_token,
    'total_amount', v_total
  );
end;
$$;

revoke execute on function public.create_booking(uuid, text, text, text, jsonb, text) from public;
grant execute on function public.create_booking(uuid, text, text, text, jsonb, text) to anon, authenticated;
