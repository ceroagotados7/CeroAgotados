/** Reglas de contraseña y mensajes de autenticación, en un solo lugar. */

/** Igual que en el registro y que el mínimo configurado en Supabase Auth. */
export const MIN_PASSWORD = 8;
/** bcrypt ignora lo que pase de 72 bytes: aceptarlo sería prometer algo falso. */
export const MAX_PASSWORD = 72;

/**
 * Valida una contraseña nueva antes de enviarla. Devuelve el mensaje de error
 * o `null` si está bien. `actual` solo se pasa al cambiarla desde Cuenta.
 */
export function errorDeNueva(nueva: string, confirmar: string, actual?: string): string | null {
  if (nueva.length < MIN_PASSWORD) {
    return `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`;
  }
  if (nueva.length > MAX_PASSWORD) {
    return `La contraseña no puede pasar de ${MAX_PASSWORD} caracteres.`;
  }
  if (nueva !== confirmar) {
    return "Las contraseñas no coinciden.";
  }
  if (actual !== undefined && nueva === actual) {
    return "La contraseña nueva debe ser distinta de la actual.";
  }
  return null;
}

/** Código de error de Supabase Auth, venga como `code` o solo como mensaje. */
function codigoDe(error: unknown): string {
  const e = error as { code?: string; message?: string } | null;
  if (e?.code) return e.code;
  const msg = (e?.message ?? "").toLowerCase();
  if (msg.includes("email not confirmed")) return "email_not_confirmed";
  if (msg.includes("invalid login credentials")) return "invalid_credentials";
  if (msg.includes("should be different")) return "same_password";
  if (msg.includes("rate limit") || msg.includes("security purposes")) return "over_email_send_rate_limit";
  if (msg.includes("expired") || msg.includes("invalid")) return "otp_expired";
  return "";
}

/** ¿El inicio de sesión falló porque falta confirmar el correo? */
export function faltaConfirmarCorreo(error: unknown): boolean {
  return codigoDe(error) === "email_not_confirmed";
}

/** ¿Supabase frenó la operación por demasiados intentos seguidos? */
export function esLimiteDeIntentos(error: unknown): boolean {
  return ["over_request_rate_limit", "over_email_send_rate_limit"].includes(codigoDe(error));
}

const MENSAJES: Record<string, string> = {
  invalid_credentials: "Credenciales inválidas. Verifica el correo y la contraseña.",
  email_not_confirmed: "Aún no has confirmado tu correo. Abre el enlace que te enviamos.",
  same_password: "La contraseña nueva debe ser distinta de la actual.",
  weak_password: "Esa contraseña es muy débil. Usa una más larga o menos común.",
  over_email_send_rate_limit: "Acabamos de enviarte un correo. Espera un minuto antes de pedir otro.",
  over_request_rate_limit: "Demasiados intentos. Espera un momento y vuelve a probar.",
  otp_expired: "El enlace venció o ya fue usado. Pide uno nuevo.",
  session_not_found: "Tu sesión venció. Vuelve a iniciar sesión.",
};

/** Mensaje en español para un error de Supabase Auth. */
export function mensajeDeAuth(error: unknown, porDefecto: string): string {
  return MENSAJES[codigoDe(error)] ?? porDefecto;
}
