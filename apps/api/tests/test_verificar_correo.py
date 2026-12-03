"""Registro con verificación de correo (decisión del 2026-12-02).

Con `verificar_correo` encendido la cuenta nace SIN confirmar y se le envía el
enlace; apagado (local y pruebas) nace confirmada, como antes.

Se prueba con un cliente falso: aquí interesa QUÉ se le pide a Supabase, no
Supabase. Y sobre todo, que la suite nunca le mande un correo a nadie.
"""

from types import SimpleNamespace

import pytest

from app.config import settings
from app.main import app
from app.supabase_client import get_service_client

ALTA = {
    "razon_social": "Droguería de Prueba",
    "nit": "900123456-7",
    "ciudad": "Cali",
    "direccion": "Calle 5 # 10-20",
    "nombre": "Persona de Prueba",
    "email": "persona@prueba.test",
    "password": "clave-de-prueba-1",
}


class _Tabla:
    def __init__(self, registro: list, nombre: str):
        self._registro, self._nombre = registro, nombre

    def insert(self, fila):
        self._registro.append((self._nombre, fila))
        return self

    def execute(self):
        return SimpleNamespace(data=[{"id": "org-1"}])


class _ClienteFalso:
    """Lo mínimo del cliente de Supabase que usa el registro."""

    def __init__(self, falla_reenvio: bool = False):
        self.usuarios_creados: list[dict] = []
        self.reenvios: list[dict] = []
        self.inserts: list = []
        self._falla_reenvio = falla_reenvio
        self.auth = SimpleNamespace(
            admin=SimpleNamespace(create_user=self._crear_usuario),
            resend=self._reenviar,
        )

    def _crear_usuario(self, datos: dict):
        self.usuarios_creados.append(datos)
        return SimpleNamespace(user=SimpleNamespace(id="user-1"))

    def _reenviar(self, datos: dict):
        self.reenvios.append(datos)
        if self._falla_reenvio:
            raise RuntimeError("smtp caído")

    def table(self, nombre: str):
        return _Tabla(self.inserts, nombre)


@pytest.fixture
def cliente_falso():
    falso = _ClienteFalso()
    app.dependency_overrides[get_service_client] = lambda: falso
    yield falso
    app.dependency_overrides.pop(get_service_client, None)


@pytest.fixture
def con_verificacion(monkeypatch):
    monkeypatch.setattr(settings, "verificar_correo", True)


def test_en_pruebas_la_verificacion_esta_apagada():
    """Si esto falla, la suite está a punto de enviar correos de verdad."""
    assert settings.verificar_correo is False


def test_sin_verificacion_nace_confirmada_y_no_se_envia_nada(client, cliente_falso):
    r = client.post("/v1/onboarding/farmacia", json=ALTA)
    assert r.status_code == 201, r.text
    assert r.json()["data"]["requiere_confirmacion"] is False
    assert cliente_falso.usuarios_creados[0]["email_confirm"] is True
    assert cliente_falso.reenvios == []


@pytest.mark.parametrize("tipo", ["farmacia", "proveedor"])
def test_con_verificacion_nace_sin_confirmar_y_se_envia_el_enlace(
    client, cliente_falso, con_verificacion, tipo
):
    r = client.post(f"/v1/onboarding/{tipo}", json=ALTA)
    assert r.status_code == 201, r.text
    assert r.json()["data"]["requiere_confirmacion"] is True

    assert cliente_falso.usuarios_creados[0]["email_confirm"] is False
    assert cliente_falso.reenvios == [{"type": "signup", "email": ALTA["email"]}]
    # La organización se crea igual, en revisión: confirmar el correo no la aprueba.
    organizacion = next(fila for tabla, fila in cliente_falso.inserts if tabla == "organizaciones")
    assert organizacion["tipo"] == tipo
    assert organizacion["estado_verificacion"] == "en_revision"


def test_el_enlace_se_envia_despues_de_crear_todo(client, cliente_falso, con_verificacion):
    """Si la organización falla, no puede quedar un correo enviado a una cuenta
    que se revirtió: el envío es el último paso."""
    orden: list[str] = []
    original_tabla, original_reenviar = cliente_falso.table, cliente_falso.auth.resend

    def tabla(nombre):
        orden.append(f"tabla:{nombre}")
        return original_tabla(nombre)

    def reenviar(datos):
        orden.append("correo")
        return original_reenviar(datos)

    cliente_falso.table = tabla
    cliente_falso.auth.resend = reenviar

    assert client.post("/v1/onboarding/farmacia", json=ALTA).status_code == 201
    assert orden[-1] == "correo"
    assert {"tabla:organizaciones", "tabla:miembros_organizacion"} <= set(orden[:-1])


def test_si_el_envio_falla_la_cuenta_igual_queda_creada(client, con_verificacion):
    """El correo se puede reenviar desde "Revisa tu correo"; un SMTP caído no
    puede tumbar el registro ni dejar al usuario sin saber si quedó inscrito."""
    falso = _ClienteFalso(falla_reenvio=True)
    app.dependency_overrides[get_service_client] = lambda: falso
    try:
        r = client.post("/v1/onboarding/farmacia", json=ALTA)
    finally:
        app.dependency_overrides.pop(get_service_client, None)
    assert r.status_code == 201, r.text
    assert r.json()["data"]["requiere_confirmacion"] is True
    assert len(falso.reenvios) == 1
