"use client";

import { Eye, EyeOff, Lock, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";

/**
 * Marco de las pantallas de cuenta que se ven SIN sesión: confirmar correo,
 * recuperar y restablecer contraseña. Mismo encabezado de marca que el login,
 * para que el enlace de un correo aterrice en algo que se reconoce.
 */
export function AuthShell({
  titulo,
  subtitulo,
  children,
}: {
  titulo: string;
  subtitulo?: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-[430px] flex-1 flex-col">
      <div className="gradient-brand relative overflow-hidden px-6 pb-12 pt-8 text-white">
        <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10" />
        <div className="relative flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/20 backdrop-blur">
            <Plus size={22} />
          </div>
          <span className="font-display text-2xl font-extrabold tracking-tight">Cero Agotados</span>
        </div>
        <h1 className="relative mt-6 font-display text-[24px] font-extrabold leading-tight">{titulo}</h1>
        {subtitulo && (
          <p className="relative mt-1.5 max-w-[300px] text-[13.5px] text-white/85">{subtitulo}</p>
        )}
      </div>
      <div className="relative -mt-6 px-5 pb-10">{children}</div>
    </main>
  );
}

/** Campo de contraseña con el botón de mostrar/ocultar. */
export function CampoPassword({
  id,
  label,
  value,
  onChange,
  autoComplete,
  autoFocus,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: "current-password" | "new-password";
  autoFocus?: boolean;
}) {
  const [ver, setVer] = useState(false);
  return (
    <>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <div className="relative mb-3.5">
        <Lock size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          id={id}
          type={ver ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="input pl-11 pr-11"
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          required
        />
        <button
          type="button"
          onClick={() => setVer((v) => !v)}
          aria-label={ver ? "Ocultar contraseña" : "Mostrar contraseña"}
          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted"
        >
          {ver ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </>
  );
}
