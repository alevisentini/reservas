-- CHIMITUR fase 3: correcciones de la revisión de código sobre las reservas del público.
-- 1) participants.position: orden en que se cargaron los participantes (antes se perdía:
--    todos se insertan con el mismo created_at).
-- 2) clean_line / clean_text: la misma limpieza que hace la app (src/lib/booking-form.ts),
--    para que una llamada directa a create_booking con la clave pública no guarde caracteres
--    de control ni espacios raros.
-- 3) create_booking: exige el consentimiento (p_consent), limpia los textos, guarda la
--    posición y usa un SQLSTATE propio (CH001) para los mensajes escritos para el público:
--    la app muestra solo esos tal cual.
-- 4) booking_summary: participantes en el orden de las tarifas y, dentro de cada una, en el
--    orden en que se cargaron.

-- ---------------------------------------------------------------------------
-- 1) Posición de cada participante
-- ---------------------------------------------------------------------------
alter table public.participants
  add column position smallint not null default 0;

comment on column public.participants.position is
  'Orden en que se cargó el participante en la reserva (0 = primero).';

-- ---------------------------------------------------------------------------
-- 2) Limpieza de textos
-- ---------------------------------------------------------------------------
-- Una línea: sin caracteres de control y con los espacios colapsados.
create function public.clean_line(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(regexp_replace(
    regexp_replace(coalesce(p_value, ''), '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]', '', 'g'),
    '\s+', ' ', 'g'));
$$;

-- Texto de varias líneas: saltos de línea normalizados y sin caracteres de control
-- (salvo salto de línea y tabulación).
create function public.clean_text(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(regexp_replace(
    regexp_replace(coalesce(p_value, ''), '\r\n?', E'\n', 'g'),
    '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]', '', 'g'));
$$;

revoke execute on function public.clean_line(text) from public;
revoke execute on function public.clean_text(text) from public;

-- ---------------------------------------------------------------------------
-- 3) create_booking con consentimiento (cambia la firma: se reemplaza)
-- ---------------------------------------------------------------------------
drop function public.create_booking(uuid, text, text, text, jsonb, text);

-- p_participants: [{ "full_name", "dni", "fare_id", "birth_date" (AAAA-MM-DD), "notes"? }]
-- La app ya normaliza (espacios, DNI y teléfono solo con números); acá se limpia y valida de nuevo.
-- Es menor quien no cumplió 18 el día de la salida (en hora de Argentina). Si hay menores,
-- p_guardian_dni es obligatorio: el DNI de un participante mayor o de un adulto aparte.
-- Los errores de validación usan el código CH001 y su mensaje es para mostrar al público.
-- Devuelve { booking_id, access_token, total_amount }. El código no se puede recuperar después.
create function public.create_booking(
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
begin
  if not (select bookings_enabled from public.app_config where id = 1) then
    raise exception 'Las reservas todavía no están abiertas.' using errcode = 'CH001';
  end if;

  if p_consent is not true then
    raise exception 'Para reservar tenés que aceptar el uso de los datos.' using errcode = 'CH001';
  end if;

  -- Salida: publicada y futura.
  select * into v_outing from public.outings where id = p_outing_id;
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
  if v_email is not null
     and (char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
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

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'access_token', v_token,
    'total_amount', v_total
  );
end;
$$;

revoke execute on function public.create_booking(uuid, text, text, text, jsonb, text, boolean) from public;
grant execute on function public.create_booking(uuid, text, text, text, jsonb, text, boolean) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4) booking_summary: participantes en el orden en que se cargaron
-- ---------------------------------------------------------------------------
create or replace function public.booking_summary(p_booking_id uuid, p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'booking_id', b.id,
    'status', b.status,
    'total_amount', b.total_amount,
    'created_at', b.created_at,
    'contact_name', b.contact_name,
    'receipt_uploaded', b.receipt_path is not null,
    -- El motivo de rechazo está escrito para quien reservó.
    'rejection_reason', case when b.status = 'rejected' then b.rejection_reason end,
    'outing', jsonb_build_object(
      'id', o.id,
      'starts_at', o.starts_at,
      'status', o.status,
      'proposal_id', p.id,
      'title', p.title,
      'meeting_point', p.meeting_point
    ),
    'participants', coalesce((
      select jsonb_agg(
        jsonb_build_object('full_name', pa.full_name, 'fare_name', f.name)
        order by f.position, pa.position, pa.created_at, pa.id
      )
      from public.participants pa
      join public.fares f on f.id = pa.fare_id
      where pa.booking_id = b.id
    ), '[]'::jsonb)
  )
  from public.bookings b
  join public.outings o on o.id = b.outing_id
  join public.proposals p on p.id = o.proposal_id
  where b.id = p_booking_id
    and p_token ~ '^[0-9a-f]{64}$'
    and b.access_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;
