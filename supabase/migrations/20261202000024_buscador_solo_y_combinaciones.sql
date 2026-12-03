-- Cero Agotados — buscador: principio activo solo vs. combinaciones (2026-12-02)
-- =============================================================================
-- Tres tareas del equipo sobre la misma función de búsqueda:
--
--   1. "Separar el principio activo solo de sus combinaciones". Buscar
--      "amlodipino" devolvía 483 productos en una sola lista: 140 solos y 343
--      repartidos en 16 combinaciones. Ahora la lista muestra el principio
--      solo y cada combinación se ofrece aparte (chips en la interfaz).
--   2. "Ordenar por concentración, forma y orden alfabético".
--   3. "Ampliar el buscador a concentración y forma": "amlodipino 5 mg
--      tabletas" debe encontrar exactamente eso. (El sabor NO: el catálogo
--      no trae ese dato.)
--
-- El catálogo permite separar sin adivinar: los 5.333 combinados vienen todos
-- escritos igual, con " + " entre componentes.

-- -----------------------------------------------------------------------------
-- 1. Concentración como número ordenable
-- -----------------------------------------------------------------------------
-- "5 mg" < "10 mg" < "1 g": el texto ordena mal ("10 mg" antes que "5 mg").
-- Toma el PRIMER número del texto y lo lleva a mg cuando la unidad es de masa;
-- para % y UI deja el número tal cual. Tolera coma decimal ("2,5 mg") y miles
-- con coma ("2,142.4 mcg"). Nunca falla: lo que no entiende devuelve NULL y
-- ordena al final.
create or replace function public.f_concentracion_orden(p_concentracion text)
returns numeric
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when m is null then null
    else (
      case
        when m[1] ~ '^[0-9]{1,3}(,[0-9]{3})+(\.[0-9]+)?$' then replace(m[1], ',', '')
        when m[1] ~ '^[0-9]+,[0-9]+$'                     then replace(m[1], ',', '.')
        when m[1] ~ '^[0-9]+(\.[0-9]+)?$'                 then m[1]
        else (regexp_match(m[1], '^[0-9]+'))[1]
      end
    )::numeric
    * case lower(m[2])
        when 'g'   then 1000
        when 'mcg' then 0.001
        when 'µg'  then 0.001
        when 'ug'  then 0.001
        else 1
      end
  end
  from (
    select regexp_match(p_concentracion, '([0-9]+(?:[.,][0-9]+)*)\s*([^0-9\s/+]*)') as m
  ) s
$$;

comment on function public.f_concentracion_orden is
  'Primer número de la concentración llevado a mg (g y mcg convertidos). Solo para ORDENAR.';

-- -----------------------------------------------------------------------------
-- 2. Columnas derivadas
-- -----------------------------------------------------------------------------
alter table public.producto_maestro
  add column if not exists es_combinado boolean
    generated always as (coalesce(principio_activo, '') like '% + %') stored,
  add column if not exists concentracion_orden numeric
    generated always as (public.f_concentracion_orden(concentracion)) stored;

comment on column public.producto_maestro.es_combinado is
  'true si el principio activo trae más de un componente ("A + B").';
comment on column public.producto_maestro.concentracion_orden is
  'Concentración como número (ver f_concentracion_orden). Solo para ordenar.';

-- El texto buscable ahora incluye concentración y forma farmacéutica.
alter table public.producto_maestro
  alter column busqueda_norm set expression as (
    public.f_unaccent(lower(
      coalesce(nombre, '') || ' ' ||
      coalesce(principio_activo, '') || ' ' ||
      coalesce(laboratorio, '') || ' ' ||
      coalesce(concentracion, '') || ' ' ||
      coalesce(forma_farmaceutica, '')
    ))
  );

comment on column public.producto_maestro.busqueda_norm is
  'Nombre + principio activo + laboratorio + concentración + forma, sin tildes '
  'y en minúsculas. Alimenta la búsqueda.';

-- El chip de una combinación filtra por el principio exacto.
create index if not exists idx_producto_principio_activo
  on public.producto_maestro (principio_activo);

