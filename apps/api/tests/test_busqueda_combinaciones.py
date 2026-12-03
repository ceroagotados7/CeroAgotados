"""Buscador: principio activo solo vs. combinaciones, orden y búsqueda ampliada.

Tres tareas del equipo sobre la misma búsqueda (migración 24):

  * Separar el principio activo solo de sus combinaciones.
  * Ordenar por concentración, forma y orden alfabético.
  * Buscar también por concentración y forma ("amlodipino 5 mg tabletas").

Se prueba contra el catálogo maestro real (24k productos), por el endpoint del
proveedor con `incluir_ofertados=true`, que recorre TODO el maestro.
"""

import re

import pytest

from app.busqueda import MAX_COMBINACIONES, armar_combinaciones

pytestmark = pytest.mark.usefixtures("live_db")

CATALOGO = "/v1/catalogo/"
CHIPS = "/v1/catalogo/combinaciones"


def _todo(client, headers, **params) -> list[dict]:
    """Todas las páginas de una búsqueda del proveedor sobre el maestro completo."""
    filas: list[dict] = []
    offset = 0
    while True:
        r = client.get(
            CATALOGO,
            params={**params, "incluir_ofertados": True, "limit": 100, "offset": offset},
            headers=headers,
        )
        assert r.status_code == 200, r.text
        pagina = r.json()["data"]
        filas += pagina
        if len(pagina) < 100:
            return filas
        offset += 100
        assert offset <= 3000, "paginación sin fin"


def _chips(client, headers, q: str) -> list[dict]:
    r = client.get(CHIPS, params={"q": q, "incluir_ofertados": True}, headers=headers)
    assert r.status_code == 200, r.text
    return r.json()["data"]


def _mg(concentracion: str) -> float:
    """Primer número de la concentración (los casos de prueba van todos en mg)."""
    return float(re.match(r"\s*([0-9]+(?:,[0-9]+)?)", concentracion).group(1).replace(",", "."))


# --------------------------------------------------------------------------- #
# Solo vs. combinaciones
# --------------------------------------------------------------------------- #

def test_auto_muestra_solo_el_principio_activo_sin_combinaciones(client, headers_proveedor1):
    """El caso del ticket: buscar amlodipino no puede traer las combinaciones."""
    solos = _todo(client, headers_proveedor1, q="amlodipino", modo="auto")
    todos = _todo(client, headers_proveedor1, q="amlodipino", modo="todo")

    assert solos, "el maestro tiene amlodipino"
    assert all(" + " not in p["principio_activo"] for p in solos)
    # Lo que se ocultó son exactamente los combinados: nada más desaparece.
    combinados = [p for p in todos if " + " in p["principio_activo"]]
    assert combinados, "el maestro tiene amlodipino en combinación"
    assert len(solos) + len(combinados) == len(todos)


def test_chips_cuentan_lo_mismo_que_muestra_cada_uno(client, headers_proveedor1):
    """El número de un chip es exactamente lo que aparece al tocarlo."""
    chips = _chips(client, headers_proveedor1, "amlodipino")
    assert chips[0]["clave"] == "solo" and chips[0]["etiqueta"] == "Solo"
    assert chips[0]["modo"] == "solo"

    solos = _todo(client, headers_proveedor1, q="amlodipino", modo="solo")
    assert chips[0]["total"] == len(solos)

    valsartan = next(c for c in chips if c["principio"] == "Amlodipino + Valsartán")
    assert valsartan["etiqueta"] == "+ Valsartán"
    del_chip = _todo(client, headers_proveedor1, q="amlodipino", principio=valsartan["principio"])
    assert len(del_chip) == valsartan["total"]
    assert {p["principio_activo"] for p in del_chip} == {"Amlodipino + Valsartán"}

    # Ningún producto queda sin chip: solos + combinados = todo lo que coincide.
    todos = _todo(client, headers_proveedor1, q="amlodipino", modo="todo")
    assert sum(c["total"] for c in chips) == len(todos)


def test_chip_que_no_contiene_la_base_se_muestra_completo(client, headers_proveedor1):
    """"Irbesartán + Levoamlodipino" no es "+ Irbesartán": ese nombre ya lo usa
    "Amlodipino + Irbesartán", que es otro producto."""
    chips = _chips(client, headers_proveedor1, "amlodipino")
    etiquetas = [c["etiqueta"] for c in chips]
    assert len(etiquetas) == len(set(etiquetas)), "dos chips con el mismo nombre"
    levo = next(c for c in chips if c["principio"] == "Irbesartán + Levoamlodipino")
    assert levo["etiqueta"] == "Irbesartán + Levoamlodipino"


