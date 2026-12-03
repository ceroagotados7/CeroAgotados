import { describe, expect, it } from "vitest";

import { errorDeSolicitud, ESTADO_SOLICITUD, estaAbierta } from "./solicitudes";

describe("errorDeSolicitud", () => {
  it("acepta una solicitud bien escrita", () => {
    expect(errorDeSolicitud("Losartán 50 mg tabletas", "12", "")).toBeNull();
    expect(errorDeSolicitud("Losartán 50 mg", "1", "Lo piden mucho")).toBeNull();
  });

  it("exige un producto de al menos 3 letras, sin contar espacios", () => {
    expect(errorDeSolicitud("", "5", "")).toMatch(/producto/);
    expect(errorDeSolicitud("  a   ", "5", "")).toMatch(/producto/);
  });

  it("rechaza un producto de más de 200 caracteres", () => {
    expect(errorDeSolicitud("x".repeat(201), "5", "")).toMatch(/200/);
  });

  it("exige una cantidad entera y positiva", () => {
    expect(errorDeSolicitud("Losartán", "", "")).toMatch(/cuántas/);
    expect(errorDeSolicitud("Losartán", "0", "")).toMatch(/cuántas/);
    expect(errorDeSolicitud("Losartán", "-3", "")).toMatch(/cuántas/);
    expect(errorDeSolicitud("Losartán", "2.5", "")).toMatch(/cuántas/);
    expect(errorDeSolicitud("Losartán", "abc", "")).toMatch(/cuántas/);
  });

  it("frena cantidades absurdas (un cero de más)", () => {
    expect(errorDeSolicitud("Losartán", "100001", "")).toMatch(/demasiado grande/);
    expect(errorDeSolicitud("Losartán", "100000", "")).toBeNull();
  });

  it("limita la nota a 500 caracteres", () => {
    expect(errorDeSolicitud("Losartán", "5", "n".repeat(501))).toMatch(/500/);
    expect(errorDeSolicitud("Losartán", "5", "n".repeat(500))).toBeNull();
  });
});

describe("estados", () => {
  it("cada estado de la API tiene etiqueta", () => {
    expect(Object.keys(ESTADO_SOLICITUD).sort()).toEqual(
      ["conseguido", "en_busqueda", "no_disponible", "pendiente"].sort(),
    );
  });

  it("abierta = todavía sin respuesta del equipo", () => {
    expect(estaAbierta("pendiente")).toBe(true);
    expect(estaAbierta("en_busqueda")).toBe(true);
    expect(estaAbierta("conseguido")).toBe(false);
    expect(estaAbierta("no_disponible")).toBe(false);
  });
});
