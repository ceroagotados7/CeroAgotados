// Sede activa de la farmacia: para cuál de sus droguerías está comprando.
//
// Decisión del fundador (2026-12-02): la sede se elige ANTES de comprar, y cada
// sede tiene su propio carrito y genera su propio pedido.
//
// Este archivo es solo almacenamiento (sin React): lo usan el carrito y el hook
// de sedes, y así ninguno de los dos depende del otro.

import type { Sede } from "./types";

const CLAVE = "ca-sede-activa-v1";
export const EVENTO_SEDE = "ca-sede-changed";

/** Id de la sede activa guardada en este navegador, o null si aún no hay. */
export function sedeActivaId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(CLAVE);
  } catch {
    return null;
  }
}

export function guardarSedeActiva(id: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (id) window.localStorage.setItem(CLAVE, id);
    else window.localStorage.removeItem(CLAVE);
  } catch {
    // Sin localStorage el pedido igual sale: la API usa la sede principal.
  }
  window.dispatchEvent(new Event(EVENTO_SEDE));
}

/**
 * Qué sede debe quedar activa: la guardada, si sigue existiendo y activa; si
 * no, la principal. Las sedes apagadas no reciben pedidos.
 */
export function resolverSedeActiva(sedes: Sede[], guardada: string | null): Sede | null {
  const activas = sedes.filter((s) => s.activo);
  return (
    activas.find((s) => s.id === guardada) ??
    activas.find((s) => s.es_principal) ??
    activas[0] ??
    null
  );
}

/** ¿Hay que mostrar el selector? Solo cuando hay de dónde elegir. */
export function tieneVariasSedes(sedes: Sede[]): boolean {
  return sedes.filter((s) => s.activo).length > 1;
}
