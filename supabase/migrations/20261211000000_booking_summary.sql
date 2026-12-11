-- CHIMITUR fase 3: resumen de una reserva para quien la hizo.
-- booking_summary() devuelve la reserva solo si el código secreto coincide con el hash guardado.
-- Sin código o con uno equivocado devuelve null, igual que si la reserva no existiera
-- (no dice cuál de las dos cosas pasó).
-- Nunca devuelve DNI, fechas de nacimiento, aclaraciones, teléfono, email ni notas del admin:
-- solo lo necesario para que la persona vea qué reservó y en qué estado está.

create function public.booking_summary(p_booking_id uuid, p_token text)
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
        order by f.position, pa.created_at, pa.full_name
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

revoke execute on function public.booking_summary(uuid, text) from public;
grant execute on function public.booking_summary(uuid, text) to anon, authenticated;
