"use client";

import { FormCambiarContrasena } from "@/components/cambiar-contrasena";
import { BackBar } from "@/components/shell";

export default function ContrasenaAdminPage() {
  return (
    <>
      <BackBar title="Cambiar contraseña" subtitle="Cuenta" backHref="/admin/cuenta" />
      <div className="px-5 pb-24 pt-1">
        <FormCambiarContrasena volverA="/admin/cuenta" />
      </div>
    </>
  );
}
