"""Productos que una farmacia solicita y nadie oferta todavía."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator

EstadoSolicitud = Literal["pendiente", "en_busqueda", "conseguido", "no_disponible"]

# Estados en los que el equipo ya le respondió a la farmacia: no se reabren.
ESTADOS_FINALES: frozenset[str] = frozenset({"conseguido", "no_disponible"})

# Mismos límites que las restricciones de la tabla (migración 25) y que el formulario.
PRODUCTO_MIN, PRODUCTO_MAX = 3, 200
CANTIDAD_MAX = 100_000
TEXTO_MAX = 500


class SolicitudProductoCreate(BaseModel):
    """Lo que escribe la farmacia: texto libre."""

    producto: Annotated[str, Field(max_length=PRODUCTO_MAX)]
    cantidad: Annotated[int, Field(ge=1, le=CANTIDAD_MAX)]
    nota: Annotated[str | None, Field(max_length=TEXTO_MAX)] = None

    @field_validator("producto")
    @classmethod
    def _producto_con_contenido(cls, v: str) -> str:
        v = " ".join(v.split())  # sin espacios al borde ni dobles
        if len(v) < PRODUCTO_MIN:
            raise ValueError("producto_muy_corto")
        return v

    @field_validator("nota")
    @classmethod
    def _nota_vacia_es_nula(cls, v: str | None) -> str | None:
        v = (v or "").strip()
        return v or None


class SolicitudProducto(BaseModel):
    """Una solicitud, como la ve la farmacia que la hizo."""

    id: str
    producto: str
    cantidad: int
    nota: str | None = None
    estado: EstadoSolicitud
    respuesta: str | None = None
    created_at: str
    atendido_at: str | None = None


class SolicitudProductoAdmin(SolicitudProducto):
    """La misma, vista por el equipo: con quién la pidió."""

    farmacia: str
    ciudad: str | None = None


class SolicitudesProductoAdminResult(BaseModel):
    solicitudes: list[SolicitudProductoAdmin]
    conteos: dict[str, int]


class EstadoSolicitudRequest(BaseModel):
    """El equipo mueve la solicitud y, al resolverla, le responde a la farmacia."""

    estado: Literal["en_busqueda", "conseguido", "no_disponible"]
    respuesta: Annotated[str | None, Field(max_length=TEXTO_MAX)] = None

    @field_validator("respuesta")
    @classmethod
    def _respuesta_vacia_es_nula(cls, v: str | None) -> str | None:
        v = (v or "").strip()
        return v or None
