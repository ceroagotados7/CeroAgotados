"use client";

import { CheckCircle2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { AuthShell, CampoPassword } from "@/components/auth-shell";
import { Button, Spinner } from "@/components/ui";
import { clearMe, fetchMe } from "@/lib/me";
import { errorDeNueva, mensajeDeAuth, MIN_PASSWORD } from "@/lib/password";
import { createClient } from "@/lib/supabase/client";

// Segunda mitad de "¿Olvidaste tu contraseña?": aquí llega quien ya validó el
// enlace del correo en /auth/confirm (eso le abrió una sesión de recuperación)
// y elige su contraseña nueva. No pide la actual: justamente no la recuerda.

export default function RestablecerPage() {
  const router = useRouter();
  const [haySesion, setHaySesion] = useState<boolean | null>(null);
  const [nueva, setNueva] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [listo, setListo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    createClient()
      .auth.getSession()
      .then(({ data }) => setHaySesion(Boolean(data.session)));
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const invalida = errorDeNueva(nueva, confirmar);
    if (invalida) {
      setError(invalida);
      return;
    }
    setGuardando(true);
    setError(null);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password: nueva });
    if (error) {
      setGuardando(false);
      setError(mensajeDeAuth(error, "No se pudo guardar la contraseña. Inténtalo de nuevo."));
      return;
    }
    // Quien olvidó la clave pudo haberla perdido: se cierran las demás sesiones.
    await supabase.auth.signOut({ scope: "others" });
    clearMe();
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

  if (haySesion === null) return <Spinner />;

  if (!haySesion) {
    return (
      <AuthShell titulo="Enlace vencido" subtitulo="Este enlace ya no sirve para cambiar la contraseña.">
        <div className="card p-5">
          <p className="flex items-start gap-2.5 text-[14px]">
            <TriangleAlert size={18} className="mt-0.5 flex-none text-amber-600" />
            Los enlaces de recuperación se usan una sola vez y vencen en una hora.
          </p>
          <Link href="/recuperar">
            <Button size="lg" block className="mt-4">
              Pedir un enlace nuevo
            </Button>
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell titulo="Crea tu contraseña nueva" subtitulo="Con ella vas a entrar de ahora en adelante.">
      {listo ? (
        <div className="card p-5 text-center">
          <CheckCircle2 size={34} className="mx-auto text-primary" />
          <p className="mt-2 font-display text-[16px] font-bold">Contraseña actualizada</p>
          <p className="mt-1 text-[13px] text-muted">Te estamos llevando a tu cuenta…</p>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="card p-5">
          <CampoPassword
            id="nueva"
            label="Contraseña nueva"
            value={nueva}
            onChange={setNueva}
            autoComplete="new-password"
            autoFocus
          />
          <CampoPassword
            id="confirmar"
            label="Repite la contraseña nueva"
            value={confirmar}
            onChange={setConfirmar}
            autoComplete="new-password"
          />
          <p className="-mt-1 mb-3 text-[12px] text-muted">Mínimo {MIN_PASSWORD} caracteres.</p>

          {error && <p className="mb-3 text-sm text-danger">{error}</p>}

          <Button type="submit" size="lg" block disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar contraseña"}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
