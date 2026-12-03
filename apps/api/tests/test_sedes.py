"""Sedes: un dueño, varias droguerías, una sola clave (migración 26).

Decisiones del fundador (2026-12-02):
  * Una empresa con varias sedes; cada una con nombre comercial y dirección.
  * El dueño crea sedes sin aprobación del admin.
  * La sede se elige antes de comprar: cada pedido va a una sede.

Toda farmacia tiene una sede principal que nace con ella.
"""

import pytest

from app.supabase_client import get_service_client
from tests.conftest import USER_ADMIN, make_token

pytestmark = pytest.mark.usefixtures("live_db")

ORG_FARMACIA1 = "0000000b-0000-0000-0000-000000000001"
ORG_PROVEEDOR1 = "0000000a-0000-0000-0000-000000000001"
MARCA = "PRUEBA-SEDE"
BASE = "/v1/farmacia/sedes"


@pytest.fixture
def headers_admin() -> dict[str, str]:
    return {"Authorization": f"Bearer {make_token(USER_ADMIN)}"}


@pytest.fixture
def limpiar():
    """Deja DEV como estaba: borra los pedidos nuevos (apuntan a las sedes),
    las sedes de prueba, y restaura la dirección de la farmacia semilla."""
    db = get_service_client()
    antes = db.table("organizaciones").select("direccion").eq("id", ORG_FARMACIA1).single().execute().data
    yield
    for f in db.table("ordenes").select("id, codigo").execute().data or []:
        if f["codigo"] not in ("ORD-0001", "ORD-0002"):
            db.table("ordenes").delete().eq("id", f["id"]).execute()
    db.table("sedes").delete().like("nombre", f"{MARCA}%").execute()
    db.table("organizaciones").delete().like("razon_social", f"{MARCA}%").execute()
    db.table("organizaciones").update({"direccion": antes["direccion"]}).eq("id", ORG_FARMACIA1).execute()
    db.table("sedes").update({"direccion": antes["direccion"]}).eq("organizacion_id", ORG_FARMACIA1).eq(
        "es_principal", True
    ).execute()


def _crear(client, headers, nombre=f"{MARCA} Norte", direccion="Av 6N # 40-12, local 3", ciudad="Cali"):
    return client.post(BASE, json={"nombre": nombre, "direccion": direccion, "ciudad": ciudad}, headers=headers)


def _oferta() -> dict:
    return (
        get_service_client()
        .table("ofertas")
        .select("id, precio, stock_disponible")
        .eq("organizacion_id", ORG_PROVEEDOR1)
        .eq("activo", True)
        .gt("stock_disponible", 5)
        .execute()
    ).data[0]


def _pedir(client, headers, sede_id=None):
    cuerpo: dict = {"items": [{"oferta_id": _oferta()["id"], "cantidad": 1}]}
    if sede_id is not None:
        cuerpo["sede_id"] = sede_id
    return client.post("/v1/farmacia/pedido", json=cuerpo, headers=headers)


def _orden(orden_id: str) -> dict:
    return (
        get_service_client()
        .table("ordenes")
        .select("sede_id, sede_nombre, sede_direccion")
        .eq("id", orden_id)
        .single()
        .execute()
    ).data


# --------------------------------------------------------------------------- #
# La sede principal
# --------------------------------------------------------------------------- #

def test_toda_farmacia_tiene_su_sede_principal(client, headers_farmacia1):
    r = client.get(BASE, headers=headers_farmacia1)
    assert r.status_code == 200, r.text
    sedes = r.json()["data"]
    principales = [s for s in sedes if s["es_principal"]]
    assert len(principales) == 1
    assert sedes[0] == principales[0], "la principal va primero"
    assert principales[0]["nombre"] == "Droguería La Salud"  # nace con la razón social
    assert principales[0]["activo"] is True


