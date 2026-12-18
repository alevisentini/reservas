-- CHIMITUR: aviso por mail cuando se cancela una salida, y email obligatorio al reservar.
-- 1) outings.cancellation_reason: motivo opcional que escribe el admin al cancelar ("por lluvia").
--    Va en el mail y en la página de la reserva. Solo puede tenerlo una salida cancelada.
-- 2) create_booking: el email pasa a ser obligatorio (las reservas anteriores pueden no tenerlo).
-- 3) cancellation_emails: un registro por reserva con el estado del aviso y el hash del código
--    del link "Ver mi reserva" (como confirmation_emails).
--    claim_cancellation_email / finish_cancellation_email: toman y cierran cada envío. Solo el
--    admin logueado: los avisos salen al cancelar la salida desde el panel.
-- 4) booking_summary: devuelve el motivo y acepta también el código del link del aviso.

alter table public.outings
  add column cancellation_reason text
    check (
      cancellation_reason is null
      or (status = 'cancelled' and char_length(cancellation_reason) between 1 and 300)
    );

-- ---------------------------------------------------------------------------
-- create_booking: igual que 20261211010000, con el email obligatorio.
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Aviso de cancelación de la salida
-- ---------------------------------------------------------------------------

create table public.cancellation_emails (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  status text not null check (status in ('sending', 'sent', 'failed')),
  link_token_hash text not null check (link_token_hash ~ '^[0-9a-f]{64}$'),
  attempts integer not null default 1 check (attempts >= 1),
  sent_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.cancellation_emails enable row level security;

create policy cancellation_emails_admin_read on public.cancellation_emails
  for select to authenticated using (public.is_admin());

-- Nadie lo escribe desde la API: solo las dos funciones de abajo.
revoke all on public.cancellation_emails from anon;
revoke insert, update, delete, truncate on public.cancellation_emails from authenticated;

-- Toma el envío del aviso de una reserva de una salida cancelada. Solo el admin. Devuelve {result}:
--   claimed               hay que mandarlo: trae los datos del mail (sin DNI, teléfono ni aclaraciones)
--   already_sent          ya se mandó (salvo p_resend, el "Reenviar" del admin)
--   in_progress           otro pedido lo está mandando ahora
--   outing_not_cancelled  la salida no está cancelada
--   not_active            la reserva ya estaba rechazada o cancelada y nunca se le mandó el aviso
--   no_email              quien reservó no dejó email (reservas anteriores al email obligatorio)
--   unknown_booking       no existe
-- Una reserva que recibió el aviso lo puede volver a recibir aunque después se haya cancelado
-- (el admin cancela las reservas de la salida para devolver el dinero).
-- p_link_token_hash: hash del código nuevo del link. Reemplaza al anterior.
create function public.claim_cancellation_email(
  p_booking_id uuid,
  p_link_token_hash text,
  p_resend boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_b record;
  v_row public.cancellation_emails;
begin
  if not public.is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if p_link_token_hash is null or p_link_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Código del link inválido' using errcode = '22023';
  end if;

  -- Bloquea la reserva: dos pedidos a la vez se ordenan y solo uno la toma.
  select b.id, b.status, b.contact_email, b.contact_name,
         o.starts_at, o.status as outing_status, o.cancellation_reason, p.title
    into v_b
  from public.bookings b
  join public.outings o on o.id = b.outing_id
  join public.proposals p on p.id = o.proposal_id
  where b.id = p_booking_id
  for update of b;

  if not found then
    return jsonb_build_object('result', 'unknown_booking');
  end if;
  if v_b.outing_status <> 'cancelled' then
    return jsonb_build_object('result', 'outing_not_cancelled');
  end if;
  if v_b.contact_email is null then
    return jsonb_build_object('result', 'no_email');
  end if;

  select * into v_row from public.cancellation_emails where booking_id = p_booking_id;
  if found then
    if v_row.status = 'sent' and not coalesce(p_resend, false) then
      return jsonb_build_object('result', 'already_sent');
    end if;
    if v_row.status = 'sending' and v_row.updated_at > now() - interval '2 minutes' then
      return jsonb_build_object('result', 'in_progress');
    end if;
    update public.cancellation_emails
    set status = 'sending', link_token_hash = p_link_token_hash,
        attempts = attempts + 1, updated_at = now()
    where booking_id = p_booking_id;
  else
    if v_b.status not in ('pending', 'confirmed') then
      return jsonb_build_object('result', 'not_active');
    end if;
    insert into public.cancellation_emails (booking_id, status, link_token_hash)
    values (p_booking_id, 'sending', p_link_token_hash);
  end if;

  return jsonb_build_object(
    'result', 'claimed',
    'email', v_b.contact_email,
    'contact_name', v_b.contact_name,
    'starts_at', v_b.starts_at,
    'title', v_b.title,
    'reason', v_b.cancellation_reason,
    'people', (select count(*) from public.participants where booking_id = p_booking_id),
    -- Con un pago aprobado, el mail dice que el Chimi devuelve el dinero.
    'paid', exists (
      select 1 from public.payments pm where pm.booking_id = p_booking_id and pm.status = 'approved'
    )
  );
end;
$$;

revoke execute on function public.claim_cancellation_email(uuid, text, boolean) from public, anon;
grant execute on function public.claim_cancellation_email(uuid, text, boolean) to authenticated;

-- Anota cómo terminó el envío que se tomó con ese código. Si otro pedido lo volvió a tomar
-- (otro código), no pisa nada.
create function public.finish_cancellation_email(
  p_booking_id uuid,
  p_link_token_hash text,
  p_sent boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  update public.cancellation_emails
  set status = case when p_sent then 'sent' else 'failed' end,
      sent_at = case when p_sent then now() else sent_at end,
      updated_at = now()
  where booking_id = p_booking_id
    and link_token_hash = p_link_token_hash
    and status = 'sending';
end;
$$;

revoke execute on function public.finish_cancellation_email(uuid, text, boolean) from public, anon;
grant execute on function public.finish_cancellation_email(uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- booking_summary: igual que 20261215010000, más el motivo de la cancelación de la salida y el
-- código del link del aviso.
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
    'cancellation_policy', b.cancellation_policy,
    -- El pago que define cómo sigue (mismo orden que payment_block).
    'payment', (
      select jsonb_build_object('status', pm.status, 'status_detail', pm.status_detail)
      from public.payments pm
      where pm.booking_id = b.id
      order by (pm.status = 'approved') desc,
               (pm.status in ('in_process', 'authorized', 'in_mediation')) desc,
               pm.updated_at desc,
               pm.id
      limit 1
    ),
    'pay_block', public.payment_block(b.id),
    -- El motivo de rechazo está escrito para quien reservó.
    'rejection_reason', case when b.status = 'rejected' then b.rejection_reason end,
    'outing', jsonb_build_object(
      'id', o.id,
      'starts_at', o.starts_at,
      'status', o.status,
      -- También escrito para quien reservó (va en el aviso por mail).
      'cancellation_reason', case when o.status = 'cancelled' then o.cancellation_reason end,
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
    and encode(sha256(convert_to(p_token, 'UTF8')), 'hex') in (
      b.access_token_hash,
      (select e.link_token_hash from public.confirmation_emails e where e.booking_id = b.id),
      (select c.link_token_hash from public.cancellation_emails c where c.booking_id = b.id)
    );
$$;
