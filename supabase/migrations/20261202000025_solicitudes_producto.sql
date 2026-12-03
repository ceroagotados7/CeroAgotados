-- Cero Agotados — productos solicitados por las farmacias (2026-12-02)
-- =============================================================================
-- Pedido del equipo (bitácora 2026-09-06): la farmacia necesita poder pedir un
-- producto que NADIE oferta todavía en la plataforma. El equipo se compromete a
-- buscarlo con los distribuidores y ser ese aliado para conseguirlo.
--
-- Decisiones del fundador (2026-12-02):
--   * Texto libre: producto, cantidad y una nota opcional. El catálogo maestro
--     es herramienta del distribuidor; la farmacia no elige de ahí.
--   * Solo lo ve el equipo admin. Los proveedores NO ven estas solicitudes.
--   * Se avisa por correo: al equipo cuando entra una, y a la farmacia cuando
--     se resuelve.
--
-- No confundir con `solicitudes_maestro` (migración 11): esas son productos que
-- un PROVEEDOR subió por carga masiva y no cruzaron con el maestro.

do $$
begin
  if not exists (select 1 from pg_type where typname = 'solicitud_producto_estado') then
    create type public.solicitud_producto_estado as enum (
      'pendiente',      -- recién creada, nadie la ha tomado
      'en_busqueda',    -- el equipo la está gestionando con distribuidores
      'conseguido',     -- ya hay quien lo oferte (final)
      'no_disponible'   -- no se consiguió (final)
    );
  end if;
end $$;

create table if not exists public.solicitudes_producto (
  id uuid primary key default gen_random_uuid(),
  farmacia_id uuid not null references public.organizaciones (id) on delete restrict,
  solicitado_por uuid references auth.users (id) on delete set null,
  -- Tal cual lo escribió la farmacia.
  producto text not null,
  cantidad integer not null,
  nota text,
  estado public.solicitud_producto_estado not null default 'pendiente',
  -- Lo que el equipo le responde a la farmacia al resolver.
  respuesta text,
  atendido_por uuid references auth.users (id) on delete set null,
  atendido_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Mismas reglas que valida la API y el formulario (validación en tres capas).
  constraint solicitudes_producto_producto_chk
    check (char_length(btrim(producto)) between 3 and 200),
  constraint solicitudes_producto_cantidad_chk
    check (cantidad between 1 and 100000),
  constraint solicitudes_producto_nota_chk
    check (nota is null or char_length(nota) <= 500),
  constraint solicitudes_producto_respuesta_chk
    check (respuesta is null or char_length(respuesta) <= 500)
);

comment on table public.solicitudes_producto is
  'Productos que una farmacia pide y nadie oferta aún. Los gestiona el equipo admin.';

create index if not exists idx_solicitudes_producto_estado
  on public.solicitudes_producto (estado, created_at desc);
create index if not exists idx_solicitudes_producto_farmacia
  on public.solicitudes_producto (farmacia_id, created_at desc);

alter table public.solicitudes_producto enable row level security;

-- Se crean solo si faltan (sin DROP): la migración se puede repetir sin riesgo.
do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'trg_solicitudes_producto_updated' and not tgisinternal
  ) then
    create trigger trg_solicitudes_producto_updated
      before update on public.solicitudes_producto
      for each row execute function public.set_updated_at();
  end if;

  -- La farmacia ve las suyas; el admin, todas. Los proveedores, ninguna.
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'solicitudes_producto'
      and policyname = 'solicitudes_producto_select'
  ) then
    create policy solicitudes_producto_select on public.solicitudes_producto for select
      using (public.is_org_member(farmacia_id) or public.is_platform_admin());
  end if;
end $$;

-- Escribe solo el backend (service role): ni la farmacia cambia el estado ni
-- nadie crea solicitudes a nombre de otra.
grant select on public.solicitudes_producto to authenticated;
revoke insert, update, delete on public.solicitudes_producto from authenticated, anon;
