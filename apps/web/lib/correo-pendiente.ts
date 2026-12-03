// Correo de la cuenta que aún falta confirmar.
//
// Viaja del registro (o del login) a la pantalla "Revisa tu correo" por
// sessionStorage y no por la URL: un correo en la barra de direcciones queda
// en el historial y en los registros de cualquier intermediario.

const CLAVE = "ca:correo-pendiente";

export type CorreoPendiente = {
  email: string;
  /** true = se le acaba de enviar el enlace (viene del registro). */
  recienEnviado: boolean;
};

export function guardarCorreoPendiente(email: string, recienEnviado: boolean): void {
  try {
    const dato: CorreoPendiente = { email: email.trim(), recienEnviado };
    sessionStorage.setItem(CLAVE, JSON.stringify(dato));
  } catch {
    // Sin sessionStorage (modo privado estricto): la pantalla pide el correo.
  }
}

export function leerCorreoPendiente(): CorreoPendiente | null {
  try {
    const crudo = sessionStorage.getItem(CLAVE);
    if (!crudo) return null;
    const dato = JSON.parse(crudo) as Partial<CorreoPendiente>;
    if (typeof dato.email !== "string" || !dato.email) return null;
    return { email: dato.email, recienEnviado: dato.recienEnviado === true };
  } catch {
    return null;
  }
}

/** Segundos que Supabase exige entre dos correos al mismo destinatario. */
export const ESPERA_REENVIO = 60;
