"use client";

import { ArrowLeft, Mail, MailCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui";
import { ESPERA_REENVIO, leerCorreoPendiente } from "@/lib/correo-pendiente";
import { mensajeDeAuth } from "@/lib/password";
import { createClient } from "@/lib/supabase/client";

// La cuenta existe, pero no entra hasta abrir el enlace del correo. Se llega
// aquí de dos maneras:
//   - recién registrado: el enlace se acaba de enviar;
//   - intentando iniciar sesión sin haber confirmado: quizá el correo se
//     perdió hace días, así que se puede pedir otro de inmediato.

type Estado = "cargando" | "recien-enviado" | "sin-confirmar" | "desconocido";

export default function RevisaTuCorreoPage() {
  const [email, setEmail] = useState("");
  const [estado, setEstado] = useState<Estado>("cargando");
  const [espera, setEspera] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // sessionStorage solo existe en el navegador: se lee una vez, tras montar.
    const pendiente = leerCorreoPendiente();
    /* eslint-disable react-hooks/set-state-in-effect -- lectura única de sessionStorage al montar */
    if (!pendiente) {
      setEstado("desconocido");
      return;
    }
    setEmail(pendiente.email);
    setEstado(pendiente.recienEnviado ? "recien-enviado" : "sin-confirmar");
    // Supabase no deja pedir dos correos seguidos al mismo destinatario.
    if (pendiente.recienEnviado) setEspera(ESPERA_REENVIO);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  async function reenviar(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || espera > 0) return;
    setEnviando(true);
    setAviso(null);
    setError(null);
    const { error } = await createClient().auth.resend({ type: "signup", email: email.trim() });
    setEnviando(false);
    setEspera(ESPERA_REENVIO);
    if (error) {
      setError(mensajeDeAuth(error, "No se pudo enviar el correo. Inténtalo en un momento."));
      return;
    }
    setAviso("Te enviamos el correo. Puede tardar un par de minutos en llegar.");
  }

  const reciente = estado === "recien-enviado";

  return (
    <AuthShell
      titulo={reciente ? "Revisa tu correo" : "Confirma tu correo"}
      subtitulo={
        reciente
          ? "Te enviamos un enlace para activar tu cuenta."
          : "Tu cuenta existe, pero falta confirmar el correo para entrar."
      }
    >
      <div className="card p-5">
        <div className="flex items-start gap-2.5">
          <MailCheck size={20} className="mt-0.5 flex-none text-primary" />
          <div className="min-w-0">
            {estado === "desconocido" || estado === "cargando" ? (
              <p className="text-[14px]">
                Abre el correo que te enviamos al registrarte y toca <b>Confirmar mi correo</b>. Si
                no lo encuentras, pide otro aquí abajo.
              </p>
            ) : reciente ? (
              <p className="text-[14px]">
                Abre el correo que enviamos a <b className="break-all">{email}</b> y toca{" "}
                <b>Confirmar mi correo</b>. Después de eso ya puedes entrar.
              </p>
            ) : (
              <p className="text-[14px]">
                Al registrarte enviamos un enlace a <b className="break-all">{email}</b>. Ábrelo y
                toca <b>Confirmar mi correo</b>. Si no lo encuentras, pide otro aquí abajo.
              </p>
            )}
            <p className="mt-2 text-[12.5px] text-muted">
              ¿No lo ves? Revisa la carpeta de correo no deseado. El enlace vence en una hora.
            </p>
          </div>
        </div>

        <form onSubmit={reenviar} className="mt-4 border-t border-line pt-4">
          {estado === "desconocido" && (
            <>
              <label className="label" htmlFor="email">
                Correo con el que te registraste
              </label>
              <div className="relative mb-3">
                <Mail size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input pl-11"
                  placeholder="tu@empresa.com"
                  autoComplete="email"
                  required
                />
              </div>
            </>
          )}

          {aviso && <p className="mb-3 text-[13px] text-primary-800">{aviso}</p>}
          {error && <p className="mb-3 text-[13px] text-danger">{error}</p>}

          <Button
            type="submit"
            variant="outline"
            size="md"
            block
            disabled={enviando || espera > 0 || estado === "cargando"}
          >
            {enviando
              ? "Enviando…"
              : espera > 0
                ? `Reenviar correo (${espera} s)`
                : reciente
                  ? "Reenviar correo"
                  : "Enviarme el correo otra vez"}
          </Button>
        </form>
      </div>

      <Link
        href="/login"
        className="mt-5 flex items-center justify-center gap-1.5 text-[13px] font-semibold text-primary"
      >
        <ArrowLeft size={15} /> Ya confirmé · Iniciar sesión
      </Link>
    </AuthShell>
  );
}
