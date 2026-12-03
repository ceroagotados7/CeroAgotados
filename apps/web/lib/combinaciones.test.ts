import { describe, expect, it } from "vitest";

import { claveActiva, paramsDeCombinacion } from "./combinaciones";
import type { Combinacion } from "./types";

// Lo que devuelve la API al buscar "amlodipino" (recortado).
const SOLO: Combinacion = { clave: "solo", etiqueta: "Solo", total: 142, modo: "solo", principio: null };
const VALSARTAN: Combinacion = {
  clave: "Amlodipino + Valsartán",
  etiqueta: "+ Valsartán",
  total: 74,
  modo: null,
  principio: "Amlodipino + Valsartán",
};
const TODAS: Combinacion = {
  clave: "combinados",
  etiqueta: "Todas las combinaciones",
  total: 343,
  modo: "combinados",
  principio: null,
};
const CHIPS = [SOLO, VALSARTAN, TODAS];

describe("paramsDeCombinacion", () => {
  it("sin chip elegido deja decidir al servidor", () => {
    expect(paramsDeCombinacion(null)).toEqual({ modo: "auto" });
  });

  it("el chip Solo pide el modo solo", () => {
    expect(paramsDeCombinacion(SOLO)).toEqual({ modo: "solo" });
  });

  it("una combinación pide su principio activo exacto, sin ocultar nada", () => {
    expect(paramsDeCombinacion(VALSARTAN)).toEqual({
      modo: "todo",
      principio: "Amlodipino + Valsartán",
    });
  });

  it("el chip de todas las combinaciones pide el modo combinados", () => {
    expect(paramsDeCombinacion(TODAS)).toEqual({ modo: "combinados" });
  });
});

describe("claveActiva", () => {
  it("por defecto marca el primero, que es Solo", () => {
    expect(claveActiva(CHIPS, null)).toBe("solo");
  });

  it("marca el elegido", () => {
    expect(claveActiva(CHIPS, VALSARTAN)).toBe("Amlodipino + Valsartán");
  });

  it("si el elegido ya no existe en la búsqueda nueva, vuelve a Solo", () => {
    const viejo: Combinacion = { ...VALSARTAN, clave: "Losartán + Hidroclorotiazida" };
    expect(claveActiva(CHIPS, viejo)).toBe("solo");
  });

  it("sin chips no hay nada marcado", () => {
    expect(claveActiva([], null)).toBeNull();
  });
});
