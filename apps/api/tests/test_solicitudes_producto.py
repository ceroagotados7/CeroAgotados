"""Productos solicitados por las farmacias (los que nadie oferta todavía).

Decisiones del fundador (2026-12-02): texto libre, solo lo ve el equipo admin,
y se avisa por correo (al equipo al entrar, a la farmacia al resolverse).

Los correos NO salen: `app.correo.enviar` se reemplaza por un doble que anota
las llamadas. Aquí se prueba a quién y cuándo se le avisa.
"""

import httpx
import pytest

from app import correo
from app.api.v1 import solicitudes as mod
from app.config import settings
from app.supabase_client import get_service_client
from tests.conftest import USER_ADMIN, make_token

ORG_FARMACIA1 = "0000000b-0000-0000-0000-000000000001"
MARCA = "PRUEBA-SOLICITUD"

BASE = "/v1/farmacia/solicitudes"
ADMIN = "/v1/admin/solicitudes-producto"


@pytest.fixture
def headers_admin() -> dict[str, str]:
    return {"Authorization": f"Bearer {make_token(USER_ADMIN)}"}


@pytest.fixture
def correos(monkeypatch) -> list[dict]:
    """Correos que la API habría enviado."""
    enviados: list[dict] = []

    def falso(**kwargs) -> bool:
        enviados.append(kwargs)
        return True

    monkeypatch.setattr(correo, "enviar", falso)
    return enviados


@pytest.fixture
def limpiar(live_db):
    yield
    get_service_client().table("solicitudes_producto").delete().like("producto", f"{MARCA}%").execute()


def _crear(client, headers, producto: str = f"{MARCA} Losartán 50 mg", cantidad: int = 12, nota=None):
    return client.post(BASE, json={"producto": producto, "cantidad": cantidad, "nota": nota}, headers=headers)


# --------------------------------------------------------------------------- #
# Farmacia
# --------------------------------------------------------------------------- #

def test_la_farmacia_crea_una_solicitud_y_se_avisa_al_equipo(client, headers_farmacia1, correos, limpiar):
    r = _crear(client, headers_farmacia1, nota="  Lo piden mucho los lunes  ")
    assert r.status_code == 201, r.text
    sol = r.json()["data"]
    assert sol["estado"] == "pendiente"
    assert sol["producto"] == f"{MARCA} Losartán 50 mg"
    assert sol["cantidad"] == 12
    assert sol["nota"] == "Lo piden mucho los lunes"  # sin espacios al borde
    assert sol["respuesta"] is None

    assert len(correos) == 1
    aviso = correos[0]
    assert aviso["para"] == settings.correo_equipo
    filas = dict(aviso["filas"])
    assert filas["Producto"] == sol["producto"]
    assert filas["Farmacia"] == "Droguería La Salud"
    assert filas["Nota"] == "Lo piden mucho los lunes"


def test_la_farmacia_ve_sus_solicitudes(client, headers_farmacia1, correos, limpiar):
    creada = _crear(client, headers_farmacia1).json()["data"]
    r = client.get(BASE, headers=headers_farmacia1)
    assert r.status_code == 200, r.text
    assert creada["id"] in [s["id"] for s in r.json()["data"]]
    # La más reciente primero.
    assert r.json()["data"][0]["id"] == creada["id"]


@pytest.mark.parametrize(
    "cuerpo",
    [
        {"producto": "ab", "cantidad": 1},  # muy corto
        {"producto": "   a   ", "cantidad": 1},  # corto tras limpiar espacios
        {"producto": "x" * 201, "cantidad": 1},
        {"producto": f"{MARCA} ok", "cantidad": 0},
        {"producto": f"{MARCA} ok", "cantidad": 100_001},
        {"producto": f"{MARCA} ok", "cantidad": 1, "nota": "n" * 501},
        {"cantidad": 5},  # sin producto
    ],
)
def test_datos_invalidos_se_rechazan(client, headers_farmacia1, correos, limpiar, cuerpo):
    r = client.post(BASE, json=cuerpo, headers=headers_farmacia1)
    assert r.status_code == 422, r.text
    assert correos == []


def test_farmacia_sin_aprobar_no_puede_solicitar(client, headers_farmacia1, correos, limpiar):
    db = get_service_client()
    db.table("organizaciones").update({"estado_verificacion": "en_revision"}).eq("id", ORG_FARMACIA1).execute()
    try:
        r = _crear(client, headers_farmacia1)
    finally:
        db.table("organizaciones").update({"estado_verificacion": "aprobado"}).eq("id", ORG_FARMACIA1).execute()
    assert r.status_code == 403
    assert correos == []


