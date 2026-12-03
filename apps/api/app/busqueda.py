"""Búsqueda del catálogo: el principio activo solo, separado de sus combinaciones.

Pedido del equipo (bitácora 2026-09-12): quien busca "amlodipino" recibía 483
productos en una sola lista —140 solos y 343 repartidos en 16 combinaciones— y
el ruido tapaba lo que casi siempre quiere, que es el solo. Ahora la lista
muestra el principio activo solo y cada combinación se ofrece como un chip.

La coincidencia y el conteo viven en Postgres (`buscar_catalogo` y
`buscar_combinaciones`, migración 24). Aquí solo se decide QUÉ chips mostrar y
cómo se llaman; el proveedor y la farmacia comparten esta lógica.
"""

import unicodedata
from typing import Literal

from app.schemas.catalogo import Combinacion

Modo = Literal["auto", "solo", "combinados", "todo"]

# Más chips que esto ya no se leen: el resto queda bajo "Todas las combinaciones".
MAX_COMBINACIONES = 40

_SEPARADOR = " + "


def _norm(texto: str) -> str:
    """Minúsculas y sin tildes, igual que `f_unaccent(lower(...))` en Postgres."""
    sin_tildes = unicodedata.normalize("NFKD", texto)
    return "".join(c for c in sin_tildes if not unicodedata.combining(c)).lower().strip()


def _etiqueta(principio: str, base: str) -> str:
    """"Amlodipino + Valsartán" -> "+ Valsartán" cuando la base es Amlodipino.

    Si la combinación no contiene la base tal cual (p. ej. "Irbesartán +
    Levoamlodipino" al buscar amlodipino), se muestra completa: recortarla
    produciría dos chips "+ Irbesartán" que son productos distintos.
    """
    componentes = principio.split(_SEPARADOR)
    resto = [c for c in componentes if _norm(c) != base]
    if not resto or len(resto) == len(componentes):
        return principio
    return "+ " + _SEPARADOR.join(resto)


def armar_combinaciones(filas: list[dict]) -> list[Combinacion]:
    """Chips para una búsqueda, a partir de `buscar_combinaciones`.

    `filas` viene ordenado: primero los principios solos y luego los
    combinados, cada grupo de más a menos productos.

    Solo hay chips si la consulta nombra un principio activo que existe solo Y
    en combinación. Con solo una de las dos cosas no hay nada que separar.
    """
    solos = [f for f in filas if not f["es_combinado"]]
    combinados = [f for f in filas if f["es_combinado"]]
    if not solos or not combinados:
        return []

    # La base es el principio solo con más productos (el primero).
    base = _norm(solos[0]["principio_activo"])

    chips = [
        Combinacion(
            clave="solo",
            etiqueta="Solo",
            total=sum(f["total"] for f in solos),
            modo="solo",
        )
    ]
    chips += [
        Combinacion(
            clave=f["principio_activo"],
            etiqueta=_etiqueta(f["principio_activo"], base),
            total=f["total"],
            principio=f["principio_activo"],
        )
        for f in combinados[:MAX_COMBINACIONES]
    ]
    if len(combinados) > MAX_COMBINACIONES:
        chips.append(
            Combinacion(
                clave="combinados",
                etiqueta="Todas las combinaciones",
                total=sum(f["total"] for f in combinados),
                modo="combinados",
            )
        )
    return chips
