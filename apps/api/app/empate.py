"""Empate de precio entre proveedores: sorteo justo y estable.

Pedido del equipo (bitácora 2026-09-12): cuando dos distribuidores ofrecen el
mismo medicamento al mismo precio, ninguno puede salir siempre primero. Antes
el orden lo decidía Postgres (`.order("precio")` a secas), que entre iguales
devuelve "el que encuentre primero": en la práctica, siempre el mismo.

Decisión del fundador (2026-12-02): el desempate se sortea UNA VEZ POR
FARMACIA Y POR DÍA.

  * Justo: a lo largo de los días y de las farmacias, cada proveedor queda
    primero la misma proporción de veces. No depende de quién se registró
    antes, del id, ni de ningún otro dato del proveedor.
  * Estable: la misma farmacia ve el mismo orden durante el día, aunque
    recargue. Un orden que cambia en cada consulta parece un error y rompe la
    coherencia entre la comparación y el carrito.

No es azar criptográfico ni hace falta: basta con que no sea predecible ni
manipulable por un proveedor. La fecha es la de Bogotá, igual que el alias
rotativo.
"""

import hashlib
from datetime import datetime
from zoneinfo import ZoneInfo

_TZ = ZoneInfo("America/Bogota")
_SAL = "cero-agotados-empate-v1"


def hoy_bogota() -> str:
    return datetime.now(_TZ).strftime("%Y-%m-%d")


def turno(farmacia_id: str, proveedor_id: str, producto_id: str, dia: str) -> str:
    """Posición de un proveedor en el sorteo del día para esa farmacia.

    Entra el producto para que un mismo proveedor no gane (o pierda) TODOS los
    empates del día frente a la misma farmacia: cada producto se sortea aparte.
    """
    semilla = f"{farmacia_id}:{proveedor_id}:{producto_id}:{dia}:{_SAL}"
    return hashlib.sha256(semilla.encode()).hexdigest()


def ordenar_por_precio(
    ofertas: list[dict], farmacia_id: str, producto_id: str, dia: str | None = None
) -> list[dict]:
    """Ofertas de menor a mayor precio; los empates, por sorteo del día."""
    dia = dia or hoy_bogota()
    return sorted(
        ofertas,
        key=lambda o: (
            float(o["precio"]),
            turno(farmacia_id, o["organizacion_id"], producto_id, dia),
        ),
    )
