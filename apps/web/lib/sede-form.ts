// Reglas del formulario de sede. Mismos límites que la API y la tabla
// (validación en tres capas).

export const SEDE_NOMBRE_MIN = 2;
export const SEDE_NOMBRE_MAX = 200;
export const SEDE_DIRECCION_MIN = 5;
export const SEDE_DIRECCION_MAX = 300;

/** Mensaje de error del formulario, o `null` si está bien. */
export function errorDeSede(nombre: string, direccion: string): string | null {
  const n = nombre.trim().replace(/\s+/g, " ");
  const d = direccion.trim().replace(/\s+/g, " ");
  if (n.length < SEDE_NOMBRE_MIN) {
    return "Escribe el nombre comercial de la droguería.";
  }
  if (n.length > SEDE_NOMBRE_MAX) {
    return `El nombre no puede pasar de ${SEDE_NOMBRE_MAX} caracteres.`;
  }
  if (d.length < SEDE_DIRECCION_MIN) {
    return "Escribe la dirección de entrega: ahí te llevan los pedidos de esta sede.";
  }
  if (d.length > SEDE_DIRECCION_MAX) {
    return `La dirección no puede pasar de ${SEDE_DIRECCION_MAX} caracteres.`;
  }
  return null;
}

/** Mensajes para los códigos de error de la API de sedes. */
export const ERRORES_SEDE: Record<string, string> = {
  sede_duplicada: "Ya tienes una sede con ese nombre. Usa uno distinto para no confundirlas.",
  sede_principal_no_se_desactiva: "La sede principal no se puede desactivar.",
  demasiadas_sedes: "Llegaste al máximo de sedes. Escríbenos si necesitas más.",
  sede_no_encontrada: "Esa sede ya no existe. Recarga la página.",
};