-- -----------------------------------------------------------------------------
-- 3. Candidatos de una búsqueda (función interna, compartida)
-- -----------------------------------------------------------------------------
-- La lista y los chips de combinaciones DEBEN salir del mismo conjunto, o el
-- contador de un chip no coincidiría con lo que muestra al tocarlo. Por eso la
-- coincidencia vive en una sola función y las dos públicas la consumen.
--
-- Cómo coincide:
--   * La consulta se parte en palabras. TODAS deben aparecer en el producto.
--   * Un número ("5") coincide como número completo: ni "25 mg" ni "2,5 mg".
--   * Una palabra de 3+ letras que NO existe en ningún producto se busca por
--     parecido: "amlodipina" encuentra "Amlodipino", "omeprasol" encuentra
--     "Omeprazol". Si la palabra sí existe, se exige literal: así el parecido
--     (lo caro) solo se calcula cuando hace falta.
--
-- plpgsql + plan_cache_mode=force_custom_plan a propósito: cada llamada se
-- planifica con las palabras reales como constantes, así el parecido usa el
-- índice GIN de trigramas en vez de recorrer los 24k productos.
create or replace function public._buscar_candidatos(
  p_q           text,
  p_categoria   text,
  p_forma       text,
  p_laboratorio text,
  p_tipo        text,
  p_excluir     uuid[],
  p_incluir     uuid[]
)
returns table (
  id               uuid,
  -- 0 = la palabra está en el nombre o en el principio activo
  -- 1 = coincide por otro campo (laboratorio, concentración, forma)
  -- 2 = no aparece literal, solo se parece
  clase            smallint,
  parecido         real,
  -- La consulta nombra el principio activo de este producto.
  por_principio    boolean,
  -- El principio activo EMPIEZA por la palabra buscada.
  prefijo          boolean,
  es_combinado     boolean,
  principio_activo text
)
language plpgsql
stable
security invoker
set search_path = ''
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
declare
  v_qn     text;
  v_tok    text;
  v_pat    text;
  v_lit    text[] := '{}';  -- patrones LIKE de las palabras que se exigen literales
  v_lit3   text[] := '{}';  -- de esas, las de 3+ letras (las que "nombran" algo)
  v_pre3   text[] := '{}';  -- lo mismo, anclado al inicio (prefijo)
  v_dif    text[] := '{}';  -- palabras de 3+ letras que no existen: van por parecido
  v_num    text[] := '{}';  -- regex de los números, como número completo
  v_d1     text;            -- la palabra difusa más larga (conduce el índice)
  v_excl   uuid[] := coalesce(p_excluir, '{}');
