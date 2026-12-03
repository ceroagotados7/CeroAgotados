"use client";

import { MapPin, Pencil, Plus, Store } from "lucide-react";
import { useState } from "react";

import { BackBar } from "@/components/shell";
import { Badge, Button, Card, Spinner } from "@/components/ui";
import { api, ApiCallError } from "@/lib/api";
import {
  ERRORES_SEDE,
  errorDeSede,
  SEDE_DIRECCION_MAX,
  SEDE_NOMBRE_MAX,
} from "@/lib/sede-form";
import { sedesCambiaron, useSedes } from "@/lib/sedes";
import type { Sede } from "@/lib/types";

// Sedes de la farmacia: las droguerías del mismo dueño.
//
// Decisiones del fundador (2026-12-02): una sola cuenta y un solo NIT; cada
// droguería es una sede con su nombre comercial y su dirección de entrega, y el
// dueño las crea sin esperar aprobación. Las sedes no se borran, se desactivan:
// los pedidos viejos siguen diciendo a qué sede se entregaron.

export default function SedesPage() {
  const { sedes } = useSedes();
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);

  return (
    <>
      <BackBar title="Sedes" subtitle="Tus droguerías" backHref="/farmacia/cuenta" />

      <div className="px-5 pb-28 pt-1">
        <p className="mb-3 px-1 text-[13px] text-muted">
          Cada sede es una droguería con su propia dirección de entrega. Al comprar eliges para
          cuál es el pedido.
        </p>

        {!sedes ? (
          <Spinner />
        ) : (
          <div className="space-y-2.5">
            {sedes.map((s) =>
              editando === s.id ? (
                <FormSede key={s.id} sede={s} onCerrar={() => setEditando(null)} />
              ) : (
                <TarjetaSede key={s.id} sede={s} onEditar={() => setEditando(s.id)} />
              ),
            )}

            {creando ? (
              <FormSede onCerrar={() => setCreando(false)} />
            ) : (
              <Button variant="outline" size="md" block onClick={() => setCreando(true)}>
                <Plus size={17} /> Agregar una sede
              </Button>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function TarjetaSede({ sede, onEditar }: { sede: Sede; onEditar: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function alternar() {
    setBusy(true);
    setError(null);
    try {
      await api.patch<Sede>(`/farmacia/sedes/${sede.id}`, { activo: !sede.activo });
      sedesCambiaron();
    } catch (e) {
      const code = e instanceof ApiCallError ? e.code : "";
      setError(ERRORES_SEDE[code] ?? "No se pudo actualizar la sede.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className={`p-3.5 ${sede.activo ? "" : "opacity-70"}`}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-primary-50 text-primary-700">
          <Store size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words text-[14.5px] font-semibold leading-tight">{sede.nombre}</p>
          <p
            className={`mt-1 flex items-start gap-1 text-[12.5px] ${sede.direccion ? "text-muted" : "font-semibold text-amber-700"}`}
          >
            <MapPin size={12} className="mt-0.5 flex-none" />
            <span className="min-w-0 break-words">
              {sede.direccion
                ? [sede.direccion, sede.ciudad].filter(Boolean).join(" · ")
                : "Sin dirección de entrega: agrégala"}
            </span>
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {sede.es_principal && <Badge tone="teal">Principal</Badge>}
            {!sede.activo && <Badge tone="gray">Desactivada</Badge>}
          </div>
        </div>
        <button
          type="button"
          onClick={onEditar}
          className="flex flex-none items-center gap-1 text-[13px] font-semibold text-primary"
          aria-label={`Editar ${sede.nombre}`}
        >
          <Pencil size={14} /> Editar
        </button>
      </div>

      {/* La principal recibe los pedidos que no dicen sede: no se apaga. */}
      {!sede.es_principal && (
        <div className="mt-3 border-t border-line pt-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={alternar}
            className={`text-[12.5px] font-semibold ${sede.activo ? "text-danger" : "text-primary"}`}
          >
            {busy ? "Guardando…" : sede.activo ? "Desactivar esta sede" : "Volver a activar"}
          </button>
          {sede.activo && (
            <span className="ml-2 text-[11.5px] text-muted">Deja de aparecer al comprar.</span>
          )}
        </div>
      )}
      {error && <p className="mt-2 text-[12.5px] text-danger">{error}</p>}
    </Card>
  );
}

function FormSede({ sede, onCerrar }: { sede?: Sede; onCerrar: () => void }) {
  const [nombre, setNombre] = useState(sede?.nombre ?? "");
  const [direccion, setDireccion] = useState(sede?.direccion ?? "");
  const [ciudad, setCiudad] = useState(sede?.ciudad ?? "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const invalida = errorDeSede(nombre, direccion);
    if (invalida) {
      setError(invalida);
      return;
    }
    setGuardando(true);
    setError(null);
    const cuerpo = { nombre: nombre.trim(), direccion: direccion.trim(), ciudad: ciudad.trim() || null };
    try {
      if (sede) await api.patch<Sede>(`/farmacia/sedes/${sede.id}`, cuerpo);
      else await api.post<Sede>("/farmacia/sedes", cuerpo);
      sedesCambiaron();
      onCerrar();
    } catch (err) {
      const code = err instanceof ApiCallError ? err.code : "";
      setError(ERRORES_SEDE[code] ?? "No se pudo guardar la sede. Inténtalo de nuevo.");
      setGuardando(false);
    }
  }

  const id = sede?.id ?? "nueva";
  return (
    <form onSubmit={onSubmit}>
      <Card className="border border-primary-100 p-4">
        <p className="mb-3 font-display text-[15px] font-bold">{sede ? "Editar sede" : "Nueva sede"}</p>

        <label className="label" htmlFor={`nombre-${id}`}>
          Nombre comercial
        </label>
        <input
          id={`nombre-${id}`}
          className="input mb-3"
          placeholder="Ej: Droguería La Salud Norte"
          value={nombre}
          maxLength={SEDE_NOMBRE_MAX}
          onChange={(e) => setNombre(e.target.value)}
          autoFocus
          required
        />

        <label className="label" htmlFor={`direccion-${id}`}>
          Dirección de entrega
        </label>
        <input
          id={`direccion-${id}`}
          className="input mb-3"
          placeholder="Ej: Av 6N # 40-12, local 3"
          value={direccion}
          maxLength={SEDE_DIRECCION_MAX}
          onChange={(e) => setDireccion(e.target.value)}
          required
        />

        <label className="label" htmlFor={`ciudad-${id}`}>
          Ciudad <span className="font-normal text-muted">(opcional)</span>
        </label>
        <input
          id={`ciudad-${id}`}
          className="input mb-1"
          placeholder="Ej: Cali"
          value={ciudad}
          maxLength={80}
          onChange={(e) => setCiudad(e.target.value)}
        />

        {sede && (
          <p className="mt-2 text-[11.5px] text-muted">
            Los pedidos que ya hiciste conservan el nombre y la dirección que tenía la sede ese día.
          </p>
        )}
        {error && <p className="mt-2 text-sm text-danger">{error}</p>}

        <div className="mt-3 flex gap-2">
          <Button type="button" variant="outline" size="md" className="flex-1" disabled={guardando} onClick={onCerrar}>
            Cancelar
          </Button>
          <Button type="submit" size="md" className="flex-1" disabled={guardando}>
            {guardando ? "Guardando…" : sede ? "Guardar" : "Agregar sede"}
          </Button>
        </div>
      </Card>
    </form>
  );
}
