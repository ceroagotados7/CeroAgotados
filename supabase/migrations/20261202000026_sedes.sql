-- Cero Agotados — sedes: un dueño, varias droguerías (2026-12-02)
-- =============================================================================
-- Pregunta del equipo: "¿Un propietario de tres droguerías entra con tres
-- claves o con una? ¿Cómo indica para cuál de sus sedes es el pedido?"
--
-- Decisiones del fundador (2026-12-02):
--   * Una empresa con varias SEDES. Un solo NIT, verificado una vez; cada
--     droguería es una sede con su nombre comercial y su dirección de entrega.
--   * Una sola clave: el dueño ve y pide para todas sus sedes.
--   * La sede se elige ANTES de comprar: un carrito y un pedido por sede.
--   * El dueño crea sedes sin aprobación (la empresa ya fue verificada).
--
-- Toda farmacia tiene siempre una sede principal, que nace con ella. Quien
-- tiene una sola droguería no nota ningún cambio.

create table if not exists public.sedes (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  -- Nombre comercial: como el dueño llama a esa droguería.
  nombre text not null,
  -- A dónde despacha el proveedor. Nula solo en farmacias registradas antes de
  -- que la dirección fuera obligatoria; la API la exige al crear una sede.
  direccion text,
  ciudad text,
  es_principal boolean not null default false,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sedes_nombre_chk
    check (char_length(btrim(nombre)) between 2 and 200),
  constraint sedes_direccion_chk
    check (direccion is null or char_length(btrim(direccion)) between 5 and 300),
  -- La principal es la que recibe los pedidos sin sede explícita: no se apaga.
  constraint sedes_principal_activa_chk
    check (activo or not es_principal)
);

comment on table public.sedes is
  'Droguerías (puntos de entrega) de una farmacia. Siempre hay una principal.';

create index if not exists idx_sedes_org on public.sedes (organizacion_id);
-- Dos sedes de la misma empresa no pueden llamarse igual: se elige por nombre.
create unique index if not exists idx_sedes_nombre_unico
  on public.sedes (organizacion_id, lower(btrim(nombre)));
-- Exactamente una principal por empresa.
create unique index if not exists idx_sedes_una_principal
  on public.sedes (organizacion_id) where es_principal;

alter table public.sedes enable row level security;

-- -----------------------------------------------------------------------------
-- La sede principal nace con la farmacia
-- -----------------------------------------------------------------------------
-- Por disparador y no en la API: así ninguna vía de alta (registro, seed,
-- carga manual) puede dejar una farmacia sin sede.
create or replace function public.crear_sede_principal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.tipo = 'farmacia' then
    insert into public.sedes (organizacion_id, nombre, direccion, ciudad, es_principal)
    values (
      new.id,
      left(btrim(new.razon_social), 200),
      case when char_length(btrim(coalesce(new.direccion, ''))) >= 5
           then left(btrim(new.direccion), 300) end,
      new.ciudad,
      true
    )
    on conflict do nothing;
  end if;
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger where tgname = 'trg_sedes_updated' and not tgisinternal
  ) then
    create trigger trg_sedes_updated
      before update on public.sedes
      for each row execute function public.set_updated_at();
  end if;

  if not exists (
    select 1 from pg_trigger where tgname = 'trg_org_sede_principal' and not tgisinternal
  ) then
    create trigger trg_org_sede_principal
      after insert on public.organizaciones
      for each row execute function public.crear_sede_principal();
  end if;

  -- El dueño ve sus sedes; el admin, todas. El proveedor conoce la sede solo
  -- por la copia que queda en la orden, después de recibir el pedido.
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'sedes' and policyname = 'sedes_select'
  ) then
    create policy sedes_select on public.sedes for select
      using (public.is_org_member(organizacion_id) or public.is_platform_admin());
  end if;
end $$;

grant select on public.sedes to authenticated;
revoke insert, update, delete on public.sedes from authenticated, anon;
revoke all on function public.crear_sede_principal() from public, anon, authenticated;

-- Las farmacias que ya existen reciben su sede principal.
insert into public.sedes (organizacion_id, nombre, direccion, ciudad, es_principal)
select
  o.id,
  left(btrim(o.razon_social), 200),
  case when char_length(btrim(coalesce(o.direccion, ''))) >= 5
       then left(btrim(o.direccion), 300) end,
  o.ciudad,
  true
from public.organizaciones o
where o.tipo = 'farmacia'
  and not exists (select 1 from public.sedes s where s.organizacion_id = o.id);

-- -----------------------------------------------------------------------------
-- La orden recuerda a qué sede iba
-- -----------------------------------------------------------------------------
-- Nombre y dirección se COPIAN a la orden: una orden es un registro de lo que
-- se pidió y a dónde, y no puede cambiar porque el dueño renombre o mude la
-- sede meses después. (Mismo criterio que el alias congelado del proveedor.)
alter table public.ordenes
  add column if not exists sede_id uuid references public.sedes (id) on delete restrict,
  add column if not exists sede_nombre text,
  add column if not exists sede_direccion text;

comment on column public.ordenes.sede_id is
  'Sede de la farmacia para la que se hizo el pedido. Nula en órdenes anteriores a las sedes.';
comment on column public.ordenes.sede_nombre is
  'Nombre de la sede al momento del pedido (copia inmutable).';
comment on column public.ordenes.sede_direccion is
  'Dirección de entrega al momento del pedido (copia inmutable).';

create index if not exists idx_ordenes_sede on public.ordenes (sede_id) where sede_id is not null;