def test_una_farmacia_nueva_nace_con_sede_y_un_proveedor_no(limpiar):
    """El disparador cubre cualquier vía de alta, no solo el registro."""
    db = get_service_client()
    farmacia = db.table("organizaciones").insert(
        {"tipo": "farmacia", "razon_social": f"{MARCA} Farmacia Nueva", "ciudad": "Cali", "direccion": "Cl 1 # 2-3"}
    ).execute().data[0]
    proveedor = db.table("organizaciones").insert(
        {"tipo": "proveedor", "razon_social": f"{MARCA} Proveedor Nuevo"}
    ).execute().data[0]

    sedes = db.table("sedes").select("*").eq("organizacion_id", farmacia["id"]).execute().data
    assert len(sedes) == 1
    assert sedes[0]["es_principal"] and sedes[0]["activo"]
    assert sedes[0]["nombre"] == f"{MARCA} Farmacia Nueva"
    assert sedes[0]["direccion"] == "Cl 1 # 2-3" and sedes[0]["ciudad"] == "Cali"
    assert db.table("sedes").select("id").eq("organizacion_id", proveedor["id"]).execute().data == []


# --------------------------------------------------------------------------- #
# El dueño administra sus sedes
# --------------------------------------------------------------------------- #

def test_el_dueno_crea_una_sede_y_queda_activa_de_inmediato(client, headers_farmacia1, limpiar):
    r = _crear(client, headers_farmacia1, nombre=f"  {MARCA}   Norte ")
    assert r.status_code == 201, r.text
    sede = r.json()["data"]
    assert sede["nombre"] == f"{MARCA} Norte"  # sin espacios de más
    assert sede["direccion"] == "Av 6N # 40-12, local 3"
    assert sede["activo"] is True and sede["es_principal"] is False

    listadas = client.get(BASE, headers=headers_farmacia1).json()["data"]
    assert sede["id"] in [s["id"] for s in listadas]
    assert listadas[0]["es_principal"], "la principal sigue primero"


def test_dos_sedes_no_pueden_llamarse_igual(client, headers_farmacia1, limpiar):
    assert _crear(client, headers_farmacia1).status_code == 201
    r = _crear(client, headers_farmacia1, nombre=f"{MARCA.lower()} norte")  # ni cambiando mayúsculas
    assert r.status_code == 409 and "sede_duplicada" in r.text


@pytest.mark.parametrize(
    "cuerpo",
    [
        {"nombre": "A", "direccion": "Av 6N # 40-12"},  # nombre muy corto
        {"nombre": f"{MARCA} x", "direccion": "Cl 1"},  # dirección muy corta
        {"nombre": f"{MARCA} x"},  # sin dirección: una sede existe para que le entreguen
        {"nombre": "n" * 201, "direccion": "Av 6N # 40-12"},
        {"nombre": f"{MARCA} x", "direccion": "d" * 301},
    ],
)
def test_datos_invalidos_se_rechazan(client, headers_farmacia1, limpiar, cuerpo):
    assert client.post(BASE, json=cuerpo, headers=headers_farmacia1).status_code == 422


def test_editar_una_sede(client, headers_farmacia1, limpiar):
    sede = _crear(client, headers_farmacia1).json()["data"]
    r = client.patch(
        f"{BASE}/{sede['id']}",
        json={"nombre": f"{MARCA} Centro", "direccion": "Cra 5 # 12-40"},
        headers=headers_farmacia1,
    )
    assert r.status_code == 200, r.text
    assert r.json()["data"]["nombre"] == f"{MARCA} Centro"
    assert r.json()["data"]["direccion"] == "Cra 5 # 12-40"
    assert r.json()["data"]["ciudad"] == "Cali", "lo que no se envía no cambia"


