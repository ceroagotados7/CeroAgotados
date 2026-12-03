"use client";

import { CheckCircle2, PackageSearch, Search, XCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { BackBar } from "@/components/shell";
import { Badge, Button, Card, Chip, EmptyState, Spinner } from "@/components/ui";
import { api, ApiCallError } from "@/lib/api";
import { hace } from "@/lib/format";
import { ESTADO_SOLICITUD, estaAbierta, NOTA_MAX } from "@/lib/solicitudes";
import type { EstadoSolicitud, SolicitudesProductoAdminResult, SolicitudProductoAdmin } from "@/lib/types";

// Bandeja del equipo: productos que las farmacias pidieron y nadie oferta.
// El equipo los busca con los distribuidores y le responde a la farmacia.
// Solo el admin ve esto: ningún proveedor tiene acceso (decisión del fundador).

type Filtro = EstadoSolicitud | "todas";

const FILTROS: { clave: Filtro; label: string }[] = [
  { clave: "pendiente", label: "Pendientes" },
  { clave: "en_busqueda", label: "En búsqueda" },
  { clave: "conseguido", label: "Conseguidos" },
  { clave: "no_disponible", label: "No disponibles" },
];

const ERRORES: Record<string, string> = {
  solicitud_ya_resuelta: "Esta solicitud ya fue resuelta. Recarga para ver su estado.",
  solicitud_sin_cambio: "La solicitud ya está en ese estado.",
};

export default function SolicitudesProductoAdminPage() {
  const [data, setData] = useState<SolicitudesProductoAdminResult | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("pendiente");
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setData(await api.get<SolicitudesProductoAdminResult>("/admin/solicitudes-producto"));
  }

  useEffect(() => {
    let active = true;
    api
      .get<SolicitudesProductoAdminResult>("/admin/solicitudes-producto")
      .then((d) => active && setData(d))
      .catch(() => active && setError("No se pudo cargar la bandeja."));
    return () => {
      active = false;
    };
  }, []);

  if (error) return <p className="px-5 pt-4 text-danger">{error}</p>;
  if (!data) return <Spinner />;

  const visibles = data.solicitudes.filter((s) => filtro === "todas" || s.estado === filtro);

  return (
    <>
      <BackBar title="Productos solicitados" subtitle="Lo que las farmacias no encontraron" backHref="/admin" />

      <div className="px-5">
        <div className="no-scrollbar mb-1 flex gap-2 overflow-x-auto pb-1">
          {FILTROS.map((f) => (
            <Chip key={f.clave} active={filtro === f.clave} onClick={() => setFiltro(f.clave)} className="flex-none">
              {f.label} · {data.conteos[f.clave as EstadoSolicitud] ?? 0}
            </Chip>
          ))}
          <Chip active={filtro === "todas"} onClick={() => setFiltro("todas")} className="flex-none">
            Todas
          </Chip>
        </div>
      </div>

      <div className="px-5 pb-28 pt-2">
        {visibles.length === 0 ? (
          <EmptyState
            icon={<PackageSearch size={32} />}
            title={filtro === "pendiente" ? "Nada pendiente" : "Sin solicitudes aquí"}
            hint="Cuando una farmacia pida un producto que nadie oferta, aparecerá acá."
          />
        ) : (
          <div className="space-y-2.5">
            {visibles.map((s) => (
              <SolicitudCard key={s.id} solicitud={s} onReload={load} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function SolicitudCard({
  solicitud: s,
  onReload,
}: {
  solicitud: SolicitudProductoAdmin;
  onReload: () => Promise<void>;
}) {
  // Resolver pide confirmar: le llega un correo a la farmacia y no se puede deshacer.
  const [resolviendo, setResolviendo] = useState<"conseguido" | "no_disponible" | null>(null);
  const [respuesta, setRespuesta] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const e = ESTADO_SOLICITUD[s.estado];

  async function mover(estado: "en_busqueda" | "conseguido" | "no_disponible") {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/admin/solicitudes-producto/${s.id}/estado`, {
        estado,
        respuesta: respuesta.trim() || null,
      });
      setResolviendo(null);
      await onReload();
    } catch (err) {
      const code = err instanceof ApiCallError ? err.code : "";
      setError(ERRORES[code] ?? "No se pudo actualizar la solicitud.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-3.5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="break-words text-[14.5px] font-semibold leading-tight">{s.producto}</p>
          <p className="mt-0.5 text-[12px] text-muted">
            {s.cantidad.toLocaleString("es-CO")} caja{s.cantidad !== 1 && "s"}
          </p>
          <p className="mt-0.5 text-[11.5px] text-muted">
            <b>{s.farmacia}</b>
            {s.ciudad ? ` · ${s.ciudad}` : ""} · {hace(s.created_at)}
          </p>
        </div>
        <Badge tone={e.tono} className="flex-none">
          {e.etiqueta}
        </Badge>
      </div>

      {s.nota && <p className="mt-2 break-words text-[12.5px] text-muted">“{s.nota}”</p>}
      {s.respuesta && (
        <p className="mt-2 border-t border-line pt-2 text-[12.5px]">
          <b>Respuesta enviada:</b> {s.respuesta}
        </p>
      )}

      {estaAbierta(s.estado) && !resolviendo && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
          {s.estado === "pendiente" && (
            <Button variant="outline" size="sm" className="flex-1" disabled={busy} onClick={() => mover("en_busqueda")}>
              <Search size={15} /> En búsqueda
            </Button>
          )}
          <Button size="sm" className="flex-1" disabled={busy} onClick={() => setResolviendo("conseguido")}>
            <CheckCircle2 size={15} /> Conseguido
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="flex-1 text-danger"
            disabled={busy}
            onClick={() => setResolviendo("no_disponible")}
          >
            <XCircle size={15} /> No disponible
          </Button>
        </div>
      )}

      {resolviendo && (
        <div className="mt-3 border-t border-line pt-3">
          <label className="label" htmlFor={`resp-${s.id}`}>
            Mensaje para la farmacia <span className="font-normal text-muted">(opcional)</span>
          </label>
          <textarea
            id={`resp-${s.id}`}
            className="input min-h-[64px] py-2.5"
            placeholder={
              resolviendo === "conseguido"
                ? "Ej: Ya está disponible, búscalo por su nombre."
                : "Ej: Está agotado en el país hasta enero."
            }
            maxLength={NOTA_MAX}
            value={respuesta}
            onChange={(ev) => setRespuesta(ev.target.value)}
          />
          <p className="mt-1.5 text-[11.5px] text-muted">
            Se le avisa a la farmacia por correo. Después de esto la solicitud no se puede cambiar.
          </p>
          <div className="mt-2 flex gap-2">
            <Button variant="outline" size="sm" className="flex-1" disabled={busy} onClick={() => setResolviendo(null)}>
              Cancelar
            </Button>
            <Button size="sm" className="flex-1" disabled={busy} onClick={() => mover(resolviendo)}>
              {busy
                ? "Guardando…"
                : resolviendo === "conseguido"
                  ? "Marcar conseguido"
                  : "Marcar no disponible"}
            </Button>
          </div>
        </div>
      )}

      {error && <p className="mt-2 text-[12.5px] text-danger">{error}</p>}
    </Card>
  );
}