def test_tope_de_solicitudes_abiertas(client, headers_farmacia1, correos, limpiar, monkeypatch):
    monkeypatch.setattr(mod, "MAX_ABIERTAS", 2)
    db = get_service_client()
    previas = (
        db.table("solicitudes_producto")
        .select("id", count="exact")
        .eq("farmacia_id", ORG_FARMACIA1)
        .in_("estado", ["pendiente", "en_busqueda"])
        .execute()
    ).count or 0
    for _ in range(max(0, 2 - previas)):
        assert _crear(client, headers_farmacia1).status_code == 201
    r = _crear(client, headers_farmacia1)
    assert r.status_code == 409 and "demasiadas_solicitudes_abiertas" in r.text


# --------------------------------------------------------------------------- #
# Nadie más las ve
# --------------------------------------------------------------------------- #

def test_el_proveedor_no_ve_ni_crea_solicitudes(client, headers_proveedor1, headers_farmacia1, correos, limpiar):
    _crear(client, headers_farmacia1)
    assert client.get(BASE, headers=headers_proveedor1).status_code == 403
    assert _crear(client, headers_proveedor1).status_code == 403
    assert client.get(ADMIN, headers=headers_proveedor1).status_code == 403


def test_la_farmacia_no_entra_a_la_bandeja_del_admin(client, headers_farmacia1):
    assert client.get(ADMIN, headers=headers_farmacia1).status_code == 403
    r = client.post(f"{ADMIN}/00000000-0000-0000-0000-000000000000/estado", json={"estado": "conseguido"}, headers=headers_farmacia1)
    assert r.status_code == 403


def test_sin_sesion_no_hay_acceso(client):
    assert client.get(BASE).status_code == 401
    assert client.get(ADMIN).status_code == 401


# --------------------------------------------------------------------------- #
# Admin
# --------------------------------------------------------------------------- #

def test_el_admin_ve_la_bandeja_con_la_farmacia(client, headers_farmacia1, headers_admin, correos, limpiar):
    creada = _crear(client, headers_farmacia1).json()["data"]
    r = client.get(ADMIN, headers=headers_admin)
    assert r.status_code == 200, r.text
    data = r.json()["data"]
    fila = next(s for s in data["solicitudes"] if s["id"] == creada["id"])
    assert fila["farmacia"] == "Droguería La Salud"
    assert data["conteos"]["pendiente"] >= 1
    assert set(data["conteos"]) == {"pendiente", "en_busqueda", "conseguido", "no_disponible"}

    resumen = client.get("/v1/admin/resumen", headers=headers_admin).json()["data"]
    assert resumen["solicitudes_producto_pendientes"] >= 1


def test_tomarla_no_avisa_y_resolverla_avisa_a_la_farmacia(
    client, headers_farmacia1, headers_admin, correos, limpiar
):
    sol = _crear(client, headers_farmacia1).json()["data"]
    correos.clear()

    r = client.post(f"{ADMIN}/{sol['id']}/estado", json={"estado": "en_busqueda"}, headers=headers_admin)
    assert r.status_code == 200, r.text
    assert r.json()["data"]["estado"] == "en_busqueda"
    assert r.json()["data"]["atendido_at"] is None
    assert correos == [], "tomar la solicitud no es noticia para la farmacia"

    r = client.post(
        f"{ADMIN}/{sol['id']}/estado",
        json={"estado": "conseguido", "respuesta": "  Ya está disponible, búscalo por su nombre.  "},
        headers=headers_admin,
    )
    assert r.status_code == 200, r.text
    hecho = r.json()["data"]
    assert hecho["estado"] == "conseguido"
    assert hecho["respuesta"] == "Ya está disponible, búscalo por su nombre."
    assert hecho["atendido_at"]

    assert len(correos) == 1
    aviso = correos[0]
    assert aviso["para"] == "farmacia1@cero.test"
    assert "Conseguimos" in aviso["titulo"]
    assert any("Ya está disponible" in p for p in aviso["parrafos"])
    assert aviso["responder_a"] == settings.correo_equipo

    # La farmacia ve el resultado en "Mis solicitudes".
    mia = next(s for s in client.get(BASE, headers=headers_farmacia1).json()["data"] if s["id"] == sol["id"])
    assert mia["estado"] == "conseguido" and mia["respuesta"].startswith("Ya está disponible")


