// Productos que la farmacia solicita y nadie oferta todavía.
// Mismos límites que la API y que la tabla (validación en tres capas).

import type { EstadoSolicitud } from "./types";

export const PRODUCTO_MIN = 3;
export const PRODUCTO_MAX = 200;
export const CANTIDAD_MAX = 100_000;
export const NOTA_MAX = 500;

/** Valida el formulario. Devuelve el mensaje de error o `null` si está bien. */
export function errorDeSolicitud(producto: string, cantidad: string, nota: string): string | null {
  const limpio = producto.trim().replace(/\s+/g, " ");
  if (limpio.length < PRODUCTO_MIN) {
    return "Escribe el producto que necesitas (nombre y, si puedes, concentración).";
  }
  if (limpio.length > PRODUCTO_MAX) {
    return `El producto no puede pasar de ${PRODUCTO_MAX} caracteres.`;
  }
  const n = Number(cantidad);
  if (!cantidad.trim() || !Number.isInteger(n) || n < 1) {
    return "Indica cuántas cajas necesitas.";
  }
  if (n > CANTIDAD_MAX) {
    return "Esa cantidad es demasiado grande. Revísala.";
  }
  if (nota.trim().length > NOTA_MAX) {
    return `La nota no puede pasar de ${NOTA_MAX} caracteres.`;
  }
  return null;
}

type Tono = "amber" | "teal" | "green" | "gray";

/** Cómo se le dice a cada estado, para la farmacia y para el equipo. */
export const ESTADO_SOLICITUD: Record<EstadoSolicitud, { etiqueta: string; tono: Tono; ayuda: string }> = {
  pendiente: {
    etiqueta: "Recibida",
    tono: "amber",
    ayuda: "La recibimos. Pronto empezamos a buscarla.",
  },
  en_busqueda: {
    etiqueta: "En búsqueda",
    tono: "teal",
    ayuda: "La estamos buscando con nuestros distribuidores.",
  },
  conseguido: {
    etiqueta: "Conseguido",
    tono: "green",
    ayuda: "Ya hay quien lo oferte. Búscalo para pedirlo.",
  },
  no_disponible: {
    etiqueta: "No disponible",
    tono: "gray",
    ayuda: "Por ahora no lo conseguimos.",
  },
};

/** Solicitudes que todavía esperan respuesta del equipo. */
export function estaAbierta(estado: EstadoSolicitud): boolean {
  return estado === "pendiente" || estado === "en_busqueda";
}
