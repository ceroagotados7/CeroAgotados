"""Sedes de la farmacia: un dueño, varias droguerías, una sola clave.

Decisiones del fundador (2026-12-02):

  * Una empresa con varias sedes: un NIT, verificado una vez; cada droguería
    es una sede con su nombre comercial y su dirección de entrega.
  * El dueño crea y edita sus sedes sin pasar por aprobación del admin.
  * La sede se elige antes de comprar; cada pedido va a una sede.

Toda farmacia tiene una sede principal que nace con ella (disparador de la
migración 26). Las sedes no se borran, se apagan: las órdenes viejas siguen
apuntando a la sede a la que se entregaron.
"""

from fastapi import APIRouter, HTTPException, status
from postgrest.exceptions import APIError

from app.deps import PharmacyOrgId, SupabaseDep
from app.schemas.common import ApiResponse
from app.schemas.sedes import Sede, SedeCreate, SedeUpdate

router = APIRouter(prefix="/farmacia/sedes", tags=["sedes"])

_COLS = "id, nombre, direccion, ciudad, es_principal, activo"

# Tope sano: ninguna cadena de droguerías independientes se acerca, y evita
# que un formulario mal usado llene la tabla.
MAX_SEDES = 100


def _es_nombre_duplicado(exc: APIError) -> bool:
    texto = f"{exc.message or ''} {exc.code or ''}".lower()
    return "idx_sedes_nombre_unico" in texto or "23505" in texto or "duplicate" in texto


@router.get("")
def listar_sedes(org_id: PharmacyOrgId, db: SupabaseDep) -> ApiResponse[list[Sede]]:
    """Sedes de la farmacia: la principal primero, luego las activas por nombre
    y al final las apagadas."""
    filas = (
        db.table("sedes").select(_COLS).eq("organizacion_id", org_id).execute()
    ).data or []
    filas.sort(key=lambda s: (not s["es_principal"], not s["activo"], s["nombre"].lower()))
    return ApiResponse(data=[Sede(**f) for f in filas])


@router.post("", status_code=status.HTTP_201_CREATED)
def crear_sede(payload: SedeCreate, org_id: PharmacyOrgId, db: SupabaseDep) -> ApiResponse[Sede]:
    """El dueño agrega una droguería. Queda activa de inmediato."""
    total = (
        db.table("sedes").select("id", count="exact").eq("organizacion_id", org_id).execute()
    ).count or 0
    if total >= MAX_SEDES:
        raise HTTPException(status.HTTP_409_CONFLICT, "demasiadas_sedes")
    try:
        fila = (
            db.table("sedes")
            .insert(
                {
                    "organizacion_id": org_id,
                    "nombre": payload.nombre,
                    "direccion": payload.direccion,
                    "ciudad": payload.ciudad,
                }
            )
            .execute()
        ).data[0]
    except APIError as exc:
        if _es_nombre_duplicado(exc):
            raise HTTPException(status.HTTP_409_CONFLICT, "sede_duplicada") from exc
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "no_se_pudo_crear_sede") from exc
    return ApiResponse(data=Sede(**{k: fila[k] for k in Sede.model_fields}))


@router.patch("/{sede_id}")
def editar_sede(
    sede_id: str, payload: SedeUpdate, org_id: PharmacyOrgId, db: SupabaseDep
) -> ApiResponse[Sede]:
    """Renombra, cambia la dirección, o apaga y enciende una sede.

    Las órdenes ya hechas no cambian: guardan su propia copia del nombre y la
    dirección de la sede al momento del pedido.
    """
    actual = (
        db.table("sedes")
        .select(_COLS)
        .eq("id", sede_id)
        # El filtro por organización es la autorización: una sede ajena no existe.
        .eq("organizacion_id", org_id)
        .execute()
    ).data
    if not actual:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "sede_no_encontrada")
    sede = actual[0]

    cambios = payload.model_dump(exclude_unset=True, exclude_none=False)
    # nombre, dirección y activo no aceptan null: "no enviado" y "null" son lo mismo.
    cambios = {k: v for k, v in cambios.items() if v is not None or k == "ciudad"}
    if not cambios:
        return ApiResponse(data=Sede(**sede))

    # La principal recibe los pedidos que no dicen sede: no se puede apagar.
    if sede["es_principal"] and cambios.get("activo") is False:
        raise HTTPException(status.HTTP_409_CONFLICT, "sede_principal_no_se_desactiva")

    try:
        fila = (
            db.table("sedes")
            .update(cambios)
            .eq("id", sede_id)
            .eq("organizacion_id", org_id)
            .execute()
        ).data[0]
    except APIError as exc:
        if _es_nombre_duplicado(exc):
            raise HTTPException(status.HTTP_409_CONFLICT, "sede_duplicada") from exc
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "no_se_pudo_editar_sede") from exc

    # La dirección de la organización es, desde siempre, la de su sede
    # principal: se mantienen iguales para lo que todavía lee la una o la otra.
    if sede["es_principal"] and "direccion" in cambios:
        db.table("organizaciones").update({"direccion": cambios["direccion"]}).eq("id", org_id).execute()

    return ApiResponse(data=Sede(**{k: fila[k] for k in Sede.model_fields}))