begin
  v_qn := public.f_unaccent(lower(coalesce(p_q, '')));
  -- "5mg" -> "5 mg"; "500mg/5ml" y "a + b" -> palabras sueltas.
  v_qn := regexp_replace(v_qn, '([0-9])([a-z%])', '\1 \2', 'g');
  v_qn := regexp_replace(v_qn, '[/+();]', ' ', 'g');
  v_qn := btrim(regexp_replace(v_qn, '\s+', ' ', 'g'));
  if v_qn = '' then
    return;
  end if;

  foreach v_tok in array string_to_array(v_qn, ' ') loop
    if v_tok ~ '^[0-9]+([.,][0-9]+)?$' then
      -- El catálogo escribe los decimales con coma.
      v_num := v_num || ('(^|[^0-9.,])' || replace(v_tok, '.', ',') || '([^0-9.,]|$)');
    else
      v_pat := replace(replace(replace(v_tok, '\', '\\'), '%', '\%'), '_', '\_');
      if length(v_tok) < 3 then
        v_lit := v_lit || ('%' || v_pat || '%');
      elsif exists (
        select 1 from public.producto_maestro pm
        where pm.activo and pm.busqueda_norm like ('%' || v_pat || '%')
      ) then
        v_lit  := v_lit  || ('%' || v_pat || '%');
        v_lit3 := v_lit3 || ('%' || v_pat || '%');
        v_pre3 := v_pre3 || (v_pat || '%');
      else
        v_dif := v_dif || v_tok;
        if v_d1 is null or length(v_tok) > length(v_d1) then
          v_d1 := v_tok;
        end if;
      end if;
    end if;
  end loop;

  if v_d1 is null then
    -- A. Todas las palabras existen: coincidencia literal.
    return query
    select
      pm.id,
      (case
         when cardinality(v_lit3) = 0 then 0
         when pm.nombre_norm like any (v_lit3) or pm.principio_norm like any (v_lit3) then 0
         else 1
       end)::smallint,
      0::real,
      (cardinality(v_lit3) > 0 and pm.principio_norm like any (v_lit3)),
      (cardinality(v_pre3) > 0 and pm.principio_norm like any (v_pre3)),
      pm.es_combinado,
      pm.principio_activo
    from public.producto_maestro pm
    where pm.activo
      and (p_categoria   is null or pm.categoria          = p_categoria)
      and (p_forma       is null or pm.forma_farmaceutica = p_forma)
      and (p_laboratorio is null or pm.laboratorio        = p_laboratorio)
      and (p_tipo        is null or pm.tipo               = p_tipo)
      and (cardinality(v_excl) = 0 or pm.id <> all (v_excl))
      and (p_incluir is null or pm.id = any (p_incluir))
      and pm.busqueda_norm like all (v_lit)
      and pm.busqueda_norm ~ all (v_num);
    return;
  end if;

  -- B. Alguna palabra no existe tal cual: esa va por parecido, el resto
  --    sigue siendo obligatorio.
  return query
  select
    pm.id,
    2::smallint,
    -- A un decimal: quien escribe "amlodipina" quiere ver el amlodipino
    -- ordenado por concentración, no por cuál marca se parece 0,03 más.
    round(greatest(
      public.word_similarity(v_d1, pm.nombre_norm),
      public.word_similarity(v_d1, pm.principio_norm)
    )::numeric, 1)::real,
    (
      (cardinality(v_lit3) > 0 and pm.principio_norm like any (v_lit3))
      or exists (
        select 1 from unnest(v_dif) as u(t)
        where u.t operator(public.<%) pm.principio_norm
      )
    ),
    false,
    pm.es_combinado,
    pm.principio_activo
  from public.producto_maestro pm
  where pm.activo
    and (p_categoria   is null or pm.categoria          = p_categoria)
    and (p_forma       is null or pm.forma_farmaceutica = p_forma)
    and (p_laboratorio is null or pm.laboratorio        = p_laboratorio)
    and (p_tipo        is null or pm.tipo               = p_tipo)
    and (cardinality(v_excl) = 0 or pm.id <> all (v_excl))
    and (p_incluir is null or pm.id = any (p_incluir))
    -- Conductor indexable (GIN de trigramas).
    and v_d1 operator(public.<%) pm.busqueda_norm
    and pm.busqueda_norm like all (v_lit)
    and pm.busqueda_norm ~ all (v_num)
    and not exists (
      select 1 from unnest(v_dif) as u(t)
      where not (u.t operator(public.<%) pm.busqueda_norm)
    );
end;
$$;

comment on function public._buscar_candidatos is
  'Interna. Productos que coinciden con una búsqueda, con las banderas que usan '
  'buscar_catalogo (orden) y buscar_combinaciones (chips).';

-- -----------------------------------------------------------------------------
-- 4. Búsqueda paginada (proveedor y farmacia)
-- -----------------------------------------------------------------------------
-- Función NUEVA (buscar_catalogo) en vez de cambiarle la firma a
-- buscar_productos_maestro: así la API ya desplegada sigue llamando a la
-- anterior hasta que salga la nueva versión, sin un segundo de búsqueda caída.
-- La anterior se elimina en la migración 25, cuando ya nadie la llama.
create or replace function public.buscar_catalogo(
  p_q           text    default null,
  p_categoria   text    default null,
  p_forma       text    default null,
  p_laboratorio text    default null,
  p_tipo        text    default null,
  -- Proveedor: lo que ya oferta, para no ofrecérselo de nuevo.
  p_excluir     uuid[]  default '{}',
  -- Farmacia: los únicos productos con oferta activa y stock. NULL = sin filtro.
  p_incluir     uuid[]  default null,
  p_limit       int     default 30,
  p_offset      int     default 0,
  -- 'todo'       = todo lo que coincide, mezclado (comportamiento anterior).
  -- 'auto'       = si la consulta nombra un principio activo que existe solo Y
  --                en combinaciones, se comporta como 'solo'; si no, 'todo'.
  -- 'solo'       = oculta los combinados de ese principio.
  -- 'combinados' = únicamente los combinados de ese principio.
  p_modo        text    default 'todo',
  -- Chip de una combinación: el principio activo exacto.
  p_principio   text    default null
)
returns table (
  id                 uuid,
  nombre             text,
  principio_activo   text,
  concentracion      text,
  forma_farmaceutica text,
  presentacion       text,
  laboratorio        text,
  categoria          text,
  tipo               text,
  via_administracion text,
  condicion_venta    text
)
language plpgsql
stable
security invoker
set search_path = ''
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
declare
  v_modo text := coalesce(p_modo, 'todo');
begin
  -- Sin texto: catálogo navegable, alfabético y con las concentraciones en orden.
  if btrim(coalesce(p_q, '')) = '' then
    return query
    select pm.id, pm.nombre, pm.principio_activo, pm.concentracion,
           pm.forma_farmaceutica, pm.presentacion, pm.laboratorio, pm.categoria,
           pm.tipo, pm.via_administracion, pm.condicion_venta
    from public.producto_maestro pm
    where pm.activo
      and (p_categoria   is null or pm.categoria          = p_categoria)
      and (p_forma       is null or pm.forma_farmaceutica = p_forma)
      and (p_laboratorio is null or pm.laboratorio        = p_laboratorio)
      and (p_tipo        is null or pm.tipo               = p_tipo)
      and (cardinality(coalesce(p_excluir, '{}')) = 0 or pm.id <> all (p_excluir))
      and (p_incluir is null or pm.id = any (p_incluir))
      and (p_principio is null or pm.principio_activo = p_principio)
    order by pm.nombre, pm.concentracion_orden nulls last, pm.forma_farmaceutica,
             pm.presentacion, pm.id
    limit  greatest(p_limit, 1)
    offset greatest(p_offset, 0);
    return;
  end if;

  return query
  with c as materialized (
    select * from public._buscar_candidatos(
      p_q, p_categoria, p_forma, p_laboratorio, p_tipo, p_excluir, p_incluir
    )
  ),
  -- 'auto': se separa solo si el principio nombrado existe solo Y combinado.
  -- (Si solo existe combinado, ocultar los combinados dejaría la lista vacía.)
  m as (
    select
      case
        when v_modo <> 'auto' then v_modo
        when coalesce(bool_or(c.por_principio and not c.es_combinado), false)
         and coalesce(bool_or(c.por_principio and c.es_combinado), false) then 'solo'
        else 'todo'
      end as modo
    from c
  )
  select pm.id, pm.nombre, pm.principio_activo, pm.concentracion,
         pm.forma_farmaceutica, pm.presentacion, pm.laboratorio, pm.categoria,
         pm.tipo, pm.via_administracion, pm.condicion_venta
  from c
  cross join m
  join public.producto_maestro pm on pm.id = c.id
  where (m.modo <> 'solo'       or not (c.es_combinado and c.por_principio))
    and (m.modo <> 'combinados' or     (c.es_combinado and c.por_principio))
    and (p_principio is null or pm.principio_activo = p_principio)
  order by
    -- 1. Lo que coincide de verdad antes que lo que solo se parece; y dentro
    --    de lo literal, nombre o molécula antes que laboratorio o forma.
    c.clase,
    c.parecido desc,
    -- 2. "Ibuprofeno" antes que "Cafeína + Ibuprofeno".
    c.es_combinado,
    -- 3. "Ibuprofeno" antes que "Dexibuprofeno".
    c.prefijo desc,
    pm.principio_norm,
    -- 4. Pedido del equipo: concentración, luego forma, luego alfabético.
    pm.concentracion_orden nulls last,
    pm.forma_farmaceutica,
    pm.nombre,
    pm.presentacion,
    pm.laboratorio,
    -- 5. Desempate determinista: sin él, el scroll infinito repite o salta
    --    productos entre páginas (migración 22).
    pm.id
  limit  greatest(p_limit, 1)
  offset greatest(p_offset, 0);
end;
$$;

comment on function public.buscar_catalogo is
  'Búsqueda del catálogo maestro por marca, principio activo, laboratorio, '
  'concentración o forma. Tolera tildes y errores de tecleo. p_modo separa el '
  'principio activo solo de sus combinaciones.';

-- -----------------------------------------------------------------------------
-- 5. Chips de combinaciones
-- -----------------------------------------------------------------------------
-- Para una consulta, cuántos productos hay por cada principio activo que la
-- consulta nombra. La API decide si eso amerita chips (hay solo Y combinados).
create or replace function public.buscar_combinaciones(
  p_q           text    default null,
  p_categoria   text    default null,
  p_forma       text    default null,
  p_laboratorio text    default null,
  p_tipo        text    default null,
  p_excluir     uuid[]  default '{}',
  p_incluir     uuid[]  default null
)
returns table (
  principio_activo text,
  es_combinado     boolean,
  total            bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.principio_activo, c.es_combinado, count(*)
  from public._buscar_candidatos(
    p_q, p_categoria, p_forma, p_laboratorio, p_tipo, p_excluir, p_incluir
  ) c
  where c.por_principio
  group by c.principio_activo, c.es_combinado
  order by c.es_combinado, count(*) desc, c.principio_activo
$$;

comment on function public.buscar_combinaciones is
  'Principios activos que nombra una búsqueda, con cuántos productos tiene cada '
  'uno. Alimenta los chips "Solo / + Valsartán / …".';

revoke all on function public._buscar_candidatos(
  text, text, text, text, text, uuid[], uuid[]
) from public, anon;
revoke all on function public.buscar_catalogo(
  text, text, text, text, text, uuid[], uuid[], int, int, text, text
) from public, anon;
revoke all on function public.buscar_combinaciones(
  text, text, text, text, text, uuid[], uuid[]
) from public, anon;

grant execute on function public._buscar_candidatos(
  text, text, text, text, text, uuid[], uuid[]
) to service_role, authenticated;
grant execute on function public.buscar_catalogo(
  text, text, text, text, text, uuid[], uuid[], int, int, text, text
) to service_role, authenticated;
grant execute on function public.buscar_combinaciones(
  text, text, text, text, text, uuid[], uuid[]
) to service_role, authenticated;
