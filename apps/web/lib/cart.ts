"use client";

// Carrito del pedido de la farmacia (f3/f4). Vive en localStorage: sobrevive
// recargas y no necesita backend hasta confirmar (ahí se vuelve órdenes reales).
// El proveedor de cada línea es SOLO el alias anónimo que entrega la API.
//
// Un carrito POR SEDE (decisión del fundador, 2026-12-02): el dueño de varias
// droguerías arma el pedido de cada una por separado y cambia de sede sin
// perder lo que llevaba en la otra.

import { useEffect, useState } from "react";

// Ruta relativa a propósito: este archivo se prueba con vitest, que no conoce "@/".
import { EVENTO_SEDE, sedeActivaId } from "./sede-activa";

export type CartItem = {
  oferta_id: string;
  producto_id: string;
  nombre: string;
  presentacion: string;
  // Opcionales: los carritos que ya estaban en localStorage antes de añadirlos
  // no los traen, y deben seguir funcionando (se degradan a lo que tengan).
  laboratorio?: string | null;
  concentracion?: string | null;
  forma_farmaceutica?: string | null;
  proveedor_alias: string;
  precio: number;
  stock: number;
  cantidad: number;
};

// Carrito de antes de las sedes. Sigue siendo la clave mientras no haya una
// sede activa (primer instante tras iniciar sesión).
const KEY = "ca-pedido-v1";
const EVENT = "ca-cart-changed";

/** Clave del carrito de una sede (o del carrito sin sede, si es null). */
export function claveDeCarrito(sedeId: string | null): string {
  return sedeId ? `${KEY}:${sedeId}` : KEY;
}

function leer(clave: string): CartItem[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(window.localStorage.getItem(clave) ?? "[]") as CartItem[];
  } catch {
    return [];
  }
}

function read(): CartItem[] {
  return leer(claveDeCarrito(sedeActivaId()));
}

function write(items: CartItem[]): void {
  window.localStorage.setItem(claveDeCarrito(sedeActivaId()), JSON.stringify(items));
  window.dispatchEvent(new Event(EVENT));
}

export function addToCart(item: CartItem): void {
  const items = read().filter((i) => i.oferta_id !== item.oferta_id);
  items.push(item);
  write(items);
}

export function removeFromCart(ofertaId: string): void {
  write(read().filter((i) => i.oferta_id !== ofertaId));
}

export function setCantidad(ofertaId: string, cantidad: number): void {
  write(read().map((i) => (i.oferta_id === ofertaId ? { ...i, cantidad } : i)));
}

/** Vacía el carrito de la sede activa (tras enviar su pedido). */
export function clearCart(): void {
  write([]);
}

/**
 * Borra TODOS los carritos de este navegador (al cerrar sesión): el carrito es
 * de esta farmacia y ninguna otra sesión debe heredarlo, sea de la sede que sea.
 */
export function olvidarCarritos(): void {
  if (typeof window === "undefined") return;
  const claves: string[] = [];
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i);
    if (k && (k === KEY || k.startsWith(`${KEY}:`))) claves.push(k);
  }
  for (const k of claves) window.localStorage.removeItem(k);
  window.dispatchEvent(new Event(EVENT));
}

/**
 * La sede `sedeId` adopta el carrito que no tenía sede (el de antes de las
 * sedes), si ella aún no tiene uno. Se llama una vez, al fijar la primera
 * sede activa: nadie pierde lo que llevaba en el carrito.
 */
export function adoptarCarritoSinSede(sedeId: string): void {
  if (typeof window === "undefined") return;
  const sinSede = leer(KEY);
  if (sinSede.length === 0) return;
  const destino = claveDeCarrito(sedeId);
  if (leer(destino).length === 0) {
    window.localStorage.setItem(destino, JSON.stringify(sinSede));
  }
  window.localStorage.removeItem(KEY);
}

/** Hook reactivo: el carrito de la sede activa, sincronizado entre pantallas. */
export function useCart(): CartItem[] {
  const [items, setItems] = useState<CartItem[]>([]);
  useEffect(() => {
    const sync = () => setItems(read());
    sync();
    window.addEventListener(EVENT, sync);
    // Cambiar de sede cambia de carrito.
    window.addEventListener(EVENTO_SEDE, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener(EVENTO_SEDE, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return items;
}

export function cartTotal(items: CartItem[]): number {
  return items.reduce((acc, i) => acc + i.precio * i.cantidad, 0);
}
