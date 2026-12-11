-- CHIMITUR fase 4, paso 3: pagar una reserva con Mercado Pago.
-- 1) payment_block(): si una reserva se puede pagar ahora y, si no, por qué. Es la regla que
--    usan la página de la reserva (mostrar el botón) y el servidor (antes de crear el pago).
-- 2) booking_summary: devuelve el último pago y el bloqueo, en lugar del comprobante.

-- ---------------------------------------------------------------------------
-- payment_block (interna)
-- ---------------------------------------------------------------------------
-- null = se puede pagar. Si no, el motivo:
--   not_pending         la reserva no está pendiente (confirmada, rechazada o cancelada)
--   free                total $0: no se paga, la aprueba el admin
--   paid                ya tiene un pago aprobado (p. ej. pagada sin lugar)
--   in_review           tiene un pago en revisión de Mercado Pago: no pagar dos veces
--   closed              las reservas están cerradas (app_config.bookings_enabled)
--   outing_unavailable  la salida está cancelada o en borrador
--   started             la salida ya empezó
--   no_place            no quedan lugares para todos sus participantes (por confirmadas)
create function public.payment_block(p_booking_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking record;
  v_confirmed integer;
  v_own integer;
begin
  select b.status, b.total_amount, b.outing_id, o.status as outing_status, o.starts_at, o.capacity
  into v_booking
  from public.bookings b
  join public.outings o on o.id = b.outing_id
  where b.id = p_booking_id;

  if not found or v_booking.status <> 'pending' then
    return 'not_pending';
  end if;
  if v_booking.total_amount = 0 then
    return 'free';
  end if;
  if exists (select 1 from public.payments where booking_id = p_booking_id and status = 'approved') then
    return 'paid';
  end if;
  if exists (
    select 1 from public.payments
    where booking_id = p_booking_id and status in ('in_process', 'authorized', 'in_mediation')
  ) then
    return 'in_review';
  end if;
  if not coalesce((select bookings_enabled from public.app_config where id = 1), false) then
    return 'closed';
  end if;
  if v_booking.outing_status not in ('published', 'closed') then
    return 'outing_unavailable';
  end if;
  if v_booking.starts_at <= now() then
    return 'started';
  end if;

  select count(*) into v_confirmed
  from public.participants p
  join public.bookings b on b.id = p.booking_id
  where b.outing_id = v_booking.outing_id and b.status = 'confirmed';
  select count(*) into v_own from public.participants where booking_id = p_booking_id;
  if v_confirmed + v_own > v_booking.capacity then
    return 'no_place';
  end if;

  return null;
end;
$$;

revoke execute on function public.payment_block(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- booking_summary: último pago y bloqueo de pago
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
    -- El pago que define cómo sigue: uno aprobado si hay; si no, el último.
    'payment', (
      select jsonb_build_object('status', pm.status, 'status_detail', pm.status_detail)
      from public.payments pm
      where pm.booking_id = b.id
      order by (pm.status = 'approved') desc, pm.updated_at desc, pm.id
      limit 1
    ),
    'pay_block', public.payment_block(b.id),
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
