"use client";

import { BadgeCheck, Building2, ChevronRight, FileText, LogOut, Mail, MapPin, Store, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { FilaCambiarContrasena } from "@/components/cambiar-contrasena";
import { AppBar } from "@/components/shell";
import { Avatar, Badge, Button, Card, Spinner } from "@/components/ui";
import { olvidarCarritos } from "@/lib/cart";
import { iniciales } from "@/lib/format";
import { clearMe, useMe } from "@/lib/me";
import { guardarSedeActiva } from "@/lib/sede-activa";
import { useSedes } from "@/lib/sedes";
import { createClient } from "@/lib/supabase/client";

export default function CuentaFarmaciaPage() {
  const router = useRouter();
  const supabase = createClient();
  const me = useMe();
  const { sedes } = useSedes();
  const [email, setEmail] = useState<string>("");
  const [saliendo, setSaliendo] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? ""));
  }, [supabase]);

  async function cerrarSesion() {
    setSaliendo(true);
    // Los carritos (uno por sede) y la sede elegida son de esta farmacia: no
    // debe heredarlos otra sesión en el mismo navegador.
    olvidarCarritos();
    guardarSedeActiva(null);
    clearMe();
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const activas = (sedes ?? []).filter((s) => s.activo);
  const principal = activas.find((s) => s.es_principal);
  const sinDireccion = activas.some((s) => !s.direccion);

  return (
    <>
      <AppBar>
        <p className="font-display text-[20px] font-extrabold">Cuenta</p>
      </AppBar>

      <div className="px-5 pb-24 pt-1">
        {!me ? (
          <Spinner />
        ) : (
          <>
            <Card className="mb-4 flex items-center gap-4 p-5">
              <Avatar className="h-16 w-16 bg-teal-600 text-[22px]">{iniciales(me.organizacion?.razon_social ?? "F")}</Avatar>
              <div className="min-w-0">
                <p className="truncate font-display text-[17px] font-bold leading-tight">{me.organizacion?.razon_social}</p>
                <div className="mt-1.5 flex items-center gap-2">
                  <Badge tone="teal">Farmacia</Badge>
                  {me.organizacion?.verificado && (
                    <Badge tone="green">
                      <BadgeCheck size={12} /> Verificada
                    </Badge>
                  )}
                </div>
              </div>
            </Card>

            <p className="mb-2 px-1 text-[12px] font-semibold text-muted">ORGANIZACIÓN</p>
            <Card className="mb-4 divide-y divide-line">
              <InfoRow icon={<Building2 size={17} />} label="NIT" value={me.organizacion?.nit ?? "—"} />
              <InfoRow icon={<MapPin size={17} />} label="Ciudad" value={me.organizacion?.ciudad ?? "—"} />
              {/* Sedes: las droguerías del mismo dueño y a dónde se entrega
                  cada pedido. La dirección de entrega se edita aquí. */}
              <Link href="/farmacia/cuenta/sedes" className="flex items-center gap-3 p-3.5">
                <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-canvas text-muted">
                  <Store size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold leading-tight">
                    {activas.length > 1 ? `Sedes · ${activas.length}` : "Sedes y dirección de entrega"}
                  </p>
                  <p
                    className={`mt-0.5 truncate text-[11.5px] ${sinDireccion ? "font-semibold text-amber-700" : "text-muted"}`}
                  >
                    {!sedes
                      ? "Cargando…"
                      : sinDireccion
                        ? "Falta una dirección: ahí te entregan los pedidos"
                        : activas.length > 1
                          ? activas.map((s) => s.nombre).join(" · ")
                          : (principal?.direccion ?? "Agrega tus droguerías")}
                  </p>
                </div>
                <ChevronRight size={16} className="flex-none text-muted" />
              </Link>
              <Link href="/farmacia/cuenta/documentos" className="flex items-center gap-3 p-3.5">
                <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-canvas text-muted">
                  <FileText size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold leading-tight">Documentación legal</p>
                  <p className="mt-0.5 text-[11.5px] text-muted">Cámara de comercio, NIT/RUT y cédula</p>
                </div>
                <ChevronRight size={16} className="flex-none text-muted" />
              </Link>
            </Card>

            <p className="mb-2 px-1 text-[12px] font-semibold text-muted">USUARIO</p>
            <Card className="mb-6 divide-y divide-line">
              <InfoRow icon={<User size={17} />} label="Nombre" value={me.perfil.nombre || "—"} />
              <InfoRow icon={<Mail size={17} />} label="Correo" value={email || "—"} />
              <FilaCambiarContrasena href="/farmacia/cuenta/contrasena" />
            </Card>

            <Button variant="outline" size="md" block className="text-danger" disabled={saliendo} onClick={cerrarSesion}>
              <LogOut size={17} /> {saliendo ? "Cerrando…" : "Cerrar sesión"}
            </Button>

            <p className="mt-4 text-center text-[11.5px] text-muted">Cero Agotados · Marketplace farmacéutico B2B</p>
          </>
        )}
      </div>
    </>
  );
}

function InfoRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 p-3.5">
      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-canvas text-muted">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[11.5px] leading-none text-muted">{label}</p>
        <p className="mt-1 truncate text-[14px] font-semibold">{value}</p>
      </div>
    </div>
  );
}
