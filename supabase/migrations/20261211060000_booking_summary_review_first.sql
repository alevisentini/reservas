-- CHIMITUR fase 4, revisión: el pago que muestra booking_summary sigue el mismo orden que
-- payment_block. Antes, con un pago en revisión y otro rechazado después, la página decía
-- "Pago rechazado… podés intentar de nuevo" pero no mostraba el botón (payment_block = in_review).
-- Ahora: uno aprobado si hay; si no, uno en revisión; si no, el último.
-- Solo cambia el orden del pago; el resto es igual a 20261211040000.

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
