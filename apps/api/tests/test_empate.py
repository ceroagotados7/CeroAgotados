"""Empate de precio: ningún proveedor sale siempre primero (ver app/empate.py)."""

import pytest

from app.empate import ordenar_por_precio, turno
from app.supabase_client import get_service_client

ORG_FARMACIA1 = "0000000b-0000-0000-0000-000000000001"
PROV_A = "0000000a-0000-0000-0000-000000000001"
PROV_B = "0000000a-0000-0000-0000-000000000002"
PRODUCTO = "11111111-1111-1111-1111-111111111111"


def _ofertas(precio_a: float, precio_b: float) -> list[dict]:
    return [
        {"id": "of-a", "organizacion_id": PROV_A, "precio": precio_a},
        {"id": "of-b", "organizacion_id": PROV_B, "precio": precio_b},
    ]


def _primero(farmacia: str, dia: str, producto: str = PRODUCTO) -> str:
    return ordenar_por_precio(_ofertas(1000, 1000), farmacia, producto, dia)[0]["organizacion_id"]


# --------------------------------------------------------------------------- #
# Lógica pura
# --------------------------------------------------------------------------- #

def test_el_precio_siempre_manda():
    """El sorteo solo desempata: nunca pone un precio mayor por delante."""
    for dia in ("2026-12-01", "2026-12-02", "2026-12-03"):
        orden = ordenar_por_precio(_ofertas(1200, 1000), ORG_FARMACIA1, PRODUCTO, dia)
        assert [o["organizacion_id"] for o in orden] == [PROV_B, PROV_A]


def test_estable_dentro_del_dia():
    """La misma farmacia ve el mismo orden todo el día, recargue las veces que recargue."""
    assert len({_primero(ORG_FARMACIA1, "2026-12-02") for _ in range(20)}) == 1


def test_no_depende_del_orden_de_llegada():
    """Antes ganaba "el que Postgres encontrara primero"."""
    ofertas = _ofertas(1000, 1000)
    al_derecho = ordenar_por_precio(ofertas, ORG_FARMACIA1, PRODUCTO, "2026-12-02")
    al_reves = ordenar_por_precio(ofertas[::-1], ORG_FARMACIA1, PRODUCTO, "2026-12-02")
    assert [o["id"] for o in al_derecho] == [o["id"] for o in al_reves]


def test_justo_a_lo_largo_de_los_dias():
    """En un año, cada proveedor queda primero cerca de la mitad de los días."""
    dias = [f"2026-{m:02d}-{d:02d}" for m in range(1, 13) for d in range(1, 29)]
    gana_a = sum(_primero(ORG_FARMACIA1, dia) == PROV_A for dia in dias)
    assert 0.4 < gana_a / len(dias) < 0.6


def test_justo_entre_farmacias():
    """El mismo día, cada proveedor queda primero para cerca de la mitad de las farmacias."""
    farmacias = [f"0000000b-0000-0000-0000-{i:012d}" for i in range(400)]
    gana_a = sum(_primero(f, "2026-12-02") == PROV_A for f in farmacias)
    assert 0.4 < gana_a / len(farmacias) < 0.6


def test_cada_producto_se_sortea_aparte():
    """Un proveedor no puede ganarle a otro TODOS los empates del día."""
    productos = [f"11111111-1111-1111-1111-{i:012d}" for i in range(200)]
    gana_a = sum(_primero(ORG_FARMACIA1, "2026-12-02", p) == PROV_A for p in productos)
    assert 0.35 < gana_a / len(productos) < 0.65


def test_el_turno_no_revela_al_proveedor():
    """El turno es un hash: no contiene el id de la organización."""
    t = turno(ORG_FARMACIA1, PROV_A, PRODUCTO, "2026-12-02")
    assert PROV_A not in t and len(t) == 64


# --------------------------------------------------------------------------- #
# Integración: la comparación real
# --------------------------------------------------------------------------- #

@pytest.mark.usefixtures("live_db")
def test_comparar_con_empate_marca_a_los_dos_como_mejor_precio(client, headers_farmacia1):
    """Con dos proveedores al mismo precio, los dos son "mejor precio" y el
    orden es el del sorteo del día, no el de la base de datos."""
    db = get_service_client()
    buscados = client.get(
        "/v1/farmacia/buscar", params={"q": "acetaminof", "limit": 100}, headers=headers_farmacia1
    ).json()["data"]
    producto = next(p for p in buscados if p["opciones"] >= 2)

    ofertas = (
        db.table("ofertas")
        .select("id, organizacion_id, precio")
        .eq("producto_maestro_id", producto["id"])
        .eq("activo", True)
        .gt("stock_disponible", 0)
        .execute()
    ).data
    originales = {o["id"]: o["precio"] for o in ofertas}
    try:
        for o in ofertas:
            db.table("ofertas").update({"precio": 9999}).eq("id", o["id"]).execute()

        r = client.get(f"/v1/farmacia/comparar/{producto['id']}", headers=headers_farmacia1)
        assert r.status_code == 200, r.text
        opciones = r.json()["data"]["opciones"]

        assert len(opciones) >= 2
        assert all(o["es_mejor_precio"] for o in opciones)
        assert all(o["diferencia_vs_mejor"] == 0 for o in opciones)

        empatadas = [{**o, "precio": 9999} for o in ofertas]
        esperado = [o["id"] for o in ordenar_por_precio(empatadas, ORG_FARMACIA1, producto["id"])]
        assert [o["oferta_id"] for o in opciones] == esperado

        # Recargar no cambia el orden.
        otra = client.get(f"/v1/farmacia/comparar/{producto['id']}", headers=headers_farmacia1)
        assert [o["oferta_id"] for o in otra.json()["data"]["opciones"]] == esperado
    finally:
        for oid, precio in originales.items():
            db.table("ofertas").update({"precio": precio}).eq("id", oid).execute()