def test_error_de_escritura_da_los_mismos_chips(client, headers_proveedor1):
    """El equipo escribe "amlodipina"; en el catálogo es "Amlodipino"."""
    bien = _chips(client, headers_proveedor1, "amlodipino")
    mal = _chips(client, headers_proveedor1, "amlodipina")
    assert [(c["clave"], c["total"]) for c in mal] == [(c["clave"], c["total"]) for c in bien]

    solos = _todo(client, headers_proveedor1, q="amlodipina", modo="auto")
    assert solos and all(" + " not in p["principio_activo"] for p in solos)


def test_principio_que_solo_existe_combinado_no_se_esconde(client, headers_proveedor1):
    """El ácido clavulánico solo viene con amoxicilina. Ocultar combinados
    dejaría la búsqueda vacía: sin solo no hay nada que separar."""
    assert _chips(client, headers_proveedor1, "clavulanico") == []
    filas = _todo(client, headers_proveedor1, q="clavulanico", modo="auto")
    assert filas and all(" + " in p["principio_activo"] for p in filas)


def test_buscar_una_marca_no_activa_la_separacion(client, headers_proveedor1):
    """Exforge ES una combinación (amlodipino + valsartán): quien busca la marca
    la quiere ver, no una lista vacía."""
    assert _chips(client, headers_proveedor1, "exforge") == []
    filas = _todo(client, headers_proveedor1, q="exforge", modo="auto")
    assert filas and all("exforge" in p["nombre"].lower() for p in filas)


def test_sin_texto_no_hay_chips(client, headers_proveedor1):
    assert _chips(client, headers_proveedor1, "") == []
    assert _chips(client, headers_proveedor1, "   ") == []


def test_por_defecto_la_busqueda_no_separa(client, headers_proveedor1):
    """Sin `modo` se comporta como antes (todo mezclado): una interfaz vieja
    que no conoce los chips no puede quedarse sin forma de ver los combinados."""
    r = client.get(
        CATALOGO,
        params={"q": "amlodipino", "incluir_ofertados": True, "limit": 100, "offset": 100},
        headers=headers_proveedor1,
    )
    assert any(" + " in p["principio_activo"] for p in r.json()["data"])


def test_modo_invalido_se_rechaza(client, headers_proveedor1):
    r = client.get(CATALOGO, params={"q": "amlodipino", "modo": "cualquiera"}, headers=headers_proveedor1)
    assert r.status_code == 422


# --------------------------------------------------------------------------- #
# Búsqueda por concentración y forma
# --------------------------------------------------------------------------- #

def test_busca_por_concentracion_y_forma(client, headers_proveedor1):
    filas = _todo(client, headers_proveedor1, q="amlodipino 5 mg tabletas", modo="auto")
    assert filas
    assert {p["concentracion"] for p in filas} == {"5 mg"}
    assert {p["forma_farmaceutica"] for p in filas} == {"Tabletas"}


def test_el_numero_coincide_completo(client, headers_proveedor1):
    """"5" no es "2,5" ni "25": pedir 5 mg y recibir 2,5 mg es un error de despacho."""
    filas = _todo(client, headers_proveedor1, q="amlodipino 5", modo="solo")
    assert filas
    assert all(_mg(p["concentracion"]) == 5 for p in filas)


def test_unidad_pegada_al_numero(client, headers_proveedor1):
    """En el celular se escribe "5mg", sin espacio."""
    pegado = _todo(client, headers_proveedor1, q="amlodipino 5mg", modo="solo")
    separado = _todo(client, headers_proveedor1, q="amlodipino 5 mg", modo="solo")
    assert pegado and [p["id"] for p in pegado] == [p["id"] for p in separado]


# --------------------------------------------------------------------------- #
# Orden: concentración, forma, alfabético
# --------------------------------------------------------------------------- #

def test_orden_por_concentracion_luego_forma_luego_nombre(client, headers_proveedor1):
    filas = _todo(client, headers_proveedor1, q="amlodipino", modo="solo")
    # "Amlodipino" antes que "Levoamlodipino": se ordena dentro de la molécula.
    amlo = [p for p in filas if p["principio_activo"] == "Amlodipino"]
    assert filas[: len(amlo)] == amlo

    clave = [(_mg(p["concentracion"]), p["forma_farmaceutica"], p["nombre"]) for p in amlo]
    assert clave == sorted(clave), "debe ir por concentración, forma y nombre"
    # 10 mg va DESPUÉS de 5 mg: como texto, "10 mg" quedaría antes.
    concentraciones = [c[0] for c in clave]
    assert concentraciones.index(10) > concentraciones.index(5)


