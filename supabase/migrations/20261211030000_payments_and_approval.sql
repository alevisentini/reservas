-- CHIMITUR fase 4, paso 2: pagos de Mercado Pago y confirmación de reservas con cupo atómico.
-- 1) Toda confirmación (admin o pago aprobado) pasa por un trigger que bloquea la salida y
--    controla el cupo: dos confirmaciones simultáneas nunca superan el cupo.
-- 2) approve_booking: aprobación del admin.
-- 3) payments + record_payment: registro idempotente de los pagos que la app consulta a
--    Mercado Pago. Lo llama el servidor con una clave propia (no la service_role).

-- ---------------------------------------------------------------------------
-- Confirmar con control de cupo
-- ---------------------------------------------------------------------------
-- Corre al pasar una reserva a confirmada, por cualquier camino (approve_booking,
-- record_payment o un update directo del admin). Bloquea la fila de la salida como
-- save_outing y el trigger de cupo, así que confirmaciones y cambios de cupo se ordenan.
-- Después del bloqueo, el conteo es una sentencia nueva y ve lo que confirmaron los demás.
create function public.check_booking_confirm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outing record;
  v_confirmed integer;
  v_own integer;
  v_free integer;
begin
  if new.status = 'confirmed'
     and (old.status <> 'confirmed' or new.outing_id <> old.outing_id) then
    select o.status, o.capacity into v_outing
    from public.outings o
    where o.id = new.outing_id
    for update;

    if v_outing.status not in ('published', 'closed') then
      raise exception 'La salida está %: no se puede confirmar la reserva.',
        case v_outing.status when 'cancelled' then 'cancelada' else 'en borrador' end
        using errcode = 'CH003';
    end if;

    select count(*) into v_confirmed
    from public.participants p
    join public.bookings b on b.id = p.booking_id
    where b.outing_id = new.outing_id and b.status = 'confirmed' and b.id <> new.id;

    select count(*) into v_own from public.participants where booking_id = new.id;

    if v_confirmed + v_own > v_outing.capacity then
      v_free := greatest(v_outing.capacity - v_confirmed, 0);
      raise exception 'Faltan % lugares: la salida tiene % libres y la reserva es de %.',
        v_confirmed + v_own - v_outing.capacity, v_free, v_own
        using errcode = 'CH002';
    end if;

    new.confirmed_at := now();
    new.confirmed_by := auth.uid();
  end if;
  return new;
end;
$$;

create trigger bookings_confirm_check
  before update on public.bookings
  for each row execute function public.check_booking_confirm();

