"use client";

import { CheckCircle2, PackageSearch, Send } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { BackBar } from "@/components/shell";
import { Badge, Button, Card, EmptyState, Spinner } from "@/components/ui";
import { api, ApiCallError } from "@/lib/api";
import { hace } from "@/lib/format";
import { useMe } from "@/lib/me";
import { CANTIDAD_MAX, errorDeSolicitud, ESTADO_SOLICITUD, NOTA_MAX, PRODUCTO_MAX } from "@/lib/solicitudes";
import type { SolicitudProducto } from "@/lib/types";

// La farmacia pide un producto que no encontró: nadie lo oferta todavía en la
// plataforma. El equipo de Cero Agotados lo busca con los distribuidores y le
// responde aquí y por correo.
//
// Texto libre a propósito (decisión del fundador): el catálogo maestro es
// herramienta del distribuidor; la farmacia escribe lo que necesita con sus
// palabras.

const ERRORES: Record<string, string> = {
  farmacia_no_aprobada: "Podrás solicitar productos cuando aprobemos tu cuenta.",
  demasiadas_solicitudes_abiertas:
    "Tienes muchas solicitudes abiertas. Espera a que respondamos algunas antes de enviar más.",
};

function Solicitudes() {
  const me = useMe();
  const sugerido = useSearchParams().get("producto") ?? "";

  const [producto, setProducto] = useState(sugerido);
  const [cantidad, setCantidad] = useState("");
  const [nota, setNota] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviada, setEnviada] = useState<string | null>(null);
  const [lista, setLista] = useState<SolicitudProducto[] | null>(null);

  useEffect(() => {
    let active = true;
    api
      .get<SolicitudProducto[]>("/farmacia/solicitudes")
      .then((d) => active && setLista(d))
      .catch(() => active && setLista([]));
    return () => {
      active = false;
    };
  }, []);

  const aprobada = me?.organizacion?.estado_verificacion === "aprobado";

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const invalida = errorDeSolicitud(producto, cantidad, nota);
    if (invalida) {
      setError(invalida);
      return;
    }
    setEnviando(true);
    setError(null);
    setEnviada(null);
    try {
      const nueva = await api.post<SolicitudProducto>("/farmacia/solicitudes", {
        producto: producto.trim(),
        cantidad: Number(cantidad),
        nota: nota.trim() || null,
      });
      setLista((prev) => [nueva, ...(prev ?? [])]);
      setEnviada(nueva.producto);
      setProducto("");
      setCantidad("");
      setNota("");
    } catch (err) {
      const code = err instanceof ApiCallError ? err.code : "";
      setError(ERRORES[code] ?? "No se pudo enviar la solicitud. Inténtalo de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <BackBar title="Solicitar un producto" subtitle="¿No lo encontraste?" backHref="/farmacia" />

      <div className="px-5 pb-28 pt-1">
        <form onSubmit={onSubmit}>
          <Card className="p-4">
            <p className="mb-3 text-[13px] text-muted">
              Cuéntanos qué necesitas y lo buscamos con nuestros distribuidores. Te avisamos aquí y
              por correo.
            </p>

            <label className="label" htmlFor="producto">
              Producto
            </label>
            <input
              id="producto"
              className="input mb-3"
              placeholder="Ej: Losartán 50 mg tabletas x 30"
              value={producto}
              maxLength={PRODUCTO_MAX}
              onChange={(e) => setProducto(e.target.value)}
              disabled={me !== null && !aprobada}
              required
            />

            <label className="label" htmlFor="cantidad">
              Cantidad (cajas)
            </label>
            <input
              id="cantidad"
              className="input mb-3"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="Ej: 10"
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value.replace(/\D/g, "").slice(0, String(CANTIDAD_MAX).length))}
              disabled={me !== null && !aprobada}
              required
            />

            <label className="label" htmlFor="nota">
              Nota <span className="font-normal text-muted">(opcional)</span>
            </label>
            <textarea
              id="nota"
              className="input mb-1 min-h-[72px] py-2.5"
              placeholder="Laboratorio que prefieres, para cuándo lo necesitas…"
              value={nota}
              maxLength={NOTA_MAX}
              onChange={(e) => setNota(e.target.value)}
              disabled={me !== null && !aprobada}
            />

            {me !== null && !aprobada && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] text-amber-800">
                {ERRORES.farmacia_no_aprobada}
              </p>
            )}
            {error && <p className="mt-2 text-sm text-danger">{error}</p>}
            {enviada && (
              <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-primary-50 px-3 py-2 text-[12.5px] text-primary-800">
                <CheckCircle2 size={15} className="mt-0.5 flex-none" />
                <span>
                  Recibimos tu solicitud de <b>{enviada}</b>. Te avisamos apenas tengamos respuesta.
                </span>
              </p>
            )}

            <Button type="submit" size="lg" block className="mt-3" disabled={enviando || (me !== null && !aprobada)}>
              <Send size={17} /> {enviando ? "Enviando…" : "Enviar solicitud"}
            </Button>
          </Card>
        </form>

        <p className="mb-2 mt-6 px-1 text-[12px] font-semibold text-muted">MIS SOLICITUDES</p>
        {!lista ? (
          <Spinner />
        ) : lista.length === 0 ? (
          <EmptyState
            icon={<PackageSearch size={32} />}
            title="Aún no has solicitado productos"
            hint="Lo que pidas aparecerá aquí, con la respuesta del equipo."
          />
        ) : (
          <div className="space-y-2.5">
            {lista.map((s) => {
              const e = ESTADO_SOLICITUD[s.estado];
              return (
                <Card key={s.id} className="p-3.5">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-[14.5px] font-semibold leading-tight">{s.producto}</p>
                      <p className="mt-0.5 text-[12px] text-muted">
                        {s.cantidad.toLocaleString("es-CO")} caja{s.cantidad !== 1 && "s"} · {hace(s.created_at)}
                      </p>
                    </div>
                    <Badge tone={e.tono} className="flex-none">
                      {e.etiqueta}
                    </Badge>
                  </div>
                  {s.nota && <p className="mt-2 break-words text-[12.5px] text-muted">“{s.nota}”</p>}
                  <p className="mt-2 border-t border-line pt-2 text-[12.5px]">
                    {s.respuesta ? (
                      <>
                        <b>Cero Agotados:</b> {s.respuesta}
                      </>
                    ) : (
                      <span className="text-muted">{e.ayuda}</span>
                    )}
                  </p>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

export default function SolicitudesFarmaciaPage() {
  // useSearchParams exige un límite de Suspense para que el resto se prerenderice.
  return (
    <Suspense fallback={<Spinner />}>
      <Solicitudes />
    </Suspense>
  );
}
