"use client";

import { ArrowLeft, Mail, MailCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui";
import { mensajeDeAuth } from "@/lib/password";
import { createClient } from "@/lib/supabase/client";

// "¿Olvidaste tu contraseña?": pide el correo y Supabase envía el enlace.
//
// La respuesta es SIEMPRE la misma, exista o no la cuenta: decir "ese correo
// no está registrado" le permitiría a cualquiera averiguar quién es cliente.

export default function RecuperarPage() {
  const [email, setEmail] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setError(null);
    const supabase = createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
    setEnviando(false);
    if (error) {
      // Solo se muestran los errores que no revelan nada (p. ej. el límite de
      // envíos). Cualquier otro se trata como éxito.
      const msg = mensajeDeAuth(error, "");
      if (msg && /espera|demasiados/i.test(msg)) {
        setError(msg);
        return;
      }
    }
    setEnviado(true);
  }

  return (
    <AuthShell
      titulo="Recupera tu contraseña"
      subtitulo="Te enviamos un enlace al correo para que crees una nueva."
    >
      {enviado ? (
        <div className="card p-5">
          <div className="flex items-start gap-2.5">
            <MailCheck size={20} className="mt-0.5 flex-none text-primary" />
            <div>
              <p className="font-display text-[15.5px] font-bold leading-tight">Revisa tu correo</p>
              <p className="mt-1.5 text-[13.5px] text-muted">
                Si <b className="text-ink">{email.trim()}</b> tiene una cuenta en Cero Agotados, en
                unos minutos le llegará un enlace para crear una contraseña nueva. Revisa también la
                carpeta de correo no deseado.
              </p>
              <p className="mt-2 text-[12.5px] text-muted">El enlace vence en una hora.</p>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="card p-5">
          <label className="label" htmlFor="email">
            Correo de tu cuenta
          </label>
          <div className="relative mb-4">
            <Mail size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input pl-11"
              placeholder="tu@empresa.com"
              autoComplete="email"
              autoFocus
              required
            />
          </div>

          {error && <p className="mb-3 text-sm text-danger">{error}</p>}

          <Button type="submit" size="lg" block disabled={enviando}>
            {enviando ? "Enviando…" : "Enviar enlace"}
          </Button>
        </form>
      )}

      <Link
        href="/login"
        className="mt-5 flex items-center justify-center gap-1.5 text-[13px] font-semibold text-primary"
      >
        <ArrowLeft size={15} /> Volver a iniciar sesión
      </Link>
    </AuthShell>
  );
}
