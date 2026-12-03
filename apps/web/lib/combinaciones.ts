import type { Combinacion } from "./types";

/**
 * Parámetros de búsqueda para el chip elegido.
 *
 * Sin chip elegido se manda `modo=auto`: el servidor separa el principio activo
 * solo de sus combinaciones cuando hay qué separar, y si no, devuelve todo. Es
 * exactamente lo mismo que el chip "Solo", así que la lista puede pedirse en
 * paralelo con los chips sin esperar a saber si existen.
 */
export function paramsDeCombinacion(chip: Combinacion | null): Record<string, string> {
  if (!chip) return { modo: "auto" };
  if (chip.modo) return { modo: chip.modo };
  // Chip de una combinación concreta: su principio activo exacto.
  return { modo: "todo", principio: chip.principio ?? chip.clave };
}

/** Clave del chip que debe verse marcado: el elegido o, por defecto, el primero ("Solo"). */
export function claveActiva(chips: Combinacion[], elegido: Combinacion | null): string | null {
  if (elegido && chips.some((c) => c.clave === elegido.clave)) return elegido.clave;
  return chips[0]?.clave ?? null;
}
