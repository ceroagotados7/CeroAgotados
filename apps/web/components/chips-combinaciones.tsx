"use client";

import { Chip } from "@/components/ui";
import { claveActiva } from "@/lib/combinaciones";
import type { Combinacion } from "@/lib/types";

/**
 * Fila de chips que separa el principio activo solo de sus combinaciones.
 *
 * Pedido del equipo: buscar "amlodipino" traía 483 productos mezclados y las
 * combinaciones tapaban al solo. Ahora la lista muestra el solo y cada
 * combinación queda a un toque, con cuántos productos tiene.
 *
 * No pinta nada si la búsqueda no tiene qué separar (la API manda lista vacía).
 * La comparten la farmacia y el proveedor.
 */
export function ChipsCombinaciones({
  chips,
  elegido,
  onElegir,
  className,
}: {
  chips: Combinacion[];
  elegido: Combinacion | null;
  onElegir: (chip: Combinacion) => void;
  className?: string;
}) {
  if (chips.length === 0) return null;
  const activa = claveActiva(chips, elegido);
  return (
    <div className={className}>
      <p className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
        Combinaciones
      </p>
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {chips.map((c) => (
          <Chip
            key={c.clave}
            active={c.clave === activa}
            onClick={() => onElegir(c)}
            className="flex-none"
          >
            {c.etiqueta}
            <span className={c.clave === activa ? "text-white/80" : "text-muted"}>· {c.total}</span>
          </Chip>
        ))}
      </div>
    </div>
  );
}
