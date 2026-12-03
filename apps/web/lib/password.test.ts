import { describe, expect, it } from "vitest";

import { errorDeNueva, faltaConfirmarCorreo, mensajeDeAuth } from "./password";

describe("errorDeNueva", () => {
  it("acepta una contraseña válida y confirmada", () => {
    expect(errorDeNueva("clave-segura-1", "clave-segura-1")).toBeNull();
  });

  it("rechaza menos de 8 caracteres", () => {
    expect(errorDeNueva("1234567", "1234567")).toMatch(/al menos 8/);
  });

  it("rechaza más de 72 caracteres", () => {
    const larga = "a".repeat(73);
    expect(errorDeNueva(larga, larga)).toMatch(/72/);
  });

  it("rechaza si la confirmación no coincide", () => {
    expect(errorDeNueva("clave-segura-1", "clave-segura-2")).toMatch(/no coinciden/);
  });

  it("al cambiarla, la nueva no puede ser igual a la actual", () => {
    expect(errorDeNueva("clave-segura-1", "clave-segura-1", "clave-segura-1")).toMatch(/distinta/);
    expect(errorDeNueva("clave-segura-2", "clave-segura-2", "clave-segura-1")).toBeNull();
  });

  it("revisa primero el largo: es el error que el usuario puede arreglar ya", () => {
    expect(errorDeNueva("corta", "otra")).toMatch(/al menos 8/);
  });
});

describe("mensajeDeAuth", () => {
  it("traduce por código", () => {
    expect(mensajeDeAuth({ code: "same_password" }, "x")).toMatch(/distinta/);
    expect(mensajeDeAuth({ code: "otp_expired" }, "x")).toMatch(/venció/);
  });

  it("reconoce el mensaje en inglés cuando no viene código", () => {
    expect(mensajeDeAuth({ message: "Invalid login credentials" }, "x")).toMatch(/Credenciales inválidas/);
    expect(mensajeDeAuth({ message: "Email not confirmed" }, "x")).toMatch(/confirmado tu correo/);
    expect(
      mensajeDeAuth({ message: "For security purposes, you can only request this after 52 seconds." }, "x"),
    ).toMatch(/Espera un minuto/);
  });

  it("usa el mensaje por defecto para lo desconocido", () => {
    expect(mensajeDeAuth({ code: "algo_nuevo" }, "No se pudo.")).toBe("No se pudo.");
    expect(mensajeDeAuth(null, "No se pudo.")).toBe("No se pudo.");
  });
});

describe("faltaConfirmarCorreo", () => {
  it("distingue el correo sin confirmar de una clave mala", () => {
    expect(faltaConfirmarCorreo({ code: "email_not_confirmed" })).toBe(true);
    expect(faltaConfirmarCorreo({ message: "Email not confirmed" })).toBe(true);
    expect(faltaConfirmarCorreo({ code: "invalid_credentials" })).toBe(false);
  });
});
