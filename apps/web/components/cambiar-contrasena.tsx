"use client";

import { CheckCircle2, ChevronRight, KeyRound } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { CampoPassword } from "@/components/auth-shell";
import { Button, Card } from "@/components/ui";
import { errorDeNueva, esLimiteDeIntentos, mensajeDeAuth, MIN_PASSWORD } from "@/lib/password";
import { createClient } from "@/lib/supabase/client";

/**
 * Cambio de contraseña con la sesión abierta (pantalla Cuenta de los 3 perfiles).
 *
 * Decisiones del fundador (2026-12-02):
 *   - Pide la contraseña ACTUAL: quien tenga a mano un celular desbloqueado
 *     no puede cambiarla.
 *   - Al cambiarla se cierran las DEMÁS sesiones: si la clave se cambió porque
 *     alguien más la conocía, ese alguien queda por fuera.
 */
export function FormCambiarContrasena({ volverA }: { volverA: string }) {
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [listo, setListo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const invalida = errorDeNueva(nueva, confirmar, actual);
    if (invalida) {
      setError(invalida);
      return;
    }
    setGuardando(true);
    setError(null);
    const supabase = createClient();

    const { data } = await supabase.auth.getSession();
    const email = data.session?.user.email;
    if (!email) {
      setGuardando(false);
      setError("Tu sesión venció. Vuelve a iniciar sesión.");
      return;
    }

    // 1) La contraseña actual se comprueba iniciando sesión con ella. Si es
    //    incorrecta, la sesión abierta no se toca.
    const { error: errActual } = await supabase.auth.signInWithPassword({ email, password: actual });
    if (errActual) {
      setGuardando(false);
      setError(
        esLimiteDeIntentos(errActual)
          ? mensajeDeAuth(errActual, "Demasiados intentos. Espera un momento.")
          : "La contraseña actual no es correcta.",
      );
      return;
    }

    // 2) Se guarda la nueva.
    const { error: errNueva } = await supabase.auth.updateUser({ password: nueva });
    if (errNueva) {
      setGuardando(false);
      setError(mensajeDeAuth(errNueva, "No se pudo cambiar la contraseña. Inténtalo de nuevo."));
      return;
    }

    // 3) Fuera las sesiones de los demás dispositivos. Esta sigue abierta.
    await supabase.auth.signOut({ scope: "others" });

    setGuardando(false);
    setListo(true);
  }

  if (listo) {
    return (
      <Card className="p-5 text-center">
        <CheckCircle2 size={34} className="mx-auto text-primary" />
        <p className="mt-2 font-display text-[16px] font-bold">Contraseña actualizada</p>
        <p className="mt-1 text-[13px] text-muted">
          Cerramos tu sesión en los demás dispositivos. En este sigues dentro.
        </p>
        <Link href={volverA}>
          <Button size="md" block className="mt-4">
            Volver a Cuenta
          </Button>
        </Link>
      </Card>
    );
  }

  return (
    <form onSubmit={onSubmit}>
      <Card className="p-5">
        <CampoPassword
          id="actual"
          label="Contraseña actual"
          value={actual}
          onChange={setActual}
          autoComplete="current-password"
          autoFocus
        />
        <CampoPassword
          id="nueva"
          label="Contraseña nueva"
          value={nueva}
          onChange={setNueva}
          autoComplete="new-password"
        />
        <CampoPassword
          id="confirmar"
          label="Repite la contraseña nueva"
          value={confirmar}
          onChange={setConfirmar}
          autoComplete="new-password"
        />
        <p className="-mt-1 mb-3 text-[12px] text-muted">
          Mínimo {MIN_PASSWORD} caracteres. Al cambiarla se cierra tu sesión en los demás dispositivos.
        </p>

        {error && <p className="mb-3 text-sm text-danger">{error}</p>}

        <Button type="submit" size="lg" block disabled={guardando}>
          {guardando ? "Guardando…" : "Cambiar contraseña"}
        </Button>
      </Card>

      <p className="mt-4 text-center text-[13px] text-muted">
        ¿No recuerdas la actual?{" "}
        <Link href="/recuperar" className="font-semibold text-primary">
          Recupérala por correo
        </Link>
      </p>
    </form>
  );
}

/** Fila "Contraseña" de la pantalla Cuenta: lleva al formulario de cambio. */
export function FilaCambiarContrasena({ href }: { href: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 p-3.5">
      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-canvas text-muted">
        <KeyRound size={17} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold leading-tight">Contraseña</p>
        <p className="mt-0.5 text-[11.5px] text-muted">Cambiar la contraseña de tu cuenta</p>
      </div>
      <ChevronRight size={16} className="flex-none text-muted" />
    </Link>
  );
}
