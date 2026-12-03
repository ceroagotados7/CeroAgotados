"""Productos solicitados por las farmacias (los que nadie oferta todavía).

Pedido del equipo (bitácora 2026-09-06): la farmacia escribe lo que necesita y
el equipo de Cero Agotados lo busca con los distribuidores.

Decisiones del fundador (2026-12-02):

  * Texto libre: producto, cantidad y nota opcional.
  * Solo el equipo admin ve las solicitudes. Ningún endpoint de proveedor las
    expone, ni en conteo.
  * Avisos por correo: al equipo cuando entra una; a la farmacia cuando se
    resuelve (conseguido o no disponible).

Dos routers porque son dos perfiles con guardas distintas.
"""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, status

from app import correo
from app.config import settings
from app.deps import AdminUserId, CurrentUserId, PharmacyOrgId, SupabaseDep
from app.schemas.common import ApiResponse
from app.schemas.solicitudes import (
    ESTADOS_FINALES,
    EstadoSolicitudRequest,
    SolicitudesProductoAdminResult,
    SolicitudProducto,
    SolicitudProductoAdmin,
    SolicitudProductoCreate,
)

router_farmacia = APIRouter(prefix="/farmacia/solicitudes", tags=["solicitudes"])
router_admin = APIRouter(prefix="/admin/solicitudes-producto", tags=["solicitudes"])

_COLS = "id, producto, cantidad, nota, estado, respuesta, created_at, atendido_at"
_COLS_ADMIN = f"{_COLS}, farmacia:organizaciones!solicitudes_producto_farmacia_id_fkey(razon_social, ciudad)"

# Una farmacia no necesita cien solicitudes abiertas; un formulario mal usado
# (o un script) sí podría crearlas y llenar de correos al equipo.
MAX_ABIERTAS = 30

_ESTADO_LEGIBLE = {
    "pendiente": "Pendiente",
    "en_busqueda": "En búsqueda",
    "conseguido": "Conseguido",
    "no_disponible": "No disponible",
}


# --------------------------------------------------------------------------- #
# Correos (en segundo plano: la respuesta de la API no espera a Resend)
# --------------------------------------------------------------------------- #

def _avisar_al_equipo(farmacia: dict, sol: dict) -> None:
    filas = [
        ("Farmacia", farmacia.get("razon_social") or "—"),
        ("Ciudad", farmacia.get("ciudad") or "—"),
        ("Producto", sol["producto"]),
        ("Cantidad", f"{sol['cantidad']:,}".replace(",", ".")),
    ]
    if sol.get("nota"):
        filas.append(("Nota", sol["nota"]))
    correo.enviar(
        para=settings.correo_equipo,
        asunto=f"Nueva solicitud de producto — {farmacia.get('razon_social') or 'farmacia'}",
        titulo="Una farmacia solicitó un producto",
        parrafos=["Nadie lo oferta todavía en la plataforma. Queda pendiente en el panel de administración."],
        filas=filas,
        boton=("Ver solicitudes", f"{settings.web_url}/admin/solicitudes-producto"),
    )


def _avisar_a_la_farmacia(para: str, sol: dict) -> None:
    conseguido = sol["estado"] == "conseguido"
    parrafos = [
        "Buenas noticias: ya hay quien oferte el producto que solicitaste. Búscalo en Cero Agotados para pedirlo."
        if conseguido
        else "Buscamos el producto que solicitaste y por ahora no lo conseguimos con nuestros distribuidores."
    ]
    if sol.get("respuesta"):
        parrafos.append(f"Mensaje del equipo: {sol['respuesta']}")
    correo.enviar(
        para=para,
        asunto=(
            f"Conseguimos tu producto: {sol['producto']}"
            if conseguido
            else f"Tu solicitud: {sol['producto']}"
        ),
        titulo="Conseguimos tu producto" if conseguido else "No conseguimos tu producto",
        parrafos=parrafos,
        filas=[
            ("Producto", sol["producto"]),
            ("Cantidad", f"{sol['cantidad']:,}".replace(",", ".")),
        ],
        boton=(
            ("Buscar en Cero Agotados", f"{settings.web_url}/farmacia")
            if conseguido
            else ("Ver mis solicitudes", f"{settings.web_url}/farmacia/solicitudes")
        ),
        responder_a=settings.correo_equipo,
    )


def _correo_del_usuario(db, user_id: str | None) -> str | None:
    """Correo de quien hizo la solicitud. `None` si la cuenta ya no existe."""
    if not user_id:
        return None
    try:
        res = db.auth.admin.get_user_by_id(user_id)
    except Exception:  # noqa: BLE001 — sin correo no hay aviso, pero la gestión sigue
        return None
    return getattr(getattr(res, "user", None), "email", None)


# --------------------------------------------------------------------------- #
# Farmacia
# --------------------------------------------------------------------------- #

