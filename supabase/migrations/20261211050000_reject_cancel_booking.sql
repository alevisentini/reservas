-- CHIMITUR fase 4, paso 5: rechazar y cancelar reservas desde la bandeja del admin.
-- Como approve_booking: el admin no elige el estado de origen, la función lo controla.

-- ---------------------------------------------------------------------------
-- reject_booking: pendiente → rechazada, con motivo (lo ve quien reservó)
-- ---------------------------------------------------------------------------
create function public.reject_booking(p_booking_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status public.booking_status;
  -- Sin caracteres de control y sin espacios en los extremos (el motivo se muestra al público).
  v_reason text := btrim(regexp_replace(coalesce(p_reason, ''), '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]', '', 'g'));
begin
  if not public.is_admin() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if char_length(v_reason) = 0 then
    raise exception 'Escribí el motivo del rechazo: lo ve quien reservó.' using errcode = 'CH001';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'El motivo puede tener hasta 500 caracteres.' using errcode = 'CH001';
  end if;

  select status into v_status from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'No encontramos esa reserva.' using errcode = 'CH001';
  end if;
  if v_status <> 'pending' then
    raise exception 'Solo se pueden rechazar reservas pendientes.' using errcode = 'CH001';
  end if;

  update public.bookings set status = 'rejected', rejection_reason = v_reason where id = p_booking_id;
end;
$$;

revoke execute on function public.reject_booking(uuid, text) from public, anon;
grant execute on function public.reject_booking(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- cancel_booking: pendiente o confirmada → cancelada (libera los lugares)
-- ---------------------------------------------------------------------------
-- Las devoluciones se hacen fuera de la app, desde Mercado Pago.
create function public.cancel_booking(p_booking_id uuid)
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
  if v_status not in ('pending', 'confirmed') then
    raise exception 'Solo se pueden cancelar reservas pendientes o confirmadas.' using errcode = 'CH001';
  end if;

  update public.bookings set status = 'cancelled' where id = p_booking_id;
end;
$$;

revoke execute on function public.cancel_booking(uuid) from public, anon;
grant execute on function public.cancel_booking(uuid) to authenticated;
