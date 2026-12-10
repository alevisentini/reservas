-- CHIMITUR fase 2: duplicar una salida (con sus tarifas) a una o varias fechas.
--
-- Todo ocurre en una sola transacción: o se crean todas las copias o ninguna.
-- Las copias nacen en borrador ('draft') y sin reservas; el admin las publica después.
-- Corre con los permisos de quien llama (security invoker): además del chequeo
-- explícito de admin, las políticas RLS de outings y fares siguen aplicando.

create function public.duplicate_outing(p_outing_id uuid, p_starts_at timestamptz[])
returns setof uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_source public.outings%rowtype;
  v_count integer := coalesce(cardinality(p_starts_at), 0);
  v_starts timestamptz;
  v_new_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Solo el admin puede duplicar salidas.' using errcode = '42501';
  end if;

  if v_count = 0 then
    raise exception 'Elegí al menos una fecha.' using errcode = '22023';
  end if;
  if v_count > 60 then
    raise exception 'Podés generar hasta 60 fechas por vez.' using errcode = '22023';
  end if;
  if array_position(p_starts_at, null) is not null then
    raise exception 'Hay una fecha vacía.' using errcode = '22023';
  end if;
  if (select count(distinct d) from unnest(p_starts_at) as d) <> v_count then
    raise exception 'Hay fechas repetidas.' using errcode = '22023';
  end if;

  select * into v_source from public.outings where id = p_outing_id;
  if not found then
    raise exception 'La salida no existe.' using errcode = 'P0002';
  end if;

  foreach v_starts in array p_starts_at loop
    insert into public.outings (proposal_id, starts_at, capacity, status)
    values (v_source.proposal_id, v_starts, v_source.capacity, 'draft')
    returning id into v_new_id;

    insert into public.fares (outing_id, name, price, position)
    select v_new_id, f.name, f.price, f.position
    from public.fares f
    where f.outing_id = p_outing_id;

    return next v_new_id;
  end loop;
end;
$$;

revoke execute on function public.duplicate_outing(uuid, timestamptz[]) from public, anon;
grant execute on function public.duplicate_outing(uuid, timestamptz[]) to authenticated;
