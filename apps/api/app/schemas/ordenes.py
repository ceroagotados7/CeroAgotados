from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.dinero import total_a_pagar, valor_no_aceptado
from app.schemas.catalogo import ProductoMaestro


class OrdenItem(BaseModel):
    id: str
    producto_maestro_id: str
    precio_unitario_snapshot: float
    cantidad_solicitada: int
    cantidad_aceptada: int
    # Cuánto de lo DESPACHADO rechazó la farmacia al recibir (Tanda 5). Es la
    # decisión de la farmacia y no toca `estado_item`, que es la del proveedor
    # y la que gobierna el motor de stock.
    cantidad_no_aceptada: int = 0
    estado_item: str
    producto_sustituto_id: str | None = None
    oferta_sustituto_id: str | None = None
    producto: ProductoMaestro | None = None


class OrgRef(BaseModel):
    razon_social: str | None = None
    nit: str | None = None
    ciudad: str | None = None
    direccion: str | None = None  # de la farmacia: a dónde despacha el proveedor


class OrdenEvento(BaseModel):
    """Un hito del timeline de la orden (sin actor: no filtra identidades)."""

    tipo: str
    created_at: str


class Orden(BaseModel):
    id: str
    codigo: str
    farmacia_id: str
    proveedor_id: str
    estado: str
    total: float
    created_at: str
    # Factura de venta del despacho (trazabilidad punto a punto). Null en
    # órdenes aún no despachadas o anteriores a la migración 21.
    factura_numero: str | None = None
    factura_registrada_at: str | None = None
    # Veredicto de la farmacia al recibir: el distribuidor ve qué no le
    # aceptaron y por qué (transparencia, petición del fundador 2026-09-11).
    recepcion: str | None = None
    recepcion_comentario: str | None = None
    recepcion_at: str | None = None
    # Sede de la farmacia a la que se entrega: copia tomada al crear la orden.
    # Si viene, la direccion de entrega es ESTA, no la de la organizacion.
    sede_nombre: str | None = None
    sede_direccion: str | None = None
    farmacia: OrgRef | None = None
    items: list[OrdenItem] = []
    eventos: list[OrdenEvento] = []
    # Derivadas, no están en la BD (ver app/dinero.py): lo que la farmacia
    # devolvió y lo que por tanto va a pagar. `total` sigue siendo lo despachado
    # y facturado, que es la base de la comisión y NO baja con las devoluciones.
    # Se calculan en el validador de abajo, no en cada sitio que construye una
    # Orden: aquí se hace `Orden(**row)` en varios lugares.
    valor_no_aceptado: float = 0.0
    total_a_pagar: float = 0.0

    @model_validator(mode="after")
    def _valorizar_devoluciones(self) -> "Orden":
        self.valor_no_aceptado = valor_no_aceptado(self.items)
        self.total_a_pagar = total_a_pagar(self.total, self.items)
        return self


class ItemDecision(BaseModel):
    item_id: str
    estado: Literal["aceptado", "rechazado", "sustituido"]
    cantidad_aceptada: Annotated[int, Field(ge=0)] = 0
    # 'sin_stock' en un rechazo = agotado real en bodega → la oferta queda en 0.
    motivo: Literal["sin_stock"] | None = None
    producto_sustituto_id: str | None = None
    oferta_sustituto_id: str | None = None


class AceptarOrdenRequest(BaseModel):
    decisiones: Annotated[list[ItemDecision], Field(min_length=1)]


# Regla espejo de la DB (_normalizar_factura): 3-30 chars, empieza y termina
# en alfanumérico; - / . y espacio permitidos en el medio.
_FACTURA_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9 ./-]{1,28}[A-Za-z0-9]$"


class FacturaRequest(BaseModel):
    """Número de factura del despacho. Obligatorio: sin factura no hay despacho."""

    factura_numero: Annotated[str, Field(pattern=_FACTURA_PATTERN)]

    @field_validator("factura_numero", mode="before")
    @classmethod
    def _strip(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v