def test_orden_convierte_gramos_a_miligramos(client, headers_proveedor1):
    """1 g es más que 500 mg, aunque 1 < 500."""
    filas = _todo(client, headers_proveedor1, q="valaciclovir", modo="todo")
    orden = [p["concentracion"] for p in filas if p["principio_activo"] == "Valaciclovir"]
    assert "1 g" in orden and "500 mg" in orden, "el maestro trae valaciclovir de 500 mg y de 1 g"
    # Todos los de 500 mg van antes del primero de 1 g.
    primero_de_1g = orden.index("1 g")
    assert "500 mg" not in orden[primero_de_1g:]
    assert set(orden[:primero_de_1g]) == {"500 mg"}


def test_orden_estable_entre_paginas(client, headers_proveedor1):
    """El scroll infinito no puede repetir ni saltarse productos."""
    todo = _todo(client, headers_proveedor1, q="amlodipino", modo="auto")
    ids = [p["id"] for p in todo]
    assert len(ids) == len(set(ids))
    otra_vez = [p["id"] for p in _todo(client, headers_proveedor1, q="amlodipino", modo="auto")]
    assert ids == otra_vez


# --------------------------------------------------------------------------- #
# Farmacia: los chips cuentan solo lo que tiene oferta
# --------------------------------------------------------------------------- #

def test_farmacia_chips_coherentes_con_su_busqueda(client, headers_farmacia1):
    r = client.get(
        "/v1/farmacia/buscar/combinaciones", params={"q": "acetaminof"}, headers=headers_farmacia1
    )
    assert r.status_code == 200, r.text
    chips = r.json()["data"]

    def buscar(**extra) -> list[dict]:
        rr = client.get(
            "/v1/farmacia/buscar",
            params={"q": "acetaminof", "limit": 100, **extra},
            headers=headers_farmacia1,
        )
        assert rr.status_code == 200, rr.text
        return rr.json()["data"]

    todos = buscar(modo="todo")
    if not chips:
        # Lo ofertado no tiene solo Y combinado: auto debe ser igual a todo.
        assert [p["id"] for p in buscar(modo="auto")] == [p["id"] for p in todos]
        return
    assert sum(c["total"] for c in chips) <= len(todos)
    for c in chips:
        filas = buscar(modo=c["modo"]) if c["modo"] else buscar(principio=c["principio"])
        if c["principio"]:
            assert len(filas) == c["total"]
            assert {p["principio_activo"] for p in filas} == {c["principio"]}


def test_farmacia_buscar_sin_modo_sigue_igual(client, headers_farmacia1):
    r = client.get("/v1/farmacia/buscar", params={"q": "acetaminof"}, headers=headers_farmacia1)
    assert r.status_code == 200 and r.json()["data"]


# --------------------------------------------------------------------------- #
# Armado de chips (sin base de datos)
# --------------------------------------------------------------------------- #

def _fila(principio: str, total: int) -> dict:
    return {"principio_activo": principio, "es_combinado": " + " in principio, "total": total}


def test_armar_sin_solo_o_sin_combinado_no_da_chips():
    assert armar_combinaciones([]) == []
    assert armar_combinaciones([_fila("Omeprazol", 124)]) == []
    assert armar_combinaciones([_fila("Ácido clavulánico + Amoxicilina", 82)]) == []


def test_armar_etiquetas_relativas_a_la_base():
    chips = armar_combinaciones(
        [
            _fila("Amlodipino", 140),
            _fila("Levoamlodipino", 2),
            _fila("Amlodipino + Valsartán", 74),
            _fila("Amlodipino + Hidroclorotiazida + Valsartán", 30),
            _fila("Irbesartán + Levoamlodipino", 15),
        ]
    )
    assert [(c.etiqueta, c.total) for c in chips] == [
        ("Solo", 142),
        ("+ Valsartán", 74),
        ("+ Hidroclorotiazida + Valsartán", 30),
        ("Irbesartán + Levoamlodipino", 15),
    ]
    assert chips[0].modo == "solo" and chips[0].principio is None
    assert chips[1].modo is None and chips[1].principio == "Amlodipino + Valsartán"


def test_armar_recorta_cuando_hay_demasiadas_combinaciones():
    filas = [_fila("Vitamina C", 50)] + [
        _fila(f"Vitamina C + Componente {i:02d}", 100 - i) for i in range(MAX_COMBINACIONES + 5)
    ]
    chips = armar_combinaciones(filas)
    assert len(chips) == 1 + MAX_COMBINACIONES + 1
    assert chips[-1].clave == "combinados" and chips[-1].modo == "combinados"
    # El último chip reúne TODAS las combinaciones, no solo las que no cupieron.
    assert chips[-1].total == sum(f["total"] for f in filas[1:])