def test_desactivar_y_reactivar_una_sede(client, headers_farmacia1, limpiar):
    sede = _crear(client, headers_farmacia1).json()["data"]
    r = client.patch(f"{BASE}/{sede['id']}", json={"activo": False}, headers=headers_farmacia1)
    assert r.status_code == 200 and r.json()["data"]["activo"] is False
    # No se borra: sigue listada, al final.
    listadas = client.get(BASE, headers=headers_farmacia1).json()["data"]
    assert listadas[-1]["id"] == sede["id"]
    r = client.patch(f"{BASE}/{sede['id']}", json={"activo": True}, headers=headers_farmacia1)
    assert r.json()["data"]["activo"] is True


def test_la_sede_principal_no_se_desactiva(client, headers_farmacia1):
    principal = client.get(BASE, headers=headers_farmacia1).json()["data"][0]
    r = client.patch(f"{BASE}/{principal['id']}", json={"activo": False}, headers=headers_farmacia1)
    assert r.status_code == 409 and "sede_principal_no_se_desactiva" in r.text


def test_una_sede_ajena_no_existe(client, headers_farmacia1, limpiar):
    db = get_service_client()
    otra = db.table("organizaciones").insert(
        {"tipo": "farmacia", "razon_social": f"{MARCA} Otra Farmacia", "direccion": "Cl 9 # 9-9"}
    ).execute().data[0]
    ajena = db.table("sedes").select("id").eq("organizacion_id", otra["id"]).single().execute().data

    r = client.patch(f"{BASE}/{ajena['id']}", json={"nombre": f"{MARCA} Robada"}, headers=headers_farmacia1)
    assert r.status_code == 404
    assert ajena["id"] not in [s["id"] for s in client.get(BASE, headers=headers_farmacia1).json()["data"]]
    # Y tampoco se le puede mandar un pedido.
    r = _pedir(client, headers_farmacia1, sede_id=ajena["id"])
    assert r.status_code == 400 and "sede_no_disponible" in r.text


def test_solo_la_farmacia_administra_sedes(client, headers_proveedor1):
    assert client.get(BASE, headers=headers_proveedor1).status_code == 403
    assert _crear(client, headers_proveedor1).status_code == 403
    assert client.get(BASE).status_code == 401


# --------------------------------------------------------------------------- #
# La dirección de la farmacia ES la de su sede principal
# --------------------------------------------------------------------------- #

def test_la_direccion_de_la_principal_y_la_de_la_farmacia_van_juntas(client, headers_farmacia1, limpiar):
    db = get_service_client()
    principal = client.get(BASE, headers=headers_farmacia1).json()["data"][0]

    # Editar la sede principal cambia la dirección de la organización…
    r = client.patch(f"{BASE}/{principal['id']}", json={"direccion": "Cra 1 # 1-11"}, headers=headers_farmacia1)
    assert r.status_code == 200, r.text
    org = db.table("organizaciones").select("direccion").eq("id", ORG_FARMACIA1).single().execute().data
    assert org["direccion"] == "Cra 1 # 1-11"

    # …y editar la de la organización (pantalla vieja) cambia la de la sede.
    r = client.patch("/v1/me/organizacion", json={"direccion": "Cra 2 # 2-22"}, headers=headers_farmacia1)
    assert r.status_code == 200, r.text
    assert client.get(BASE, headers=headers_farmacia1).json()["data"][0]["direccion"] == "Cra 2 # 2-22"


# --------------------------------------------------------------------------- #
# El pedido va a una sede
# --------------------------------------------------------------------------- #

def test_pedido_sin_sede_va_a_la_principal(client, headers_farmacia1, limpiar):
    principal = client.get(BASE, headers=headers_farmacia1).json()["data"][0]
    r = _pedir(client, headers_farmacia1)
    assert r.status_code == 201, r.text
    assert r.json()["data"]["sede_nombre"] == principal["nombre"]
    orden = _orden(r.json()["data"]["ordenes"][0]["orden_id"])
    assert orden["sede_id"] == principal["id"]