@router_farmacia.post("", status_code=status.HTTP_201_CREATED)
def crear_solicitud(
    payload: SolicitudProductoCreate,
    org_id: PharmacyOrgId,
    user_id: CurrentUserId,
    db: SupabaseDep,
    tareas: BackgroundTasks,
) -> ApiResponse[SolicitudProducto]:
    """La farmacia pide un producto que no encontró en la plataforma."""
    farmacia = (
        db.table("organizaciones")
        .select("razon_social, ciudad, estado_verificacion")
        .eq("id", org_id)
        .single()
        .execute()
    ).data
    # Mismo criterio que para comprar: una farmacia sin aprobar puede explorar,
    # pero no generarle trabajo (ni correos) al equipo.
    if farmacia["estado_verificacion"] != "aprobado":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "farmacia_no_aprobada")

    abiertas = (
        db.table("solicitudes_producto")
        .select("id", count="exact")
        .eq("farmacia_id", org_id)
        .in_("estado", ["pendiente", "en_busqueda"])
        .execute()
    ).count or 0
    if abiertas >= MAX_ABIERTAS:
        raise HTTPException(status.HTTP_409_CONFLICT, "demasiadas_solicitudes_abiertas")

    fila = (
        db.table("solicitudes_producto")
        .insert(
            {
                "farmacia_id": org_id,
                "solicitado_por": user_id,
                "producto": payload.producto,
                "cantidad": payload.cantidad,
                "nota": payload.nota,
            }
        )
        .execute()
    ).data[0]

    tareas.add_task(_avisar_al_equipo, farmacia, fila)
    return ApiResponse(data=SolicitudProducto(**{k: fila.get(k) for k in SolicitudProducto.model_fields}))


@router_farmacia.get("")
def mis_solicitudes(
    org_id: PharmacyOrgId,
    db: SupabaseDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> ApiResponse[list[SolicitudProducto]]:
    """Solicitudes de esta farmacia, de la más reciente a la más antigua."""
    filas = (
        db.table("solicitudes_producto")
        .select(_COLS)
        .eq("farmacia_id", org_id)
        .order("created_at", desc=True)
        .limit(limit)
        .execute()
    ).data or []
    return ApiResponse(data=[SolicitudProducto(**f) for f in filas])


# --------------------------------------------------------------------------- #
# Admin
# --------------------------------------------------------------------------- #

def _a_admin(fila: dict) -> SolicitudProductoAdmin:
    farmacia = fila.get("farmacia") or {}
    return SolicitudProductoAdmin(
        **{k: fila.get(k) for k in SolicitudProducto.model_fields},
        farmacia=farmacia.get("razon_social") or "Farmacia",
        ciudad=farmacia.get("ciudad"),
    )


@router_admin.get("")
def admin_solicitudes_producto(
    admin: AdminUserId, db: SupabaseDep
) -> ApiResponse[SolicitudesProductoAdminResult]:
    """Bandeja del equipo: lo que las farmacias piden y nadie oferta."""
    filas = (
        db.table("solicitudes_producto")
        .select(_COLS_ADMIN)
        .order("created_at", desc=True)
        .limit(300)
        .execute()
    ).data or []
    conteos = dict.fromkeys(_ESTADO_LEGIBLE, 0)
    for f in filas:
        conteos[f["estado"]] = conteos.get(f["estado"], 0) + 1
    return ApiResponse(
        data=SolicitudesProductoAdminResult(solicitudes=[_a_admin(f) for f in filas], conteos=conteos)
    )


@router_admin.post("/{solicitud_id}/estado")
def admin_mover_solicitud(
    solicitud_id: str,
    payload: EstadoSolicitudRequest,
    admin: AdminUserId,
    db: SupabaseDep,
    tareas: BackgroundTasks,
) -> ApiResponse[SolicitudProductoAdmin]:
    """El equipo toma la solicitud (en búsqueda) o la resuelve (conseguido / no
    disponible). Al resolverla se le avisa a la farmacia por correo.

    Una solicitud resuelta no se vuelve a mover: la farmacia ya recibió esa
    respuesta, y cambiarla por debajo la dejaría con un correo que miente.
    """
    actual = (
        db.table("solicitudes_producto")
        .select("id, estado, solicitado_por")
        .eq("id", solicitud_id)
        .execute()
    ).data
    if not actual:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "solicitud_no_encontrada")
    if actual[0]["estado"] in ESTADOS_FINALES:
        raise HTTPException(status.HTTP_409_CONFLICT, "solicitud_ya_resuelta")
    if actual[0]["estado"] == payload.estado:
        raise HTTPException(status.HTTP_409_CONFLICT, "solicitud_sin_cambio")

    cambios: dict = {"estado": payload.estado, "atendido_por": admin}
    if payload.respuesta is not None:
        cambios["respuesta"] = payload.respuesta
    if payload.estado in ESTADOS_FINALES:
        cambios["atendido_at"] = datetime.now(UTC).isoformat()

    # El filtro por estado hace el cambio atómico: si dos admins resuelven a la
    # vez, el segundo no encuentra la fila y no se envían dos correos distintos.
    hecho = (
        db.table("solicitudes_producto")
        .update(cambios)
        .eq("id", solicitud_id)
        .eq("estado", actual[0]["estado"])
        .execute()
    ).data
    if not hecho:
        raise HTTPException(status.HTTP_409_CONFLICT, "solicitud_ya_resuelta")

    fila = (
        db.table("solicitudes_producto").select(_COLS_ADMIN).eq("id", solicitud_id).single().execute()
    ).data

    if payload.estado in ESTADOS_FINALES:
        para = _correo_del_usuario(db, actual[0]["solicitado_por"])
        if para:
            tareas.add_task(_avisar_a_la_farmacia, para, fila)

    return ApiResponse(data=_a_admin(fila))
