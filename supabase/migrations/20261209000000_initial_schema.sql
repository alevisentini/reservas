-- CHIMITUR: esquema inicial (fase 1)
-- Tablas, RLS y funciones públicas de solo conteo.
-- Las funciones de reserva (create_booking) y aprobación (approve_booking) se agregan en sus fases.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------

create type public.outing_status as enum ('draft', 'published', 'closed', 'cancelled');
create type public.booking_status as enum ('pending', 'confirmed', 'rejected', 'cancelled');

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------

-- Usuarios de Auth con permiso de administrador. Hoy hay uno solo (el Chimi).
-- No tiene políticas de escritura: se carga con la service_role (scripts/create-admin.mjs).
create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Configuración (una sola fila)
-- ---------------------------------------------------------------------------

create table public.app_config (
  id smallint primary key default 1 check (id = 1),
  transfer_alias text not null default '' check (char_length(transfer_alias) <= 60),
  transfer_holder text not null default '' check (char_length(transfer_holder) <= 120),
  cvu text not null default '' check (cvu = '' or cvu ~ '^[0-9]{22}$'),
  whatsapp text not null default '' check (whatsapp = '' or whatsapp ~ '^[0-9]{8,15}$'),
  instagram text not null default '' check (char_length(instagram) <= 60),
  bio text not null default '' check (char_length(bio) <= 1000),
  updated_at timestamptz not null default now()
);

insert into public.app_config (id) values (1);

-- ---------------------------------------------------------------------------
-- Propuestas, salidas y tarifas
-- ---------------------------------------------------------------------------

