"use client";

import { FormCambiarContrasena } from "@/components/cambiar-contrasena";
import { BackBar } from "@/components/shell";

export default function ContrasenaFarmaciaPage() {
  return (
    <>
      <BackBar title="Cambiar contraseña" subtitle="Cuenta" backHref="/farmacia/cuenta" />
      <div className="px-5 pb-24 pt-1">
        <FormCambiarContrasena volverA="/farmacia/cuenta" />
      </div>
    </>
  );
}
