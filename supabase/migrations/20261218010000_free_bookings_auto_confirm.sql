-- CHIMITUR: reservas sin cargo que se confirman solas y DNI sin repetir por salida (18/12).
-- 1) proposals.manual_free_approval: si está marcada, las reservas de total $0 de esa propuesta
--    quedan pendientes y el admin las aprueba (como antes). Por defecto, no: se confirman solas.
-- 2) create_booking:
--    - bloquea la salida mientras crea la reserva (dos reservas a la vez se hacen de a una);
--    - rechaza un DNI que ya está en otra reserva pendiente o confirmada de la misma salida;
--    - con total $0 y sin aprobación manual, confirma la reserva en el momento, por el trigger
--      bookings_confirm_check (el mismo control de cupo atómico que aprobar o pagar);
--    - devuelve también el estado en que quedó.
--    Las reservas sin cargo que ya estaban pendientes no cambian: las resuelve el admin.

alter table public.proposals
  add column manual_free_approval boolean not null default false;

-- Igual que 20261218000000, con lo de arriba.
-- p_participants: [{ "full_name", "dni", "fare_id", "birth_date" (AAAA-MM-DD), "notes"? }]
-- Devuelve { booking_id, status, access_token, total_amount }.
create or replace function public.create_booking(
  p_outing_id uuid,
  p_contact_name text,
  p_contact_phone text,
  p_contact_email text,
  p_participants jsonb,
  p_guardian_dni text,
  p_consent boolean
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
  v_name text := public.clean_line(p_contact_name);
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
  v_manual boolean;
  v_status public.booking_status := 'pending';
begin
  if not (select bookings_enabled from public.app_config where id = 1) then
    raise exception 'Las reservas todavía no están abiertas.' using errcode = 'CH001';
  end if;

  if p_consent is not true then
    raise exception 'Para reservar tenés que aceptar el uso de los datos.' using errcode = 'CH001';
  end if;

  -- Salida: publicada y futura.
  -- Bloquea la salida (como las confirmaciones y los cambios de cupo): dos reservas a la vez
  -- se hacen de a una, así el cupo de las que se confirman solas y el DNI repetido no se pisan.
  select * into v_outing from public.outings where id = p_outing_id for update;
  if not found or v_outing.status not in ('published', 'closed') then
    raise exception 'No encontramos esa salida.' using errcode = 'CH001';
  end if;
  if v_outing.starts_at <= now() then
    raise exception 'Esa salida ya empezó: no se puede reservar.' using errcode = 'CH001';
  end if;
  if v_outing.status <> 'published' then
    raise exception 'La inscripción para esta salida está cerrada.' using errcode = 'CH001';
  end if;
  v_outing_date := (v_outing.starts_at at time zone 'America/Argentina/Buenos_Aires')::date;

  -- Contacto.
  if char_length(v_name) < 1 or char_length(v_name) > 120 then
    raise exception 'Escribí tu nombre y apellido (hasta 120 caracteres).' using errcode = 'CH001';
  end if;
  if v_phone !~ '^[0-9]{8,15}$' then
    raise exception 'Revisá el teléfono: tiene que tener entre 8 y 15 números.' using errcode = 'CH001';
  end if;
  -- Email obligatorio desde el 18/12: por ahí van la confirmación y el aviso si se cancela la salida.
  if v_email is null then
    raise exception 'Escribí tu email: por ahí te mandamos la confirmación.' using errcode = 'CH001';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Revisá el email.' using errcode = 'CH001';
  end if;

  -- Participantes.
  if p_participants is null or jsonb_typeof(p_participants) <> 'array' then
    raise exception 'Agregá al menos un participante.' using errcode = 'CH001';
  end if;
  v_count := jsonb_array_length(p_participants);
  if v_count < 1 then
    raise exception 'Agregá al menos un participante.' using errcode = 'CH001';
  end if;
  if v_count > 20 then
    raise exception 'Podés reservar hasta 20 lugares por vez.' using errcode = 'CH001';
  end if;

  select a.available into v_available
  from public.outing_availability() a
  where a.outing_id = v_outing.id;
  if coalesce(v_available, 0) < 1 then
    raise exception 'No quedan lugares para esta salida.' using errcode = 'CH001';
  end if;
  if v_count > v_available then
    raise exception '% para esta salida: no alcanzan para % personas.',
      case when v_available = 1 then 'Queda 1 lugar' else 'Quedan ' || v_available || ' lugares' end,
      v_count using errcode = 'CH001';
  end if;

  -- Primera pasada: validar y calcular el total, sin escribir nada.
  for v_item, v_index in
    select value, ordinality from jsonb_array_elements(p_participants) with ordinality
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Participante %: datos inválidos.', v_index using errcode = 'CH001';
    end if;

    v_full_name := public.clean_line(v_item ->> 'full_name');
    if char_length(v_full_name) < 1 or char_length(v_full_name) > 120 then
      raise exception 'Participante %: escribí nombre y apellido (hasta 120 caracteres).',
        v_index using errcode = 'CH001';
    end if;

    v_dni := coalesce(v_item ->> 'dni', '');
    if v_dni !~ '^[0-9]{7,8}$' then
      raise exception 'Participante %: el DNI tiene que tener 7 u 8 números.',
        v_index using errcode = 'CH001';
    end if;
    if v_dni = any (v_dnis) then
      raise exception 'El DNI % está repetido en la reserva.', v_dni using errcode = 'CH001';
    end if;
    v_dnis := v_dnis || v_dni;
    -- Un DNI no puede estar en dos reservas activas de la misma salida (decidido el 18/12).
    if exists (
      select 1
      from public.participants pa
      join public.bookings b on b.id = pa.booking_id
      where b.outing_id = v_outing.id
        and b.status in ('pending', 'confirmed')
        and pa.dni = v_dni
    ) then
      raise exception 'El DNI % ya tiene una reserva para esta salida.', v_dni using errcode = 'CH001';
    end if;

    begin
      v_fare_id := (v_item ->> 'fare_id')::uuid;
      v_birth := (v_item ->> 'birth_date')::date;
    exception when others then
      raise exception 'Participante %: datos inválidos.', v_index using errcode = 'CH001';
    end;

    select f.price into v_price
    from public.fares f
    where f.id = v_fare_id and f.outing_id = v_outing.id;
    if not found then
      raise exception 'Participante %: elegí una tarifa de esta salida.', v_index using errcode = 'CH001';
    end if;
    v_total := v_total + v_price;

    if v_birth is null or v_birth <= date '1900-01-01'
       or v_birth > (now() at time zone 'America/Argentina/Buenos_Aires')::date then
      raise exception 'Participante %: revisá la fecha de nacimiento.', v_index using errcode = 'CH001';
    end if;
    -- Cumple 18 después del día de la salida → es menor ese día.
    if (v_birth + interval '18 years')::date > v_outing_date then
      v_has_minor := true;
      v_minor_dnis := v_minor_dnis || v_dni;
    end if;

    v_notes := public.clean_text(v_item ->> 'notes');
    if char_length(v_notes) > 1000 then
      raise exception 'Participante %: las aclaraciones pueden tener hasta 1000 caracteres.',
        v_index using errcode = 'CH001';
    end if;
  end loop;

  -- Adulto responsable: solo si hay menores (si no, no se guarda ese dato).
  if not v_has_minor then
    v_guardian := null;
  else
    if v_guardian is null then
      raise exception 'Como va un menor, necesitamos el DNI de un adulto responsable.'
        using errcode = 'CH001';
    end if;
    if v_guardian !~ '^[0-9]{7,8}$' then
      raise exception 'El DNI del adulto responsable tiene que tener 7 u 8 números.'
        using errcode = 'CH001';
    end if;
    if v_guardian = any (v_minor_dnis) then
      raise exception 'El adulto responsable tiene que ser mayor de 18 el día de la salida.'
        using errcode = 'CH001';
    end if;
  end if;

  -- Código secreto para ver la reserva y subir el comprobante. Se guarda solo su hash.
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

  insert into public.participants (booking_id, full_name, dni, fare_id, birth_date, notes, position)
  select
    v_booking_id,
    public.clean_line(e ->> 'full_name'),
    e ->> 'dni',
    (e ->> 'fare_id')::uuid,
    (e ->> 'birth_date')::date,
    public.clean_text(e ->> 'notes'),
    (ord - 1)::smallint
  from jsonb_array_elements(p_participants) with ordinality as t(e, ord)
  order by ord;

  -- Sin cargo: se confirma sola, salvo que la propuesta pida aprobarlas a mano (decidido el 18/12).
  -- Pasa por el trigger bookings_confirm_check, el mismo control de cupo que aprobar o pagar.
  -- La salida ya está bloqueada y los lugares se revisaron arriba, así que no debería faltar
  -- lugar; si igual falta, nada se crea y el mensaje es para el público.
  select p.manual_free_approval into v_manual from public.proposals p where p.id = v_outing.proposal_id;
  if v_total = 0 and not coalesce(v_manual, false) then
    begin
      update public.bookings set status = 'confirmed' where id = v_booking_id;
    exception when sqlstate 'CH002' then
      raise exception 'No quedan lugares suficientes para esta salida.' using errcode = 'CH001';
    end;
    v_status := 'confirmed';
  end if;

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'status', v_status,
    'access_token', v_token,
    'total_amount', v_total
  );
end;
$$;
