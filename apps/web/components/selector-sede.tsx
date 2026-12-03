"use client";

import { MapPin, Store } from "lucide-react";

import type { SedesEnUso } from "@/lib/sedes";

/**
 * "¿Para cuál de tus droguerías es este pedido?"
 *
 * Decisión del fundador (2026-12-02): la sede se elige ANTES de comprar; cada
 * sede tiene su carrito y genera su pedido. El dueño la escoge por su nombre
 * comercial.
 *
 * Con una sola sede no hay nada que elegir y esto no pinta nada: la farmacia de
 * una droguería sigue viendo la app igual que siempre.
 */
export function SelectorSede({
  uso,
  className,
  conDireccion = false,
}: {
  uso: SedesEnUso;
  className?: string;
  /** Muestra debajo la dirección de entrega de la sede elegida. */
  conDireccion?: boolean;
}) {
  const { sedes, activa, varias, elegir } = uso;
  if (!sedes || !varias || !activa) return null;

  return (
    <div className={className}>
      <label
        htmlFor="sede-activa"
        className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted"
      >
        <Store size={12} /> Pedido para
      </label>
      <select
        id="sede-activa"
        className="input w-full font-semibold"
        value={activa.id}
        onChange={(e) => elegir(e.target.value)}
      >
        {sedes
          .filter((s) => s.activo)
          .map((s) => (
            <option key={s.id} value={s.id}>
              {s.nombre}
            </option>
          ))}
      </select>
      {conDireccion && (
        <p className="mt-1.5 flex items-start gap-1 px-1 text-[12px] text-muted">
          <MapPin size={12} className="mt-0.5 flex-none" />
          {activa.direccion ?? "Esta sede no tiene dirección de entrega. Agrégala en Cuenta."}
        </p>
      )}
    </div>
  );
}
