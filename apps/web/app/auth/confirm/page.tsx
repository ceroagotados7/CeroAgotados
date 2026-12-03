"use client";

import { CheckCircle2, MailCheck, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { AuthShell } from "@/components/auth-shell";
import { Button, Spinner } from "@/components/ui";
import { clearMe, fetchMe } from "@/lib/me";
import { mensajeDeAuth } from "@/lib/password";
import { createClient } from "@/lib/supabase/client";

// Destino de los enlaces que llegan por correo: confirmar la cuenta nueva
// (type=email) o recuperar la contraseña (type=recovery).
//
// El enlace NO se consume solo al abrir la página: hay que tocar el botón. Los
// correos corporativos (Outlook, antispam) abren los enlaces por su cuenta para
// revisarlos, y si eso bastara para gastarlo, el usuario llegaría a un enlace
// "ya usado" sin haber hecho nada.

type Tipo = "email" | "recovery";

const TEXTOS: Record<Tipo, { titulo: string; subtitulo: string; boton: string }> = {
  email: {
    titulo: "Confirma tu correo",
    subtitulo: "Un último paso para activar tu cuenta.",
    boton: "Confirmar mi correo",
  },
  recovery: {
    titulo: "Recupera tu acceso",
    subtitulo: "Vas a crear una contraseña nueva.",
    boton: "Continuar",
  },
};

function Confirmar() {
  const router = useRouter();
  const params = useSearchParams();
  const tokenHash = params.get("token_hash");
  const tipo: Tipo = params.get("type") === "recovery" ? "recovery" : "email";

  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmar() {
    if (!tokenHash) return;
    setEnviando(true);
    setError(null);
    const supabase = createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: tipo });
    if (error) {
      setEnviando(false);
      setError(mensajeDeAuth(error, "No pudimos validar el enlace. Pide uno nuevo."));
      return;
    }
    // El enlace abrió una sesión para ESTA cuenta: lo que hubiera de otra, fuera.
    clearMe();
    if (tipo === "recovery") {
      router.replace("/restablecer");
      return;
    }
    setListo(true);
    try {
      const me = await fetchMe();
      router.replace(
        me.es_admin ? "/admin" : me.organizacion?.tipo === "farmacia" ? "/farmacia" : "/proveedor",
      );
    } catch {
      router.replace("/login");
    }
  }

  const t = TEXTOS[tipo];

  if (!tokenHash) {
    return (
      <AuthShell titulo="Enlace incompleto" subtitulo="A este enlace le falta una parte.">
        <div className="card p-5">
          <p className="flex items-start gap-2.5 text-[14px]">
            <TriangleAlert size={18} className="mt-0.5 flex-none text-amber-600" />
            Ábrelo directamente desde el correo que te enviamos, o pide uno nuevo.
          </p>
          <Link href="/login" className="mt-4 block text-center text-[13px] font-semibold text-primary">
            Ir a iniciar sesión
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell titulo={t.titulo} subtitulo={t.subtitulo}>
      <div className="card p-5">
        {listo ? (
          <div className="py-2 text-center">
            <CheckCircle2 size={34} className="mx-auto text-primary" />
            <p className="mt-2 font-display text-[16px] font-bold">Correo confirmado</p>
            <p className="mt-1 text-[13px] text-muted">Te estamos llevando a tu cuenta…</p>
          </div>
        ) : (
          <>
            <p className="flex items-start gap-2.5 text-[14px]">
              <MailCheck size={18} className="mt-0.5 flex-none text-primary" />
              {tipo === "email"
                ? "Toca el botón para confirmar que este correo es tuyo y entrar a Cero Agotados."
                : "Toca el botón para continuar y elegir tu contraseña nueva."}
            </p>

            {error && (
              <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-danger">
                {error}{" "}
                <Link
                  href={tipo === "recovery" ? "/recuperar" : "/login"}
                  className="font-semibold underline"
                >
                  {tipo === "recovery" ? "Pedir otro enlace" : "Ir a iniciar sesión"}
                </Link>
              </div>
            )}

            <Button size="lg" block className="mt-4" disabled={enviando} onClick={confirmar}>
              {enviando ? "Validando…" : t.boton}
            </Button>
          </>
        )}
      </div>
    </AuthShell>
  );
}

export default function ConfirmarPage() {
  // useSearchParams exige un límite de Suspense para que el resto se prerenderice.
  return (
    <Suspense fallback={<Spinner />}>
      <Confirmar />
    </Suspense>
  );
}
