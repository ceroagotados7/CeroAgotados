// A dónde se entrega una orden, para las pantallas del proveedor.
//
// Desde las sedes (2026-12-02) la orden guarda su propia copia de la sede y de
// la dirección. Esa copia manda: es a donde la farmacia pidió que llegara. La
// dirección de la organización solo se usa en órdenes anteriores a las sedes.

type OrdenConEntrega = {
  sede_nombre?: string | null;
  sede_direccion?: string | null;
  farmacia?: { razon_social?: string | null; direccion?: string | null } | null;
};

export type Entrega = {
  /** Nombre de la sede, solo si aporta algo: una farmacia de una sola
   *  droguería llama a su sede igual que su razón social, y repetirlo es ruido. */
  sede: string | null;
  direccion: string | null;
};

function igual(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function entregaDeOrden(orden: OrdenConEntrega): Entrega {
  const sede = orden.sede_nombre?.trim() || null;
  const razon = orden.farmacia?.razon_social?.trim() || "";
  return {
    sede: sede && !igual(sede, razon) ? sede : null,
    // Con sede, su dirección es la única válida aunque esté vacía: mandar el
    // pedido de la Sede Norte a la dirección de la principal sería un error.
    direccion: sede
      ? orden.sede_direccion?.trim() || null
      : orden.farmacia?.direccion?.trim() || null,
  };
}