create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  short_description text not null default '' check (char_length(short_description) <= 300),
  long_description text not null default '' check (char_length(long_description) <= 5000),
  meeting_point text not null default '' check (char_length(meeting_point) <= 300),
  includes text not null default '' check (char_length(includes) <= 1000),
  what_to_bring text not null default '' check (char_length(what_to_bring) <= 1000),
  notes text not null default '' check (char_length(notes) <= 2000),
  cover_photo_path text check (char_length(cover_photo_path) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.proposal_photos (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  path text not null check (char_length(path) <= 300),
  position smallint not null default 0,
  created_at timestamptz not null default now()
);

create index proposal_photos_proposal_idx on public.proposal_photos (proposal_id, position);

create table public.outings (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete restrict,
  starts_at timestamptz not null,
  capacity integer not null check (capacity > 0 and capacity <= 10000),
  status public.outing_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index outings_proposal_idx on public.outings (proposal_id);
create index outings_status_starts_idx on public.outings (status, starts_at);

-- Precio en pesos enteros. 0 = salida gratuita (igual requiere aprobación del admin).
create table public.fares (
  id uuid primary key default gen_random_uuid(),
  outing_id uuid not null references public.outings (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  price integer not null check (price >= 0 and price <= 10000000),
  position smallint not null default 0,
  created_at timestamptz not null default now()
);

create index fares_outing_idx on public.fares (outing_id, position);

-- ---------------------------------------------------------------------------
-- Reservas y participantes (datos sensibles: solo admin)
-- ---------------------------------------------------------------------------

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  outing_id uuid not null references public.outings (id) on delete restrict,
  contact_name text not null check (char_length(contact_name) between 1 and 120),
  contact_phone text not null check (contact_phone ~ '^[0-9]{8,15}$'),
  contact_email text check (contact_email is null or (char_length(contact_email) <= 254 and contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  status public.booking_status not null default 'pending',
  total_amount integer not null check (total_amount >= 0),
  -- DNI del adulto responsable cuando hay menores (otro participante o un adulto aparte).
  guardian_dni text check (guardian_dni is null or guardian_dni ~ '^[0-9]{7,8}$'),
  -- Hash del token secreto que recibe quien reserva para subir el comprobante.
  access_token_hash text not null,
  receipt_path text check (char_length(receipt_path) <= 300),
  receipt_uploaded_at timestamptz,
  -- Número de operación de la transferencia: no se puede repetir entre reservas.
  operation_number text unique check (operation_number is null or char_length(operation_number) between 1 and 60),
  rejection_reason text check (char_length(rejection_reason) <= 500),
  admin_notes text not null default '' check (char_length(admin_notes) <= 2000),
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bookings_rejection_reason_required
    check (status <> 'rejected' or char_length(coalesce(rejection_reason, '')) > 0)
);

create index bookings_outing_status_idx on public.bookings (outing_id, status);
create index bookings_receipt_idx on public.bookings (status, receipt_uploaded_at);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 1 and 120),
  dni text not null check (dni ~ '^[0-9]{7,8}$'),
  fare_id uuid not null references public.fares (id) on delete restrict,
  birth_date date not null check (birth_date > date '1900-01-01'),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now()
);

create index participants_booking_idx on public.participants (booking_id);

-- ---------------------------------------------------------------------------
-- Registro de cambios de reservas (quién y cuándo)
-- ---------------------------------------------------------------------------

create table public.booking_audit (
  id bigint generated always as identity primary key,
  booking_id uuid not null,
  table_name text not null,
  action text not null,
  changed_by uuid,
  changed_at timestamptz not null default now(),
  old_data jsonb,
  new_data jsonb
);

create index booking_audit_booking_idx on public.booking_audit (booking_id, changed_at);

create function public.log_booking_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking uuid;
begin
  if tg_table_name = 'bookings' then
    v_booking := coalesce(new.id, old.id);
  else
    v_booking := coalesce(new.booking_id, old.booking_id);
  end if;

  insert into public.booking_audit (booking_id, table_name, action, changed_by, old_data, new_data)
  values (
    v_booking,
    tg_table_name,
    lower(tg_op),
    auth.uid(),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create trigger bookings_audit
  after update or delete on public.bookings
  for each row execute function public.log_booking_change();

create trigger participants_audit
  after update or delete on public.participants
  for each row execute function public.log_booking_change();

-- ---------------------------------------------------------------------------
-- updated_at automático
-- ---------------------------------------------------------------------------

create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger app_config_touch before update on public.app_config
  for each row execute function public.touch_updated_at();
create trigger proposals_touch before update on public.proposals
  for each row execute function public.touch_updated_at();
create trigger outings_touch before update on public.outings
  for each row execute function public.touch_updated_at();
create trigger bookings_touch before update on public.bookings
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Disponibilidad pública: solo conteos, nunca datos de personas
-- ---------------------------------------------------------------------------

-- Cupo disponible = cupo total − participantes de reservas confirmadas.
create function public.outing_availability()
returns table (outing_id uuid, capacity integer, confirmed integer, available integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    o.id,
    o.capacity,
    coalesce(c.n, 0)::integer,
    greatest(o.capacity - coalesce(c.n, 0), 0)::integer
  from public.outings o
  left join (
    select b.outing_id, count(p.id) as n
    from public.bookings b
    join public.participants p on p.booking_id = b.id
    where b.status = 'confirmed'
    group by b.outing_id
  ) c on c.outing_id = o.id
  where o.status in ('published', 'closed');
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.admins enable row level security;
alter table public.app_config enable row level security;
alter table public.proposals enable row level security;
alter table public.proposal_photos enable row level security;
alter table public.outings enable row level security;
alter table public.fares enable row level security;
alter table public.bookings enable row level security;
alter table public.participants enable row level security;
alter table public.booking_audit enable row level security;

-- admins: cada admin ve su propia fila; sin escritura desde la API.
create policy admins_select_self on public.admins
  for select to authenticated using (user_id = auth.uid());

-- app_config: lectura pública (alias y titular se muestran al pagar); escritura admin.
create policy app_config_public_read on public.app_config
  for select to anon, authenticated using (true);
create policy app_config_admin_update on public.app_config
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Salidas visibles al público: publicadas o cerradas (cerrada = cupo completo / sin inscripción).
create policy outings_public_read on public.outings
  for select to anon, authenticated using (status in ('published', 'closed'));
create policy outings_admin_all on public.outings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Propuestas, fotos y tarifas: visibles si tienen alguna salida visible.
create policy proposals_public_read on public.proposals
  for select to anon, authenticated using (
    exists (
      select 1 from public.outings o
      where o.proposal_id = proposals.id and o.status in ('published', 'closed')
    )
  );
create policy proposals_admin_all on public.proposals
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy proposal_photos_public_read on public.proposal_photos
  for select to anon, authenticated using (
    exists (
      select 1 from public.outings o
      where o.proposal_id = proposal_photos.proposal_id and o.status in ('published', 'closed')
    )
  );
create policy proposal_photos_admin_all on public.proposal_photos
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy fares_public_read on public.fares
  for select to anon, authenticated using (
    exists (
      select 1 from public.outings o
      where o.id = fares.outing_id and o.status in ('published', 'closed')
    )
  );
create policy fares_admin_all on public.fares
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Reservas, participantes y registro: solo admin. El público no inserta directo:
-- en la fase 3 lo hará únicamente a través de una función (create_booking).
create policy bookings_admin_all on public.bookings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy participants_admin_all on public.participants
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy booking_audit_admin_read on public.booking_audit
  for select to authenticated using (public.is_admin());

-- El registro no se edita ni se borra desde la API, ni siquiera el admin.
revoke insert, update, delete, truncate on public.booking_audit from anon, authenticated;
revoke insert, update, delete, truncate on public.admins from anon, authenticated;
revoke delete, insert, truncate on public.app_config from anon, authenticated;
revoke all on public.bookings, public.participants from anon;

-- Funciones: solo las públicas quedan ejecutables por anon.
revoke execute on function public.log_booking_change() from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
grant execute on function public.outing_availability() to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage
-- ---------------------------------------------------------------------------

-- photos: público (fotos de las propuestas). receipts: privado (comprobantes).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('photos', 'photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('receipts', 'receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

create policy photos_admin_insert on storage.objects
  for insert to authenticated with check (bucket_id = 'photos' and public.is_admin());
create policy photos_admin_update on storage.objects
  for update to authenticated using (bucket_id = 'photos' and public.is_admin());
create policy photos_admin_delete on storage.objects
  for delete to authenticated using (bucket_id = 'photos' and public.is_admin());

-- Comprobantes: solo el admin los lee (con URL firmada). La subida pública
-- se hará en la fase 4 desde el servidor, validando el token de la reserva.
create policy receipts_admin_read on storage.objects
  for select to authenticated using (bucket_id = 'receipts' and public.is_admin());
create policy receipts_admin_delete on storage.objects
  for delete to authenticated using (bucket_id = 'receipts' and public.is_admin());