revoke execute on function public.check_booking_confirm() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- approve_booking (admin)
-- ---------------------------------------------------------------------------
create function public.approve_booking(p_booking_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status public.booking_status;
begin
  if not public.is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  select status into v_status from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'No encontramos esa reserva.' using errcode = 'CH001';
  end if;
  if v_status <> 'pending' then
    raise exception 'Solo se pueden aprobar reservas pendientes.' using errcode = 'CH001';
  end if;

  -- El trigger bookings_confirm_check controla el cupo y registra quién y cuándo.
  update public.bookings set status = 'confirmed' where id = p_booking_id;
end;
$$;

revoke execute on function public.approve_booking(uuid) from public, anon;
grant execute on function public.approve_booking(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Pagos de Mercado Pago
-- ---------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete restrict,
  -- Número de pago de Mercado Pago. Único: cada pago se registra una sola vez.
  mp_payment_id text not null unique check (mp_payment_id ~ '^[0-9]{1,20}$'),
  status text not null check (status in (
    'pending', 'approved', 'authorized', 'in_process', 'in_mediation',
    'rejected', 'cancelled', 'refunded', 'charged_back'
  )),
  status_detail text not null default '' check (char_length(status_detail) <= 100),
  amount numeric(12, 2) not null check (amount >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  payment_method text not null default '' check (char_length(payment_method) <= 50),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index payments_booking_idx on public.payments (booking_id);

create trigger payments_touch before update on public.payments
  for each row execute function public.touch_updated_at();

alter table public.payments enable row level security;

create policy payments_admin_read on public.payments
  for select to authenticated using (public.is_admin());

-- Nadie escribe pagos desde la API, ni el admin: solo record_payment.
revoke all on public.payments from anon;
revoke insert, update, delete, truncate on public.payments from authenticated;

-- Clave de sincronización de pagos: el servidor la tiene en una variable de entorno y la
-- base guarda solo su hash. Esquema privado: la API de Supabase no lo expone.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.payment_sync_key (
  id smallint primary key default 1 check (id = 1),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  updated_at timestamptz not null default now()
);

-- Carga o cambia el hash de la clave. Solo service_role (tests) o el SQL Editor.
create function public.set_payment_sync_key(p_key_hash text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.payment_sync_key (id, key_hash) values (1, p_key_hash)
  on conflict (id) do update set key_hash = excluded.key_hash, updated_at = now();
$$;

revoke execute on function public.set_payment_sync_key(text) from public, anon, authenticated;
grant execute on function public.set_payment_sync_key(text) to service_role;

-- Registra (o actualiza) un pago tal como lo devolvió la API de Mercado Pago y, si quedó
-- aprobado, intenta confirmar la reserva. La app nunca pasa datos del aviso ni de la URL
-- de vuelta: solo lo que consultó a Mercado Pago. Devuelve {result} con:
--   confirmed          el pago confirmó la reserva ahora
--   already_confirmed  la reserva ya estaba confirmada (aviso repetido o segundo pago)
--   no_place           pago aprobado sin lugar: queda pendiente para el admin
--   not_confirmable    pago aprobado pero la salida no se puede confirmar (p. ej. cancelada)
--   not_pending        pago aprobado de una reserva rechazada o cancelada
--   mismatch           pago aprobado por otro monto o moneda: queda para el admin
--   recorded           pago no aprobado (en proceso, rechazado, devuelto…)
--   unknown_booking    la referencia no es una reserva: no se guarda nada
create function public.record_payment(
  p_key text,
  p_mp_payment_id text,
  p_booking_id uuid,
  p_status text,
  p_status_detail text,
  p_amount numeric,
  p_currency text,
  p_payment_method text,
  p_approved_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_booking record;
  v_existing uuid;
  v_status public.booking_status;
begin
  select key_hash into v_hash from private.payment_sync_key where id = 1;
  if v_hash is null or p_key is null
     or encode(sha256(convert_to(p_key, 'UTF8')), 'hex') <> v_hash then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  select id, status, total_amount into v_booking from public.bookings where id = p_booking_id;
  if not found then
    return jsonb_build_object('result', 'unknown_booking');
  end if;

  select booking_id into v_existing from public.payments where mp_payment_id = p_mp_payment_id;
  if found and v_existing <> p_booking_id then
    raise exception 'El pago % ya está registrado en otra reserva.', p_mp_payment_id;
  end if;

  insert into public.payments (
    booking_id, mp_payment_id, status, status_detail, amount, currency, payment_method, approved_at
  ) values (
    p_booking_id, p_mp_payment_id, p_status, left(coalesce(p_status_detail, ''), 100),
    p_amount, p_currency, left(coalesce(p_payment_method, ''), 50), p_approved_at
  )
  on conflict (mp_payment_id) do update set
    status = excluded.status,
    status_detail = excluded.status_detail,
    amount = excluded.amount,
    currency = excluded.currency,
    payment_method = excluded.payment_method,
    approved_at = excluded.approved_at;

  if p_status <> 'approved' then
    return jsonb_build_object('result', 'recorded');
  end if;
  if p_currency <> 'ARS' or p_amount <> v_booking.total_amount then
    return jsonb_build_object('result', 'mismatch');
  end if;

  begin
    update public.bookings set status = 'confirmed'
    where id = p_booking_id and status = 'pending';
    if found then
      return jsonb_build_object('result', 'confirmed');
    end if;
  exception
    when sqlstate 'CH002' then
      return jsonb_build_object('result', 'no_place');
    when sqlstate 'CH003' then
      return jsonb_build_object('result', 'not_confirmable');
  end;

  -- No estaba pendiente: puede haberse confirmado en paralelo.
  select status into v_status from public.bookings where id = p_booking_id;
  if v_status = 'confirmed' then
    return jsonb_build_object('result', 'already_confirmed');
  end if;
  return jsonb_build_object('result', 'not_pending');
end;
$$;

revoke execute on function public.record_payment(text, text, uuid, text, text, numeric, text, text, timestamptz)
  from public;
grant execute on function public.record_payment(text, text, uuid, text, text, numeric, text, text, timestamptz)
  to anon, authenticated;
