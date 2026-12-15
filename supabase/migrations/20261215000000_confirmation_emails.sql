-- CHIMITUR: mail de confirmación de la reserva.
-- 1) confirmation_emails: un registro por reserva con el estado del mail (enviando, enviado,
--    falló) y el hash de un segundo código secreto, el del link "Ver mi reserva" del mail.
--    El código de la reserva solo se guarda como hash, así que el link lleva uno nuevo.
-- 2) claim_confirmation_email: "toma" el envío una sola vez y devuelve lo que lleva el mail.
--    finish_confirmation_email: anota si salió o falló.
--    Los llama el servidor con la clave de pagos (como record_payment) o el admin logueado.
-- 3) booking_summary acepta cualquiera de los dos códigos.

create table public.confirmation_emails (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  status text not null check (status in ('sending', 'sent', 'failed')),
  link_token_hash text not null check (link_token_hash ~ '^[0-9a-f]{64}$'),
  attempts integer not null default 1 check (attempts >= 1),
  sent_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.confirmation_emails enable row level security;

create policy confirmation_emails_admin_read on public.confirmation_emails
  for select to authenticated using (public.is_admin());

-- Nadie lo escribe desde la API: solo las dos funciones de abajo.
revoke all on public.confirmation_emails from anon;
revoke insert, update, delete, truncate on public.confirmation_emails from authenticated;

-- Admin logueado, o el servidor con la clave de pagos (sha256 contra private.payment_sync_key).
create function private.server_or_admin(p_key text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hash text;
begin
  if public.is_admin() then
    return true;
  end if;
  select key_hash into v_hash from private.payment_sync_key where id = 1;
  return v_hash is not null and p_key is not null
    and encode(sha256(convert_to(p_key, 'UTF8')), 'hex') = v_hash;
end;
$$;

revoke execute on function private.server_or_admin(text) from public, anon, authenticated;

-- Toma el envío del mail de una reserva confirmada con email. Devuelve {result} con:
--   claimed          hay que mandarlo: trae los datos del mail (sin DNI, teléfono ni aclaraciones)
--   already_sent     ya se mandó (salvo p_resend, el "Reenviar" del admin)
--   in_progress      otro pedido lo está mandando ahora (aviso y vuelta de Mercado Pago juntos)
--   not_confirmed    la reserva no está confirmada
--   no_email         quien reservó no dejó email
--   unknown_booking  no existe
-- p_link_token_hash: hash del código nuevo del link. Reemplaza al anterior: el link de un mail
-- viejo deja de andar cuando se reenvía.
create function public.claim_confirmation_email(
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
         o.starts_at, p.title, p.meeting_point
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
    'people', (select count(*) from public.participants where booking_id = p_booking_id)
  );
end;
$$;

revoke execute on function public.claim_confirmation_email(text, uuid, text, boolean) from public;
grant execute on function public.claim_confirmation_email(text, uuid, text, boolean) to anon, authenticated;

-- Anota cómo terminó el envío que se tomó con ese código. Si otro pedido lo volvió a tomar
-- (otro código), no pisa nada.
create function public.finish_confirmation_email(
  p_key text,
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
  if not private.server_or_admin(p_key) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  update public.confirmation_emails
  set status = case when p_sent then 'sent' else 'failed' end,
      sent_at = case when p_sent then now() else sent_at end,
      updated_at = now()
  where booking_id = p_booking_id
    and link_token_hash = p_link_token_hash
    and status = 'sending';
end;
$$;

revoke execute on function public.finish_confirmation_email(text, uuid, text, boolean) from public;
grant execute on function public.finish_confirmation_email(text, uuid, text, boolean) to anon, authenticated;

-- booking_summary: igual que 20261211060000, pero también acepta el código del link del mail.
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
    and encode(sha256(convert_to(p_token, 'UTF8')), 'hex') in (
      b.access_token_hash,
      (select e.link_token_hash from public.confirmation_emails e where e.booking_id = b.id)
    );
$$;
