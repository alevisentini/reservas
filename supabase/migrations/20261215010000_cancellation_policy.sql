-- CHIMITUR: política de cancelación por propuesta.
-- 1) proposals.cancellation_policy: texto que escribe el admin en cada propuesta (hay salidas
--    simples y viajes más complejos). Las propuestas existentes quedan con el texto de 24 h.
-- 2) bookings.cancellation_policy: copia de la política vigente al reservar. La pone un trigger
--    (no hace falta tocar create_booking) y no cambia después: si el Chimi edita la política,
--    las reservas hechas siguen con la que aceptaron.
-- 3) booking_summary y claim_confirmation_email devuelven la copia de la reserva.

alter table public.proposals
  add column cancellation_policy text not null
    default 'Si cancelás hasta 24 horas antes de la salida, te devolvemos el 100 %. Después, no hay devolución. Para cancelar, escribile al Chimi por WhatsApp con tu código de reserva.'
    check (char_length(cancellation_policy) between 1 and 2000);

-- Reservas hechas antes de esta migración: sin copia (null). Las nuevas siempre la tienen.
alter table public.bookings
  add column cancellation_policy text
    check (cancellation_policy is null or char_length(cancellation_policy) <= 2000);

create function private.set_booking_cancellation_policy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- Siempre la de la propuesta: no se acepta un valor enviado desde afuera.
    select p.cancellation_policy into new.cancellation_policy
    from public.outings o
    join public.proposals p on p.id = o.proposal_id
    where o.id = new.outing_id;
  else
    -- La copia no se edita.
    new.cancellation_policy := old.cancellation_policy;
  end if;
  return new;
end;
$$;

revoke execute on function private.set_booking_cancellation_policy() from public, anon, authenticated;

create trigger bookings_cancellation_policy
  before insert or update on public.bookings
  for each row execute function private.set_booking_cancellation_policy();

-- booking_summary: igual que 20261215000000, más la política de la reserva.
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
      (select e.link_token_hash from public.confirmation_emails e where e.booking_id = b.id)
    );
$$;

-- claim_confirmation_email: igual que 20261215000000, más la política de la reserva.
create or replace function public.claim_confirmation_email(
  p_key text,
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
  v_row public.confirmation_emails;
begin
  if not private.server_or_admin(p_key) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if p_link_token_hash is null or p_link_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Código del link inválido' using errcode = '22023';
  end if;

  -- Bloquea la reserva: dos pedidos a la vez se ordenan y solo uno la toma.
  select b.id, b.status, b.contact_email, b.contact_name, b.total_amount,
         b.cancellation_policy, o.starts_at, p.title, p.meeting_point
    into v_b
  from public.bookings b
  join public.outings o on o.id = b.outing_id
  join public.proposals p on p.id = o.proposal_id
  where b.id = p_booking_id
  for update of b;

  if not found then
    return jsonb_build_object('result', 'unknown_booking');
  end if;
  if v_b.status <> 'confirmed' then
    return jsonb_build_object('result', 'not_confirmed');
  end if;
  if v_b.contact_email is null then
    return jsonb_build_object('result', 'no_email');
  end if;

  select * into v_row from public.confirmation_emails where booking_id = p_booking_id;
  if found then
    if v_row.status = 'sent' and not coalesce(p_resend, false) then
      return jsonb_build_object('result', 'already_sent');
    end if;
    if v_row.status = 'sending' and v_row.updated_at > now() - interval '2 minutes' then
      return jsonb_build_object('result', 'in_progress');
    end if;
    update public.confirmation_emails
    set status = 'sending', link_token_hash = p_link_token_hash,
        attempts = attempts + 1, updated_at = now()
    where booking_id = p_booking_id;
  else
    insert into public.confirmation_emails (booking_id, status, link_token_hash)
    values (p_booking_id, 'sending', p_link_token_hash);
  end if;

  return jsonb_build_object(
    'result', 'claimed',
    'email', v_b.contact_email,
    'contact_name', v_b.contact_name,
    'total_amount', v_b.total_amount,
    'starts_at', v_b.starts_at,
    'title', v_b.title,
    'meeting_point', v_b.meeting_point,
    'cancellation_policy', v_b.cancellation_policy,
    'people', (select count(*) from public.participants where booking_id = p_booking_id)
  );
end;
$$;