def test_no_disponible_tambien_avisa(client, headers_farmacia1, headers_admin, correos, limpiar):
    sol = _crear(client, headers_farmacia1).json()["data"]
    correos.clear()
    r = client.post(f"{ADMIN}/{sol['id']}/estado", json={"estado": "no_disponible"}, headers=headers_admin)
    assert r.status_code == 200, r.text
    assert len(correos) == 1 and "No conseguimos" in correos[0]["titulo"]


def test_una_solicitud_resuelta_no_se_vuelve_a_mover(client, headers_farmacia1, headers_admin, correos, limpiar):
    sol = _crear(client, headers_farmacia1).json()["data"]
    assert client.post(f"{ADMIN}/{sol['id']}/estado", json={"estado": "conseguido"}, headers=headers_admin).status_code == 200
    correos.clear()
    for estado in ("no_disponible", "en_busqueda", "conseguido"):
        r = client.post(f"{ADMIN}/{sol['id']}/estado", json={"estado": estado}, headers=headers_admin)
        assert r.status_code == 409 and "solicitud_ya_resuelta" in r.text
    assert correos == [], "la farmacia no puede recibir una segunda respuesta distinta"


def test_estado_invalido_y_solicitud_inexistente(client, headers_farmacia1, headers_admin, correos, limpiar):
    sol = _crear(client, headers_farmacia1).json()["data"]
    assert client.post(f"{ADMIN}/{sol['id']}/estado", json={"estado": "pendiente"}, headers=headers_admin).status_code == 422
    r = client.post(
        f"{ADMIN}/00000000-0000-0000-0000-00000000dead/estado",
        json={"estado": "conseguido"},
        headers=headers_admin,
    )
    assert r.status_code == 404


# --------------------------------------------------------------------------- #
# Módulo de correo (sin red)
# --------------------------------------------------------------------------- #

def test_sin_llave_no_se_envia_nada(monkeypatch):
    monkeypatch.setattr(settings, "resend_api_key", "")
    llamado = []
    monkeypatch.setattr(httpx, "post", lambda *a, **k: llamado.append(1))
    assert correo.enviar(para="a@b.co", asunto="x", titulo="x", parrafos=["x"]) is False
    assert llamado == []


def test_en_pruebas_no_hay_llave_de_correo():
    """Si esto falla, la suite podría enviar correos reales."""
    assert settings.resend_api_key == ""


def test_con_llave_envia_y_escapa_el_texto_de_la_farmacia(monkeypatch):
    monkeypatch.setattr(settings, "resend_api_key", "llave-de-prueba")
    capturado: dict = {}

    class _Resp:
        status_code = 200

    def falso_post(url, json, headers, timeout):
        capturado.update(url=url, json=json, headers=headers)
        return _Resp()

    monkeypatch.setattr(httpx, "post", falso_post)
    ok = correo.enviar(
        para="equipo@ejemplo.co",
        asunto="Nueva solicitud",
        titulo="Una farmacia solicitó un producto",
        parrafos=["Texto"],
        filas=[("Producto", '<script>alert("x")</script> Losartán')],
        boton=("Ver", "https://www.ceroagotados.com/admin/solicitudes-producto"),
    )
    assert ok is True
    assert capturado["url"] == "https://api.resend.com/emails"
    assert capturado["json"]["to"] == ["equipo@ejemplo.co"]
    assert capturado["json"]["from"] == settings.correo_remitente
    html_enviado = capturado["json"]["html"]
    assert "<script>" not in html_enviado and "&lt;script&gt;" in html_enviado
    assert "Losartán" in capturado["json"]["text"]


def test_un_fallo_de_resend_no_lanza(monkeypatch):
    monkeypatch.setattr(settings, "resend_api_key", "llave-de-prueba")

    def explota(*a, **k):
        raise httpx.ConnectError("sin red")

    monkeypatch.setattr(httpx, "post", explota)
    assert correo.enviar(para="a@b.co", asunto="x", titulo="x", parrafos=["x"]) is False

    class _Resp:
        status_code = 422

    monkeypatch.setattr(httpx, "post", lambda *a, **k: _Resp())
    assert correo.enviar(para="a@b.co", asunto="x", titulo="x", parrafos=["x"]) is False
