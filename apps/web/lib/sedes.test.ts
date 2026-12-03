import { describe, expect, it } from "vitest";

import { claveDeCarrito } from "./cart";
import { entregaDeOrden } from "./entrega";
import { resolverSedeActiva, tieneVariasSedes } from "./sede-activa";
import type { Sede } from "./types";

const PRINCIPAL: Sede = {
  id: "s-1",
  nombre: "Droguería La Salud",
  direccion: "Cra 10 # 20-30",
  es_principal: true,
  activo: true,
};
const NORTE: Sede = { id: "s-2", nombre: "La Salud Norte", direccion: "Av 6N # 40-12", es_principal: false, activo: true };
const SUR_APAGADA: Sede = { id: "s-3", nombre: "La Salud Sur", direccion: "Cl 5 # 80-01", es_principal: false, activo: false };

describe("resolverSedeActiva", () => {
  it("respeta la sede guardada si sigue activa", () => {
    expect(resolverSedeActiva([PRINCIPAL, NORTE], "s-2")).toBe(NORTE);
  });

  it("sin nada guardado, la principal", () => {
    expect(resolverSedeActiva([NORTE, PRINCIPAL], null)).toBe(PRINCIPAL);
  });

  it("si la guardada se apagó, vuelve a la principal: una sede apagada no recibe pedidos", () => {
    expect(resolverSedeActiva([PRINCIPAL, NORTE, SUR_APAGADA], "s-3")).toBe(PRINCIPAL);
  });

  it("si la guardada es de otra farmacia (otro usuario en el mismo navegador), la principal", () => {
    expect(resolverSedeActiva([PRINCIPAL, NORTE], "sede-de-otro")).toBe(PRINCIPAL);
  });

  it("sin sedes no hay activa", () => {
    expect(resolverSedeActiva([], "s-1")).toBeNull();
  });
});

describe("tieneVariasSedes", () => {
  it("una sola droguería: no hay nada que elegir", () => {
    expect(tieneVariasSedes([PRINCIPAL])).toBe(false);
  });

  it("las apagadas no cuentan", () => {
    expect(tieneVariasSedes([PRINCIPAL, SUR_APAGADA])).toBe(false);
    expect(tieneVariasSedes([PRINCIPAL, NORTE, SUR_APAGADA])).toBe(true);
  });
});

describe("claveDeCarrito", () => {
  it("cada sede tiene su carrito", () => {
    expect(claveDeCarrito("s-1")).not.toBe(claveDeCarrito("s-2"));
  });

  it("sin sede, el carrito de siempre (no se pierde lo que ya había)", () => {
    expect(claveDeCarrito(null)).toBe("ca-pedido-v1");
  });
});

describe("entregaDeOrden", () => {
  const farmacia = { razon_social: "Droguería La Salud", direccion: "Cra 10 # 20-30" };

  it("orden a una sede distinta: su nombre y SU dirección", () => {
    expect(
      entregaDeOrden({ sede_nombre: "La Salud Norte", sede_direccion: "Av 6N # 40-12", farmacia }),
    ).toEqual({ sede: "La Salud Norte", direccion: "Av 6N # 40-12" });
  });

  it("farmacia de una sola droguería: no repite el nombre", () => {
    expect(
      entregaDeOrden({ sede_nombre: "droguería la salud ", sede_direccion: "Cra 10 # 20-30", farmacia }),
    ).toEqual({ sede: null, direccion: "Cra 10 # 20-30" });
  });

  it("orden anterior a las sedes: la dirección de la organización", () => {
    expect(entregaDeOrden({ farmacia })).toEqual({ sede: null, direccion: "Cra 10 # 20-30" });
    expect(entregaDeOrden({ sede_nombre: null, sede_direccion: null, farmacia })).toEqual({
      sede: null,
      direccion: "Cra 10 # 20-30",
    });
  });

  it("sede sin dirección NO hereda la de la principal", () => {
    expect(entregaDeOrden({ sede_nombre: "La Salud Norte", sede_direccion: null, farmacia })).toEqual({
      sede: "La Salud Norte",
      direccion: null,
    });
  });

  it("sin datos de farmacia no revienta", () => {
    expect(entregaDeOrden({})).toEqual({ sede: null, direccion: null });
  });
});
