"use client";

import { ArrowRight, History, Layers, PackageSearch, Pill, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { BannerVerificacion } from "@/components/banner-verificacion";
import { ChipsCombinaciones } from "@/components/chips-combinaciones";
import { IdentidadProducto } from "@/components/producto-identidad";
import { ScrollInfinito } from "@/components/scroll-infinito";
import { SelectorSede } from "@/components/selector-sede";
import { AppBar } from "@/components/shell";
import { Card, Chip, EmptyState, SearchBar, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { cartTotal, useCart } from "@/lib/cart";
import { paramsDeCombinacion } from "@/lib/combinaciones";
import { cop } from "@/lib/format";
import { tituloProducto } from "@/lib/producto";
import { useMe } from "@/lib/me";
import { useSedes } from "@/lib/sedes";
import type { Combinacion, PedidoFarmacia, ProductoBusqueda } from "@/lib/types";

type Recompra = { producto_id: string; nombre: string; veces: number };

const PAGINA = 30;

export default function BuscarPage() {
  const me = useMe();
  const cart = useCart();
  const sedesUso = useSedes();
  const [q, setQ] = useState("");
  const [categoria, setCategoria] = useState<string | null>(null);
  const [productos, setProductos] = useState<ProductoBusqueda[] | null>(null);
  const [pagina, setPagina] = useState(0);
  const [hayMas, setHayMas] = useState(false);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [recompra, setRecompra] = useState<Recompra[]>([]);
  // Chips "Solo / + Valsartán / …": separan el principio activo de sus combinaciones.
  const [chips, setChips] = useState<Combinacion[]>([]);
  const [chip, setChip] = useState<Combinacion | null>(null);

  // Cambiar la búsqueda reinicia la paginación del scroll infinito y los chips:
  // los de "amlodipino" no significan nada para "losartán".
  useEffect(() => {
    setPagina(0);
    setCargandoMas(false);
    setChip(null);
    setChips([]);
  }, [q]);

  // Chips de la búsqueda. Van aparte de la lista y en paralelo: sin chip
  // elegido la lista ya pide `modo=auto`, que equivale al chip "Solo".
  useEffect(() => {
    if (!q.trim()) return;
    let active = true;
    const t = setTimeout(() => {
      api
        .get<Combinacion[]>(`/farmacia/buscar/combinaciones?q=${encodeURIComponent(q)}`)
        .then((data) => {
          if (active) setChips(data);
        })
        .catch(() => {
          if (active) setChips([]);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [q]);

  useEffect(() => {
    let active = true;
    const t = setTimeout(async () => {
      const params = new URLSearchParams({
        q,
        limit: String(PAGINA),
        offset: String(pagina * PAGINA),
        ...paramsDeCombinacion(chip),
      });
      try {
        const data = await api.get<ProductoBusqueda[]>(`/farmacia/buscar?${params}`);
        if (!active) return;
        // Una página llena sugiere que hay más (el backend no da el total).
        setHayMas(data.length === PAGINA);
        setProductos((prev) => (pagina === 0 || !prev ? data : [...prev, ...data]));
      } catch {
        if (active) setProductos([]);
      } finally {
        if (active) setCargandoMas(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [q, pagina, chip]);

  function elegirChip(c: Combinacion) {
    // Otra lista: vuelve a la primera página y muestra el indicador de carga.
    setPagina(0);
    setCargandoMas(false);
    setProductos(null);
    setCategoria(null);
    setChip(c);
  }

  // "Vuelve a pedir" (f1): lo que esta farmacia ya pidió antes, 1 toque para recomprar.
  useEffect(() => {
    let active = true;
    api
      .get<PedidoFarmacia[]>("/farmacia/pedidos")
      .then((pedidos) => {
        if (!active) return;
        const conteo = new Map<string, Recompra>();
        for (const p of pedidos) {
          if (p.estado === "cancelada" || p.estado === "rechazada") continue;
          for (const it of p.items) {
            if (!it.producto) continue;
            const prev = conteo.get(it.producto.id);
            conteo.set(it.producto.id, {
              producto_id: it.producto.id,
              // Con concentración: el chip "Torrox" a secas no dice si es el de
              // 60, 90 o 120 mg, y recomprar el equivocado cuesta plata.
              nombre: tituloProducto(it.producto),
              veces: (prev?.veces ?? 0) + 1,
            });
          }
        }
        setRecompra([...conteo.values()].sort((a, b) => b.veces - a.veces).slice(0, 4));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Chips de categorías, derivadas de lo realmente ofertado (nunca dummy).
  const categorias = useMemo(() => {
    const set = new Set<string>();
    for (const p of productos ?? []) if (p.categoria) set.add(p.categoria);
    return [...set].sort();
  }, [productos]);

  const visibles = (productos ?? []).filter(
    (p) => !categoria || p.categoria === categoria,
  );
  const proveedores = new Set(cart.map((i) => i.proveedor_alias)).size;
  const buscando = q.trim().length > 0;

  return (
    <>
      <AppBar>
        <div className="min-w-0">
          <p className="mb-1 truncate text-[12px] leading-none text-muted">
            Comprando como {me?.organizacion?.razon_social ?? "…"}
          </p>
          <p className="font-display text-[20px] font-extrabold leading-none">
            ¿Qué necesitas surtir hoy?
          </p>
        </div>
      </AppBar>

      <div className="px-5">
        {/* Estado de verificación: sin aprobación no se puede comprar. */}
        <BannerVerificacion rol="farmacia" />

        {/* El dueño de varias droguerías elige para cuál compra (cada sede
            tiene su carrito). Con una sola sede esto no pinta nada. */}
        <SelectorSede uso={sedesUso} className="mb-3" />

        <SearchBar value={q} onChange={setQ} placeholder="Buscar medicamento…" className="mb-3" />

        {/* Pedido en curso (f1): atajo al carrito. */}
        {cart.length > 0 && (
          <Link href="/farmacia/pedido">
            <Card className="mb-3 flex items-center gap-3 border border-primary-100 bg-primary-50/50 p-3.5">
              <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-primary text-white">
                <ShoppingCart size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-semibold leading-tight">Tienes un pedido en curso</p>
                <p className="mt-0.5 text-[12px] text-muted">
                  {cart.length} producto{cart.length !== 1 && "s"} · {proveedores} proveedor
                  {proveedores !== 1 && "es"} · {cop(cartTotal(cart))}
                </p>
              </div>
              <span className="flex items-center gap-1 text-[13px] font-semibold text-primary">
                Ver <ArrowRight size={15} />
              </span>
            </Card>
          </Link>
        )}

        {/* Principio activo solo vs. sus combinaciones (pedido del equipo). */}
        <ChipsCombinaciones chips={chips} elegido={chip} onElegir={elegirChip} className="mb-2" />

        {/* Categorías (f1). Solo las que tienen oferta real. */}
        {categorias.length > 1 && (
          <div className="no-scrollbar mb-1 flex gap-2 overflow-x-auto pb-1">
            <Chip active={categoria === null} onClick={() => setCategoria(null)}>
              Todas
            </Chip>
            {categorias.map((c) => (
              <Chip key={c} active={categoria === c} onClick={() => setCategoria(c)}>
                {c}
              </Chip>
            ))}
          </div>
        )}
      </div>

      <div className="px-5 pb-28 pt-2">
        {/* Vuelve a pedir (f1): historial de compra, 1 toque. */}
        {!buscando && recompra.length > 0 && (
          <>
            <p className="mb-2 flex items-center gap-1.5 px-1 text-[12px] font-semibold text-muted">
              <History size={13} /> VUELVE A PEDIR
            </p>
            <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto pb-1">
              {recompra.map((r) => (
                <Link key={r.producto_id} href={`/farmacia/comparar/${r.producto_id}`} className="flex-none">
                  <span className="chip whitespace-nowrap">
                    {r.nombre}
                  </span>
                </Link>
              ))}
            </div>
          </>
        )}

        {!buscando && (productos?.length ?? 0) > 0 && (
          <p className="mb-2 px-1 text-[12px] font-semibold text-muted">CATÁLOGO DISPONIBLE</p>
        )}

        {!productos ? (
          <Spinner />
        ) : visibles.length === 0 ? (
          <>
            <EmptyState
              icon={<Pill size={32} />}
              title={
                buscando || categoria
                  ? "Sin resultados"
                  : "Aún no hay medicamentos disponibles"
              }
              hint={
                buscando || categoria
                  ? "Prueba con otro nombre, principio activo o categoría."
                  : "Los proveedores aprobados están cargando sus catálogos. Vuelve pronto."
              }
            />
            {/* Sin resultados no es un callejón sin salida: se puede pedir y el
                equipo lo busca (pedido del equipo, bitácora 2026-09-06). */}
            <Link
              href={
                buscando
                  ? `/farmacia/solicitudes?producto=${encodeURIComponent(q.trim())}`
                  : "/farmacia/solicitudes"
              }
              className="-mt-6 flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-[14px] font-semibold text-white"
            >
              <PackageSearch size={17} />
              {buscando ? "Solicitar este producto" : "Solicitar un producto"}
            </Link>
          </>
        ) : (
          <div className="space-y-2.5">
            {visibles.map((p) => {
              return (
                <Link key={p.id} href={`/farmacia/comparar/${p.id}`} className="block">
                  <Card className="p-3.5">
                    <div className="flex items-start gap-3">
                      <span className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-primary-50 text-primary-700">
                        <Pill size={20} />
                      </span>
                      {/* Con molécula: la farmacia busca equivalentes, no solo marcas.
                          La categoría YA NO comparte esta fila: era un chip
                          flex-none sin truncar y, como el 49% del maestro tiene
                          categorías de más de 30 caracteres (hasta 67), aplastaba
                          el nombre hasta dejarlo en una letra por línea. Es el
                          caso Basilox que reportó el equipo. */}
                      <IdentidadProducto producto={p} className="flex-1" />
                    </div>
                    {p.categoria && (
                      <p className="mt-1.5 truncate text-[11px] text-muted">{p.categoria}</p>
                    )}
                    {/* Opciones y precio en una columna, el botón aparte: a 360 px
                        los tres en una fila con justify-between se apiñaban y el
                        precio quedaba pegado al botón (visible en la foto del
                        equipo). Ahora el botón nunca invade el precio. */}
                    <div className="mt-2.5 flex items-center gap-3 border-t border-line pt-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1 text-[12px] text-muted">
                          <Layers size={12} /> {p.opciones} opcion{p.opciones !== 1 ? "es" : ""} anónima
                          {p.opciones !== 1 ? "s" : ""}
                        </p>
                        <p className="mt-0.5 text-[12.5px] text-muted">
                          desde{" "}
                          <span className="font-display text-[16px] font-bold text-primary-800">
                            {cop(p.precio_desde)}
                          </span>
                        </p>
                      </div>
                      <span className="flex-none rounded-xl bg-primary px-4 py-2.5 text-[12.5px] font-semibold text-white">
                        Comprar
                      </span>
                    </div>
                  </Card>
                </Link>
              );
            })}

            {/* Scroll infinito (feedback del equipo): la página siguiente
                llega sola, sin "ver más". */}
            {hayMas && (
              <ScrollInfinito
                cargando={cargandoMas}
                onMore={() => {
                  if (cargandoMas) return;
                  setCargandoMas(true);
                  setPagina((n) => n + 1);
                }}
              />
            )}

            {/* Acceso fijo, al final de la lista: lo que no esté aquí, se pide. */}
            {!hayMas && (
              <Link
                href={
                  buscando
                    ? `/farmacia/solicitudes?producto=${encodeURIComponent(q.trim())}`
                    : "/farmacia/solicitudes"
                }
                className="flex items-center gap-3 rounded-2xl border border-dashed border-primary-100 bg-primary-50/40 p-3.5"
              >
                <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-white text-primary-700">
                  <PackageSearch size={19} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-semibold leading-tight">¿No encuentras un producto?</p>
                  <p className="mt-0.5 text-[12px] text-muted">Solicítalo y lo buscamos por ti.</p>
                </div>
                <ArrowRight size={16} className="flex-none text-primary" />
              </Link>
            )}
          </div>
        )}
      </div>
    </>
  );
}
