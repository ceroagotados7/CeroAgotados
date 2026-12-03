"use client";

import { useCallback, useEffect, useState } from "react";

import { api } from "@/lib/api";
import { adoptarCarritoSinSede } from "@/lib/cart";
import {
  EVENTO_SEDE,
  guardarSedeActiva,
  resolverSedeActiva,
  sedeActivaId,
  tieneVariasSedes,
} from "@/lib/sede-activa";
import type { Sede } from "@/lib/types";

// Sedes de la farmacia en sesión. Cache a nivel de módulo, igual que /me: se
// piden una vez y las reusan el inicio, el pedido y la cuenta.
let cache: Promise<Sede[]> | null = null;
const EVENTO_LISTA = "ca-sedes-changed";

export function fetchSedes(): Promise<Sede[]> {
  if (!cache) {
    cache = api.get<Sede[]>("/farmacia/sedes").catch((e) => {
      cache = null; // un fallo de red no se queda pegado
      throw e;
    });
  }
  return cache;
}

/** Olvida las sedes cacheadas (cambió la sesión o se editó una sede). */
export function clearSedes(): void {
  cache = null;
}

/** Tras crear o editar una sede: recarga y avisa a todas las pantallas. */
export function sedesCambiaron(): void {
  clearSedes();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENTO_LISTA));
}

export type SedesEnUso = {
  /** null mientras cargan. */
  sedes: Sede[] | null;
  /** La sede para la que se está comprando ahora. */
  activa: Sede | null;
  /** true si hay más de una sede activa (hay de dónde elegir). */
  varias: boolean;
  elegir: (id: string) => void;
};

/**
 * Sedes de la farmacia y cuál está activa.
 *
 * La primera vez que se cargan, la principal queda activa y hereda el carrito
 * que hubiera de antes de las sedes: quien tiene una sola droguería no nota
 * ningún cambio.
 */
export function useSedes(): SedesEnUso {
  const [sedes, setSedes] = useState<Sede[] | null>(null);
  const [activaId, setActivaId] = useState<string | null>(null);

  const cargar = useCallback(() => {
    let vivo = true;
    fetchSedes()
      .then((lista) => {
        if (!vivo) return;
        const guardada = sedeActivaId();
        const activa = resolverSedeActiva(lista, guardada);
        if (activa && activa.id !== guardada) {
          // Primera vez (o la guardada ya no sirve): la principal toma el
          // relevo y adopta el carrito sin sede, si lo había.
          adoptarCarritoSinSede(activa.id);
          guardarSedeActiva(activa.id);
        }
        setSedes(lista);
        setActivaId(activa?.id ?? null);
      })
      .catch(() => {
        if (vivo) setSedes([]);
      });
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    let cancelar = cargar();
    const alCambiarLista = () => {
      cancelar();
      cancelar = cargar();
    };
    const alCambiarActiva = () => setActivaId(sedeActivaId());
    window.addEventListener(EVENTO_LISTA, alCambiarLista);
    window.addEventListener(EVENTO_SEDE, alCambiarActiva);
    window.addEventListener("storage", alCambiarActiva);
    return () => {
      cancelar();
      window.removeEventListener(EVENTO_LISTA, alCambiarLista);
      window.removeEventListener(EVENTO_SEDE, alCambiarActiva);
      window.removeEventListener("storage", alCambiarActiva);
    };
  }, [cargar]);

  return {
    sedes,
    activa: sedes ? resolverSedeActiva(sedes, activaId) : null,
    varias: sedes ? tieneVariasSedes(sedes) : false,
    elegir: guardarSedeActiva,
  };
}