-- -----------------------------------------------------------------------------
-- Crear pedido para una sede
-- -----------------------------------------------------------------------------
-- Es crear_pedido (migraciones 9 y 13) más la sede. Función nueva, y no un
-- parámetro más en la anterior, para que la API ya desplegada siga funcionando
-- sin cambios mientras sale la nueva versión.
--
-- p_items: jsonb array de { oferta_id, cantidad }
-- p_sede_id: la sede elegida; NULL = la principal de la farmacia.
create or replace function public.crear_pedido_en_sede(
  p_farmacia_id uuid,
  p_actor uuid,
  p_items jsonb,
  p_notas text default null,
  p_sede_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  it jsonb;
  v_oferta record;
  v_sede record;
  v_proveedor uuid;
  v_orden_id uuid;
  v_codigo text;
  v_alias text;
  v_subtotal numeric(12, 2);
  v_n int;
  v_resultado jsonb := '[]'::jsonb;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'pedido_vacio';
  end if;

  -- La sede debe ser de ESTA farmacia y estar activa. Va antes de tocar el
  -- stock: un pedido a una sede ajena o apagada no reserva nada.
  select s.id, s.nombre, s.direccion
    into v_sede
    from public.sedes s
    where s.organizacion_id = p_farmacia_id
      and s.activo
      and (s.id = p_sede_id or (p_sede_id is null and s.es_principal));
  if not found then
    raise exception 'sede_no_disponible';
  end if;

  -- Valida y DESCUENTA cada oferta con lock de fila. El orden determinístico
  -- por oferta_id evita deadlocks entre dos pedidos concurrentes.
  for it in
    select value from jsonb_array_elements(p_items)
    order by value ->> 'oferta_id'
  loop
    select id, organizacion_id, precio, stock_disponible, activo
      into v_oferta
      from public.ofertas
      where id = (it ->> 'oferta_id')::uuid
      for update;
    if not found or not v_oferta.activo then
      raise exception 'oferta_no_disponible:%', it ->> 'oferta_id';
    end if;
    if (it ->> 'cantidad')::int <= 0 then
      raise exception 'cantidad_invalida:%', it ->> 'oferta_id';
    end if;
    if (it ->> 'cantidad')::int > v_oferta.stock_disponible then
      raise exception 'stock_insuficiente:%', it ->> 'oferta_id';
    end if;
    -- Reserva: el pedido retiene este stock hasta que el proveedor decida
    -- (aceptar consume; rechazar/cancelar devuelve).
    update public.ofertas
      set stock_disponible = stock_disponible - (it ->> 'cantidad')::int
      where id = v_oferta.id;
  end loop;

  -- Una orden por proveedor (regla f4), congelando el alias del día y la sede.
  for v_proveedor in
    select distinct o.organizacion_id
      from jsonb_array_elements(p_items) i
      join public.ofertas o on o.id = (i ->> 'oferta_id')::uuid
  loop
    v_codigo := 'ORD-' || lpad(nextval('public.ordenes_codigo_seq')::text, 4, '0');
    v_alias := public.alias_proveedor_del_dia(v_proveedor);

    insert into public.ordenes
        (codigo, farmacia_id, proveedor_id, estado, notas, created_by, proveedor_alias,
         sede_id, sede_nombre, sede_direccion)
      values (v_codigo, p_farmacia_id, v_proveedor, 'pendiente', p_notas, p_actor, v_alias,
              v_sede.id, v_sede.nombre, v_sede.direccion)
      returning id into v_orden_id;

    insert into public.orden_items
        (orden_id, oferta_id, producto_maestro_id, precio_unitario_snapshot, cantidad_solicitada)
      select v_orden_id, o.id, o.producto_maestro_id, o.precio, (i ->> 'cantidad')::int
        from jsonb_array_elements(p_items) i
        join public.ofertas o on o.id = (i ->> 'oferta_id')::uuid
        where o.organizacion_id = v_proveedor;

    select coalesce(sum(cantidad_solicitada * precio_unitario_snapshot), 0), count(*)
      into v_subtotal, v_n
      from public.orden_items where orden_id = v_orden_id;

    insert into public.orden_eventos (orden_id, actor_id, tipo, payload)
      values (v_orden_id, p_actor, 'creada', jsonb_build_object('n_items', v_n));

    v_resultado := v_resultado || jsonb_build_object(
      'orden_id', v_orden_id,
      'codigo', v_codigo,
      'proveedor_id', v_proveedor,
      'proveedor_alias', v_alias,
      'subtotal', v_subtotal,
      'n_items', v_n,
      'sede_id', v_sede.id,
      'sede_nombre', v_sede.nombre
    );
  end loop;

  return v_resultado;
end;
$$;

comment on function public.crear_pedido_en_sede is
  'Crea el pedido de una farmacia para una de sus sedes (NULL = la principal). '
  'Atómica: reserva stock y genera una orden por proveedor.';

-- La anterior queda como atajo "a la sede principal": misma lógica, un solo
-- lugar que mantener, y la API ya desplegada no se entera del cambio.
create or replace function public.crear_pedido(
  p_farmacia_id uuid,
  p_actor uuid,
  p_items jsonb,
  p_notas text default null
) returns jsonb
language sql
security definer
set search_path = public
as $$
  select public.crear_pedido_en_sede(p_farmacia_id, p_actor, p_items, p_notas, null);
$$;

-- Solo el backend (service role) puede crear pedidos; nunca el cliente directo.
revoke execute on function public.crear_pedido_en_sede(uuid, uuid, jsonb, text, uuid)
  from public, anon, authenticated;
revoke execute on function public.crear_pedido(uuid, uuid, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.crear_pedido_en_sede(uuid, uuid, jsonb, text, uuid) to service_role;
grant execute on function public.crear_pedido(uuid, uuid, jsonb, text) to service_role;