def test_pedido_a_una_sede_guarda_su_nombre_y_su_direccion(
    client, headers_farmacia1, headers_proveedor1, limpiar
):
    sede = _crear(client, headers_farmacia1).json()["data"]
    r = _pedir(client, headers_farmacia1, sede_id=sede["id"])
    assert r.status_code == 201, r.text
    assert r.json()["data"]["sede_nombre"] == f"{MARCA} Norte"
    orden_id = r.json()["data"]["ordenes"][0]["orden_id"]
    assert _orden(orden_id) == {
        "sede_id": sede["id"],
        "sede_nombre": f"{MARCA} Norte",
        "sede_direccion": "Av 6N # 40-12, local 3",
    }

    # La farmacia lo ve en sus pedidos.
    mio = next(p for p in client.get("/v1/farmacia/pedidos", headers=headers_farmacia1).json()["data"] if p["id"] == orden_id)
    assert mio["sede_nombre"] == f"{MARCA} Norte"
    assert mio["sede_direccion"] == "Av 6N # 40-12, local 3"

    # El proveedor ve a dónde despachar: la sede, no la dirección general.
    r = client.get(f"/v1/ordenes/{orden_id}", headers=headers_proveedor1)
    assert r.status_code == 200, r.text
    assert r.json()["data"]["sede_nombre"] == f"{MARCA} Norte"
    assert r.json()["data"]["sede_direccion"] == "Av 6N # 40-12, local 3"


def test_la_orden_no_cambia_si_despues_renombran_o_mudan_la_sede(client, headers_farmacia1, limpiar):
    sede = _crear(client, headers_farmacia1).json()["data"]
    orden_id = _pedir(client, headers_farmacia1, sede_id=sede["id"]).json()["data"]["ordenes"][0]["orden_id"]

    client.patch(
        f"{BASE}/{sede['id']}",
        json={"nombre": f"{MARCA} Renombrada", "direccion": "Otra dirección 123"},
        headers=headers_farmacia1,
    )
    orden = _orden(orden_id)
    assert orden["sede_nombre"] == f"{MARCA} Norte"
    assert orden["sede_direccion"] == "Av 6N # 40-12, local 3"


def test_no_se_puede_pedir_para_una_sede_desactivada_ni_se_reserva_stock(client, headers_farmacia1, limpiar):
    sede = _crear(client, headers_farmacia1).json()["data"]
    client.patch(f"{BASE}/{sede['id']}", json={"activo": False}, headers=headers_farmacia1)

    antes = _oferta()
    r = _pedir(client, headers_farmacia1, sede_id=sede["id"])
    assert r.status_code == 400 and "sede_no_disponible" in r.text
    despues = (
        get_service_client().table("ofertas").select("stock_disponible").eq("id", antes["id"]).single().execute().data
    )
    assert despues["stock_disponible"] == antes["stock_disponible"]


def test_sede_que_no_es_un_id_valido(client, headers_farmacia1):
    r = _pedir(client, headers_farmacia1, sede_id="no-es-un-uuid")
    assert r.status_code == 400 and "sede_no_disponible" in r.text


# --------------------------------------------------------------------------- #
# El admin ve las sedes de cada farmacia
# --------------------------------------------------------------------------- #

def test_el_admin_ve_las_sedes_activas_de_cada_farmacia(client, headers_farmacia1, headers_admin, limpiar):
    apagada = _crear(client, headers_farmacia1, nombre=f"{MARCA} Apagada").json()["data"]
    client.patch(f"{BASE}/{apagada['id']}", json={"activo": False}, headers=headers_farmacia1)
    _crear(client, headers_farmacia1, nombre=f"{MARCA} Norte")

    r = client.get("/v1/admin/farmacias", headers=headers_admin)
    assert r.status_code == 200, r.text
    fila = next(f for f in r.json()["data"]["farmacias"] if f["id"] == ORG_FARMACIA1)
    assert fila["sedes"][0] == "Droguería La Salud", "la principal primero"
    assert f"{MARCA} Norte" in fila["sedes"]
    assert f"{MARCA} Apagada" not in fila["sedes"]
